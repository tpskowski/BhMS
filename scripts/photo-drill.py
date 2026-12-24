"""Offline portable restore and streamed reads, with synthetic JPEG-sized payloads.
Run with Python 3.11+, psutil, the binary path and optional photo count (default 1000).
"""
import base64
from datetime import datetime, timezone
import hashlib
import http.client
import json
import os
from pathlib import Path
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time

import psutil

binary = Path(sys.argv[1]).resolve(strict=True)
count = int(sys.argv[2]) if len(sys.argv) > 2 else 1000
assert 0 < count <= 50_000
stamp = "2026-12-23T00:00:00Z"
image = "data:image/jpeg;base64," + base64.b64encode(
    b"\xff\xd8\xff" + bytes(524288 - 5) + b"\xff\xd9").decode()


def row(index):
    return dict(id=f"recipe{index:05d}", createdAt=stamp, updatedAt=stamp, name="Fixture",
                steps=[], factions=[], factionIds=[], modelIds=[], image=dict(alt="Test", dataUrl=image))


def compact(value):
    return json.dumps(value, separators=(",", ":"), sort_keys=True).encode()


def rss(process):
    try:
        return psutil.Process(process.pid).memory_info().rss
    except psutil.NoSuchProcess:
        return 0


with tempfile.TemporaryDirectory(prefix="qm-photos-") as scratch:
    root = Path(scratch)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    env = dict(os.environ, QM_ENV="production", DATA_DIR=str(root / "db"),
               BACKUP_DIR=str(root / "backups"), PORT=str(port), HOST="127.0.0.1",
               PUBLIC_ORIGIN="https://test.invalid", TRUSTED_PROXY_IP="127.0.0.1",
               SETUP_TOKEN="synthetic-test-secret-not-used-elsewhere")
    headers = {"Host": "test.invalid", "Origin": env["PUBLIC_ORIGIN"],
               "X-Forwarded-For": "192.0.2.123", "X-Forwarded-Proto": "https",
               "Content-Type": "application/json", "X-Quartermaster-Data-Schema": "3"}
    login = dict(username="admin", password="dummy test passphrase")

    def start():
        process = subprocess.Popen([binary], env=env, stdout=subprocess.DEVNULL)
        for _ in range(200):
            if process.poll() is not None:
                raise RuntimeError("startup failed")
            try:
                with socket.create_connection(("127.0.0.1", port), timeout=.2):
                    return process
            except OSError:
                time.sleep(.05)
        process.kill()
        process.wait()
        raise TimeoutError("startup")

    def auth(route, body):
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=15)
        conn.request("POST", "/api/auth/" + route, compact(body), headers)
        response = conn.getresponse()
        assert response.status in (200, 201), response.status
        headers["Cookie"] = response.getheader("set-cookie").split(";")[0]
        headers["X-Quartermaster-Account"] = json.loads(response.read())["user"]["id"]
        conn.close()

    server = start()
    try:
        auth("setup", dict(login, setupToken=env["SETUP_TOKEN"]))
    finally:
        server.terminate()
        server.wait(timeout=15)
    file = root / "photos.json"
    with file.open("wb") as out:
        out.write(b'{"format":"quartermaster-backup","version":3,"exportedAt":"' + stamp.encode()
                  + b'","entries":[],"customCatalog":[],"paintCompanies":[],"paints":[],"paintingSessions":[],"paintRecipes":[')
        for i in range(count):
            if i:
                out.write(b",")
            out.write(compact(row(i)))
        out.write(b"]}")
    restore = subprocess.Popen([binary, "restore-json", "admin", file, "--replace"],
                               env=env, stdout=subprocess.DEVNULL)
    peak = 0
    while restore.poll() is None:
        peak = max(peak, rss(restore))
        time.sleep(.01)
    assert restore.returncode == 0
    print("restore bytes", file.stat().st_size, "sampled peak MiB", round(peak / 2**20, 2))
    with sqlite3.connect(root / "db" / "quartermaster.sqlite") as db:
        generation = db.execute("SELECT generation FROM account_data_state").fetchone()[0]
        assert not db.execute("SELECT 1 FROM sessions").fetchall()
        assert db.execute("PRAGMA integrity_check").fetchone() == ("ok",)
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
    db.close()
    expected = hashlib.sha256()
    expected.update(b'{"revision":1,"initialized":true,"generation":"' + generation.encode()
                    + b'","entries":[],"customCatalog":[],"paintCompanies":[],"paints":[],"paintRecipes":[')
    for i in range(count):
        if i:
            expected.update(b",")
        expected.update(compact(row(i)))
    expected.update(b'],"paintingSessions":[]}')
    server = start()
    try:
        auth("login", login)
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=120)
        conn.request("GET", "/api/data", headers=headers)
        response = conn.getresponse()
        assert response.status == 200
        actual = hashlib.sha256()
        peak = 0
        while block := response.read(256 * 1024):
            actual.update(block)
            peak = max(peak, rss(server))
        conn.close()
        assert actual.digest() == expected.digest()
        print("PASS:", count, "recipes, HTTP snapshot digest matched, sampled peak MiB", round(peak / 2**20, 2))
        # The portable export has a new timestamp and no synchronization metadata.
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=120)
        conn.request("GET", "/api/data/export", headers=headers)
        response = conn.getresponse()
        assert response.status == 200
        prefix = b'{"format":"quartermaster-backup","version":3,"exportedAt":"'
        assert response.read(len(prefix)) == prefix
        exported_at = b""
        while not exported_at.endswith(b"Z"):
            char = response.read(1)
            assert char and len(exported_at) < 32, "Invalid UTC export timestamp"
            exported_at += char
        assert datetime.fromisoformat(exported_at.decode("ascii")).tzinfo == timezone.utc
        actual = hashlib.sha256()
        actual.update(prefix + exported_at)
        peak = 0
        while block := response.read(256 * 1024):
            actual.update(block)
            peak = max(peak, rss(server))
        conn.close()
        expected = hashlib.sha256()
        expected.update(prefix + exported_at + b'","entries":[],"customCatalog":[],"paintCompanies":[],"paints":[],"paintRecipes":[')
        for i in range(count):
            if i:
                expected.update(b",")
            expected.update(compact(row(i)))
        expected.update(b'],"paintingSessions":[]}')
        assert actual.digest() == expected.digest()
        print("PASS: portable export digest matched, sampled peak MiB", round(peak / 2**20, 2))
    finally:
        server.terminate()
        server.wait(timeout=15)
