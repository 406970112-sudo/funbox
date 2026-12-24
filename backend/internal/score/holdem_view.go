package score

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
)

func (r *holdemRoom) statement(final bool) *HoldemStatement {
	f := &HoldemStatement{Completed: r.Completed}
	for id, m := range r.People {
		row := m.HoldemTotal
		row.Left = !slices.Contains(r.Seats, id) || r.Match.exited(id)
		if r.Match != nil {
			row.Balance = r.Match.stack(id)
		}
		if row.Count == 0 && (row.Left || final) {
			continue
		}
		f.Rows = append(f.Rows, row)
	}
	slices.SortFunc(f.Rows, func(a, b HoldemTotal) int {
		if (a.Count == 0) != (b.Count == 0) {
			if a.Count == 0 {
				return 1
			}
			return -1
		}
		if r.Match != nil {
			if a.Balance != b.Balance {
				return b.Balance - a.Balance
			}
			return r.People[a.ID].FirstSeat - r.People[b.ID].FirstSeat
		}
		if a.TotalNet != b.TotalNet {
			return b.TotalNet - a.TotalNet
		}
		return r.People[a.ID].FirstSeat - r.People[b.ID].FirstSeat
	})
	for i := range f.Rows {
		p := &f.Rows[i]
		if p.Count == 0 {
			continue
		}
		p.Rank = i + 1
		if i > 0 && (r.Match == nil && f.Rows[i-1].TotalNet == p.TotalNet ||
			r.Match != nil && f.Rows[i-1].Balance == p.Balance) {
			p.Rank = f.Rows[i-1].Rank
		}
	}
	return f
}

func (r *holdemRoom) mediaSeat(actor string) (BattleVoiceSeat, error) {
	if r.Phase == "waiting" {
		return BattleVoiceSeat{}, ErrForbidden
	}
	return r.chatSeat(actor)
}

func (r *holdemRoom) chatSeat(actor string) (BattleVoiceSeat, error) {
	id := r.id(actor)
	i := slices.Index(r.Seats, id)
	if i < 0 || r.terminal() || r.Match.exited(id) || slices.Contains(r.Leaving, id) {
		return BattleVoiceSeat{}, ErrForbidden
	}
	return BattleVoiceSeat{Index: i, Epoch: r.Epoch, MemberID: id, Revision: r.People[id].MediaRevision}, nil
}

func (s *Service) HoldemVoiceSeat(ctx context.Context, actor, roomID string) (BattleVoiceSeat, error) {
	if actor == "" || roomID == "" {
		return BattleVoiceSeat{}, ErrInvalidInput
	}
	var raw []byte
	now := s.now().UnixMilli()
	err := s.store.db.QueryRowContext(ctx, `SELECT state FROM holdem_rooms WHERE room_id=? AND idle_until_ms>?
		AND NOT EXISTS(SELECT 1 FROM holdem_integrity_holds x WHERE x.room_id=holdem_rooms.room_id)`, roomID, now).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return BattleVoiceSeat{}, ErrForbidden
	}
	if err != nil {
		return BattleVoiceSeat{}, err
	}
	var r holdemRoom
	if err = json.Unmarshal(raw, &r); err != nil {
		return BattleVoiceSeat{}, err
	}
	// A routine turn timeout cannot change media rights by itself.
	// If an overdue event could change the roster, require a fresh sync.
	if r.nextDue() <= now && (r.Poll != nil || r.SettleAfterHand || len(r.Leaving)+len(r.Scheduled) > 0) {
		return BattleVoiceSeat{}, ErrForbidden
	}
	return r.mediaSeat(actor)
}

// Build separate player slices. Hand history is already stripped of all
// mucked cards, but even shown hands stay hidden from spectators.
func (r *holdemRoom) handView(me int) *HoldemHand {
	var h HoldemHand
	switch r.Phase {
	case "playing":
		h = r.Deal.HoldemHand
	case "handEnd", "rematch":
		h = *r.Last
	default:
		return nil
	}
	h.Players = slices.Clone(h.Players)
	for i := range h.Players {
		p := &h.Players[i]
		if me < 0 || (r.Deal != nil && me != i) {
			p.Hole, p.Best, p.Kind, p.Rank = nil, nil, "", nil
		}
		if i == me {
			if r.Deal != nil && len(h.Board) >= 3 {
				p.evaluate(h.Board)
			}
			h.Mine = p
			if h.Turn == me {
				legal := r.Deal.legal(r.Rules)
				h.Legal = &legal
			}
		}
	}
	return &h
}

func (r *holdemRoom) view(actor string, now int64) HoldemView {
	id := r.id(actor)
	me := slices.Index(r.Seats, id)
	v := HoldemView{RoomID: r.ID, Code: r.Code, Version: r.Version, Now: now, Me: -1}
	m := r.People[id]
	if r.Match != nil && r.Match.Players[id] != nil {
		v.Match = r.Exits.view(r.Match, id)
		v.MatchID = id
		if r.Match.exited(id) {
			v.Title = r.Title
			v.Limit, v.Rules = r.Limit, r.Rules
			v.MemberID = id
			v.Phase = "settled"
			v.Completed = v.Match.Players[id].ExitHand
			return v
		}
	}
	if r.Phase == "closed" || m == nil || (me < 0 && !slices.Contains(r.Watchers, id)) || (r.Final != nil && (me < 0 || m.Count == 0)) {
		v.Left = true
		if m != nil {
			v.Kicked, v.Full = m.Removed && !m.Allowed, m.Full
		}
		return v
	}
	v.MemberID, v.Me = id, me
	v.Title, v.Limit, v.Phase, v.Rules = r.Title, r.Limit, r.Phase, r.Rules
	v.Completed, v.Final = r.Completed, r.Final
	if r.Final != nil {
		return v
	}
	v.PlayVersion, v.LobbyID, v.IdleUntil = r.PlayVersion, r.LobbyID, r.IdleUntil
	v.Members = r.profiles(r.Seats)
	v.Waiting = r.profiles(r.Queue)
	v.SettleAfterHand, v.Leaving = r.SettleAfterHand, r.Leaving
	v.Hand = r.handView(me)
	if me < 0 {
		v.Viewer = &m.BattleSeat
		if r.Poll != nil && slices.Contains(r.Poll.Invited, id) {
			v.Rematch = r.Poll
		}
		return v
	}
	v.Rematch = r.Poll
	if _, err := r.chatSeat(actor); err == nil {
		v.ChatEnabled, v.VoiceEpoch = true, r.Epoch
	}
	if me == 0 {
		v.Invite, v.WatchCount, v.Scheduled = r.Invite, len(r.Watchers), r.Scheduled
		for _, p := range r.People {
			if p.Removed {
				v.RemovedMembers = append(v.RemovedMembers, BattleRemoval{BattleSeat: p.BattleSeat, Allowed: p.Allowed})
			}
		}
		slices.SortFunc(v.RemovedMembers, func(a, b BattleRemoval) int { return a.ID - b.ID })
	}
	return v
}

func holdemPageSize(n int) (int, error) {
	if n == 0 {
		return 10, nil
	}
	if n < 0 || n > 50 {
		return 0, ErrInvalidInput
	}
	return n, nil
}

func (s *Service) myHoldemRooms(ctx context.Context, actor string, c HoldemCommand) (HoldemView, error) {
	now := s.now().UnixMilli()
	v := HoldemView{Me: -1, Now: now}
	n, err := holdemPageSize(c.Limit)
	if err != nil || c.Cursor < 0 {
		return v, ErrInvalidInput
	}
	rows, err := s.store.db.QueryContext(ctx, `SELECT ref.room_id, json_extract(CAST(r.state AS TEXT),'$.Title'), CASE WHEN ref.finalized_at IS NULL THEN 'active' ELSE r.phase END,
		COALESCE(ref.settlement_id,''), ref.member_id, ref.hand_count, ref.total_net, ref.updated_at
		FROM holdem_result_refs ref JOIN holdem_rooms r ON r.room_id=ref.room_id
		WHERE ref.actor=? AND r.expires_at>?
		AND NOT EXISTS(SELECT 1 FROM holdem_integrity_holds x WHERE x.room_id=r.room_id)
		ORDER BY ref.updated_at DESC,ref.room_id LIMIT ? OFFSET ?`, actor, now, n+1, c.Cursor)
	if err != nil {
		return v, err
	}
	defer rows.Close()
	for rows.Next() {
		if len(v.Rooms) == n {
			v.More = true
			break
		}
		var summary HoldemSummary
		if err = rows.Scan(&summary.RoomID, &summary.Title, &summary.Phase, &summary.SettlementID, &summary.MemberID, &summary.Count, &summary.TotalNet, &summary.UpdatedAt); err != nil {
			return v, err
		}
		v.Rooms = append(v.Rooms, summary)
	}
	return v, rows.Err()
}

// Access to a completed hand requires its own frozen participation record,
// even for a host or someone who has since rejoined the same table.
func (r *holdemRoom) history(ctx context.Context, tx *sql.Tx, actor string, c HoldemCommand, now int64) (HoldemView, error) {
	id := r.id(actor)
	v := HoldemView{RoomID: r.ID, Title: r.Title, Phase: r.Phase, Limit: r.Limit, Rules: r.Rules, Now: now, MemberID: id, Me: -1}
	if id == 0 {
		return HoldemView{}, ErrForbidden
	}
	inSeat := slices.Contains(r.Seats, id) && !r.Match.exited(id)
	if (!inSeat || r.Final != nil) && r.People[id].Count == 0 {
		return HoldemView{}, ErrForbidden
	}
	if !inSeat && r.Final == nil {
		v.Phase = "active"
	}
	if c.Action == "statement" {
		if !inSeat && r.Final == nil {
			return HoldemView{}, ErrForbidden
		}
		if r.Match != nil && r.Final != nil {
			// Departed players can only reopen their frozen exit standings.
			v = r.view(actor, now)
			v.Statement = v.Final
			return v, nil
		}
		v.Statement = r.Final
		if v.Statement == nil {
			v.Statement = r.statement(false)
		}
		v.Final, v.Completed = r.Final, r.Completed
		return v, nil
	}
	n, err := holdemPageSize(c.Limit)
	if err != nil || c.BeforeHandNo < 0 {
		return v, ErrInvalidInput
	}
	target := 0
	if c.Action == "detail" {
		if c.HandNo < 1 {
			return v, ErrInvalidInput
		}
		target = c.HandNo
	}
	rows, err := tx.QueryContext(ctx, `SELECT h.result FROM holdem_hand_members m JOIN holdem_hands h
		ON h.room_id=m.room_id AND h.hand_no=m.hand_no
		WHERE m.room_id=? AND m.member_id=? AND (?=0 OR m.hand_no<?) AND (?=0 OR m.hand_no=?)
		ORDER BY m.hand_no DESC LIMIT ?`, r.ID, id, c.BeforeHandNo, c.BeforeHandNo, target, target, n+1)
	if err != nil {
		return v, err
	}
	defer rows.Close()
	for rows.Next() {
		if len(v.Records) == n {
			v.More = true
			break
		}
		var raw []byte
		if err = rows.Scan(&raw); err != nil {
			return v, err
		}
		var h HoldemHand
		if err = json.Unmarshal(raw, &h); err != nil {
			return v, err
		}
		if target != 0 {
			v.Detail = &h
			break
		}
		h.Events = nil
		v.Records = append(v.Records, h)
	}
	if err = rows.Err(); err != nil {
		return v, err
	}
	if target != 0 && v.Detail == nil {
		return HoldemView{}, ErrRoundNotFound
	}
	return v, nil
}
