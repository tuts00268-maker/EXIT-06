"""寫入一筆匿名充電紀錄到 Google 試算表（經由 Apps Script）。

- 網址與暗號只從環境變數 SHEET_WEBHOOK_URL、SHEET_TOKEN 讀取。
- 只收心情、強度、工具、判斷來源與隨機代號，不收孩子說的話，也沒有個資。
- 每個欄位都檢查格式，不合規格的資料不會寫進試算表。
"""
import json
import os
import re
import urllib.request
from http.server import BaseHTTPRequestHandler

MOODS = {"開心", "還好", "緊張", "生氣", "難過"}
TOOLS = {"呼吸泡泡", "打氣小語", "卡關策略卡"}
SOURCES = {"gemini": "Gemini", "rules": "規則版", "manual": "手動選擇"}
ID_PATTERN = re.compile(r"^[a-z0-9]{6,16}$")
TIMEOUT = 10


def clean(data):
    """檢查並整理成要寫入的欄位，不合規格丟出 ValueError。"""
    if not isinstance(data, dict):
        raise ValueError("not an object")

    def pick(key, allowed):
        if data.get(key) not in allowed:
            raise ValueError(key)
        return data[key]

    def level(key):
        v = data.get(key)
        if isinstance(v, bool) or not isinstance(v, int) or not 1 <= v <= 5:
            raise ValueError(key)
        return v

    rid = data.get("id")
    if not isinstance(rid, str) or not ID_PATTERN.match(rid):
        raise ValueError("id")
    source = SOURCES[pick("source", SOURCES)]
    if data.get("edited") is True and data["source"] != "manual":
        source += "（孩子修改）"
    return {
        "id": rid,
        "preMood": pick("preMood", MOODS), "preIntensity": level("preIntensity"),
        "tool": pick("tool", TOOLS),
        "postMood": pick("postMood", MOODS), "postIntensity": level("postIntensity"),
        "source": source,
    }


def post_row(url, row):
    req = urllib.request.Request(
        url, data=json.dumps(row, ensure_ascii=False).encode("utf-8"),
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:  # Apps Script 會轉址，自動跟隨
        return json.load(resp)


def save(data, url=None, token=None, sender=post_row):
    """回傳 (HTTP 狀態碼, 內容)。sender 方便測試時替換。"""
    try:
        row = clean(data)
    except ValueError:
        return 400, {"error": "invalid record"}
    if not url or not token:
        return 503, {"error": "sheet is not configured"}
    try:
        reply = sender(url, {**row, "token": token})
    except Exception:
        return 502, {"error": "sheet unreachable"}
    if not isinstance(reply, dict) or not reply.get("ok"):
        return 502, {"error": "sheet rejected"}
    return 200, {"ok": True}


class handler(BaseHTTPRequestHandler):
    def _send(self, status, data):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        try:
            length = min(int(self.headers.get("Content-Length") or 0), 2000)
            data = json.loads(self.rfile.read(length) or b"{}")
        except (ValueError, json.JSONDecodeError):
            return self._send(400, {"error": "bad request"})
        status, result = save(data, os.environ.get("SHEET_WEBHOOK_URL"), os.environ.get("SHEET_TOKEN"))
        self._send(status, result)
