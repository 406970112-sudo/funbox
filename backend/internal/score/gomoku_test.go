package score

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"
)

func TestGomokuLine(t *testing.T) {
	for _, tc := range []struct {
		line []int
		win  bool
	}{
		{[]int{0, 1, 2, 3, 4}, true}, {[]int{3, 18, 33, 48, 63}, true}, {[]int{0, 16, 32, 48, 64}, true},
		{[]int{14, 28, 42, 56, 70}, true}, {[]int{0, 1, 3, 4, 5, 2}, true}, {[]int{13, 14, 15, 16, 17}, false}, {[]int{1, 2, 3, 4}, false},
	} {
		moves := []int{}
		for i, p := range tc.line {
			if i > 0 {
				moves = append(moves, 140+i)
			}
			moves = append(moves, p)
		}
		if gomokuWin(moves) != tc.win {
			t.Fatal(tc.line)
		}
	}
}

func TestGomokuRoom(t *testing.T) {
	s := newTestService(t)
	now := time.Now()
	s.now = func() time.Time { return now }
	ctx := context.Background()
	var v GomokuView
	send := func(actor string, c GomokuCommand, want error) {
		t.Helper()
		if c.Action != "create" && c.Code == "" {
			c.Code = v.Code
		}
		if c.Version == 0 {
			c.Version = v.Version
		}
		next, _, err := s.Gomoku(ctx, "u:"+actor, c)
		if !errors.Is(err, want) {
			t.Fatalf("%s %s: %v want %v", actor, c.Action, err, want)
		}
		if err == nil {
			v = next
		}
	}
	create := GomokuCommand{Action: "create", First: "host", Seconds: 30, Title: "棋局", Name: "北", RequestID: "a", Password: "123456"}
	send("a", create, nil)
	code, invite := v.Code, v.Invite
	send("a", create, nil)
	if code != v.Code || len(invite) != 22 || v.Me != 0 {
		t.Fatal(v)
	}
	send("b", GomokuCommand{Action: "sync"}, ErrForbidden)
	send("b", GomokuCommand{Action: "join", Name: "南", Password: "1234"}, ErrPasswordInvalid)
	send("b", GomokuCommand{Action: "join", Name: "南", Password: "123456"}, nil)
	if v.Me != 1 || v.Invite != "" {
		t.Fatal(v)
	}
	send("c", GomokuCommand{Action: "join", Invite: invite, Name: "西"}, ErrRoomFull)
	send("b", GomokuCommand{Action: "start"}, ErrForbidden)
	send("a", GomokuCommand{Action: "start"}, nil)
	send("a", GomokuCommand{Action: "move"}, ErrInvalidInput)
	move := func(actor string, p int, err error) {
		t.Helper()
		send(actor, GomokuCommand{Action: "move", Point: &p}, err)
	}
	move("b", 1, ErrNotYourTurn)
	move("a", -1, ErrInvalidInput)
	move("a", 225, ErrInvalidInput)
	now = now.Add(3 * time.Second)
	move("a", 0, nil)
	move("b", 0, ErrInvalidInput)
	send("a", GomokuCommand{Action: "move", Version: v.Version - 1}, ErrVersionConflict)
	move("b", 2, nil)
	send("a", GomokuCommand{Action: "undo"}, nil)
	yes := GomokuCommand{Action: "respond", Yes: true}
	send("a", yes, ErrInvalidState)
	send("b", yes, nil)
	if len(v.Moves) != 0 || v.Elapsed[0] != 3000 {
		t.Fatal(v)
	}
	for _, p := range []int{0, 15, 1, 16, 2, 17, 3, 18, 4} {
		actor := "a"
		if p >= 15 {
			actor = "b"
		}
		move(actor, p, nil)
	}
	if v.Phase != "result" || v.Reason != "五连" || v.Score != [2]int{1, 0} {
		t.Fatal(v)
	}
	move("b", 19, ErrInvalidState)
	again := func() { send("a", GomokuCommand{Action: "rematch"}, nil); send("b", yes, nil) }
	again()
	if v.Round != 2 || len(v.Moves) != 0 || v.Score[0] != 1 {
		t.Fatal(v)
	}
	send("a", GomokuCommand{Action: "draw"}, nil)
	send("b", GomokuCommand{Action: "respond"}, nil)
	if v.Offer != nil || v.Phase != "playing" {
		t.Fatal(v)
	}
	send("b", GomokuCommand{Action: "draw"}, nil)
	send("a", yes, nil)
	if v.Winner != -1 || v.Phase != "result" {
		t.Fatal(v)
	}
	again()
	now = now.Add(31 * time.Second)
	move("a", 6, ErrVersionConflict)
	send("b", GomokuCommand{Action: "sync"}, nil)
	send("a", GomokuCommand{Action: "sync"}, nil)
	if v.Winner != 1 || v.Score != [2]int{1, 1} || v.Elapsed[0] != 30000 || v.Reason != "超时" {
		t.Fatal(v)
	}
	again()
	send("b", GomokuCommand{Action: "resign"}, nil)
	if v.Score != [2]int{2, 1} {
		t.Fatal(v)
	}
	send("b", GomokuCommand{Action: "leave"}, nil)
	send("a", GomokuCommand{Action: "sync"}, nil)
	if !v.Left {
		t.Fatal(v)
	}
	create.RequestID = "wait"
	send("a", create, nil)
	from := now.Add(-time.Second)
	now = now.Add(roomIdleTimeout)
	send("a", GomokuCommand{Action: "sync"}, ErrRoomNotFound)
	if err := s.CloseIdleRooms(ctx); err != nil {
		t.Fatal(err)
	}
	history := func(id string, opts HistoryOptions) GameHistory {
		t.Helper()
		h, err := s.ListGameHistory(ctx, id, opts)
		if err != nil {
			t.Fatal(err)
		}
		return h
	}
	a := history("a", HistoryOptions{Limit: 2})
	if a.Total != 4 || a.Wins != 2 || a.Losses != 1 || a.Draws != 1 || len(a.Matches) != 2 ||
		a.Matches[0].Reason != "认输" || a.Matches[1].Reason != "超时" || a.Matches[1].DurationMS != 30000 {
		t.Fatal(a)
	}
	b := history("b", HistoryOptions{Limit: 2, Offset: 2})
	if b.Total != 4 || b.Wins != 1 || b.Losses != 2 || b.Draws != 1 || len(b.Matches) != 2 ||
		b.Matches[0].Outcome != "draw" || b.Matches[1].Outcome != "loss" || b.Matches[1].Opponent != "北" ||
		b.Matches[1].GameType != "gomoku" || string(b.Matches[1].Details) != `{"black":false,"moves":[0,15,1,16,2,17,3,18,4]}` {
		t.Fatal(b)
	}
	if h := history("a", HistoryOptions{From: &from}); h.Total != 2 || h.Matches[1].FinishedAt != from.UnixMilli() {
		t.Fatal(h)
	}
	if h := history("c", HistoryOptions{}); h.Total != 0 || len(h.Matches) != 0 {
		t.Fatal(h)
	}
}

func TestGomokuOfflineTimeoutRecordedOnceBeforeCleanup(t *testing.T) {
	s := newTestService(t)
	now := time.Now()
	s.now = func() time.Time { return now }
	ctx := context.Background()
	var v GomokuView
	send := func(actor string, c GomokuCommand) {
		t.Helper()
		c.Code, c.Version = v.Code, v.Version
		var err error
		v, _, err = s.Gomoku(ctx, actor, c)
		if err != nil {
			t.Fatal(err)
		}
	}
	send("u:host", GomokuCommand{Action: "create", First: "guest", Seconds: 30, Title: "棋局", Name: "北", RequestID: "a", Password: "123456"})
	send("g:guest", GomokuCommand{Action: "join", Invite: v.Invite, Name: "南"})
	send("u:host", GomokuCommand{Action: "start"})
	deadline := now.Add(30 * time.Second)
	now = now.Add(48 * time.Hour)
	if err := s.CloseIdleRooms(ctx); err != nil {
		t.Fatal(err)
	}
	h, err := s.ListGameHistory(ctx, "host", HistoryOptions{})
	if err != nil || h.Total != 1 || h.Wins != 1 || len(h.Matches) != 1 || h.Matches[0].FinishedAt != deadline.UnixMilli() ||
		string(h.Matches[0].Details) != `{"black":false,"moves":[]}` {
		t.Fatal(h, err)
	}
	var count int
	if err := s.store.db.QueryRow("SELECT COUNT(*) FROM mini_game_results").Scan(&count); err != nil || count != 1 {
		t.Fatal(count, err)
	}
}

func TestBoardRematchAlternatesActualFirstSeat(t *testing.T) {
	for _, game := range []string{"gomoku", "xiangqi"} {
		for seat, first := range []string{"host", "guest"} {
			r := gomokuRoom{GomokuState: GomokuState{GameType: game, First: first}}
			for round := 0; round < 3; round++ {
				if err := r.start(100); err != nil || r.turn() != (seat+round)%2 {
					t.Fatalf("%s %s round %d: turn=%d err=%v", game, first, round+1, r.turn(), err)
				}
			}
		}
	}
}

func TestBoardGuestLoginKeepsSeatAndTurn(t *testing.T) {
	for _, game := range []string{"gomoku", "xiangqi"} {
		t.Run(game, func(t *testing.T) {
			s := newTestService(t)
			now := time.Now()
			s.now = func() time.Time { return now }
			ctx := context.Background()
			var room GomokuView
			play := func(actor string, c GomokuCommand, want error) {
				t.Helper()
				c.Code, c.Version = room.Code, room.Version
				next, _, err := s.boardGame(ctx, game, actor, c)
				if !errors.Is(err, want) {
					t.Fatalf("%s %s: %v, want %v", actor, c.Action, err, want)
				}
				if err == nil {
					room = next
				}
			}
			play("u:host", GomokuCommand{Action: "create", Title: "棋局", First: "host", Seconds: 30, Password: "1234", Name: "北", RequestID: "board"}, nil)
			invite := room.Invite
			play("g:guest", GomokuCommand{Action: "join", Invite: invite, Name: "A"}, nil)
			play("u:host", GomokuCommand{Action: "start"}, nil)
			play("u:host", GomokuCommand{Action: "resign"}, nil)
			play("g:guest", GomokuCommand{Action: "rematch"}, nil)
			play("u:host", GomokuCommand{Action: "respond", Yes: true}, nil)
			before := room
			now = now.Add(10 * time.Second)
			play("u:host", GomokuCommand{Action: "sync", GuestActor: "g:guest"}, nil)
			if room.Me != 0 {
				t.Fatal("existing account seat changed")
			}
			play("u:player", GomokuCommand{Action: "join", Password: "4321", GuestActor: "g:guest"}, ErrPasswordInvalid)
			play("u:player", GomokuCommand{Action: "sync", GuestActor: "g:other"}, ErrForbidden)
			play("u:player", GomokuCommand{Action: "resign", GuestActor: "g:guest"}, ErrForbidden)
			play("u:player", GomokuCommand{Action: "join", Invite: invite, Name: "B", GuestActor: "g:guest"}, nil)
			if room.Me != 1 || room.Members[1].Name != "A" || room.Score != [2]int{0, 1} ||
				room.IdleUntil != before.IdleUntil || room.StartedAt != before.StartedAt || room.Version != before.Version {
				t.Fatalf("lost guest position: %+v", room)
			}
			play("g:guest", GomokuCommand{Action: "sync"}, ErrForbidden)
			play("u:other", GomokuCommand{Action: "sync", GuestActor: "g:guest"}, ErrForbidden)
			point := 112
			if game == "xiangqi" {
				point = 8263
			}
			play("u:player", GomokuCommand{Action: "move", Point: &point}, nil)
			if len(room.Moves) != 1 || room.Elapsed[1] != 10000 {
				t.Fatalf("turn restarted: %+v", room)
			}
			play("u:host", GomokuCommand{Action: "resign"}, nil)
			h, err := s.ListGameHistory(ctx, "player", HistoryOptions{})
			if err != nil || h.Wins != 1 || room.Score != [2]int{0, 2} {
				t.Fatal(room.Score, h, err)
			}
		})
	}
}

func TestBoardGuestHostLoginKeepsCreateReceipt(t *testing.T) {
	s := newTestService(t)
	ctx := context.Background()
	for _, game := range []string{"gomoku", "xiangqi"} {
		create := GomokuCommand{Action: "create", RequestID: "same", Title: "棋局", First: "host", Password: "1234", Name: "A"}
		host, _, err := s.boardGame(ctx, game, "g:original", create)
		if err != nil {
			t.Fatal(err)
		}
		v, _, err := s.boardGame(ctx, game, "u:owner", GomokuCommand{Action: "sync", Code: host.Code, GuestActor: "g:original"})
		if err != nil || v.Me != 0 || v.Invite != host.Invite {
			t.Fatal(game, v, err)
		}
		old, _, err := s.boardGame(ctx, game, "g:original", create)
		if err != nil || !old.Left || old.Code != host.Code {
			t.Fatal("old guest replay", game, old, err)
		}
		retry, _, err := s.boardGame(ctx, game, "u:owner", create)
		if err != nil || retry.Left || retry.Code != host.Code || retry.Invite != host.Invite {
			t.Fatal("signed replay", game, retry, err)
		}
	}
}

func TestBoardGuestHostLoginRejectsAmbiguousCreateReplay(t *testing.T) {
	s := newTestService(t)
	ctx := context.Background()
	create := GomokuCommand{Action: "create", RequestID: "same", Title: "棋局", First: "host", Password: "1234", Name: "A"}
	guest, _, err := s.Gomoku(ctx, "g:original", create)
	if err != nil {
		t.Fatal(err)
	}
	other, _, err := s.Gomoku(ctx, "u:owner", create)
	if err != nil || guest.Code == other.Code {
		t.Fatal(other, err)
	}
	v, _, err := s.Gomoku(ctx, "u:owner", GomokuCommand{Action: "sync", Code: guest.Code, GuestActor: "g:original"})
	if err != nil || v.Code != guest.Code {
		t.Fatal(v, err)
	}
	if _, _, err := s.Gomoku(ctx, "u:owner", create); !errors.Is(err, ErrActionIDReused) {
		t.Fatal("ambiguous replay", err)
	}
}

func TestXiangqiThirdPositionDrawIncludesInitialAndAwardsNoPoint(t *testing.T) {
	r := gomokuRoom{GomokuState: GomokuState{GameType: "xiangqi", First: "host"}}
	if err := r.start(100); err != nil {
		t.Fatal(err)
	}
	for i, point := range []int{8263, 118, 6382, 1801, 8263, 118, 6382, 1801} {
		if err := r.apply(i%2, GomokuCommand{Action: "move", Point: &point}, 101+int64(i)); err != nil {
			t.Fatal(i, err)
		}
		if i < 7 && r.Phase != "playing" {
			t.Fatal("premature ending", i, r.Reason)
		}
	}
	if r.Phase != "result" || r.Reason != "三次重复局面" || r.Winner != -1 || r.Score != [2]int{} {
		t.Fatalf("incorrect draw %+v", r)
	}
}

func TestBoardRoomAvatars(t *testing.T) {
	for _, game := range []string{"gomoku", "xiangqi"} {
		t.Run(game, func(t *testing.T) {
			s := newTestService(t)
			var room GomokuView
			send := func(actor string, c GomokuCommand) {
				t.Helper()
				c.Code, c.Version = room.Code, room.Version
				v, _, err := s.boardGame(context.Background(), game, actor, c)
				if err != nil {
					t.Fatal(c.Action, err)
				}
				room = v
			}
			send("g:h", GomokuCommand{Action: "create", Name: "北", Title: "开局", First: "host", Password: "4321", RequestID: "create"})
			host := room.Members[0]
			join := GomokuCommand{Action: "join", Invite: room.Invite, Name: "南"}
			send("g:g", join)
			initial := slices.Clone(room.Members)
			if initial[0] != host || host.AvatarPreset == initial[1].AvatarPreset {
				t.Fatal(initial)
			}
			for _, p := range initial {
				if p.AvatarURL != "" || !slices.Contains(battleAvatarPresets, p.AvatarPreset) {
					t.Fatal(p)
				}
			}
			send("g:g", join)
			send("g:h", GomokuCommand{Action: "sync"})
			send("g:h", GomokuCommand{Action: "start"})
			send("g:g", GomokuCommand{Action: "resign"})
			send("g:g", GomokuCommand{Action: "rematch"})
			send("g:h", GomokuCommand{Action: "respond", Yes: true})
			if !slices.Equal(initial, room.Members) {
				t.Fatal("changed on restore or rematch", room.Members)
			}
		})
	}
}

func TestBoardSelectedAvatarTakesPriority(t *testing.T) {
	for _, preset := range battleAvatarPresets {
		r := gomokuRoom{}
		if err := r.seat("host", GomokuCommand{Name: "甲"}); err != nil {
			t.Fatal(err)
		}
		r.Members[0].AvatarPreset = preset
		err := r.seat("guest", GomokuCommand{Name: "乙", AvatarURL: "/avatars/upload.jpg",
			LookupAvatar: func(string) (string, string) { return preset, "photo" }})
		if err != nil {
			t.Fatal(err)
		}
		if r.Members[1].AvatarPreset != preset || r.Members[1].AvatarURL == "" ||
			r.Members[0].AvatarPreset == preset || !slices.Contains(battleAvatarPresets, r.Members[0].AvatarPreset) {
			t.Fatal(r.Members)
		}
	}
}
