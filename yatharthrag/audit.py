"""SQLite audit log. Stores a hash of the masked question, never any question text."""
import json
from contextlib import closing
import sqlite3
import time
from pathlib import Path

COLUMNS = ["ts", "request_id", "role", "question_sha256", "intent", "chunk_ids", "blocked", "block_rule",
           "refused", "refusal_reason", "model", "latency_ms", "stage_ms", "pii_types", "error"]
_JSON = {"chunk_ids", "stage_ms", "pii_types"}


class AuditLog:
    def __init__(self, path: Path):
        self.path = Path(path)
        self._ready = False

    def _conn(self) -> sqlite3.Connection:
        if not self._ready:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            with closing(sqlite3.connect(self.path)) as c, c:
                c.execute("""CREATE TABLE IF NOT EXISTS audit (
                    id INTEGER PRIMARY KEY AUTOINCREMENT, ts REAL, request_id TEXT, role TEXT,
                    question_sha256 TEXT, intent TEXT, chunk_ids TEXT, blocked INTEGER, block_rule TEXT,
                    refused INTEGER, refusal_reason TEXT, model TEXT, latency_ms REAL, stage_ms TEXT,
                    pii_types TEXT, error TEXT)""")
                if "error" not in {r[1] for r in c.execute("PRAGMA table_info(audit)")}:
                    c.execute("ALTER TABLE audit ADD COLUMN error TEXT")  # pre-existing log files
            self._ready = True
        return sqlite3.connect(self.path)

    def write(self, row: dict) -> None:
        values = []
        for col in COLUMNS:
            v = row.get(col)
            if col == "ts" and v is None:
                v = time.time()
            if col in _JSON:
                v = json.dumps(v if v is not None else ([] if col != "stage_ms" else {}))
            elif col in ("blocked", "refused"):
                v = int(bool(v))
            values.append(v)
        conn = self._conn()
        try:
            with conn:
                conn.execute(f"INSERT INTO audit ({','.join(COLUMNS)}) VALUES ({','.join('?' * len(COLUMNS))})",
                             values)
        finally:
            conn.close()

    def recent(self, limit: int = 100) -> list[dict]:
        conn = self._conn()
        conn.row_factory = sqlite3.Row
        try:
            rows = conn.execute(f"SELECT {','.join(COLUMNS)} FROM audit ORDER BY id DESC LIMIT ?",
                                (limit,)).fetchall()
        finally:
            conn.close()
        out = []
        for r in rows:
            d = dict(r)
            for k in _JSON:
                d[k] = json.loads(d[k]) if d[k] else d[k]
            out.append(d)
        return out
