package giftledger

import (
	"context"
	"errors"
	"path/filepath"
	"reflect"
	"testing"
)

type markLedger struct {
	*Store
	t        *testing.T
	revision int64
}

func openTestLedger(t *testing.T, path string) *markLedger {
	t.Helper()
	store, err := OpenStore(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.Close() })
	return &markLedger{Store: store, t: t}
}

func (l *markLedger) snapshot() Snapshot {
	l.t.Helper()
	s, err := l.Read(context.Background(), "owner")
	if err != nil {
		l.t.Fatal(err)
	}
	return s
}

func (l *markLedger) apply(c Change, marks ...MarkUpdate) Change {
	l.t.Helper()
	c.Revision = l.revision
	out, err := l.Apply(context.Background(), "owner", c)
	if err != nil || out.Revision != l.revision+1 || !reflect.DeepEqual(out.Marks, marks) {
		l.t.Fatalf("apply %#v: got %#v (%v), expected marks %#v", c, out, err, marks)
	}
	l.revision = out.Revision
	return out
}

func (l *markLedger) add(name string) {
	l.t.Helper()
	c := l.apply(Change{Action: "contact", Contact: &Contact{Name: name, Relation: "朋友", Mark: "done", MarkSource: 12}}).Contact
	if c.Mark != "none" || c.MarkSource != 0 {
		l.t.Fatal(c)
	}
}

func TestGiftLedgerUpgradeAndReopen(t *testing.T) {
	file := filepath.Join(t.TempDir(), "ledger.db")
	original := openTestLedger(t, file)
	original.add("甲")
	original.apply(Change{Action: "record", Record: &Record{ContactID: 1, Direction: "in", Fen: 60000, Date: "2026-12-02", Reason: "婚礼"}})
	before := original.snapshot()
	// Simulate the deployed schema with data and no mark table.
	if _, err := original.db.Exec("DROP TABLE gift_marks"); err != nil {
		t.Fatal(err)
	}
	original.Close()
	upgraded := openTestLedger(t, file)
	after := upgraded.snapshot()
	if !reflect.DeepEqual(before, after) || after.Contacts[0].Mark != "none" {
		t.Fatal(after)
	}
	upgraded.revision = after.Revision
	upgraded.apply(Change{Action: "mark", ContactID: 1, Mark: "pending"}, MarkUpdate{1, "pending", 0})
	upgraded.Close()
	reopened := openTestLedger(t, file).snapshot()
	if reopened.Contacts[0].Mark != "pending" || !reflect.DeepEqual(reopened.Records, before.Records) {
		t.Fatal(reopened)
	}
}

func TestGiftLedgerLinkedMarks(t *testing.T) {
	l := openTestLedger(t, ":memory:")
	l.add("甲")
	l.add("乙")
	in := Record{ContactID: 1, Direction: "in", Fen: 60000, Date: "2026-12-02", Reason: "乔迁"}
	out := Record{ContactID: 1, Direction: "out", Fen: 30000, Date: "2026-12-05", Reason: "婚礼"}
	first := l.apply(Change{Action: "record", Record: &in, Mark: "pending"}, MarkUpdate{1, "pending", 1}).Record
	second := l.apply(Change{Action: "record", Record: &out, Mark: "done"}, MarkUpdate{1, "done", 2}).Record
	// Older clients edit notes without sending a mark.
	second.Note = "代家人转交"
	l.apply(Change{Action: "record", Record: second})
	if c := l.snapshot().Contacts[1]; c.Mark != "done" || c.MarkSource != second.ID {
		t.Fatal(c)
	}
	second.ContactID = 2
	l.apply(Change{Action: "record", Record: second, Mark: "done"}, MarkUpdate{1, "pending", 1}, MarkUpdate{2, "done", 2})
	second.Reason = "白事"
	l.apply(Change{Action: "record", Record: second}, MarkUpdate{2, "none", 0})
	first.Direction = "out"
	l.apply(Change{Action: "record", Record: first}, MarkUpdate{1, "none", 0})
	l.apply(Change{Action: "record", Record: first, Mark: "done"}, MarkUpdate{1, "done", 1})
	l.apply(Change{Action: "record", Record: first, Mark: "none"}, MarkUpdate{1, "none", 0})
	l.apply(Change{Action: "record", Record: first, Mark: "done"}, MarkUpdate{1, "done", 1})
	l.apply(Change{Action: "mark", ContactID: 1, Mark: "pending"}, MarkUpdate{1, "pending", 0})
	l.apply(Change{Action: "delete", DeleteID: first.ID})
	if c := l.snapshot().Contacts[1]; c.Mark != "pending" || c.MarkSource != 0 {
		t.Fatal(c)
	}
	l.apply(Change{Action: "mark", ContactID: 1, Mark: "none"}, MarkUpdate{1, "none", 0})
}

func TestGiftLedgerRejectMarkAtomically(t *testing.T) {
	l := openTestLedger(t, ":memory:")
	l.add("甲")
	r := Record{ContactID: 1, Direction: "in", Fen: 60000, Date: "2026-12-02", Reason: "婚礼"}
	l.apply(Change{Action: "record", Record: &r, Mark: "pending"}, MarkUpdate{1, "pending", 1})
	before := l.snapshot()
	reject := func(c Change, want error) {
		t.Helper()
		c.Revision = before.Revision
		if _, err := l.Apply(context.Background(), "owner", c); !errors.Is(err, want) {
			t.Fatalf("got %v, want %v", err, want)
		}
		if got := l.snapshot(); !reflect.DeepEqual(got, before) {
			t.Fatalf("failed action changed ledger: %#v", got)
		}
	}
	reject(Change{Action: "mark", ContactID: 1, Mark: "other"}, ErrInvalid)
	reject(Change{Action: "record", Record: &r, Mark: "pending"}, ErrDuplicateRecord)
	r.Fen++
	reject(Change{Action: "record", Record: &r, Mark: "done"}, ErrInvalid)
	for _, reason := range []string{"白事", "住院探望", "吊唁", "慰问家属"} {
		r.Reason = reason
		reject(Change{Action: "record", Record: &r, Mark: "pending"}, ErrInvalid)
	}
	l.apply(Change{Action: "record", Record: &r})
	if c := l.snapshot().Contacts[0]; c.Mark != "pending" || c.MarkSource != 1 {
		t.Fatal(c)
	}
}
