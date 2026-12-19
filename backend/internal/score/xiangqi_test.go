package score

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"testing"
)

func TestXiangqiRoomAndHistory(t *testing.T) {
	s := newTestService(t)
	ctx := context.Background()
	var v GomokuView
	send := func(actor string, cmd GomokuCommand, want error) {
		t.Helper()
		cmd.Version = v.Version
		if cmd.Action != "create" && cmd.Invite == "" {
			cmd.Code = v.Code
		}
		next, _, err := s.Xiangqi(ctx, "u:"+actor, cmd)
		if !errors.Is(err, want) {
			t.Fatalf("step %d: %s %s got %v want %v", len(v.Moves), actor, cmd.Action, err, want)
		}
		if err == nil {
			v = next
		}
	}
	create := GomokuCommand{Action: "create", First: "host", Title: "象棋", Name: "甲", RequestID: "a", Password: "123456"}
	send("a", create, nil)
	invite := v.Invite
	join := GomokuCommand{Action: "join", Name: "乙", Invite: invite}
	for _, cmd := range []GomokuCommand{join, {Action: "sync", Code: v.Code}, {Action: "join", Code: v.Code, Name: "乙", Password: "123456"}} {
		if _, _, err := s.Gomoku(ctx, "u:b", cmd); !errors.Is(err, ErrRoomNotFound) {
			t.Fatalf("wrong game: %v", err)
		}
	}
	send("b", GomokuCommand{Action: "join", Name: "乙", Password: "1234"}, ErrPasswordInvalid)
	send("b", join, nil)
	send("a", GomokuCommand{Action: "start"}, nil)
	if v.Black != 1 {
		t.Fatal(v)
	}
	move := func(actor string, p int, err error) {
		t.Helper()
		send(actor, GomokuCommand{Action: "move", Point: &p}, err)
	}
	move("b", 7069, ErrNotYourTurn)
	move("a", 8171, ErrInvalidInput)
	move("a", 7069, nil)
	send("a", GomokuCommand{Action: "undo"}, nil)
	yes := GomokuCommand{Action: "respond", Yes: true}
	send("b", yes, nil)
	if len(v.Moves) != 0 {
		t.Fatal(v)
	}
	moves := []int{7069, 1982, 8182, 120, 6933, 2523, 3329, 724, 8281, 3544, 8869, 2736, 5849, 18, 6467, 222, 6253, 4453, 6051, 3645, 5445, 5362, 8962, 862, 6962, 2441, 4536, 2001, 6731, 513, 3134, 4134, 8367, 112, 2902}
	for i, p := range moves {
		move([]string{"a", "b"}[i%2], p, nil)
	}
	if v.Winner != 0 || v.Phase != "result" || v.Reason != "将死" {
		t.Fatal(v)
	}
	for i, id := range []string{"a", "b"} {
		h, err := s.ListGameHistory(ctx, id, HistoryOptions{Limit: 10})
		if err != nil || h.Total != 1 || h.Matches[0].GameType != "xiangqi" || h.Matches[0].Outcome != []string{"win", "loss"}[i] {
			t.Fatal(h, err)
		}
		var details gomokuDetails
		if err = json.Unmarshal(h.Matches[0].Details, &details); err != nil || details.Black != (i == 1) || !slices.Equal(moves, details.Moves) {
			t.Fatal(details, err)
		}
	}
	send("a", GomokuCommand{Action: "rematch"}, nil)
	send("b", yes, nil)
	if v.Round != 2 || len(v.Moves) != 0 || v.Score[0] != 1 {
		t.Fatal(v)
	}
	send("b", GomokuCommand{Action: "draw"}, nil)
	send("a", yes, nil)
	if v.Winner != -1 || v.Phase != "result" {
		t.Fatal(v)
	}
}
