"""Atualiza listas globais e serve a última cópia validada. Python 3.11+."""
import argparse
import json
import os
import re
import tempfile
import threading
import time
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

SOURCES = {
    "phishing": "https://phishing.army/download/phishing-army-domains.txt",
    "disposable": "https://raw.githubusercontent.com/disposable-email-domains/"
                  "disposable-email-domains/main/disposable_email_blocklist.conf",
}
MAX_BYTES = 6_000_000
MAX_ENTRIES = 250_000
MIN_ENTRIES = {"phishing": 10_000, "disposable": 1_000}
INTERVAL = 4 * 3600
RETRY = 1800
DOMAIN = re.compile(
    r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+"
    r"(?:[a-z]{2,63}|xn--[a-z0-9-]{1,58}[a-z0-9])"
)
# Exclusão exata. Um subdomínio individual listado continua sendo um sinal.
IGNORE = set("""
amiprotected.it www.amiprotected.it gmail.com googlemail.com outlook.com
hotmail.com icloud.com yahoo.com proton.me protonmail.com google.com
www.google.com docs.google.com sites.google.com drive.google.com forms.gle
forms.office.com microsoft.com github.com github.io vercel.app netlify.app
pages.dev cloudfront.net bit.ly tinyurl.com t.co com.br co.uk
""".split())


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def download(url):
    opener = build_opener(ProxyHandler({}), NoRedirect())
    request = Request(url, headers={"User-Agent": "Remetente/1.0"})
    with opener.open(request, timeout=20) as response:
        if response.status != 200 or response.headers.get_content_type() != "text/plain":
            raise ValueError("resposta inesperada")
        length = response.headers.get("Content-Length")
        data = response.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES or (length and int(length) != len(data)):
            raise ValueError("tamanho inesperado")
        return data.decode("utf-8-sig")


def parse(name, text):
    domains = set()
    count = 0
    for line in text.splitlines():
        host = line.strip().lower()
        if not host or host.startswith("#"):
            continue
        count += 1
        if count > MAX_ENTRIES or len(host) > 253 or not DOMAIN.fullmatch(host):
            raise ValueError("formato ou quantidade inválida")
        if host not in IGNORE:
            domains.add(host)
    if len(domains) < MIN_ENTRIES[name]:
        raise ValueError("lista incompleta")
    if name == "phishing":
        entries = re.search(r"^# Entries: ([0-9]+)\s*$", text, re.M)
        date = re.search(r"^# Generated: (\S+)\s*$", text, re.M)
        if not entries or int(entries[1]) != count or not date:
            raise ValueError("cabeçalho inconsistente")
        age = datetime.now(timezone.utc) - datetime.fromisoformat(date[1])
        if not timedelta(minutes=-15) <= age <= timedelta(hours=48):
            raise ValueError("data fora da janela de atualização")
    return sorted(domains)


def refresh(path, fetch=download):
    document = {"version": 1}
    for name, url in SOURCES.items():
        document[name] = parse(name, fetch(url))
    document["generatedAt"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    payload = json.dumps(document, separators=(",", ":")).encode("ascii")
    if len(payload) > MAX_BYTES:
        raise ValueError("limite excedido")
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as temp:
        try:
            temp.write(payload)
            temp.flush()
            os.fsync(temp.fileno())
            os.replace(temp.name, path)
        finally:
            Path(temp.name).unlink(missing_ok=True)


def schedule(path):
    while True:
        try:
            refresh(path)
        except Exception as error:
            # Nunca registrar exceções com URLs, respostas ou dados das requisições.
            print("Atualização falhou:", type(error).__name__, flush=True)
            time.sleep(RETRY)
        else:
            print("Listas atualizadas.", flush=True)
            time.sleep(INTERVAL)


class Handler(BaseHTTPRequestHandler):
    timeout = 8

    def log_message(self, *args):
        pass

    def reply(self, status, data):
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(data)

    def send_error(self, code, *args):
        self.reply(code, b'{"ok":false}')

    def do_GET(self):
        if self.path not in ("/v1/feeds.json", "/health"):
            return self.send_error(404)
        if "Transfer-Encoding" in self.headers or self.headers.get("Content-Length", "0") != "0":
            return self.send_error(400)
        try:
            path = self.server.feed
            if self.path == "/health":
                age = time.time() - path.stat().st_mtime
                if not -900 <= age <= 86400:
                    return self.send_error(503)
                return self.reply(200, b'{"ok":true}')
            data = path.read_bytes()
        except OSError:
            return self.send_error(503)
        self.reply(200, data)


class Server(ThreadingHTTPServer):
    def __init__(self, address, path):
        self.feed = path
        super().__init__(address, Handler)

    def handle_error(self, request, client_address):
        # Evitar tracebacks do socket com IP do cliente.
        pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=Path("data"))
    parser.add_argument("--container", action="store_true", help="escutar na rede interna do contêiner")
    parser.add_argument("--once", action="store_true", help="somente atualizar e sair")
    args = parser.parse_args()
    path = args.data / "feeds.json"
    if args.once:
        refresh(path)
        return
    host = "0.0.0.0" if args.container else "127.0.0.1"
    with Server((host, 8796), path) as server:
        threading.Thread(target=schedule, args=(path,), daemon=True).start()
        server.serve_forever()


if __name__ == "__main__":
    main()
