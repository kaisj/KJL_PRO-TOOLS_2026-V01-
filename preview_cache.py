import os
import sqlite3
import threading
import time
from typing import Any, Dict, Iterable, List, Optional, Tuple


CACHE_FILENAME = ".kjl_previews.db"


class PreviewCacheManager:
    """
    Incremental SQLite preview cache stored directly in the drawing/library folder,
    with automatic fallback to a local application cache when the target folder is
    unavailable or read-only (e.g. unsaved drawings, protected network shares).
    """

    def __init__(self, fallback_dir: str):
        self.fallback_dir = os.path.abspath(fallback_dir)
        self.fallback_db_path = os.path.join(self.fallback_dir, ".kjl_cache", "previews_fallback.db")
        self._lock = threading.Lock()
        self._initialized_dbs: set[str] = set()
        # In-memory verification timestamps so repeated scrolls in the same scan
        # serve straight from SQLite without touching AutoCAD:
        # key = (db_path, doc_key, block_name) -> (sig, verified_monotonic)
        self._verified_blocks: Dict[Tuple[str, str, str], Tuple[str, float]] = {}

    def _init_connection(self, db_path: str) -> sqlite3.Connection:
        parent = os.path.dirname(db_path)
        if parent and not os.path.isdir(parent):
            os.makedirs(parent, exist_ok=True)
        conn = sqlite3.connect(db_path, timeout=5.0, check_same_thread=False)
        if db_path not in self._initialized_dbs:
            try:
                conn.execute("PRAGMA journal_mode=WAL;")
            except sqlite3.Error:
                # Some SMB/network filesystems reject WAL; DELETE journal mode still works cleanly.
                try:
                    conn.execute("PRAGMA journal_mode=DELETE;")
                except sqlite3.Error:
                    pass
            conn.execute("PRAGMA synchronous=NORMAL;")
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS block_previews (
                    doc_key TEXT NOT NULL,
                    block_name TEXT NOT NULL,
                    sig TEXT NOT NULL,
                    svg TEXT NOT NULL,
                    origin_x REAL NOT NULL DEFAULT 50.0,
                    origin_y REAL NOT NULL DEFAULT 50.0,
                    entity_count INTEGER NOT NULL DEFAULT 0,
                    truncated INTEGER NOT NULL DEFAULT 0,
                    updated_at INTEGER NOT NULL,
                    PRIMARY KEY (doc_key, block_name)
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS asset_previews (
                    file_key TEXT PRIMARY KEY,
                    file_size INTEGER NOT NULL,
                    mtime_ns INTEGER NOT NULL,
                    svg TEXT NOT NULL,
                    entity_count INTEGER NOT NULL DEFAULT 0,
                    truncated INTEGER NOT NULL DEFAULT 0,
                    updated_at INTEGER NOT NULL
                )
                """
            )
            conn.commit()
            self._initialized_dbs.add(db_path)
        return conn

    def resolve_db_and_keys(
        self,
        target_file_path: Optional[str],
        doc_name_fallback: str = "",
    ) -> Tuple[str, str, str]:
        """
        Returns (db_path, doc_key, mode) where mode is 'directory' or 'local_fallback'.
        """
        raw = str(target_file_path or "").strip()
        if raw:
            abs_file = os.path.abspath(raw)
            target_dir = os.path.dirname(abs_file)
            if target_dir and os.path.isdir(target_dir):
                candidate_db = os.path.join(target_dir, CACHE_FILENAME)
                try:
                    with self._lock:
                        conn = self._init_connection(candidate_db)
                        conn.close()
                    return candidate_db, os.path.basename(abs_file).lower(), "directory"
                except (OSError, sqlite3.Error):
                    pass
            doc_key = abs_file.replace("\\", "/").lower()
            return self.fallback_db_path, doc_key, "local_fallback"

        clean_name = (doc_name_fallback or "__unsaved__").strip().lower()
        return self.fallback_db_path, f"unsaved::{clean_name}", "local_fallback"

    def resolve_asset_db_and_key(self, full_file_path: str) -> Tuple[str, str, str]:
        abs_file = os.path.abspath(full_file_path)
        target_dir = os.path.dirname(abs_file)
        if target_dir and os.path.isdir(target_dir):
            candidate_db = os.path.join(target_dir, CACHE_FILENAME)
            try:
                with self._lock:
                    conn = self._init_connection(candidate_db)
                    conn.close()
                return candidate_db, os.path.basename(abs_file).lower(), "directory"
            except (OSError, sqlite3.Error):
                pass
        return self.fallback_db_path, abs_file.replace("\\", "/").lower(), "local_fallback"

    def get_cached_blocks(
        self,
        db_path: str,
        doc_key: str,
        block_names: Iterable[str],
    ) -> Dict[str, Dict[str, Any]]:
        names = [str(n).strip() for n in block_names if str(n).strip()]
        if not names:
            return {}
        out: Dict[str, Dict[str, Any]] = {}
        with self._lock:
            try:
                conn = self._init_connection(db_path)
                try:
                    placeholders = ",".join("?" for _ in names)
                    rows = conn.execute(
                        f"""
                        SELECT block_name, sig, svg, origin_x, origin_y, entity_count, truncated
                        FROM block_previews
                        WHERE doc_key = ? AND block_name IN ({placeholders})
                        """,
                        [doc_key, *names],
                    ).fetchall()
                    for row in rows:
                        out[row[0]] = {
                            "name": row[0],
                            "sig": row[1],
                            "svg": row[2],
                            "originX": float(row[3]),
                            "originY": float(row[4]),
                            "entityCount": int(row[5]),
                            "truncated": bool(row[6]),
                        }
                finally:
                    conn.close()
            except sqlite3.Error:
                return {}
        return out

    def upsert_blocks(
        self,
        db_path: str,
        doc_key: str,
        entries: List[Dict[str, Any]],
    ) -> None:
        if not entries:
            return
        now = int(time.time())
        with self._lock:
            try:
                conn = self._init_connection(db_path)
                try:
                    conn.executemany(
                        """
                        INSERT INTO block_previews
                            (doc_key, block_name, sig, svg, origin_x, origin_y, entity_count, truncated, updated_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT(doc_key, block_name) DO UPDATE SET
                            sig = excluded.sig,
                            svg = excluded.svg,
                            origin_x = excluded.origin_x,
                            origin_y = excluded.origin_y,
                            entity_count = excluded.entity_count,
                            truncated = excluded.truncated,
                            updated_at = excluded.updated_at
                        """,
                        [
                            (
                                doc_key,
                                str(e["name"]),
                                str(e.get("sig") or ""),
                                str(e.get("svg") or ""),
                                float(e.get("originX", 50.0)),
                                float(e.get("originY", 50.0)),
                                int(e.get("entityCount", 0)),
                                1 if e.get("truncated") else 0,
                                now,
                            )
                            for e in entries
                        ],
                    )
                    conn.commit()
                finally:
                    conn.close()
            except sqlite3.Error:
                pass

    def prune_missing_blocks(self, db_path: str, doc_key: str, live_block_names: Iterable[str]) -> None:
        live_set = {str(n).strip() for n in live_block_names if str(n).strip()}
        if not live_set:
            return
        with self._lock:
            try:
                conn = self._init_connection(db_path)
                try:
                    existing = [
                        row[0]
                        for row in conn.execute(
                            "SELECT block_name FROM block_previews WHERE doc_key = ?",
                            (doc_key,),
                        ).fetchall()
                    ]
                    stale = [name for name in existing if name not in live_set]
                    if stale:
                        conn.executemany(
                            "DELETE FROM block_previews WHERE doc_key = ? AND block_name = ?",
                            [(doc_key, name) for name in stale],
                        )
                        conn.commit()
                finally:
                    conn.close()
            except sqlite3.Error:
                pass

    def mark_verified(self, db_path: str, doc_key: str, block_name: str, sig: str) -> None:
        with self._lock:
            self._verified_blocks[(db_path, doc_key, block_name)] = (sig, time.monotonic())

    def is_recently_verified(self, db_path: str, doc_key: str, block_name: str, ttl_sec: float = 25.0) -> bool:
        with self._lock:
            entry = self._verified_blocks.get((db_path, doc_key, block_name))
            if not entry:
                return False
            return (time.monotonic() - entry[1]) <= ttl_sec

    def invalidate_session_verification(self, doc_key_filter: Optional[str] = None) -> None:
        with self._lock:
            if not doc_key_filter:
                self._verified_blocks.clear()
                return
            to_del = [k for k in self._verified_blocks if k[1] == doc_key_filter]
            for k in to_del:
                self._verified_blocks.pop(k, None)

    def get_cached_asset(
        self,
        db_path: str,
        file_key: str,
        file_size: int,
        mtime_ns: int,
    ) -> Optional[Dict[str, Any]]:
        with self._lock:
            try:
                conn = self._init_connection(db_path)
                try:
                    row = conn.execute(
                        """
                        SELECT svg, entity_count, truncated
                        FROM asset_previews
                        WHERE file_key = ? AND file_size = ? AND mtime_ns = ?
                        """,
                        (file_key, int(file_size), int(mtime_ns)),
                    ).fetchone()
                    if not row:
                        return None
                    return {
                        "svg": row[0],
                        "entityCount": int(row[1]),
                        "truncated": bool(row[2]),
                        "cached": True,
                    }
                finally:
                    conn.close()
            except sqlite3.Error:
                return None

    def upsert_asset(
        self,
        db_path: str,
        file_key: str,
        file_size: int,
        mtime_ns: int,
        svg: str,
        entity_count: int = 0,
        truncated: bool = False,
    ) -> None:
        now = int(time.time())
        with self._lock:
            try:
                conn = self._init_connection(db_path)
                try:
                    conn.execute(
                        """
                        INSERT INTO asset_previews
                            (file_key, file_size, mtime_ns, svg, entity_count, truncated, updated_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT(file_key) DO UPDATE SET
                            file_size = excluded.file_size,
                            mtime_ns = excluded.mtime_ns,
                            svg = excluded.svg,
                            entity_count = excluded.entity_count,
                            truncated = excluded.truncated,
                            updated_at = excluded.updated_at
                        """,
                        (file_key, int(file_size), int(mtime_ns), svg, int(entity_count), 1 if truncated else 0, now),
                    )
                    conn.commit()
                finally:
                    conn.close()
            except sqlite3.Error:
                pass
