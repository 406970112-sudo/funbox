import sqlite3
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

TOOL = Path(__file__).resolve().parents[1] / "entry-version-backup.py"


class EntryBackupTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.live = Path(tmp.name) / "app.db"
        self.saved = Path(tmp.name) / "backup.db"
        self.db = sqlite3.connect(self.live)
        self.addCleanup(self.db.close)
        self.db.executescript("""
            PRAGMA journal_mode = WAL;
            CREATE TABLE mini_feature_settings (
                feature_id TEXT, settings TEXT, revision INTEGER, version TEXT DEFAULT 'release'
            );
            CREATE TABLE mini_home_layout_changes (
                revision INTEGER, cards TEXT, operator_id TEXT, created_at INTEGER, version TEXT DEFAULT 'release'
            );
            INSERT INTO mini_feature_settings VALUES ('a','first',8,'release'), ('a','second',3,'trial');
            INSERT INTO mini_home_layout_changes VALUES (1,'old','owner',1,'release'),
                (2,'current','owner',2,'release'),(1,'custom','owner',3,'trial');
        """)

    def invoke(self, command, success=True):
        result = subprocess.run([sys.executable, TOOL, command, self.live, self.saved],
                                capture_output=True, text=True)
        self.assertEqual(result.returncode == 0, success, result.stderr)
        return result.stderr

    def test_split_settings_and_layout(self):
        self.invoke("legacy")
        self.invoke("backup")
        self.assertTrue(self.saved.exists())
        self.db.executescript("""
            CREATE TABLE mini_feature_migrations(name TEXT PRIMARY KEY);
            INSERT INTO mini_feature_migrations VALUES('develop');
            INSERT INTO mini_feature_settings VALUES ('a','first',8,'develop');
            INSERT INTO mini_home_layout_changes VALUES (2,'current','owner',2,'develop');
        """)
        self.invoke("legacy", False)
        self.invoke("verify")
        for table, field, version in [("mini_feature_settings", "settings", "develop"),
                                      ("mini_feature_settings", "revision", "release"),
                                      ("mini_home_layout_changes", "cards", "trial")]:
            with self.subTest(version=version):
                prior = self.db.execute(f"SELECT {field} FROM {table} WHERE version=?", (version,)).fetchone()[0]
                self.db.execute(f"UPDATE {table} SET {field}='modified' WHERE version=?", (version,))
                self.db.commit()
                self.assertIn(version, self.invoke("verify", False))
                self.db.execute(f"UPDATE {table} SET {field}=? WHERE version=?", (prior, version))
                self.db.commit()
        self.saved = self.saved.with_name("restart.db")
        self.invoke("backup")
        self.assertFalse(self.saved.exists())

    def test_unversioned_snapshot(self):
        self.db.executescript("""
            DELETE FROM mini_feature_settings WHERE version='trial';
            DELETE FROM mini_home_layout_changes WHERE version='trial';
            ALTER TABLE mini_feature_settings DROP COLUMN version;
            ALTER TABLE mini_home_layout_changes DROP COLUMN version;
        """)
        self.invoke("backup")
        self.db.executescript("""
            ALTER TABLE mini_feature_settings ADD COLUMN version TEXT DEFAULT 'release';
            ALTER TABLE mini_home_layout_changes ADD COLUMN version TEXT DEFAULT 'release';
            CREATE TABLE mini_feature_migrations(name TEXT PRIMARY KEY);
            INSERT INTO mini_feature_migrations VALUES('develop');
            INSERT INTO mini_feature_settings VALUES ('a','first',8,'trial'), ('a','first',8,'develop');
            INSERT INTO mini_home_layout_changes VALUES (2,'current','owner',2,'trial'),(2,'current','owner',2,'develop');
        """)
        self.invoke("verify")


if __name__ == "__main__":
    unittest.main()
