"""Private Linux TLS drill. Run from the project root, with caddy and openssl available."""
from contextlib import contextmanager
from pathlib import Path
import http.client
import os
import socket
import ssl
import subprocess
import sys
import tempfile
import time


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@contextmanager
def running(cmd, env, port):
    child = subprocess.Popen(cmd, env=env, stdout=subprocess.DEVNULL)
    try:
        for _ in range(100):
            if child.poll() is not None:
                raise RuntimeError("early shutdown")
            try:
                with socket.create_connection(("127.0.0.1", port), timeout=.2):
                    break
            except OSError:
                time.sleep(.05)
        else:
            raise TimeoutError("startup")
        yield
    finally:
        child.terminate()
        child.wait(timeout=10)


with tempfile.TemporaryDirectory(prefix="qm-tls-") as tmp:
    root = Path(tmp)
    api = free_port()
    tls = free_port()
    name = f"127.0.0.1:{tls}"
    origin = f"https://{name}"
    env = dict(os.environ, HOME=tmp, XDG_CONFIG_HOME=tmp, XDG_DATA_HOME=tmp,
               QM_ENV="production", DATA_DIR=str(root/"db"), BACKUP_DIR=str(root/"backups"),
               HOST="127.0.0.1", PORT=str(api), PUBLIC_ORIGIN=origin, TRUSTED_PROXY_IP="127.0.0.1",
               SETUP_TOKEN="disposable-operator-token-for-local-testing")
    cert, key = root/"test.crt", root/"test.key"
    subprocess.run(["openssl","req","-x509","-nodes","-newkey","ec","-pkeyopt","ec_paramgen_curve:prime256v1",
                    "-keyout",key,"-out",cert,"-days","1","-subj","/CN=127.0.0.1",
                    "-addext","subjectAltName=IP:127.0.0.1"],check=True,env=env)
    config = root/"Caddyfile"
    site = Path("deploy/Caddyfile.example").read_text().replace("minis.example.com",origin)
    site = site.replace("127.0.0.1:3003",f"127.0.0.1:{api}")
    site = site.replace("encode zstd",f"bind 127.0.0.1\n    tls {cert} {key}\n    encode zstd")
    config.write_text("{\n admin off\n auto_https disable_redirects\n}\n"+site)
    with running([sys.argv[1]], env, api), running([sys.argv[2],"run","--config",config],env,tls):
        conn = http.client.HTTPSConnection(name,context=ssl.create_default_context(cafile=str(cert)),timeout=10)
        conn.request("GET","/api/auth/status")
        result=conn.getresponse()
        assert result.status==200 and b'"needsSetup":true' in result.read()
        body='{"username":"user","password":"demo-test-password","setupToken":"disposable-operator-token-for-local-testing"}'
        headers={"Origin":origin,"Content-Type":"application/json","X-Quartermaster-Data-Schema":"3"}
        conn.request("POST","/api/auth/setup",body,headers)
        created=conn.getresponse()
        assert created.status==201 and "Secure" in created.getheader("Set-Cookie")
        created.read()
        conn.close()
        print("PASS: trusted HTTPS proxy, protected setup and Secure cookie")
