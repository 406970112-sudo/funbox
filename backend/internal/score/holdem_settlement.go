package score

import (
	"context"
	"database/sql"
	"encoding/json"
	"strings"
)

func (r *holdemRoom) recordHand(ctx context.Context, tx *sql.Tx) error {
	h := r.Last
	raw, err := json.Marshal(h)
	if err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO holdem_hands(room_id,hand_no,finished_at,rules_version,result) VALUES(?,?,?,1,?)`, r.ID, h.Number, h.FinishedAt, raw); err != nil {
		return err
	}
	for _, p := range h.Players {
		m := r.People[p.ID]
		if p.TotalNet != m.TotalNet {
			return ErrBalancesNotZero
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO holdem_hand_members(room_id,hand_no,member_id) VALUES(?,?,?)`, r.ID, h.Number, p.ID); err != nil {
			return err
		}
		// Never repair a missing or mismatched result by overwriting it
		// with the next hand's totals.
		var res sql.Result
		if m.Count == 1 {
			res, err = tx.ExecContext(ctx, `INSERT INTO holdem_result_refs(room_id,member_id,actor,updated_at,hand_count,total_net)
				VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING`, r.ID, p.ID, m.Actor, h.FinishedAt, m.Count, m.TotalNet)
		} else {
			res, err = tx.ExecContext(ctx, `UPDATE holdem_result_refs SET updated_at=?,hand_count=?,total_net=?
				WHERE room_id=? AND member_id=? AND actor=? AND hand_count=? AND total_net=? AND finalized_at IS NULL`,
				h.FinishedAt, m.Count, m.TotalNet, r.ID, p.ID, m.Actor, m.Count-1, m.TotalNet-p.HandNet)
		}
		if err != nil {
			return err
		}
		if n, err := res.RowsAffected(); err != nil {
			return err
		} else if n != 1 {
			return ErrBalancesNotZero
		}
	}
	return r.recordTask(ctx, tx)
}

// Derive the independent totals from the immutable, public hand ledger.
// No account result is visible if even one allocation fails reconciliation.
func (r *holdemRoom) reconcile(ctx context.Context, tx *sql.Tx) error {
	rows, err := tx.QueryContext(ctx, `SELECT result FROM holdem_hands WHERE room_id=? ORDER BY hand_no`, r.ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	totals := map[int]HoldemTotal{}
	count := 0
	for rows.Next() {
		var raw []byte
		var hand HoldemHand
		if err = rows.Scan(&raw); err != nil {
			return err
		}
		if err = json.Unmarshal(raw, &hand); err != nil {
			return ErrBalancesNotZero
		}
		count++
		paid, award := 0, 0
		for _, p := range hand.Players {
			t := totals[p.ID]
			t.addResult(p, len(hand.Winners))
			if p.HandNet != p.Award-p.Paid || p.TotalNet != t.TotalNet || p.Paid < 0 || p.Award < 0 {
				return ErrBalancesNotZero
			}
			paid += p.Paid
			award += p.Award
			totals[p.ID] = t
		}
		if paid != hand.Pot || award != paid || count != hand.Number {
			return ErrBalancesNotZero
		}
	}
	if err = rows.Err(); err != nil {
		return err
	}
	// A failed hand can leave the original deal frozen before the very
	// first ledger entry. Cross-check its seats and starting scores against
	// both the room roster and the reconstructed totals before unlocking it.
	if r.Deal != nil || r.Phase == "playing" {
		if r.Deal == nil || r.Phase != "playing" || r.Deal.Number != r.Completed+1 || len(r.Deal.Players) != len(r.Seats) {
			return ErrBalancesNotZero
		}
		actors := make(map[string]bool, len(r.Seats))
		for i, p := range r.Deal.Players {
			m := r.People[p.ID]
			if p.ID != r.Seats[i] || m == nil || m.ID != p.ID || m.Actor == "" || actors[m.Actor] {
				return ErrBalancesNotZero
			}
			actors[m.Actor] = true
			t := totals[p.ID]
			if p.TotalNet != m.TotalNet || m.TotalNet != t.TotalNet || m.Count != t.Count {
				return ErrBalancesNotZero
			}
		}
	}
	summary := r.Final
	if summary == nil {
		summary = r.statement(true)
	}
	if count != r.Completed || len(totals) != len(summary.Rows) {
		return ErrBalancesNotZero
	}
	for _, row := range summary.Rows {
		t := totals[row.ID]
		if t.TotalNet != row.TotalNet || t.Count != row.Count || t.Wins != row.Wins || t.Splits != row.Splits || t.BestNet != row.BestNet {
			return ErrBalancesNotZero
		}
	}
	// Check every reference, including departed participants, against
	// the original actor and ledger. Also reject missing or extra rows.
	refs, err := tx.QueryContext(ctx, `SELECT member_id,actor,hand_count,total_net,
		(finalized_at IS NOT NULL OR settlement_id IS NOT NULL OR game_result_id IS NOT NULL)
		FROM holdem_result_refs WHERE room_id=?`, r.ID)
	if err != nil {
		return err
	}
	defer refs.Close()
	for refs.Next() {
		var id, hands, net int
		var actor string
		var finalized bool
		if err = refs.Scan(&id, &actor, &hands, &net, &finalized); err != nil {
			return err
		}
		total, ok := totals[id]
		if !ok || finalized || r.People[id] == nil || actor != r.People[id].Actor || hands != total.Count || net != total.TotalNet {
			return ErrBalancesNotZero
		}
		delete(totals, id)
	}
	if err = refs.Err(); err != nil {
		return err
	}
	if len(totals) != 0 {
		return ErrBalancesNotZero
	}
	return nil
}

type holdemHistoryDetails struct {
	HoldemSummary
	PointsMatch bool        `json:"pointsMatch,omitempty"`
	Exit        string      `json:"exit,omitempty"`
	Rank        int         `json:"rank"`
	Wins        int         `json:"wins"`
	Splits      int         `json:"splits"`
	Completed   int         `json:"completed"`
	Excluded    int         `json:"excluded,omitempty"`
	Rules       HoldemRules `json:"rules"`
}

func (r *holdemRoom) finalize(ctx context.Context, tx *sql.Tx) error {
	if err := r.reconcile(ctx, tx); err != nil {
		return err
	}
	f := r.Final
	for _, row := range f.Rows {
		actor := r.People[row.ID].Actor
		res, err := tx.ExecContext(ctx, `UPDATE holdem_result_refs SET settlement_id=?,finalized_at=?,updated_at=?
			WHERE room_id=? AND member_id=? AND actor=? AND finalized_at IS NULL AND total_net=? AND hand_count=?`,
			f.SettlementID, f.SettledAt, f.SettledAt, r.ID, row.ID, actor, row.TotalNet, row.Count)
		if err != nil {
			return err
		}
		if n, err := res.RowsAffected(); err != nil {
			return err
		} else if n != 1 {
			return ErrBalancesNotZero
		}
		user, ok := strings.CutPrefix(actor, "u:")
		if !ok || user == "" {
			continue
		}
		outcome := "draw"
		if row.TotalNet > 0 {
			outcome = "win"
		} else if row.TotalNet < 0 {
			outcome = "loss"
		}
		history := holdemHistoryDetails{
			HoldemSummary: HoldemSummary{RoomID: r.ID, Title: r.Title, Phase: r.Phase, SettlementID: f.SettlementID,
				MemberID: row.ID, Count: row.Count, TotalNet: row.TotalNet, UpdatedAt: f.SettledAt},
			Rank: row.Rank, Wins: row.Wins, Splits: row.Splits, Completed: r.Completed, Excluded: f.Excluded, Rules: r.Rules,
		}
		if r.Match != nil {
			history.PointsMatch = true
			if p := r.Match.Players[row.ID]; p != nil && p.Exit != "" {
				history.Exit, history.Completed, history.Excluded = p.Exit, p.ExitHand, 0
				if p.ExitRank > 0 {
					history.Rank = p.ExitRank
				}
			}
		}
		details, err := json.Marshal(history)
		if err != nil {
			return err
		}
		var resultID int64
		if resultID, err = saveGameResult(ctx, tx, user, GameResult{GameType: "holdem", Outcome: outcome, Opponent: r.Title, Reason: f.Reason,
			FinishedAt: f.SettledAt, DurationMS: f.SettledAt - r.CreatedAt, Details: details}); err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, `UPDATE holdem_result_refs SET game_result_id=? WHERE room_id=? AND member_id=?`, resultID, r.ID, row.ID); err != nil {
			return err
		}
	}
	// Hold'em rooms and hand ledgers expire. Retain only links between the
	// signed-in results for seats sharing at least one completed hand.
	_, err := tx.ExecContext(ctx, `INSERT INTO mini_game_peers(result_id,peer_result_id)
 SELECT DISTINCT x.game_result_id,y.game_result_id FROM holdem_hand_members a
 JOIN holdem_hand_members b ON b.room_id=a.room_id AND b.hand_no=a.hand_no AND b.member_id<>a.member_id
 JOIN holdem_result_refs x ON x.room_id=a.room_id AND x.member_id=a.member_id
 JOIN holdem_result_refs y ON y.room_id=b.room_id AND y.member_id=b.member_id
 WHERE a.room_id=? AND x.game_result_id IS NOT NULL AND y.game_result_id IS NOT NULL`, r.ID)
	return err
}
