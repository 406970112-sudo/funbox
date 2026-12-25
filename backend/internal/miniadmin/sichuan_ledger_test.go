package miniadmin

import (
	"database/sql"
	"strings"
	"testing"
)

func TestSichuanLedgerMigration(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	prior := strings.Replace(pointsSchema, ",'sichuan'", "", 1)
	_, err = db.Exec(`CREATE TABLE users(id TEXT PRIMARY KEY, display_name TEXT, role TEXT DEFAULT 'normal');
 INSERT INTO users(id) VALUES('u');` + prior + `
 INSERT INTO mini_points(id,user_id,delta,created,match_id,game) VALUES (8,'u',-3,1000,'round-1','holdem');
 INSERT INTO mini_points(id,user_id,delta,created,day) VALUES (12,'u',20,1001,'2026-01-01');`)
	if err != nil {
		t.Fatal(err)
	}
	for pass := 0; pass < 2; pass++ {
		if _, err = Open(db); err != nil {
			t.Fatal(err)
		}
		var count int
		if err = db.QueryRow(`SELECT COUNT(*) FROM mini_points WHERE
  (id=8 AND game='holdem' AND delta=-3 AND match_id='round-1') OR
  (id=12 AND day='2026-01-01' AND delta=20)`).Scan(&count); err != nil || count != 2 {
			t.Fatal(count, err)
		}
		if pass == 0 {
			if _, err = db.Exec(`INSERT INTO mini_points(user_id,delta,created,match_id,game) VALUES ('u',2,1002,'round-2','sichuan')`); err != nil {
				t.Fatal(err)
			}
		}
		if _, err = db.Exec(`INSERT INTO mini_points(user_id,delta,created,match_id,game) VALUES ('u',9,1003,'round-2','sichuan')`); err == nil {
			t.Fatal("duplicate match receipt accepted")
		}
	}
}
