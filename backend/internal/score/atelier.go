package score

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"strconv"
	"strings"

	"my-first-expo-app/backend/internal/atelier"
)

// AtelierTable reads only a seated account's live room or final statement,
// under the same SQLite transaction as its charge. Codes can be recycled;
// ChatID is minted once, even when the roster or the lobby version changes.
func AtelierTable(ctx context.Context, tx *sql.Tx, uid, code string, now int64) (atelier.Table, error) {
	var out atelier.Table
	if !battleCode.MatchString(code) || uid == "" {
		return out, atelier.ErrInvalid
	}
	var raw []byte
	err := tx.QueryRowContext(ctx, `SELECT state FROM battle_rooms WHERE code=? AND expires_at>?
 AND (idle_until_ms IS NULL OR idle_until_ms>?)`, code, now, now).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return out, atelier.ErrForbidden
	}
	if err != nil {
		return out, err
	}
	// Repeated gift polling should not deserialize private cards or historic plays.
	var r struct {
		Code, ChatID                       string
		Actors                             []string
		Members                            []BattleSeat
		Joker, Rules, Sangong, Hand, Match *struct{}
		Records                            []struct{}
		Closed                             bool
		Final                              *BattleStatement
	}
	if err = json.Unmarshal(raw, &r); err != nil {
		return out, err
	}
	i := slices.Index(r.Actors, "u:"+uid)
	if i < 0 || r.Code != code || r.ChatID == "" || r.Joker != nil || r.Rules != nil || r.Sangong != nil || len(r.Actors) != len(r.Members) || (r.Closed && r.Final == nil) {
		return out, atelier.ErrForbidden
	}
	out.Key = r.ChatID
	out.Self = strconv.Itoa(r.Members[i].ID)
	out.Started = r.Hand != nil || len(r.Records) > 0
	out.Locked = r.Match != nil && r.Final == nil
	out.Users = map[string]string{}
	for j, actor := range r.Actors {
		if user, ok := strings.CutPrefix(actor, "u:"); ok && user != "" {
			out.Users[strconv.Itoa(r.Members[j].ID)] = user
		}
	}
	if r.Final != nil {
		out.Final = true
		for _, row := range r.Final.Rows {
			if row.ID == r.Members[i].ID && row.Count > 0 {
				out.Participated = true
				break
			}
		}
	}
	return out, nil
}
