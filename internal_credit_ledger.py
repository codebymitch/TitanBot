"""Standalone non-monetary staff recognition ledger. No payment integration."""
import sqlite3
from contextlib import closing

class CreditLedger:
    def __init__(self, path, owner_id):
        self.path = path
        self.owner_id = str(owner_id)
        with closing(sqlite3.connect(path)) as db, db:
            db.execute("""CREATE TABLE IF NOT EXISTS credit_events (
                event_id TEXT PRIMARY KEY, member_id TEXT NOT NULL,
                actor_id TEXT NOT NULL, delta INTEGER NOT NULL,
                reason TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP
            )""")

    def adjust(self, actor_id, member_id, delta, reason, event_id):
        if str(actor_id) != self.owner_id:
            raise PermissionError("Owner approval required")
        if type(delta) is not int or delta == 0 or abs(delta) > 1000000:
            raise ValueError("Invalid credit adjustment")
        if not reason.strip() or not str(event_id).strip():
            raise ValueError("Reason and unique event ID required")
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            existing = db.execute("SELECT member_id, actor_id, delta, reason FROM credit_events WHERE event_id=?", (str(event_id),)).fetchone()
            if existing:
                if existing != (str(member_id), str(actor_id), delta, reason):
                    raise ValueError("Conflicting event ID")
                return False
            balance = db.execute("SELECT COALESCE(SUM(delta),0) FROM credit_events WHERE member_id=?", (str(member_id),)).fetchone()[0]
            if balance + delta < 0:
                raise ValueError("Insufficient credits")
            db.execute("INSERT INTO credit_events(event_id, member_id, actor_id, delta, reason) VALUES(?,?,?,?,?)", (str(event_id), str(member_id), str(actor_id), delta, reason))
            return True

    def balance(self, member_id):
        with closing(sqlite3.connect(self.path)) as db:
            return db.execute("SELECT COALESCE(SUM(delta),0) FROM credit_events WHERE member_id=?", (str(member_id),)).fetchone()[0]

    def history(self, actor_id, member_id):
        if str(actor_id) != self.owner_id:
            raise PermissionError("Owner access required")
        with closing(sqlite3.connect(self.path)) as db:
            return db.execute("SELECT event_id, delta, reason, created_at FROM credit_events WHERE member_id=? ORDER BY rowid", (str(member_id),)).fetchall()
