"""Back up the live SQLite file before migrating entry settings to three versions."""

import hashlib
import os
from pathlib import Path
import sqlite3
import sys
from contextlib import closing


def reader(path, *, live=False):
    # Opening an idle WAL database can require creating the shared-memory
    # sidecar. Never create the database or issue writes on this connection.
    mode = "rw" if live else "ro"
    db = sqlite3.connect(path.resolve(strict=True).as_uri() + "?mode=" + mode, uri=True, timeout=15)
    db.execute("PRAGMA query_only=ON")
    return db


def legacy(db):
    columns = {row[1] for row in db.execute("PRAGMA table_info(mini_feature_settings)")}
    if "feature_id" not in columns:
        return False
    marked = db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='mini_feature_migrations'").fetchone()
    return not marked or not db.execute("SELECT 1 FROM mini_feature_migrations WHERE name='develop'").fetchone()


def settings(db, version=None):
    query = "SELECT feature_id, settings, revision FROM mini_feature_settings"
    layout = "SELECT revision, cards, operator_id, created_at FROM mini_home_layout_changes"
    where = "" if version is None else " WHERE version=?"
    args = () if version is None else (version,)
    rows = db.execute(query + where + " ORDER BY feature_id", args).fetchall()
    latest = db.execute(layout + where + " ORDER BY revision DESC LIMIT 1", args).fetchone()
    return rows, latest


def expected_settings(db):
    # An unversioned database starts all three versions from one snapshot.
    # Preserve a previously independent trial configuration, even when empty.
    split = any(row[1] == "version" for row in db.execute("PRAGMA table_info(mini_feature_settings)"))
    release = settings(db, "release" if split else None)
    trial = settings(db, "trial") if split else release
    return {"release": release, "trial": trial, "develop": release}


def backup(db, target):
    if not legacy(db):
        return
    # SQLite's online backup includes committed WAL frames. Reopen the standalone
    # copy read-only and validate it before allowing any service switch.
    with target.open("xb"):
        pass
    with closing(sqlite3.connect(target)) as dest:
        db.backup(dest, pages=1024)
        dest.execute("PRAGMA journal_mode=DELETE").fetchone()
    with closing(reader(target)) as saved:
        if saved.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            raise SystemExit("Entry migration backup failed SQLite integrity check")
        snapshot = expected_settings(saved)
        db.execute("BEGIN")
        if snapshot != expected_settings(db):
            raise SystemExit("Entry settings changed during backup. Retry deployment.")
        db.rollback()
    digest = hashlib.sha256()
    with target.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    target.with_suffix(".db.sha256").write_text(f"{digest.hexdigest()}  {target.name}\n")
    print(f"Verified SQLite backup {target} ({target.stat().st_size} bytes)")


def verify(db, target):
    with closing(reader(target)) as saved:
        expected = expected_settings(saved)
    db.execute("BEGIN")
    if legacy(db):
        raise SystemExit("Entry migration has not completed")
    for version, original in expected.items():
        if settings(db, version) != original:
            raise SystemExit(f"Entry migration mismatch for {version}. Keep snapshot and investigate.")
        print(f"Verified {version}: {len(original[0])} saved settings with revisions and latest home layout match backup")


if __name__ == "__main__":
    os.umask(0o077)
    action, source, snapshot = sys.argv[1:]
    with closing(reader(Path(source), live=True)) as live:
        if action == "legacy":
            sys.exit(0 if legacy(live) else 1)
        {"backup": backup, "verify": verify}[action](live, Path(snapshot))
