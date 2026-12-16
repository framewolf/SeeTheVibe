"""Append interaction events from study sessions to one JSON Lines file per session."""

import json
import re
from threading import Lock
import time

from workspace import RequestError

SESSION = re.compile(r"[A-Za-z0-9-]{8,64}")
LABEL = re.compile(r"[A-Za-z0-9_.-]{1,40}")
MAX_EVENTS = 200
MAX_FILE_BYTES = 20_000_000
MAX_FIELD = 300
EVENTS = {
    "session", "input-comparison", "navigate", "select", "attach", "detach", "send", "reply", "reply-error", "preview", "apply", "dismiss",
    "save", "open", "run-mode", "record", "record-error", "step", "follow", "help", "hidden", "visible",
}


class StudyLog:
    def __init__(self, directory, messages=False):
        self.directory = directory
        self.messages = messages
        self.lock = Lock()
        directory.mkdir(parents=True, exist_ok=True)

    def append(self, body):
        """Validate a batch of events from one browser session and append them with the server receive time."""
        session, events = body.get("session"), body.get("events")
        if not isinstance(session, str) or not SESSION.fullmatch(session):
            raise RequestError("Invalid study session.")
        if not isinstance(events, list) or not 0 < len(events) <= MAX_EVENTS:
            raise RequestError(f"Send between 1 and {MAX_EVENTS} events at a time.")
        received = round(time.time() * 1000)
        rows = [self.clean(event, received) for event in events]
        path = self.directory / f"{session}.jsonl"
        data = "".join(json.dumps(row, ensure_ascii=False, separators=(",", ":")) + "\n" for row in rows).encode("utf-8")
        with self.lock:
            size = path.stat().st_size if path.exists() else 0
            if size + len(data) > MAX_FILE_BYTES:
                raise RequestError("This study session log is full.", 413)
            with path.open("ab") as file:
                file.write(data)
        return {"ok": True, "count": len(rows)}

    def clean(self, event, received):
        if not isinstance(event, dict) or event.get("type") not in EVENTS:
            raise RequestError("Unknown study event.")
        at = event.get("at")
        if not isinstance(at, (int, float)) or isinstance(at, bool):
            raise RequestError("Study events need a time.")
        row = {"type": event["type"], "at": round(at), "received": received}
        for key, value in (event.get("data") or {}).items():
            if not isinstance(key, str) or not LABEL.fullmatch(key):
                raise RequestError("Invalid study event field.")
            if key == "text" and not self.messages:
                continue
            if isinstance(value, str):
                row[key] = value[:4_000 if key == "text" else MAX_FIELD]
            elif value is None or isinstance(value, (bool, int, float)):
                row[key] = value
            elif isinstance(value, list) and all(isinstance(item, str) for item in value):
                row[key] = [item[:MAX_FIELD] for item in value[:16]]
            else:
                raise RequestError("Study event fields must be text, numbers, or lists of text.")
        return row
