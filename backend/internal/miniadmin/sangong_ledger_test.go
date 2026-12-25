package miniadmin

import (
	"database/sql"
	"strings"
	"testing"
)

func TestSangongLedgerMigration(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	prior := strings.Replace(pointsSchema, ",'sangong'", "", 1)
	_, err = db.Exec(`CREATE TABLE users(id TEXT PRIMARY KEY,display_name TEXT,role TEXT DEFAULT 'normal');
        INSERT INTO users(id) VALUES ('u');` + prior + `
        INSERT INTO mini_points(id,user_id,delta,created,match_id,game) VALUES
        (1,'u',-3,1000,'m1','sichuan'), (2,'u',1,1001,'m2','three-card'), (4,'u',2,1002,'m3','holdem');`)
	if err != nil {
		t.Fatal(err)
	}
	for pass := 0; pass < 2; pass++ {
		if _, err = Open(db); err != nil {
			t.Fatal(err)
		}
		var n int
		if err = db.QueryRow(`SELECT COUNT(*) FROM mini_points WHERE
          (id=1 AND match_id='m1' AND game='sichuan' AND delta=-3) OR
          (id=2 AND match_id='m2' AND game='three-card' AND delta=1) OR
          (id=4 AND match_id='m3' AND game='holdem' AND delta=2)`).Scan(&n); err != nil || n != 3 {
			t.Fatal("existing statement changed", err, n)
		}
		_, err = db.Exec(`INSERT INTO mini_points(user_id,delta,created,match_id,game) VALUES ('u',5,1003,'m4','sangong')`)
		if (err == nil) != (pass == 0) {
			t.Fatalf("pass %d: %v", pass, err)
		}
		if err = db.QueryRow(`SELECT COUNT(*) FROM mini_points_ledger WHERE source='match-sangong' AND delta=5`).Scan(&n); err != nil || n != 1 {
			t.Fatal(n, err)
		}
	}
}
