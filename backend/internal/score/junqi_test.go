package score

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"testing"
	"time"
)

func TestJunqiRoom(t *testing.T) {
	for _, variant := range []string{"dark", "open", "flip"} {
		t.Run(variant, func(t *testing.T) {
			ctx := context.Background()
			s := newTestService(t)
			now := time.Now()
			s.now = func() time.Time { return now }
			var room GomokuView
			send := func(actor string, cmd GomokuCommand, want error) {
				t.Helper()
				cmd.Code = room.Code
				if cmd.Version == 0 {
					cmd.Version = room.Version
				}
				next, _, err := s.Junqi(ctx, "u:"+actor, cmd)
				if !errors.Is(err, want) {
					t.Fatalf("step %d %s %s: %v, want %v", len(room.Moves), actor, cmd.Action, err, want)
				}
				if err == nil {
					room = next
				}
			}
			move := func(actor string, point int, want error) {
				t.Helper()
				send(actor, GomokuCommand{Action: "move", Point: &point}, want)
			}
			create := GomokuCommand{Action: "create", First: "guest", Name: "甲", Title: "排兵布阵", Password: "1234", RequestID: "same", Seconds: 30}
			send("host", create, ErrInvalidInput)
			create.Variant = variant
			send("host", create, nil)
			host := room
			send("host", create, nil)
			if host.Code != room.Code || room.Variant != variant || room.Junqi != nil {
				t.Fatal("unexpected create receipt", room)
			}
			if _, _, err := s.Xiangqi(ctx, "u:host", GomokuCommand{Action: "sync", Code: room.Code}); !errors.Is(err, ErrRoomNotFound) {
				t.Fatal("cross-game sync", err)
			}
			send("guest", GomokuCommand{Action: "join", Invite: host.Invite, Name: "乙"}, nil)
			send("host", GomokuCommand{Action: "start"}, nil)
			if room.Black != 0 || room.Junqi == nil || room.Round != 1 {
				t.Fatal("guest must play red", room)
			}
			send("outsider", GomokuCommand{Action: "sync"}, ErrForbidden)
			if variant == "flip" {
				if room.Phase != "playing" {
					t.Fatal(room.Phase)
				}
				for _, p := range room.Junqi.Start {
					if p != "" && p != "?" {
						t.Fatal("hidden token leaked", p)
					}
				}
				move("guest", 6000, nil)
				if len(room.Junqi.Reveals) != 1 || room.Junqi.Reveals[0].Defender == "" {
					t.Fatal("missing flip event", room.Junqi)
				}
				move("host", 6000, ErrInvalidInput)
				send("guest", GomokuCommand{Action: "undo"}, nil)
				send("host", GomokuCommand{Action: "respond", Yes: true}, nil)
				if len(room.Moves) != 0 || len(room.Junqi.Reveals) != 0 || room.Junqi.Start[0] != "?" {
					t.Fatal("undo did not rewind private view", room)
				}
				now = now.Add(31 * time.Second)
				send("guest", GomokuCommand{Action: "sync"}, nil)
				if room.Winner != 0 || room.Reason != "超时" || room.Elapsed[1] != 30000 {
					t.Fatal("timeout", room)
				}
				return
			}

			// The blue seat sees its own pieces even before submitting. Neither
			// player can inspect the other deployment until both have locked.
			if room.Phase != "deploy" || room.StartedAt != 0 || room.Junqi.Start[30] != "r" || len(room.Junqi.Start[0]) <= 1 {
				t.Fatal("blue deployment", room)
			}
			formation := []string{
				"司令", "军长", "师长", "师长", "旅长",
				"旅长", "", "团长", "", "团长",
				"营长", "营长", "", "连长", "连长",
				"连长", "", "排长", "", "排长",
				"炸弹", "工兵", "工兵", "工兵", "排长",
				"炸弹", "军旗", "地雷", "地雷", "地雷",
			}
			move("guest", 3025, ErrInvalidState)
			send("guest", GomokuCommand{Action: "deploy", Formation: formation[:29]}, ErrInvalidInput)
			deploy := GomokuCommand{Action: "deploy", Version: room.Version, Formation: formation}
			send("host", deploy, nil)
			send("host", deploy, ErrVersionConflict)
			send("host", GomokuCommand{Action: "deploy", Formation: formation}, ErrInvalidInput)
			now = now.Add(roomIdleTimeout + time.Minute) // deployment is already part of a live round
			send("guest", GomokuCommand{Action: "sync"}, nil)
			if room.Junqi.Ready != [2]bool{false, true} || room.Junqi.Start[29] != "b" || room.StartedAt != 0 {
				t.Fatal("premature disclosure or clock", room)
			}
			send("guest", deploy, nil) // independent formations submitted against the same revision
			if room.Phase != "playing" || room.StartedAt != now.UnixMilli() || room.Junqi.Start[30] != "r司令" ||
				(room.Junqi.Start[29] == "b司令") != (variant == "open") {
				t.Fatal("locked deployment", room)
			}
			move("host", 2923, ErrNotYourTurn)
			move("guest", 6000, ErrInvalidInput)
			move("guest", 3003, ErrInvalidInput)
			// One commander captures the flag. The other guards its camp.
			moves := []int{3025, 2923, 2520, 2329, 2015, 2923, 1510, 2329, 1005, 2923, 506, 2329, 607, 2923, 708, 2329, 803}
			for n, point := range moves {
				now = now.Add(4 * time.Second)
				move([]string{"guest", "host"}[n%2], point, nil)
			}
			if room.Winner != 1 || room.Phase != "result" || room.Reason != "夺取军旗" || room.Score != [2]int{0, 1} {
				t.Fatal("settlement", room)
			}
			for seat, actor := range []string{"host", "guest"} {
				h, err := s.ListGameHistory(ctx, actor, HistoryOptions{})
				if err != nil || h.Total != 1 || h.Wins != seat || h.Matches[0].GameType != "junqi" || h.Matches[0].DurationMS != 68000 {
					t.Fatal("history", h, err)
				}
				var d gomokuDetails
				if err = json.Unmarshal(h.Matches[0].Details, &d); err != nil || d.Black != (seat == 0) || !slices.Equal(d.Moves, moves) || d.Variant != variant || d.Junqi == nil {
					t.Fatal("history details", d, err)
				}
				if d.Junqi.Reveals[0].Attacker != "r司令" || d.Junqi.Reveals[0].Defender != "b旅长" ||
					variant == "dark" && (seat == 0 && d.Junqi.Start[30] != "r" || seat == 1 && d.Junqi.Start[29] != "b") {
					t.Fatal("history disclosure", actor, d.Junqi)
				}
			}
			var receipts int
			if err := s.store.db.QueryRow("SELECT COUNT(*) FROM mini_task_matches WHERE game='junqi'").Scan(&receipts); err != nil || receipts != 2 {
				t.Fatal("point task receipts", receipts, err)
			}
			send("host", GomokuCommand{Action: "rematch"}, nil)
			send("guest", GomokuCommand{Action: "respond", Yes: true}, nil)
			if room.Round != 2 || room.Black != 1 || room.Phase != "deploy" || len(room.Moves) != 0 || room.Junqi.Ready != [2]bool{} {
				t.Fatal("rematch", room)
			}
			send("guest", GomokuCommand{Action: "leave"}, nil)
			send("host", GomokuCommand{Action: "sync"}, nil)
			if !room.Left || room.Junqi != nil {
				t.Fatal("closed room", room)
			}
		})
	}
}
