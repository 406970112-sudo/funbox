package score

import (
	"errors"
	"testing"
)

func TestVoiceGuideSharedAcrossTables(t *testing.T) {
	h := newHoldemTestTable(t, 2, 4, 30)
	h.act("A", "start")
	h.join("C", "C")
	poker := h.act("A", "sync")
	g := waitTable{t: t, s: h.s}
	room := g.send("u:A", BattleCommand{Action: "create", Limit: 4, Cap: 10, Title: "好友局", Name: "A", Password: "1234"})
	g.code = room.Code
	for _, name := range []string{"B", "C"} {
		g.send("u:"+name, BattleCommand{Action: "join", Invite: room.Invite, Name: name})
		g.send("u:"+name, BattleCommand{Action: "ready", Yes: true})
	}
	cards := g.send("u:A", BattleCommand{Action: "start"})
	claim := func(actor, game string, epoch int64, wantErr error) bool {
		id := cards.Code
		if game == "holdem" {
			id = poker.RoomID
		}
		show, err := h.s.ClaimVoiceGuide(h.ctx, "u:"+actor, game, id, epoch)
		if !errors.Is(err, wantErr) {
			t.Errorf("%s %s: %v, want %v", actor, game, err, wantErr)
		}
		return show
	}
	if claim("C", "holdem", poker.VoiceEpoch, ErrForbidden) ||
		claim("C", "three-card", cards.VoiceEpoch+1, ErrForbidden) ||
		!claim("C", "three-card", cards.VoiceEpoch, nil) {
		t.Fatal("a spectator or stale seat consumed the guide")
	}
	// Race two devices on different tables, then revisit both games.
	results := make(chan bool, 2)
	go func() { results <- claim("A", "holdem", poker.VoiceEpoch, nil) }()
	go func() { results <- claim("A", "three-card", cards.VoiceEpoch, nil) }()
	if <-results == <-results || claim("A", "holdem", poker.VoiceEpoch, nil) ||
		claim("A", "three-card", cards.VoiceEpoch, nil) || !claim("B", "holdem", poker.VoiceEpoch, nil) {
		t.Fatal("expected one claim per player across both games")
	}
}
