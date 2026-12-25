package score

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
)

// Room expiry deletes matching authorization records and receipts, while
// account-level game summaries keep their existing independent retention.
const holdemSchema = `
CREATE TABLE IF NOT EXISTS holdem_rooms(
	room_id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, invitation TEXT UNIQUE,
	password_hash BLOB, state BLOB NOT NULL, version INTEGER NOT NULL,
	phase TEXT NOT NULL, next_due_ms INTEGER, idle_until_ms INTEGER, expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS holdem_due ON holdem_rooms(next_due_ms) WHERE next_due_ms IS NOT NULL;
CREATE INDEX IF NOT EXISTS holdem_expiry ON holdem_rooms(expires_at);
CREATE TABLE IF NOT EXISTS holdem_integrity_holds(
	room_id TEXT PRIMARY KEY REFERENCES holdem_rooms(room_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS holdem_hands(
	room_id TEXT NOT NULL REFERENCES holdem_rooms(room_id) ON DELETE CASCADE,
	hand_no INTEGER NOT NULL, finished_at INTEGER NOT NULL, rules_version INTEGER NOT NULL,
	result BLOB NOT NULL, PRIMARY KEY(room_id,hand_no)
);
CREATE TABLE IF NOT EXISTS holdem_hand_members(
	room_id TEXT NOT NULL, hand_no INTEGER NOT NULL, member_id INTEGER NOT NULL,
	PRIMARY KEY(room_id,member_id,hand_no),
	FOREIGN KEY(room_id,hand_no) REFERENCES holdem_hands(room_id,hand_no) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS holdem_result_refs(
	room_id TEXT NOT NULL REFERENCES holdem_rooms(room_id) ON DELETE CASCADE,
	member_id INTEGER NOT NULL, actor TEXT NOT NULL, updated_at INTEGER NOT NULL,
	hand_count INTEGER NOT NULL, total_net INTEGER NOT NULL, settlement_id TEXT,
	game_result_id INTEGER, finalized_at INTEGER, PRIMARY KEY(room_id,member_id), UNIQUE(room_id,actor)
);
CREATE INDEX IF NOT EXISTS holdem_history ON holdem_result_refs(actor,updated_at DESC,room_id);
CREATE TABLE IF NOT EXISTS holdem_receipts(
	actor TEXT NOT NULL, request_id TEXT NOT NULL, action TEXT NOT NULL,
	room_id TEXT NOT NULL REFERENCES holdem_rooms(room_id) ON DELETE CASCADE,
	fingerprint BLOB NOT NULL, outcome TEXT NOT NULL, committed_version INTEGER NOT NULL,
	PRIMARY KEY(actor,request_id)
);
CREATE INDEX IF NOT EXISTS holdem_receipt_room ON holdem_receipts(room_id);
CREATE TABLE IF NOT EXISTS holdem_chat(
	room_id TEXT NOT NULL REFERENCES holdem_rooms(room_id) ON DELETE CASCADE,
	epoch INTEGER NOT NULL, seq INTEGER NOT NULL, member_id INTEGER NOT NULL,
	seat INTEGER NOT NULL, request_id TEXT NOT NULL, body TEXT NOT NULL,
	sticker INTEGER NOT NULL, sent_at INTEGER NOT NULL, PRIMARY KEY(room_id,epoch,seq),
	UNIQUE(room_id,epoch,member_id,request_id)
);
CREATE TABLE IF NOT EXISTS holdem_chat_receipts(
	room_id TEXT NOT NULL REFERENCES holdem_rooms(room_id) ON DELETE CASCADE,
	epoch INTEGER NOT NULL, member_id INTEGER NOT NULL, request_id TEXT NOT NULL,
	fingerprint BLOB NOT NULL, sent_at INTEGER NOT NULL, PRIMARY KEY(room_id,epoch,member_id,request_id)
);
CREATE INDEX IF NOT EXISTS holdem_chat_expiry ON holdem_chat_receipts(room_id,sent_at);`

type holdemCheckpoint struct {
	version   int64
	epoch     int64
	completed int
	targets   []string
}

func (r *holdemRoom) checkpoint() holdemCheckpoint {
	return holdemCheckpoint{r.Version, r.Epoch, r.Completed, r.targets(false)}
}

func (r *holdemRoom) saveGuestLogin(ctx context.Context, tx *sql.Tx, m *holdemMember, before holdemCheckpoint, now int64) error {
	// Keep the independent ledger in step with the room snapshot, including
	// hands played before login. Never replace missing or finalized results.
	if m.Count > 0 {
		res, err := tx.ExecContext(ctx, `UPDATE holdem_result_refs SET actor=?
			WHERE room_id=? AND member_id=? AND actor=? AND hand_count=? AND total_net=? AND finalized_at IS NULL`,
			m.Actor, r.ID, m.ID, m.PreviousGuest, m.Count, m.TotalNet)
		if err != nil {
			return err
		}
		if n, err := res.RowsAffected(); err != nil {
			return err
		} else if n != 1 {
			return ErrBalancesNotZero
		}
	}
	// A join or avatar change already saved the roster. An identity-only
	// change must not invalidate an outstanding move or extend its deadline.
	if r.Version == before.version {
		return r.save(ctx, tx, before, now)
	}
	return nil
}

func loadHoldem(ctx context.Context, tx *sql.Tx, c HoldemCommand, now int64) (*holdemRoom, error) {
	query := `SELECT state,invitation,password_hash,
		EXISTS(SELECT 1 FROM holdem_integrity_holds x WHERE x.room_id=holdem_rooms.room_id)
		FROM holdem_rooms WHERE (expires_at>? OR next_due_ms IS NOT NULL) AND `
	key := c.RoomID
	switch {
	case (c.Action == "join" || c.Action == "sync") && c.Invite != "":
		query += "invitation=?"
		key = c.Invite
	case c.Action == "join" && battleCode.MatchString(c.Code):
		query += "code=?"
		key = c.Code
	case c.RoomID != "":
		query += "room_id=?"
	default:
		return nil, ErrInvalidInput
	}
	var raw []byte
	var invite sql.NullString
	var held bool
	var r holdemRoom
	err := tx.QueryRowContext(ctx, query, now, key).Scan(&raw, &invite, &r.Hash, &held)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrRoomNotFound
	}
	if err != nil {
		return nil, err
	}
	if err = json.Unmarshal(raw, &r); err != nil {
		return nil, err
	}
	r.Invite = invite.String
	if c.RoomID != "" && r.ID != c.RoomID || c.Code != "" && r.Code != c.Code {
		return nil, ErrRoomNotFound
	}
	if r.Deal != nil {
		if err = r.Deal.validate(r.Rules); err != nil {
			return nil, err
		}
	}
	if held {
		// A restart or an overdue timer cannot bypass a failed settlement.
		// Clear a hold only after checking the unmodified room and all refs.
		if err = r.reconcile(ctx, tx); err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(ctx, `DELETE FROM holdem_integrity_holds WHERE room_id=?`, r.ID); err != nil {
			return nil, err
		}
	}
	return &r, nil
}

func (r *holdemRoom) save(ctx context.Context, tx *sql.Tx, before holdemCheckpoint, at int64) error {
	if r.Final == nil && r.Completed == before.completed {
		return r.persist(ctx, tx, before, at)
	}
	// A hold must survive rollback and restart. Roll back every change from
	// this hand/settlement before atomically committing just the hold.
	if _, err := tx.ExecContext(ctx, "SAVEPOINT holdem_ledger"); err != nil {
		return err
	}
	err := r.persist(ctx, tx, before, at)
	if !errors.Is(err, ErrBalancesNotZero) {
		return err
	}
	if _, rollbackErr := tx.ExecContext(ctx, "ROLLBACK TO holdem_ledger"); rollbackErr != nil {
		return errors.Join(err, rollbackErr)
	}
	if _, holdErr := tx.ExecContext(ctx, `INSERT OR IGNORE INTO holdem_integrity_holds(room_id) VALUES(?)`, r.ID); holdErr != nil {
		return errors.Join(err, holdErr)
	}
	if commitErr := tx.Commit(); commitErr != nil {
		return errors.Join(err, commitErr)
	}
	return err
}

func (r *holdemRoom) persist(ctx context.Context, tx *sql.Tx, before holdemCheckpoint, at int64) error {
	if r.Deal != nil {
		if err := r.Deal.validate(r.Rules); err != nil {
			return err
		}
	}
	net := 0
	for _, m := range r.People {
		net += m.TotalNet
	}
	if net != 0 {
		return ErrBalancesNotZero
	}
	if err := r.saveMatch(ctx, tx, at); err != nil {
		return err
	}
	raw, err := json.Marshal(r)
	if err != nil {
		return err
	}
	var due, idle any
	if !r.terminal() {
		due, idle = r.nextDue(), r.IdleUntil
	} else if r.Final != nil {
		at = r.Final.SettledAt
	}
	expires := at + battleLifetime.Milliseconds()
	if before.version == 0 {
		_, err = tx.ExecContext(ctx, `INSERT INTO holdem_rooms(room_id,code,invitation,password_hash,state,version,phase,next_due_ms,idle_until_ms,expires_at)
			VALUES(?,?,?,?,?,?,?,?,?,?)`, r.ID, r.Code, r.Invite, r.Hash, raw, r.Version, r.Phase, due, idle, expires)
		return err
	}
	res, err := tx.ExecContext(ctx, `UPDATE holdem_rooms SET invitation=NULLIF(?,''),password_hash=?,state=?,version=?,phase=?,
		next_due_ms=?,idle_until_ms=?,expires_at=? WHERE room_id=? AND version=?`,
		r.Invite, r.Hash, raw, r.Version, r.Phase, due, idle, expires, r.ID, before.version)
	if err != nil {
		return err
	}
	if n, err := res.RowsAffected(); err != nil {
		return err
	} else if n != 1 {
		return ErrVersionConflict
	}
	if r.Epoch != before.epoch {
		if _, err = tx.ExecContext(ctx, `DELETE FROM holdem_chat WHERE room_id=?`, r.ID); err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, `DELETE FROM holdem_chat_receipts WHERE room_id=?`, r.ID); err != nil {
			return err
		}
	}
	if r.Completed != before.completed {
		if err = r.recordHand(ctx, tx); err != nil {
			return err
		}
	}
	if r.Final != nil {
		return r.finalize(ctx, tx)
	}
	return nil
}

func (r *holdemRoom) updates(before holdemCheckpoint) HoldemUpdate {
	u := HoldemUpdate{RoomID: r.ID, Version: r.Version}
	if before.version == r.Version {
		return u
	}
	u.MediaReset = before.epoch != r.Epoch
	u.Targets = before.targets
	for _, actor := range r.targets(false) {
		if !slices.Contains(u.Targets, actor) {
			u.Targets = append(u.Targets, actor)
		}
	}
	return u
}

func (r *holdemRoom) processDue(ctx context.Context, tx *sql.Tx, now int64) error {
	if r.terminal() || (r.nextDue() > now && r.Poll == nil) {
		return nil
	}
	before := r.checkpoint()
	if err := r.advance(ctx, tx, now); err != nil {
		return err
	}
	if before.version == r.Version {
		return nil
	}
	return r.save(ctx, tx, before, now)
}

func (s *Service) sweepHoldemRoom(ctx context.Context, id string) (HoldemUpdate, error) {
	tx, err := s.store.db.BeginTx(ctx, nil)
	if err != nil {
		return HoldemUpdate{}, err
	}
	defer tx.Rollback()
	now := s.now().UnixMilli()
	r, err := loadHoldem(ctx, tx, HoldemCommand{RoomID: id}, now)
	if err != nil {
		return HoldemUpdate{}, err
	}
	before := r.checkpoint()
	if err = r.processDue(ctx, tx, now); err != nil {
		return HoldemUpdate{}, err
	}
	if err = tx.Commit(); err != nil {
		return HoldemUpdate{}, err
	}
	return r.updates(before), nil
}

// SweepHoldem is safe to run concurrently with clients or after restart.
// Publish each returned change even if another room's transaction failed.
func (s *Service) SweepHoldem(ctx context.Context) ([]HoldemUpdate, error) {
	now := s.now().UnixMilli()
	if _, err := s.store.db.ExecContext(ctx, `DELETE FROM holdem_rooms WHERE room_id IN
		(SELECT room_id FROM holdem_rooms WHERE expires_at<=? AND next_due_ms IS NULL ORDER BY expires_at LIMIT 50)`, now); err != nil {
		return nil, err
	}
	rows, err := s.store.db.QueryContext(ctx, `SELECT room_id FROM holdem_rooms WHERE next_due_ms<=? ORDER BY next_due_ms LIMIT 100`, now)
	if err != nil {
		return nil, err
	}
	var ids []string
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			rows.Close()
			return nil, err
		}
		ids = append(ids, id)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	var updates []HoldemUpdate
	var failures error
	for _, id := range ids {
		change, err := s.sweepHoldemRoom(ctx, id)
		if err != nil {
			failures = errors.Join(failures, err)
			continue
		}
		if len(change.Targets) > 0 {
			updates = append(updates, change)
		}
	}
	return updates, failures
}
