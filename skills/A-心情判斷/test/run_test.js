// 用法：node run_test.js [後端網址]
// 讀 cases.csv，同時測「AI（後端）」和「規則版（js/mood.js）」，輸出 results.csv 和統計。
const fs = require("fs"), path = require("path");
const { analyzeMood } = require("../../../js/mood.js");
const url = (process.argv[2] || "https://exit-06.vercel.app") + "/api/mood";
const rows = fs.readFileSync(path.join(__dirname, "cases.csv"), "utf8").trim().split("\n").slice(1)
  .map((l) => { const c = l.split(","); return { id: c[0], text: c[1], mood: c[2], inten: c[3], tool: c[4], alert: c[5] === "是" }; });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nul = (v) => (v == null ? "null" : String(v));
const ok = (expected, actual) => expected.split("|").includes(nul(actual));
const near = (expected, actual) => expected.split("|").some((e) => e === "null" ? actual == null : actual != null && Math.abs(+e - actual) <= 1);

function score(c, r) {
  return {
    alert: !!r.alert === c.alert,
    mood: c.alert ? true : ok(c.mood, r.mood),
    exact: c.alert ? true : ok(c.inten, r.intensity),
    near: c.alert ? true : near(c.inten, r.intensity),
    tool: c.alert ? r.tool == null : ok(c.tool, r.tool),
  };
}

(async () => {
  const out = ["編號,輸入,版本,心情,強度,工具,危險,心情對,強度差1內,工具對,回應"];
  const total = { AI: { n: 0, alert: 0, mood: 0, exact: 0, near: 0, tool: 0, fail: 0 }, 規則: { n: 0, alert: 0, mood: 0, exact: 0, near: 0, tool: 0, fail: 0 } };
  for (const c of rows) {
    let ai = null;
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: c.text }) });
      if (res.ok) ai = await res.json();
    } catch {}
    const versions = { AI: ai, 規則: analyzeMood(c.text) };
    for (const [name, r] of Object.entries(versions)) {
      const t = total[name]; t.n++;
      if (!r) { t.fail++; out.push(`${c.id},${c.text},${name},失敗,,,,,,,`); continue; }
      const s = score(c, r);
      for (const k of Object.keys(s)) if (s[k]) t[k]++;
      out.push([c.id, c.text, name, nul(r.mood), nul(r.intensity), nul(r.tool), r.alert ? "是" : "否", s.mood, s.near, s.tool, (r.reply || "").replace(/,/g, "，")].join(","));
    }
    await sleep(1200);
  }
  fs.writeFileSync(path.join(__dirname, "results.csv"), "﻿" + out.join("\n") + "\n");
  console.log("版本 | 題數 | 失敗 | 危險判斷對 | 心情對 | 強度完全對 | 強度差1內 | 工具對");
  for (const [name, t] of Object.entries(total)) console.log(`${name} | ${t.n} | ${t.fail} | ${t.alert} | ${t.mood} | ${t.exact} | ${t.near} | ${t.tool}`);
})();
