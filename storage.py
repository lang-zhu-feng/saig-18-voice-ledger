"""SQLite connection and query helpers. Schema lives with the owning business modules."""
import sqlite3
from settings import DB, STORE

def connect():
    STORE.mkdir(exist_ok=True,parents=True)
    db=sqlite3.connect(DB,timeout=15)
    db.row_factory=sqlite3.Row
    db.execute('pragma foreign_keys=ON')
    return db

def rows(db,q,*args):return [dict(i) for i in db.execute(q,args)]
def one(db,q,*args):return next(iter(rows(db,q,*args)),{})
