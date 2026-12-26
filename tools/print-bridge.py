#!/usr/bin/env python3
"""Jembatan printer LAN untuk SMART POS.

Browser tidak bisa membuka soket TCP ke printer. Skrip ini menerima byte ESC/POS lewat HTTP
di perangkat yang sama, lalu meneruskannya ke printer (port 9100). Hanya pustaka bawaan Python.

    python3 print-bridge.py --origin https://toko-anda.web.app
"""
import argparse
import ipaddress
import socket
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

MAX_BYTES = 512 * 1024


class Handler(BaseHTTPRequestHandler):
    origin = "*"

    def cors(self):
        self.send_header("Access-Control-Allow-Origin", self.origin)
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")

    def reply(self, code, text):
        body = text.encode()
        self.send_response(code)
        self.cors()
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.reply(204, "")

    def do_POST(self):
        url = urlparse(self.path)
        if url.path != "/print":
            return self.reply(404, "Tidak ditemukan")
        sent_from = self.headers.get("Origin")
        if self.origin != "*" and sent_from != self.origin:
            return self.reply(403, "Origin tidak diizinkan")
        query = parse_qs(url.query)
        try:
            host = ipaddress.ip_address(query["host"][0])
            port = int(query.get("port", ["9100"])[0])
            size = int(self.headers.get("Content-Length", "0"))
        except (KeyError, ValueError):
            return self.reply(400, "Parameter tidak valid")
        # Hanya printer di jaringan lokal, supaya skrip ini tidak bisa dipakai menyerang server lain.
        if not host.is_private or host.is_loopback:
            return self.reply(403, "Hanya alamat jaringan lokal")
        if not 9100 <= port <= 9109 or not 0 < size <= MAX_BYTES:
            return self.reply(400, "Port atau ukuran data tidak diizinkan")
        data = self.rfile.read(size)
        try:
            with socket.create_connection((str(host), port), timeout=6) as sock:
                sock.sendall(data)
        except OSError as err:
            return self.reply(502, f"Printer tidak bisa dihubungi: {err}")
        self.reply(200, "OK")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=9101)
    parser.add_argument("--origin", default="*", help="Alamat aplikasi POS yang boleh mengirim cetakan")
    args = parser.parse_args()
    Handler.origin = args.origin.rstrip("/")
    print(f"Print bridge aktif di http://127.0.0.1:{args.port} (origin: {Handler.origin})")
    ThreadingHTTPServer(("127.0.0.1", args.port), Handler).serve_forever()
