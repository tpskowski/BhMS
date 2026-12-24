"""Run from the repository root with Python 3.11+ and psutil. Uses only temporary databases."""
import concurrent.futures
import http.client
import json
import math
import os
import pathlib
import socket
import statistics
import subprocess
import sys
import tempfile
import threading
import time

import psutil


def encode(value):
    return json.dumps(value, separators=(",", ":")).encode()


def summary(times):
    return [round(statistics.median(times), 2), round(sorted(times)[math.ceil(len(times)*.95)-1], 2)]


def run(cmd, count, directory):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    origin = "https://benchmark.invalid"
    env = dict(os.environ, PORT=str(port), HOST="127.0.0.1", DATA_DIR=directory,
               BACKUP_DIR=directory, QM_ENV="production", TRUSTED_PROXY_IP="127.0.0.1",
               SETUP_TOKEN="synthetic-testing-only-operator-secret", PUBLIC_ORIGIN=origin)
    start = time.perf_counter()
    server = subprocess.Popen(cmd, env=env, stdout=subprocess.DEVNULL)
    proc = psutil.Process(server.pid)
    samples = []
    done = threading.Event()

    def monitor():
        while not done.wait(.01):
            try:
                samples.append(proc.memory_info().rss)
            except psutil.NoSuchProcess:
                return

    monitor_thread = threading.Thread(target=monitor)
    monitor_thread.start()

    class Client:
        def __init__(self):
            self.http = http.client.HTTPConnection("127.0.0.1", port, timeout=120)
            self.headers = {"Content-Type": "application/json", "Origin": origin,
                            "Host": "benchmark.invalid", "X-Forwarded-Proto": "https",
                            "X-Forwarded-For": "192.0.2.42",
                            "X-Quartermaster-Data-Schema": "3", "X-Quartermaster-Sync": "1"}
            self.revision = 0

        def request(self, method, path, body=None):
            started = time.perf_counter()
            self.http.request(method, path, body, self.headers)
            response = self.http.getresponse()
            data = response.read()
            elapsed = (time.perf_counter() - started)*1000
            if response.status >= 300:
                raise RuntimeError((method, path, response.status, data[:150]))
            if cookie := response.getheader("Set-Cookie"):
                self.headers["Cookie"] = cookie.split(";")[0]
                self.headers["X-Quartermaster-Account"] = json.loads(data)["user"]["id"]
            return elapsed, len(data)

        def patch(self, payload):
            self.headers["If-Match"] = f'"{self.revision}"'
            result = self.request("PATCH", "/api/data", payload)
            self.revision += 1
            return result

    try:
        one, two = Client(), Client()
        for _ in range(1000):
            if server.poll() is not None:
                raise RuntimeError("server exited")
            try:
                with socket.create_connection(("127.0.0.1", port), timeout=.01):
                    break
            except OSError:
                time.sleep(.003)
        one.request("GET", "/healthz")
        startup = (time.perf_counter()-start)*1000
        time.sleep(.25)
        idle = proc.memory_info().rss
        password = "dummy test passphrase"
        one.request("POST", "/api/auth/setup", encode(dict(username="admin", password=password, setupToken=env["SETUP_TOKEN"])))
        member = encode(dict(username="member", password=password))
        one.request("POST", "/api/users", member)
        two.request("POST", "/api/auth/login", member)
        stamp = "2026-01-01T00:00:00.000Z"
        rows = [dict(id=str(i), name=f"Model {i}", category="miniature", ownership="owned",
                     hobbyStatus="primed", quantity=i%10, createdAt=stamp, updatedAt=stamp) for i in range(count)]
        batch = encode(dict(upsert=dict(entries=rows)))
        bulk = one.patch(batch)
        initial = one.request("GET", "/api/data")
        two.patch(batch)
        saves, concurrent_saves = [], []
        for i in range(21):
            rows[0]["notes"] = str(i)
            latency, size = one.patch(encode(dict(upsert=dict(entries=[rows[0]]))))
            saves.append(latency)
        # Start both concurrent clients with fresh connections.
        one.http.close()
        two.http.close()
        with concurrent.futures.ThreadPoolExecutor(2) as executor:
            started = time.perf_counter()
            for i in range(12):
                rows[0]["notes"] = f"round-{i}"
                data = encode(dict(upsert=dict(entries=[rows[0]])))
                futures = [executor.submit(client.patch, data) for client in (one, two)]
                concurrent_saves.extend(f.result()[0] for f in futures)
            rate = 24/(time.perf_counter()-started)
        return dict(records=count, startup_ms=round(startup, 2), idle_MiB=round(idle/2**20, 2),
                    peak_MiB=round(max(samples)/2**20, 2), import_ms=round(bulk[0], 2),
                    import_bytes=bulk[1], load_ms=round(initial[0], 2), load_bytes=initial[1],
                    save_bytes=size, save_ms=summary(saves), two_users_ms=summary(concurrent_saves),
                    two_users_rps=round(rate, 2))
    finally:
        done.set()
        monitor_thread.join()
        server.terminate()
        server.wait(timeout=15)


if __name__ == "__main__":
    binary = "bhms.exe" if sys.platform == "win32" else "bhms"
    command = [str((pathlib.Path("target/release") / binary).resolve(strict=True))]
    for n in (100, 1000, 5000, 10000, 50000):
        with tempfile.TemporaryDirectory() as scratch:
            print(json.dumps(run(command, n, scratch)), flush=True)
