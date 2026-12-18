package score

import (
	"context"
	"database/sql"
	"strings"
)

// A player may save their first photo or replace it while away from the table.
// Any viewer's sync must be able to refresh the room, even a guest host's.
func (r *battleRoom) refreshAvatars(ctx context.Context, tx *sql.Tx, me int, c BattleCommand) (bool, error) {
	switch c.Action {
	case "create", "join":
		if c.AvatarURL == "" {
			return false, nil
		}
		return r.setAvatar(me, c.AvatarURL, c.LookupAvatarPreset(strings.TrimPrefix(c.AvatarURL, "/avatars/"))), nil
	case "sync":
	default:
		return false, nil
	}

	// Only authenticated actors map to accounts. Never look up a nickname or
	// put the account IDs in the public snapshot.
	seats := make(map[string]int)
	var ids []any
	for i, actor := range r.Actors {
		if id, ok := strings.CutPrefix(actor, "u:"); ok {
			seats[id] = i
			ids = append(ids, id)
		}
	}
	if len(ids) == 0 {
		return false, nil
	}
	rows, err := tx.QueryContext(ctx, `SELECT id, avatar_file FROM users WHERE avatar_file != '' AND id IN (?`+strings.Repeat(",?", len(ids)-1)+`)`, ids...)
	if err != nil {
		return false, err
	}
	defer rows.Close()
	changed := false
	for rows.Next() {
		var id, file string
		if err = rows.Scan(&id, &file); err != nil {
			return false, err
		}
		i := seats[id]
		url := "/avatars/" + file
		// Filenames are immutable. Recheck legacy seats on full restore only.
		if seat := r.Members[i]; seat.AvatarURL == url && (c.Version != 0 || seat.AvatarPreset != "") {
			continue
		}
		if r.setAvatar(i, url, c.LookupAvatarPreset(file)) {
			changed = true
		}
	}
	return changed, rows.Err()
}

func (r *battleRoom) setAvatar(i int, url, preset string) bool {
	seat := &r.Members[i]
	if seat.AvatarURL == url && seat.AvatarPreset == preset {
		return false
	}
	seat.AvatarURL, seat.AvatarPreset = url, preset
	if r.Hand != nil {
		r.Hand.Players[i].AvatarURL, r.Hand.Players[i].AvatarPreset = url, preset
	}
	// Previous rounds feed the standings and settlement. Positions can be
	// reused after a player leaves, so match the stable seat ID.
	for _, hand := range r.Records {
		for j := range hand.Players {
			if p := &hand.Players[j]; p.ID == seat.ID {
				p.AvatarURL, p.AvatarPreset = url, preset
			}
		}
	}
	return true
}
