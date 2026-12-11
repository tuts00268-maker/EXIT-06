"""A 心情判斷後端：用 Gemini 執行 skills/A-心情判斷/SKILL.md。

- 金鑰只從環境變數 GEMINI_API_KEY 讀取，不寫在程式裡。
- 不記錄、不儲存孩子說的話。
- 失敗時回傳錯誤，由網頁退回瀏覽器內的規則版。
"""
import json
import os
import re
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler

MOODS = {"開心", "還好", "緊張", "生氣", "難過"}
TOOLS = {"呼吸泡泡", "打氣小語", "卡關策略卡"}
CONTEXTS = {"考試前", "寫作業卡關", "拿到考卷後"}
MAX_TEXT = 200
TIMEOUT = 8

# 模型名稱會隨時間更換，可在 Vercel 設定 GEMINI_MODEL 指定，否則依序嘗試
CANDIDATE_MODELS = [
    "gemini-3.6-flash", "gemini-3.5-flash-lite", "gemini-flash-lite-latest",
    "gemini-flash-latest", "gemini-2.5-flash",
]
_working_model = None

# 與 js/mood.js 相同的危險訊號詞，命中就不送給 AI，直接請孩子找大人
DANGER = re.compile(r"想死|不想活|自殺|傷害自己|打我|被打|欺負|霸凌")

FALLBACK_PROMPT = (
    "你是國小生心情判斷助手。只輸出 JSON，欄位：mood(開心|還好|緊張|生氣|難過|null)、"
    "intensity(1-5或null，越大越強烈)、context、tool(呼吸泡泡|打氣小語|卡關策略卡|null)、"
    "reply(40字內)、need_confirm、alert。不做心理診斷。"
)


def load_prompt():
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "skills", "A-心情判斷", "SKILL.md")
    try:
        with open(path, encoding="utf-8") as f:
            return f.read()
    except OSError:
        return FALLBACK_PROMPT


def alert_result():
    return {
        "mood": None, "intensity": None, "context": None, "tool": None,
        "reply": "謝謝你說出來，這很重要，請馬上告訴老師或爸媽。",
        "need_confirm": False, "alert": True, "source": "safety",
    }


def validate(data):
    """檢查 AI 回傳的欄位，不合規格就丟出錯誤。"""
    if not isinstance(data, dict):
        raise ValueError("not an object")
    mood = data.get("mood")
    intensity = data.get("intensity")
    tool = data.get("tool")
    if mood is not None and mood not in MOODS:
        raise ValueError("bad mood")
    if intensity is not None and (isinstance(intensity, bool) or not isinstance(intensity, int) or not 1 <= intensity <= 5):
        raise ValueError("bad intensity")
    if tool is not None and tool not in TOOLS:
        raise ValueError("bad tool")
    if (mood is None) != (intensity is None):
        raise ValueError("mood and intensity must come together")
    reply = data.get("reply")
    if not isinstance(reply, str) or not reply.strip():
        raise ValueError("bad reply")
    context = data.get("context")
    return {
        "mood": mood, "intensity": intensity,
        "context": context if context in CONTEXTS else None,
        "tool": tool, "reply": reply.strip()[:80],
        "need_confirm": bool(data.get("need_confirm")) or mood is None,
        "alert": bool(data.get("alert")),
        "source": "gemini",
    }


def call_gemini(model, api_key, text, context):
    user = {"text": text}
    if context in CONTEXTS:
        user["context"] = context
    body = {
        "systemInstruction": {"parts": [{"text": load_prompt()}]},
        "contents": [{"role": "user", "parts": [{"text": json.dumps(user, ensure_ascii=False)}]}],
        "generationConfig": {"temperature": 0.2, "responseMimeType": "application/json", "maxOutputTokens": 1024},
    }
    req = urllib.request.Request(
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
    )
    with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
        payload = json.load(resp)
    raw = payload["candidates"][0]["content"]["parts"][0]["text"]
    return json.loads(raw)


def quota_info(error):
    """從 429 回應取出超過的是哪一種額度（例如每分鐘或每天），不含任何金鑰。"""
    try:
        details = json.load(error)["error"]["details"]
        return [f'{v.get("quotaId")}={v.get("quotaValue")}' for d in details for v in d.get("violations", [])]
    except Exception:
        return []


def analyze(text, context=None, api_key=None, gemini=call_gemini):
    """回傳 (HTTP 狀態碼, 內容)。gemini 參數方便測試時替換。"""
    global _working_model
    text = (text or "").strip()[:MAX_TEXT]
    if not text:
        return 400, {"error": "empty text"}
    if DANGER.search(text):
        return 200, alert_result()
    if not api_key:
        return 503, {"error": "GEMINI_API_KEY is not set"}

    models = [os.environ.get("GEMINI_MODEL")] if os.environ.get("GEMINI_MODEL") else []
    models += [_working_model] if _working_model else []
    models += CANDIDATE_MODELS
    tried, seen = [], set()
    for model in models:
        if not model or model in seen:
            continue
        seen.add(model)
        try:
            result = validate(gemini(model, api_key, text, context))
            _working_model = model
            return 200, result
        except urllib.error.HTTPError as e:
            tried.append([model, e.code] + quota_info(e))
            # 400/404：模型不可用；429：這個模型的額度用完（各模型分開計算）；503：暫時忙碌
            if e.code in (400, 404, 429, 503):
                if model == _working_model:
                    _working_model = None
                continue
            return 502, {"error": "gemini http error", "tried": tried}
        except (ValueError, KeyError, IndexError, json.JSONDecodeError):
            tried.append([model, "bad response"])
            return 502, {"error": "invalid gemini response", "tried": tried}
        except Exception:
            tried.append([model, "network"])
            return 502, {"error": "gemini unreachable", "tried": tried}
    return 502, {"error": "no usable model", "tried": tried}


class handler(BaseHTTPRequestHandler):
    def _send(self, status, data):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        # 只回報有沒有設定金鑰，不回傳金鑰
        self._send(200, {"ok": True, "configured": bool(os.environ.get("GEMINI_API_KEY"))})

    def do_POST(self):
        try:
            length = min(int(self.headers.get("Content-Length") or 0), 2000)
            data = json.loads(self.rfile.read(length) or b"{}")
            text, context = data.get("text"), data.get("context")
            if not isinstance(text, str):
                raise ValueError
        except (ValueError, json.JSONDecodeError):
            return self._send(400, {"error": "bad request"})
        status, result = analyze(text, context, os.environ.get("GEMINI_API_KEY"))
        self._send(status, result)
