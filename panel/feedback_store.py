"""Private Echo receipts. The records returned here are for the local service only."""
from __future__ import annotations

import ctypes
import hashlib
import json
import os
import re
import sqlite3
import stat
from contextlib import closing, contextmanager
from pathlib import Path

if os.name == "nt":
    if __package__:
        from . import accounts
    else:
        import accounts


class StoreError(Exception):
    """No underlying database contents or OS error details cross the API."""


_CODE = re.compile(r"FP-[A-Z0-9]{4}-[A-Z0-9]{4}")
_TOKEN = re.compile(r"[0-9a-fA-F]{48}")
_DEFAULTS = {
    "summary": "", "type": "", "kind": "bug", "status": "open",
    "createdAt": 0, "updatedAt": 0, "unreadCount": 0, "lastSeen": 0, "pendingRead": 0,
    "progressId": 0, "lastProgressSeen": 0,
}
_AUTHOR_FIELDS = {"authorReadAt", "authorLastSeen"}


def _directory(data: Path) -> Path:
    if os.name == "nt":
        # SAM-compatible name includes the local machine/domain. DPAPI, not
        # the directory name, controls whether this user can read the data.
        name = ctypes.create_unicode_buffer(1024)
        length = ctypes.c_ulong(len(name))
        if not ctypes.windll.secur32.GetUserNameExW(2, name, ctypes.byref(length)) or not name.value:
            raise StoreError
        owner = hashlib.sha256(name.value.casefold().encode()).hexdigest()[:32]
    else:
        owner = str(os.geteuid())
    return data / (".feedback-" + owner)


def _check_path(path: Path, kind) -> None:
    info = path.lstat()
    if not kind(info.st_mode) or (os.name == "nt" and info.st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT):
        raise StoreError
    if os.name != "nt" and (info.st_uid != os.geteuid() or info.st_mode & 0o077):
        raise StoreError


@contextmanager
def _database(data: Path, *, write=False):
    try:
        directory = _directory(data)
        path = directory / "receipts.sqlite3"
        if write:
            directory.mkdir(mode=0o700, parents=True, exist_ok=True)
        try:
            _check_path(directory, stat.S_ISDIR)
            if write:
                try:
                    os.close(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600))
                except FileExistsError:
                    pass
            _check_path(path, stat.S_ISREG)
        except FileNotFoundError:
            if write:
                raise
            yield None
            return
        with closing(sqlite3.connect(path)) as db, db:
            if write:
                db.execute("CREATE TABLE IF NOT EXISTS receipts (code TEXT PRIMARY KEY, payload TEXT NOT NULL)")
                db.execute("BEGIN IMMEDIATE")
            yield db
    except (OSError, sqlite3.Error, ValueError, TypeError, OverflowError, RecursionError):
        raise StoreError from None


def _validate(record: dict) -> dict:
    if not isinstance(record, dict) or record.get("appId") != "rewards":
        raise StoreError
    code, token = record.get("code"), record.get("token")
    if not isinstance(code, str) or not _CODE.fullmatch(code) or not isinstance(token, str) or not _TOKEN.fullmatch(token):
        raise StoreError
    # Keep an explicit allowlist: no description, messages, logs or diagnostics.
    # Receipts written before account scoping stay in the local history.
    # Never assign them to whichever account happens to be active on upgrade.
    owner = record.get("owner", "")
    if not isinstance(owner, str) or (owner and not re.fullmatch(r"[0-9a-f]{64}", owner)):
        raise StoreError
    result = {"appId": "rewards", "code": code, "token": token, "owner": owner}
    for field, default in _DEFAULTS.items():
        value = record.get(field, default)
        if type(value) is not type(default) or (isinstance(value, int) and value < 0):
            raise StoreError
        result[field] = value
    # Absence means a legacy response. Echo explicitly returns null for an
    # unconfirmed original and zero for a confirmed empty follow-up cursor.
    for field in _AUTHOR_FIELDS & record.keys():
        value = record[field]
        if field == "authorReadAt" and value is None:
            result[field] = None
        elif type(value) is int and 0 <= value <= 2**53 - 1:
            result[field] = value
        else:
            raise StoreError
    if result["status"] not in ("open", "in_progress", "fixed", "closed"):
        raise StoreError
    # One version per observed transition to fixed. A later author message
    # may advance updatedAt without creating another repair notification.
    if result["status"] == "fixed":
        result["progressId"] = result["progressId"] or result["updatedAt"]
    else:
        result["progressId"] = 0
    return result


def _decode(code: str, payload: str) -> dict:
    if not isinstance(payload, str):
        raise StoreError
    if os.name == "nt":
        if not payload.startswith("enc:"):
            raise StoreError
        payload = accounts.unprotect(payload)
    record = _validate(json.loads(payload))
    if record["code"] != code:
        raise StoreError
    return record


def _write(db, record: dict) -> dict:
    payload = json.dumps(record, ensure_ascii=False, separators=(",", ":"))
    if os.name == "nt":
        encrypted = accounts.protect(payload)
        # accounts.protect returns its input on failure. Never persist that fallback.
        if not encrypted.startswith("enc:") or accounts.unprotect(encrypted) != payload:
            raise StoreError
        payload = encrypted
    db.execute("INSERT OR REPLACE INTO receipts VALUES (?,?)", (record["code"], payload))
    return record


def _get(db, code: str) -> dict | None:
    row = db.execute("SELECT payload FROM receipts WHERE code=?", (code,)).fetchone()
    return _decode(code, row[0]) if row else None


def list_records(data: Path) -> list[dict]:
    with _database(data) as db:
        if db is None:
            return []
        return [_decode(*row) for row in db.execute("SELECT code,payload FROM receipts")]


def get_record(data: Path, code: str) -> dict | None:
    with _database(data) as db:
        return _get(db, code) if db is not None else None


def put_record(data: Path, record: dict) -> dict:
    record = _validate(record)
    with _database(data, write=True) as db:
        current = _get(db, record["code"])
        if current:
            if current["token"] != record["token"] or current["owner"] != record["owner"]:
                raise StoreError
            return current
        return _write(db, record)


def update_record(data: Path, code: str, changes: dict) -> dict:
    if not isinstance(changes, dict) or changes.keys() - _DEFAULTS.keys() - _AUTHOR_FIELDS or "progressId" in changes:
        raise StoreError
    with _database(data, write=True) as db:
        current = _get(db, code)
        if current is None:
            raise StoreError
        record = _validate({**current, **changes})
        if record["updatedAt"] < current["updatedAt"]:
            return current
        if "lastProgressSeen" in changes and changes["lastProgressSeen"] != current["progressId"]:
            return current
        if current.get("authorReadAt") is not None:
            record["authorReadAt"] = current["authorReadAt"]
        elif "status" in changes and "authorReadAt" not in changes:
            record.pop("authorReadAt", None)
        if "authorLastSeen" in current:
            record["authorLastSeen"] = max(current["authorLastSeen"], record["authorLastSeen"])
        # A second panel process may have advanced the conversation while
        # the first was waiting for Echo. Never roll back its read position.
        if record["lastSeen"] < current["lastSeen"]:
            record["lastSeen"] = current["lastSeen"]
            record["unreadCount"] = current["unreadCount"]
        record["pendingRead"] = max(current["pendingRead"], record["pendingRead"])
        if record["pendingRead"] <= record["lastSeen"]:
            record["pendingRead"] = 0
        return _write(db, record) if record != current else current
