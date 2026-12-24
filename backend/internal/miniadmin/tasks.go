package miniadmin

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"time"

	"my-first-expo-app/backend/internal/pointtasks"
)

// The claim IS the credit. Daily slots 1 and 2 are shared across the three
// choices. Weekly slots use Monday as their period, even for a Sunday claim.
const taskSchema = pointtasks.Schema + claimSchema
const claimSchema = `
CREATE TABLE IF NOT EXISTS mini_task_claims (
 id INTEGER PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 period TEXT NOT NULL, task TEXT NOT NULL, slot INTEGER NOT NULL, amount INTEGER NOT NULL,
 created INTEGER NOT NULL, after_point_id INTEGER NOT NULL, after_topup_id INTEGER NOT NULL,
 after_guide INTEGER NOT NULL CHECK (after_guide IN (0,1)),
 UNIQUE(user_id,period,task), UNIQUE(user_id,period,slot),
 CHECK ((slot IN (1,2) AND task IN ('first','three','variety') AND amount IN (10,20))
     OR (slot=3 AND task='week3' AND amount IN (20,40))
     OR (slot=4 AND task='week5' AND amount IN (20,40)))
);`

var (
	ErrInvalidTask = errors.New("请选择有效的积分任务")
	ErrStaleTask   = errors.New("任务已刷新，请查看最新进度")
	ErrTaskLocked  = errors.New("任务未完成或已达到领取上限")
)

type PointsTask struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	Reward    int    `json:"reward"`
	Current   int    `json:"current"`
	Target    int    `json:"target"`
	Weekly    bool   `json:"weekly"`
	Claimed   bool   `json:"claimed"`
	Claimable bool   `json:"claimable"`
	slot      int
}

const (
	dailyTaskReward  = 20
	weeklyTaskReward = 40
	dailyTaskLimit   = 2 * dailyTaskReward
	weekTaskLimit    = 7*dailyTaskLimit + 2*weeklyTaskReward
)

var taskList = []PointsTask{
	{ID: "first", Title: "首局热身", Reward: dailyTaskReward, Target: 1},
	{ID: "three", Title: "畅玩三局", Reward: dailyTaskReward, Target: 3},
	{ID: "variety", Title: "换个玩法", Reward: dailyTaskReward, Target: 2},
	{ID: "week3", Title: "对战满 3 天", Reward: weeklyTaskReward, Target: 3, Weekly: true, slot: 3},
	{ID: "week5", Title: "对战满 5 天", Reward: weeklyTaskReward, Target: 5, Weekly: true, slot: 4},
}

func taskLabel(id string) string {
	for _, task := range taskList {
		if task.ID == id {
			if task.Weekly {
				return "每周挑战 · " + task.Title
			}
			return "每日任务 · " + task.Title
		}
	}
	return ""
}

type TaskProgress struct {
	ResetIn      int64        `json:"resetIn"`
	Day          string       `json:"day"`
	Week         string       `json:"week"`
	Games        []string     `json:"games"`
	Days         int          `json:"days"`
	DailySlots   int          `json:"dailySlots"`
	DailyClaimed int          `json:"dailyClaimed"`
	WeekClaimed  int          `json:"weekClaimed"`
	DailyLimit   int          `json:"dailyLimit"`
	WeekLimit    int          `json:"weekLimit"`
	Items        []PointsTask `json:"items"`
	Batch        []string     `json:"batch"`
	Pending      int          `json:"pending"`
}

func taskProgress(ctx context.Context, tx *sql.Tx, uid string, now time.Time) (TaskProgress, error) {
	day := pointtasks.Midnight(now)
	sinceMonday := (int(day.Weekday()) + 6) % 7
	week := day.AddDate(0, 0, -sinceMonday)
	p := TaskProgress{
		Day: day.Format(time.DateOnly), Week: week.Format(time.DateOnly),
		ResetIn: day.AddDate(0, 0, 1).Unix() - now.Unix(),
		Games:   []string{}, Batch: []string{}, Items: slices.Clone(taskList),
		DailyLimit: dailyTaskLimit, WeekLimit: weekTaskLimit,
	}
	rows, err := tx.QueryContext(ctx, `SELECT game,finished_at FROM mini_task_matches
		WHERE user_id=? AND finished_at BETWEEN ? AND ? ORDER BY finished_at`, uid, week.UnixMilli(), now.UnixMilli())
	if err != nil {
		return p, err
	}
	defer rows.Close()
	days := map[time.Weekday]bool{}
	rounds := 0
	for rows.Next() {
		var game string
		var at int64
		if err = rows.Scan(&game, &at); err != nil {
			return p, err
		}
		days[time.UnixMilli(at).In(beijing).Weekday()] = true
		if at >= day.UnixMilli() {
			rounds++
			if !slices.Contains(p.Games, game) {
				p.Games = append(p.Games, game)
			}
		}
	}
	if err = rows.Err(); err != nil {
		return p, err
	}
	p.Days = len(days)
	claims, err := tx.QueryContext(ctx, `SELECT task,period,slot,amount FROM mini_task_claims WHERE user_id=? AND period BETWEEN ? AND ?`, uid, p.Week, p.Day)
	if err != nil {
		return p, err
	}
	defer claims.Close()
	claimed := map[string]bool{}
	for claims.Next() {
		var id, period string
		var slot, amount int
		if err = claims.Scan(&id, &period, &slot, &amount); err != nil {
			return p, err
		}
		p.WeekClaimed += amount
		if slot <= 2 {
			if period != p.Day {
				continue
			}
			p.DailySlots++
			p.DailyClaimed += amount
		}
		claimed[id] = true
	}
	if err = claims.Err(); err != nil {
		return p, err
	}
	// A claim made before the reward change still uses one of today's two slots.
	remaining := (2 - p.DailySlots) * dailyTaskReward
	for i := range p.Items {
		t := &p.Items[i]
		switch {
		case t.Weekly:
			t.Current = p.Days
		case t.ID == "variety":
			t.Current = min(len(p.Games), t.Target)
		default:
			t.Current = min(rounds, t.Target)
		}
		t.Claimed = claimed[t.ID]
		t.Claimable = !t.Claimed && t.Current >= t.Target && (t.Weekly || p.DailySlots < 2)
		if !t.Claimable {
			continue
		}
		if !t.Weekly {
			if remaining < t.Reward {
				continue
			}
			remaining -= t.Reward
		}
		p.Batch = append(p.Batch, t.ID)
		p.Pending += t.Reward
	}
	return p, nil
}

// Bind a batch to the exact day and task IDs displayed to the player. A
// replay cannot spend a new day's slots or claim subsequently unlocked tasks.
func (s *Store) ClaimTasks(ctx context.Context, uid, day string, ids []string, now time.Time) (int, error) {
	if len(ids) < 1 || len(ids) > 4 || day == "" {
		return 0, ErrInvalidTask
	}
	if day != now.In(beijing).Format(time.DateOnly) {
		return 0, ErrStaleTask
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	// Reserve SQLite's writer before reading progress, including across processes.
	if _, err = tx.ExecContext(ctx, "UPDATE mini_task_claims SET slot=slot WHERE 0"); err != nil {
		return 0, err
	}
	p, err := taskProgress(ctx, tx, uid, now)
	if err != nil {
		return 0, err
	}
	gain := 0
	for i, id := range ids {
		j := slices.IndexFunc(p.Items, func(t PointsTask) bool { return t.ID == id })
		if j < 0 || slices.Contains(ids[:i], id) {
			return 0, ErrInvalidTask
		}
		t := p.Items[j]
		if t.Claimed {
			continue
		}
		if !t.Claimable {
			return 0, ErrTaskLocked
		}
		slot, period := t.slot, p.Week
		if !t.Weekly {
			if p.DailySlots >= 2 {
				return 0, ErrTaskLocked
			}
			p.DailySlots++
			slot, period = p.DailySlots, p.Day
			p.DailyClaimed += t.Reward
		}
		_, err = tx.ExecContext(ctx, `INSERT INTO mini_task_claims
			(user_id,period,task,slot,amount,created,after_point_id,after_topup_id,after_guide)
			SELECT ?,?,?,?,?,?,COALESCE((SELECT MAX(id) FROM mini_points WHERE user_id=?),0),
				COALESCE((SELECT MAX(id) FROM mini_points_topups WHERE user_id=?),0),
				EXISTS(SELECT 1 FROM mini_add_guide WHERE user_id=?)`, uid, period, id, slot, t.Reward, now.Unix(), uid, uid, uid)
		if err != nil {
			return 0, err
		}
		gain += t.Reward
	}
	if err = tx.Commit(); err != nil {
		return 0, err
	}
	return gain, nil
}
