"""Rebuild a SQLite database from a `wrangler d1 export` dump.

Usage:
    python api/scripts/load_dump.py <dump.sql> <out.db>

Why not `sqlite3 out.db < dump.sql`: the dump (sqlite3 .dump format) writes
text holding control or non-ASCII characters as `unistr('...')`, a function
that only exists in SQLite 3.50+. CI runners ship an older sqlite3. Python's
sqlite3 module lets us supply the function ourselves.
"""

from __future__ import annotations

import re
import sqlite3
import sys
from pathlib import Path

# unistr() escapes, per https://sqlite.org/lang_corefunc.html#unistr
_ESC = re.compile(r"\\(\\|u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8}|\+[0-9A-Fa-f]{6}|[0-9A-Fa-f]{4})")


def unistr(s: str | None) -> str | None:
    if s is None:
        return None

    def sub(m: re.Match[str]) -> str:
        t = m.group(1)
        if t == "\\":
            return "\\"
        return chr(int(t.lstrip("uU+"), 16))

    return _ESC.sub(sub, s)


def load(dump: Path, out: Path) -> None:
    if out.exists():
        out.unlink()
    db = sqlite3.connect(out)
    db.create_function("unistr", 1, unistr, deterministic=True)
    db.executescript(dump.read_text(encoding="utf-8"))
    db.commit()
    bad = db.execute("PRAGMA integrity_check").fetchone()[0]
    if bad != "ok":
        sys.exit(f"integrity_check: {bad}")
    n = db.execute("SELECT COUNT(*) FROM sqlite_master WHERE type='table'").fetchone()[0]
    print(f"{out}: {n} tables")
    db.close()


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    load(Path(sys.argv[1]), Path(sys.argv[2]))
