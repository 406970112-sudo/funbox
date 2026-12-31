package atelier

import (
	"cmp"
	"context"
	"math"
	"slices"
	"time"

	"my-first-expo-app/backend/internal/pointtasks"
)

type GameCount struct {
	GameType string `json:"gameType"`
	Matches  int    `json:"matches"`
	Wins     int    `json:"wins"`
}
type Opponent struct {
	Name    string `json:"name"`
	Matches int    `json:"matches"`
}
type YearReport struct {
	Year       int         `json:"year"`
	Meetups    int         `json:"meetups"`
	Matches    int         `json:"matches"`
	Wins       int         `json:"wins"`
	Losses     int         `json:"losses"`
	Draws      int         `json:"draws"`
	Days       int         `json:"days"`
	DurationMS int64       `json:"durationMs"`
	Games      []GameCount `json:"games"`
	Opponents  []Opponent  `json:"opponents"`
}

func (s *Store) Year(ctx context.Context, uid, id string, y int, now time.Time) (YearReport, error) {
	if y == 0 {
		y = now.In(pointtasks.Beijing).Year()
	}
	out := YearReport{Year: y, Games: []GameCount{}, Opponents: []Opponent{}}
	key, err := yearKey(y, now)
	if err != nil {
		return out, err
	}
	tx, err := s.begin(ctx, false)
	if err != nil {
		return out, err
	}
	defer tx.Rollback()
	if err = s.check(ctx, tx, uid, Extras, ""); err != nil {
		return out, err
	}
	owned, err := owns(ctx, tx, uid, key, now.UnixMilli())
	if err != nil {
		return out, err
	}
	if len(owned) == 0 {
		return out, ErrForbidden
	}
	if id != "" {
		if _, ok := owned[id]; !ok {
			return out, ErrForbidden
		}
	}
	start := time.Date(y, 1, 1, 0, 0, 0, 0, pointtasks.Beijing)
	end := start.AddDate(1, 0, 0)
	err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM meetups m JOIN meetup_members p ON m.id=p.meetup_id
 WHERE p.user_id=? AND m.status<>'cancelled' AND m.starts_at>=? AND m.starts_at<?`, uid, start.Unix(), min(now.Unix()+1, end.Unix())).Scan(&out.Meetups)
	if err != nil {
		return out, err
	}
	const where = " FROM mini_game_results WHERE user_id=? AND finished_at>=? AND finished_at<?"
	args := []any{uid, start.UnixMilli(), min(end.UnixMilli(), now.UnixMilli()+1)}
	err = tx.QueryRowContext(ctx, `SELECT COUNT(*),COUNT(*) FILTER (WHERE outcome='win'),COUNT(*) FILTER (WHERE outcome='loss'),
 COUNT(DISTINCT ((finished_at+28800000)/86400000)),COALESCE(SUM(duration_ms),0)`+where, args...).Scan(&out.Matches, &out.Wins, &out.Losses, &out.Days, &out.DurationMS)
	if err != nil {
		return out, err
	}
	out.Draws = out.Matches - out.Wins - out.Losses
	rows, err := tx.QueryContext(ctx, "SELECT game_type,COUNT(*),COUNT(*) FILTER (WHERE outcome='win')"+where+" GROUP BY game_type ORDER BY 2 DESC,1", args...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var game GameCount
		if err = rows.Scan(&game.GameType, &game.Matches, &game.Wins); err != nil {
			return out, err
		}
		out.Games = append(out.Games, game)
	}
	if err = rows.Err(); err != nil {
		return out, err
	}
	// Multi-player history stores a room title in opponent, not a person's name.
	rows, err = tx.QueryContext(ctx, "SELECT opponent,COUNT(*)"+where+` AND game_type IN ('gomoku','xiangqi','junqi') AND opponent<>''
 GROUP BY opponent ORDER BY 2 DESC,1 LIMIT 10`, args...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var rival Opponent
		if err = rows.Scan(&rival.Name, &rival.Matches); err != nil {
			return out, err
		}
		out.Opponents = append(out.Opponents, rival)
	}
	return out, rows.Err()
}

type Log struct {
	Label string `json:"label"`
	Value int    `json:"value"`
	Count int    `json:"count"`
}
type Category struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Kind  string `json:"kind"`
	Value int    `json:"value"`
	Count int    `json:"count"`
	Log   []Log  `json:"log"`
}
type Day struct {
	Date  string  `json:"date"`
	Sent  int     `json:"sent"`
	Spent int     `json:"spent"`
	Rate  float64 `json:"rate"`
}
type Band struct {
	Label string  `json:"label"`
	Min   int     `json:"min"`
	Count int     `json:"count"`
	Ratio float64 `json:"ratio"`
}
type Report struct {
	Start    string     `json:"start"`
	End      string     `json:"end"`
	Days     int        `json:"days"`
	Issued   int        `json:"issued"`
	Spent    int        `json:"spent"`
	Net      int        `json:"net"`
	Rate     float64    `json:"rate"`
	Incoming []Category `json:"incoming"`
	Outgoing []Category `json:"outgoing"`
	Sales    []Category `json:"sales"`
	Balances []Band     `json:"balances"`
	Daily    []Day      `json:"daily"`
}

func pct(n, d int) float64 {
	if d == 0 {
		return 0
	}
	return math.Round(float64(n)/float64(d)*1000) / 10
}

type groups map[string]*Category

func (g groups) add(id, name, kind, date string, value, count int) {
	item := g[id]
	if item == nil {
		item = &Category{ID: id, Name: name, Kind: kind}
		g[id] = item
	}
	item.Value += value
	item.Count += count
	if len(item.Log) == 0 || item.Log[len(item.Log)-1].Label != date {
		item.Log = append(item.Log, Log{Label: date})
	}
	row := &item.Log[len(item.Log)-1]
	row.Value += value
	row.Count += count
}
func (g groups) sorted(byCount bool) []Category {
	out := make([]Category, 0, len(g))
	for _, v := range g {
		out = append(out, *v)
	}
	slices.SortFunc(out, func(a, b Category) int {
		if byCount && a.Count != b.Count {
			return cmp.Compare(b.Count, a.Count)
		}
		if a.Value != b.Value {
			return cmp.Compare(b.Value, a.Value)
		}
		return cmp.Compare(a.ID, b.ID)
	})
	return out
}

// Aggregate one row per ledger entry. A refunded prop is neither a sale nor a
// reward. Holds never enter the ledger. Adjustments and match results affect
// wallet balances only. Source-specific columns are anchors, not foreign keys.
func (s *Store) Report(ctx context.Context, uid string, days int, names map[string]string, now time.Time) (Report, error) {
	out := Report{Days: days}
	if days != 1 && days != 7 && days != 30 {
		return out, ErrInvalid
	}
	tx, err := s.begin(ctx, false)
	if err != nil {
		return out, err
	}
	defer tx.Rollback()
	if err = s.check(ctx, tx, uid, Stats, "workbench"); err != nil {
		return out, err
	}
	today := pointtasks.Midnight(now)
	start := today.AddDate(0, 0, 1-days)
	out.Start = start.Format("01/02")
	out.End = today.Format("01/02")
	for i := 0; i < days; i++ {
		out.Daily = append(out.Daily, Day{Date: today.AddDate(0, 0, -i).Format("01/02")})
	}
	incoming, outgoing, sales := groups{}, groups{}, groups{}
	rows, err := tx.QueryContext(ctx, `SELECT (l.created-?1)/86400 AS bucket,l.source,COALESCE(l.theme,''),l.prop_id,
 COALESCE(o.kind,''),SUM(l.delta),COUNT(*)
 FROM mini_points_ledger l
 LEFT JOIN atelier_orders o ON l.source='atelier' AND o.seq=(SELECT atelier_order FROM mini_points WHERE id=l.point_id)
 WHERE l.created>=?1 AND l.created<?2 AND l.delta<>0
 AND l.source NOT IN ('admin','prop_refund') AND l.source NOT LIKE 'match-%'
 AND (l.source<>'prop_use' OR NOT EXISTS(
   SELECT 1 FROM mini_prop_transactions p JOIN mini_prop_transactions r
   ON r.user_id=p.user_id AND r.kind='refund' AND r.request_id=p.request_id WHERE p.id=l.prop_tx_id))
 GROUP BY bucket,l.source,l.theme,l.prop_id,o.kind ORDER BY bucket DESC`, start.Unix(), now.Unix()+1)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	sources := map[string]string{"": "签到", "add-guide": "添加小程序", "task": "任务", "share-new": "邀请新用户", "share-existing": "邀请老用户", "rewarded-ad": "广告奖励"}
	for rows.Next() {
		var bucket, delta, count int
		var source, themeID, id, kind string
		if err = rows.Scan(&bucket, &source, &themeID, &id, &kind, &delta, &count); err != nil {
			return out, err
		}
		day := &out.Daily[days-1-bucket]
		if delta > 0 {
			label := sources[source]
			if label == "" {
				label = "其他奖励"
			}
			incoming.add(label, label, label, day.Date, delta, count)
			out.Issued += delta
			day.Sent += delta
			continue
		}
		name := id
		var kindForSales string
		switch source {
		case "atelier":
			if p, ok := products[id]; ok {
				name = p.Name
				kindForSales = p.Kind
			}
		case "prop_unlock", "prop_use":
			kind = "互动道具"
			name = names[id]
			if name == "" {
				name = id
			}
			if source == "prop_unlock" {
				name += " · 解锁"
			}
		default:
			id = themeID
			name = themeID
			kind = "外观主题"
		}
		if kindForSales == "" {
			kindForSales = kind
		}
		sales.add(source+":"+id, name, kindForSales, day.Date, -delta, count)
		outgoing.add(kind, kind, kind, day.Date, -delta, count)
		out.Spent -= delta
		day.Spent -= delta
	}
	if err = rows.Err(); err != nil {
		return out, err
	}
	for i := range out.Daily {
		d := &out.Daily[i]
		d.Rate = pct(d.Spent, d.Sent)
	}
	out.Rate = pct(out.Spent, out.Issued)
	out.Net = out.Issued - out.Spent
	out.Incoming = incoming.sorted(false)
	out.Outgoing = outgoing.sorted(false)
	out.Sales = sales.sorted(true)
	out.Balances = []Band{{Label: "0–99 分"}, {Label: "100–499 分", Min: 100}, {Label: "500–999 分", Min: 500}, {Label: "1,000–2,999 分", Min: 1000}, {Label: "3,000 分及以上", Min: 3000}}
	// Sum the historical ledger first, then include accounts with no activity.
	rows, err = tx.QueryContext(ctx, `WITH balances AS (
  SELECT u.id,COALESCE(b.points,0)-COALESCE(h.amount,0) AS balance FROM users u LEFT JOIN
    (SELECT user_id,SUM(delta) AS points FROM mini_points_ledger GROUP BY user_id) b ON b.user_id=u.id
    LEFT JOIN mini_match_holds h ON h.user_id=u.id
 ) SELECT CASE WHEN balance<100 THEN 0 WHEN balance<500 THEN 1 WHEN balance<1000 THEN 2 WHEN balance<3000 THEN 3 ELSE 4 END,COUNT(*) FROM balances GROUP BY 1`)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	total := 0
	for rows.Next() {
		var i, n int
		if err = rows.Scan(&i, &n); err != nil {
			return out, err
		}
		out.Balances[i].Count = n
		total += n
	}
	for i := range out.Balances {
		out.Balances[i].Ratio = pct(out.Balances[i].Count, total)
	}
	return out, rows.Err()
}
