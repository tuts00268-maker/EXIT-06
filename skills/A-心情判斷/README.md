# A-心情判斷

負責人：楊琇淳

## 這個 skill 做什麼？
本 skill（`mood-detector`）聽懂孩子說的一句話，判斷心情（開心／還好／緊張／生氣／難過）和強度（1–5 顆電池），並推薦下一步的調節工具。聽不出來時不亂猜，會請孩子自己點選表情；偵測到危險訊號時，會提醒孩子找大人幫忙。

## 要給它什麼資料？
- 孩子說的話（打字或語音轉文字，必填）
- 情境：考試前／寫作業卡關／拿到考卷後（選填）

## 它會產生什麼？
固定格式的 JSON，讓系統直接串接其他功能：

| 欄位 | 內容 |
|---|---|
| `mood` | 心情 |
| `intensity` | 強度 1–5（越大代表越強烈） |
| `context` | 情境 |
| `tool` | 推薦工具：呼吸泡泡（B）／打氣小語（C）／卡關策略卡（D） |
| `reply` | 給孩子的一句回應，可用語音念出 |
| `need_confirm` | 是否需要孩子自己確認心情 |
| `alert` | 是否需要大人介入 |

## 測試例子
- 輸入：「明天要考數學，我好緊張，心臟跳很快」
- 輸出：
```json
{"mood":"緊張","intensity":4,"context":"考試前","tool":"呼吸泡泡","reply":"聽起來你很緊張，我們先一起慢慢呼吸。","need_confirm":false,"alert":false}
```

## 系統串接規劃
A 是整個流程的入口：

```mermaid
flowchart LR
    S[孩子打字或說話] --> A[A 心情判斷]
    A -->|呼吸泡泡| B[B 呼吸引導]
    A -->|打氣小語| C[C 打氣小語]
    A -->|卡關策略卡| D[D 卡關策略]
    B --> E[E 充電前後對照]
    C --> E
    D --> E
    E -->|匿名紀錄| F[F 全班分析]
```

預計技術：網頁（HTML／JavaScript）＋ Python 後端 ＋ AI 模型（暫定 Gemini）＋ Firebase Firestore，部署到 Vercel。

## 目前進度
- [x] skill 定義（`SKILL.md`）
- [ ] 用 AI 模型實際測試
- [ ] 串接 AI 模型與網頁
- [ ] 整合 B～F 功能
- [ ] 雲端資料庫與 Vercel 部署

## 檔案
- `SKILL.md`：skill 本體
- `mood-detector.zip`：打包好的 skill
