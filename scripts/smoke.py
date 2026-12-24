"""Exercise a release executable using isolated files, synthetic data and loopback."""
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

binary = Path(sys.argv[1]).resolve(strict=True)
with tempfile.TemporaryDirectory(prefix="qm-smoke-") as scratch:
    root = Path(scratch)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    env = dict(os.environ, QM_ENV="production", DATA_DIR=str(root/"db"),
               BACKUP_DIR=str(root/"backups"), PORT=str(port), HOST="127.0.0.1",
               PUBLIC_ORIGIN="https://test.invalid", TRUSTED_PROXY_IP="127.0.0.1",
               SETUP_TOKEN="")

    def cli(*args, password="", ok=True):
        completed = subprocess.run([binary, *args], env=env, input=password.encode(),
                                   capture_output=True, timeout=15)
        assert (completed.returncode == 0) == ok, (args, completed.stderr)
        assert not password or password.strip().encode() not in completed.stdout + completed.stderr
        return completed.stdout.decode().strip()

    def start():
        server = subprocess.Popen([binary], env=env, stdout=subprocess.DEVNULL)
        for _ in range(100):
            if server.poll() is not None:
                raise RuntimeError("server terminated")
            try:
                with socket.create_connection(("127.0.0.1", port), timeout=.2):
                    return server
            except OSError:
                time.sleep(.05)
        server.terminate()
        raise TimeoutError("startup")

    def stop(server):
        server.terminate()
        result = server.wait(timeout=15)
        if os.name == "posix":
            assert result == 0, result

    headers = {"Host": "test.invalid", "Origin": env["PUBLIC_ORIGIN"],
               "X-Forwarded-For": "192.0.2.123", "X-Forwarded-Proto": "https",
               "Content-Type": "application/json", "X-Quartermaster-Data-Schema": "3"}

    def request(method, url, data=None, status=200):
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=15)
        conn.request(method, url, json.dumps(data) if data else None, headers=headers)
        res = conn.getresponse()
        body = res.read()
        conn.close()
        assert res.status == status, (url, res.status)
        if cookie := res.getheader("set-cookie"):
            assert "Secure" in cookie and "HttpOnly" in cookie
            headers["Cookie"] = cookie.split(";")[0]
        return json.loads(body) if body else None

    cli(ok=False)
    env["SETUP_TOKEN"] = "synthetic-test-secret-not-used-elsewhere"
    server = start()
    try:
        cli("health")
        user = request("POST", "/api/auth/setup", {"username": "admin", "password": "test password fixture",
                       "setupToken": env["SETUP_TOKEN"]}, 201)["user"]
        headers["X-Quartermaster-Account"] = user["id"]
        headers["If-Match"] = '"0"'
        row = dict(id="model", name="Test", quantity=2, createdAt="2026-06-01T00:00:00Z",
                   updatedAt="2026-06-01T00:00:00Z", category="miniature", ownership="owned", hobbyStatus="wip")
        saved = request("PATCH", "/api/data", {"upsert": {"entries": [row]}})
        assert saved["entries"] == [row]
        assert cli("recover", "--list") == "admin"
        cli("recover", "admin", "--password-stdin", password="short", ok=False)
        cli("recover", "unknown", "--password-stdin", password="dummy recovery passphrase", ok=False)
        cli("recover", "admin", "--password-stdin", password="dummy recovery passphrase\r\n")
        request("GET", "/api/auth/me", status=401)
        login = {"username": "admin", "password": "dummy recovery passphrase"}
        request("POST", "/api/auth/login", login)
        assert request("GET", "/api/data") == saved
        backup = Path(cli("backup", "--scheduled"))
        assert backup.is_file() and backup.name.startswith("scheduled-")
        with sqlite3.connect(backup) as db:
            assert db.execute("pragma integrity_check").fetchall() == [("ok",)]
            assert not db.execute("pragma foreign_key_check").fetchall()
        db.close()
    finally:
        stop(server)
    env["SETUP_TOKEN"] = ""
    server = start()
    try:
        assert request("GET", "/api/data") == saved
    finally:
        stop(server)
    env["DATA_DIR"] = str(root/"recovered")
    cli("restore", backup)
    cli("restore", backup, ok=False)
    server = start()
    try:
        request("GET", "/api/auth/me", status=401)
        request("POST", "/api/auth/login", login)
        recovered = request("GET", "/api/data")
        assert recovered["generation"] != saved["generation"]
        assert recovered["entries"] == saved["entries"]
    finally:
        stop(server)
    print("PASS: setup, readiness, save, CLI recovery, online backup, restart, restore and shutdown")

