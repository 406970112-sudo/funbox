package miniadmin

import (
	"context"
	"database/sql"
)

type featureVersionKey struct{}

// WithFeatureVersion selects entry policies only. It never grants permissions
// or changes the active account, wallet, or other business data.
func WithFeatureVersion(ctx context.Context, version string) context.Context {
	return context.WithValue(ctx, featureVersionKey{}, version == "trial")
}

// FeatureVersion keeps development, older clients and unknown versions on the
// same settings and revision history as release.
func FeatureVersion(ctx context.Context) string {
	if trial, _ := ctx.Value(featureVersionKey{}).(bool); trial {
		return "trial"
	}
	return "release"
}

const versionColumn = `version TEXT NOT NULL DEFAULT 'release' CHECK(version IN ('release','trial'))`

// Each new composite key replaces an unscoped primary key. The version column
// marks a completed copy even when one environment has no saved overrides.
// Pending reward credentials belong to their issuing version. Settled credits,
// daily caps and invitee attribution stay account-wide.
func migrateFeatureVersions(db *sql.DB) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, spec := range []struct{ table, definition, columns, seed string }{
		{"mini_feature_settings", `
			feature_id TEXT NOT NULL, settings TEXT NOT NULL, revision INTEGER NOT NULL,
			PRIMARY KEY(version,feature_id)`, "feature_id,settings,revision",
			`INSERT INTO mini_feature_settings(version,feature_id,settings,revision)
			 SELECT 'trial',feature_id,settings,revision FROM mini_feature_settings_old;`},
		{"mini_home_layout_changes", `
			revision INTEGER NOT NULL, cards TEXT NOT NULL, operator_id TEXT NOT NULL, created_at INTEGER NOT NULL,
			PRIMARY KEY(version,revision)`, "revision,cards,operator_id,created_at",
			`INSERT INTO mini_home_layout_changes(version,revision,cards,operator_id,created_at)
			 SELECT 'trial',revision,cards,operator_id,created_at FROM mini_home_layout_changes_old ORDER BY revision DESC LIMIT 1;`},
		{"mini_ad_tickets", `
			user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, session_key BLOB NOT NULL,
			ticket TEXT NOT NULL UNIQUE, revision INTEGER NOT NULL, started_ms INTEGER NOT NULL,
			PRIMARY KEY(user_id,session_key,version)`, "user_id,session_key,ticket,revision,started_ms", ""},
		{"mini_add_guide_pending", `
			user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, session_key BLOB NOT NULL,
			PRIMARY KEY(user_id,session_key,version)`, "user_id,session_key", ""},
		{"mini_share_codes", `
			user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
			code TEXT NOT NULL UNIQUE, PRIMARY KEY(user_id,version)`, "user_id,code", ""},
	} {
		// Only fixed schema identifiers from the definitions above are used here.
		table := spec.table
		create := "CREATE TABLE IF NOT EXISTS " + table + " (" + versionColumn + "," + spec.definition + ");"
		if _, err := tx.Exec(create); err != nil {
			return err
		}
		var migrated bool
		if err := tx.QueryRow("SELECT EXISTS(SELECT 1 FROM pragma_table_info(?) WHERE name='version')", table).Scan(&migrated); err != nil {
			return err
		}
		if migrated {
			continue
		}
		if _, err := tx.Exec("ALTER TABLE " + table + " RENAME TO " + table + "_old;" + create +
			"INSERT INTO " + table + "(" + spec.columns + ") SELECT " + spec.columns + " FROM " + table + "_old;" +
			spec.seed + "DROP TABLE " + table + "_old;"); err != nil {
			return err
		}
	}
	// Keep historical audit IDs in release so trial undo checks only see
	// changes actually published to trial.
	var migrated bool
	if err := tx.QueryRow("SELECT EXISTS(SELECT 1 FROM pragma_table_info('mini_feature_changes') WHERE name='version')").Scan(&migrated); err != nil {
		return err
	}
	if !migrated {
		if _, err := tx.Exec("ALTER TABLE mini_feature_changes ADD COLUMN " + versionColumn); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(`DROP INDEX IF EXISTS mini_feature_changes_by_feature;
		CREATE INDEX IF NOT EXISTS mini_feature_changes_by_version ON mini_feature_changes(version,feature_id,id);
		CREATE INDEX IF NOT EXISTS mini_ad_expiry ON mini_ad_tickets(started_ms);`); err != nil {
		return err
	}
	return tx.Commit()
}
