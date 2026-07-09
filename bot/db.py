"""
Слой хранения статистики игроков (SQLite, стандартная библиотека).
"""
import sqlite3
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime, timezone


SCHEMA = """
CREATE TABLE IF NOT EXISTS games (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    username TEXT,
    result TEXT NOT NULL CHECK (result IN ('win', 'lose')),
    shots INTEGER NOT NULL,
    hits INTEGER NOT NULL,
    accuracy INTEGER NOT NULL,
    duration_sec INTEGER NOT NULL,
    played_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_games_user ON games(user_id);
"""


@dataclass
class Stats:
    games_played: int
    wins: int
    losses: int
    best_accuracy: int
    fastest_win_sec: int | None


class Database:
    def __init__(self, path: str):
        self._path = path
        self._init_schema()

    @contextmanager
    def _connect(self):
        conn = sqlite3.connect(self._path)
        try:
            yield conn
            conn.commit()
        finally:
            conn.close()

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.executescript(SCHEMA)

    def add_game(
        self,
        user_id: int,
        username: str | None,
        result: str,
        shots: int,
        hits: int,
        accuracy: int,
        duration_sec: int,
    ) -> None:
        with self._connect() as conn:
            conn.execute(
                """INSERT INTO games
                   (user_id, username, result, shots, hits, accuracy, duration_sec, played_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    user_id,
                    username,
                    result,
                    shots,
                    hits,
                    accuracy,
                    duration_sec,
                    datetime.now(timezone.utc).isoformat(),
                ),
            )

    def get_stats(self, user_id: int) -> Stats:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT result, accuracy, duration_sec FROM games WHERE user_id = ?",
                (user_id,),
            ).fetchall()

        games_played = len(rows)
        wins = sum(1 for r in rows if r[0] == "win")
        losses = games_played - wins
        best_accuracy = max((r[1] for r in rows), default=0)
        win_durations = [r[2] for r in rows if r[0] == "win"]
        fastest_win = min(win_durations) if win_durations else None

        return Stats(
            games_played=games_played,
            wins=wins,
            losses=losses,
            best_accuracy=best_accuracy,
            fastest_win_sec=fastest_win,
        )
