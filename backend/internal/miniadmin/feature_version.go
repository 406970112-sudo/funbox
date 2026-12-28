package miniadmin

import (
	"context"
	"database/sql"
	"slices"
)

type featureVersionKey struct{}

// FeatureVersions returns a fresh list in workbench display order.
func FeatureVersions() []string {
	return []string{"release", "trial", "develop"}
}

// WithFeatureVersion selects entry policies only. It never grants permissions
// or changes the active account, wallet, or other business data.
func WithFeatureVersion(ctx context.Context, version string) context.Context {
	if !slices.Contains(FeatureVersions(), version) {
		version = "release"
	}
	return context.WithValue(ctx, featureVersionKey{}, version)
}

// Requests from older clients and work created before versioning use release.
func FeatureVersion(ctx context.Context) string {
	if version, ok := ctx.Value(featureVersionKey{}).(string); ok {
		return version
	}
	return "release"
}

const versionColumn = `version TEXT NOT NULL DEFAULT 'release' CHECK(version IN ('release','trial','develop'))`

// The two-version SQLite tables have CHECK constraints that cannot be extended
// in place. Rebuild them and seed develop in one transaction. The marker also
// covers installations with no custom settings or layouts to copy.
func migrateFeatureVersions(db *sql.DB) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`CREATE TABLE IF NOT EXISTS mini_feature_migrations (name TEXT PRIMARY KEY)`); err != nil {
		return err
	}
	result, err := tx.Exec(`INSERT INTO mini_feature_migrations(name) VALUES ('develop') ON CONFLICT DO NOTHING`)
	if err != nil {
		return err
	}
	if n, err := result.RowsAffected(); err != nil || n == 0 {
		return err
	}
	for _, spec := range []struct{ table, definition, columns, seed string }{
		{"mini_feature_settings", `
			feature_id TEXT NOT NULL, settings TEXT NOT NULL, revision INTEGER NOT NULL,
			PRIMARY KEY(version,feature_id)`, "feature_id,settings,revision",
			`INSERT INTO mini_feature_settings(version,feature_id,settings,revision)
			 SELECT ?,feature_id,settings,revision FROM mini_feature_settings WHERE version='release'`},
		{"mini_home_layout_changes", `
			revision INTEGER NOT NULL, cards TEXT NOT NULL, operator_id TEXT NOT NULL, created_at INTEGER NOT NULL,
			PRIMARY KEY(version,revision)`, "revision,cards,operator_id,created_at",
			`INSERT INTO mini_home_layout_changes(version,revision,cards,operator_id,created_at)
			 SELECT ?,revision,cards,operator_id,created_at FROM mini_home_layout_changes
			 WHERE version='release' ORDER BY revision DESC LIMIT 1`},
		{"mini_feature_changes", `
			id INTEGER PRIMARY KEY, feature_id TEXT NOT NULL, operator_id TEXT NOT NULL,
			previous_settings TEXT NOT NULL, settings TEXT NOT NULL, created_at INTEGER NOT NULL`,
			"id,feature_id,operator_id,previous_settings,settings,created_at", ""},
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
		var exists, versioned bool
		if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM pragma_table_info(?1)),
			EXISTS(SELECT 1 FROM pragma_table_info(?1) WHERE name='version')`, table).Scan(&exists, &versioned); err != nil {
			return err
		}
		create := "CREATE TABLE " + table + " (" + versionColumn + "," + spec.definition + ");"
		if !exists {
			if _, err := tx.Exec(create); err != nil {
				return err
			}
			continue
		}
		columns := spec.columns
		if versioned {
			columns = "version," + columns
		}
		if _, err := tx.Exec("ALTER TABLE " + table + " RENAME TO " + table + "_old;" + create +
			"INSERT INTO " + table + "(" + columns + ") SELECT " + columns + " FROM " + table + "_old;" +
			"DROP TABLE " + table + "_old;"); err != nil {
			return err
		}
		// Preserve both existing histories and pending credentials under their
		// original versions. Only an unversioned store needs trial initialized.
		if spec.seed != "" {
			if !versioned {
				if _, err := tx.Exec(spec.seed, "trial"); err != nil {
					return err
				}
			}
			if _, err := tx.Exec(spec.seed, "develop"); err != nil {
				return err
			}
		}
	}
	if _, err := tx.Exec(`CREATE INDEX mini_feature_changes_by_version ON mini_feature_changes(version,feature_id,id);
		CREATE INDEX mini_ad_expiry ON mini_ad_tickets(started_ms);`); err != nil {
		return err
	}
	return tx.Commit()
}
