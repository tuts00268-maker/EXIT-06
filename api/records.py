"""讀取試算表，回傳給老師端的匿名統計（只有次數，不含代號與逐筆資料）。"""
import json
import os
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler

MOODS = ["開心", "還好", "緊張", "生氣", "難過"]
TOOLS = ["呼吸泡泡", "打氣小語", "卡關策略卡"]
TIMEOUT = 10


def fetch_rows(url, token):
    full = url + ("&" if "?" in url else "?") + urllib.parse.urlencode({"token": token})
    with urllib.request.urlopen(full, timeout=TIMEOUT) as resp:
        data = json.load(resp)
    if not isinstance(data, dict) or not isinstance(data.get("rows"), list):
        raise ValueError("bad sheet response")
    return data["rows"]


def summarize(rows):
    """試算表欄位順序：時間、代號、充電前心情、充電前強度、工具、充電後心情、充電後強度、判斷來源。"""
    moods = {m: 0 for m in MOODS}
    tools = {t: 0 for t in TOOLS}
    total = 0
    for r in rows:
        if not isinstance(r, list) or len(r) < 5:
            continue
        total += 1
        if r[2] in moods:
            moods[r[2]] += 1
        if r[4] in tools:
            tools[r[4]] += 1
    return {"configured": True, "total": total, "preMoods": moods, "tools": tools}


def stats(url=None, token=None, fetcher=fetch_rows):
    if not url or not token:
        return 200, {"configured": False}
    try:
        return 200, summarize(fetcher(url, token))
    except Exception:
        return 502, {"error": "sheet unreachable"}


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        status, result = stats(os.environ.get("SHEET_WEBHOOK_URL"), os.environ.get("SHEET_TOKEN"))
        body = json.dumps(result, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)
