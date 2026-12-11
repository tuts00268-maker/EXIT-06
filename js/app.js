const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const MOODS = { 開心: "😄", 還好: "🙂", 緊張: "😰", 生氣: "😠", 難過: "😢" };
const NEGATIVE = ["緊張", "生氣", "難過"];
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const el = (tag, text, cls) => {
  const e = document.createElement(tag);
  if (text != null) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};

// ---- 資料（目前存在瀏覽器，之後換成雲端資料庫）----
const load = (key) => { try { return JSON.parse(localStorage.getItem(key)) || []; } catch { return []; } };
const save = (key, value) => localStorage.setItem(key, JSON.stringify(value));
const RECORDS = "exit06_app_records";
const QUOTES = "exit06_app_quotes";

let state;
const fresh = () => ({ pre: {}, post: {}, tool: null, stuck: false, source: "manual", edited: false });

function speak(text) {
  if (!window.speechSynthesis) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "zh-TW";
  u.rate = 0.9;
  speechSynthesis.speak(u);
}

// ---- 頁面與步驟 ----
$$("nav button").forEach((b) => b.onclick = () => {
  $$("nav button").forEach((x) => x.classList.toggle("on", x === b));
  $$(".page").forEach((p) => p.hidden = p.id !== "page-" + b.dataset.page);
  stopBreathing();
  closeBot();
  $("#bot-open").hidden = b.dataset.page !== "student";
  if (b.dataset.page === "teacher") renderTeacher();
});

const hasPre = () => Boolean(state.pre.mood && state.pre.intensity);

let step = 1;
function go(n) {
  step = n;
  // 從機器人直接進來充電時，可能還沒選心情
  $("#go-after").textContent = hasPre() ? "充好了，再打卡 →" : "先說說現在的心情 →";
  $$(".step").forEach((s) => s.hidden = +s.dataset.step !== n);
  $$("#steps li").forEach((li, i) => li.classList.toggle("on", i < n));
  stopBreathing();
  window.speechSynthesis?.cancel();
  scrollTo(0, 0);
  resetIdle();
}

// ---- 心情與電池 ----
function renderPickers() {
  $$(".moods").forEach((box) => {
    const key = box.dataset.pick;
    box.replaceChildren(...Object.entries(MOODS).map(([mood, face]) => {
      const b = el("button", face, state[key].mood === mood ? "on" : "");
      b.append(el("b", mood));
      b.onclick = () => { if (key === "pre") state.edited = true; state[key].mood = mood; renderPickers(); };
      return b;
    }));
  });
  $$(".battery").forEach((box) => {
    const key = box.dataset.pick;
    box.replaceChildren(el("span", "多強烈？"), ...[1, 2, 3, 4, 5].map((n) => {
      const b = el("button", n, n <= (state[key].intensity || 0) ? "fill" : "");
      b.onclick = () => { if (key === "pre") state.edited = true; state[key].intensity = n; renderPickers(); };
      return b;
    }));
  });
  $("#go-charge").disabled = !(state.pre.mood && state.pre.intensity);
  $("#go-result").disabled = !(state.post.mood && state.post.intensity);
}

// ---- A：打字／語音 ----
// 先問後端的 AI（Gemini）；後端不通、金鑰沒設或回傳怪怪的，就用瀏覽器內的規則版
async function judgeMood(text) {
  const local = analyzeMood(text);
  if (local.alert) return { ...local, source: "rules" };  // 危險訊號不送出去
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 9000);
    const res = await fetch("api/mood", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!res.ok) throw new Error(res.status);
    const ai = await res.json();
    if (!ai.reply) throw new Error("bad");
    return ai;
  } catch {
    return { ...local, source: "rules" };
  }
}

$("#analyze").onclick = async () => {
  const text = $("#said").value;
  if (!text.trim()) return $("#said").focus();
  $("#analyze").disabled = true;
  $("#reply").hidden = false;
  $("#reply").textContent = "我正在聽…";
  const r = await judgeMood(text);
  const category = guessCategory(text);
  $("#analyze").disabled = false;
  $("#reply").textContent = r.reply;
  $("#reply").title = r.source === "gemini" ? "由 AI 判斷" : "由簡易規則判斷";
  speak(r.reply);
  if (r.alert) {
    // 危險訊號：停止一般流程，不推薦工具
    state = fresh();
    renderPickers();
    return;
  }
  if (r.mood && r.intensity) {
    state.pre = { mood: r.mood, intensity: r.intensity };
    state.stuck = r.tool === "卡關策略卡";
    state.card = category;
    state.source = r.source === "gemini" ? "gemini" : "rules";
    state.edited = false;
  } else {
    state.pre = {};  // 聽不出來，請孩子自己點
    state.stuck = false;
  }
  renderPickers();
};

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
$("#mic").onclick = () => {
  if (!Recognition) {
    $("#reply").hidden = false;
    $("#reply").textContent = "這個瀏覽器不能用語音，請改用打字喔。";
    return;
  }
  const rec = new Recognition();
  rec.lang = "zh-TW";
  $("#mic").textContent = "👂 我在聽…";
  rec.onresult = (e) => { $("#said").value = e.results[0][0].transcript; $("#analyze").click(); };
  rec.onerror = () => { $("#reply").hidden = false; $("#reply").textContent = "沒聽清楚，再說一次或用打字吧。"; };
  rec.onend = () => $("#mic").textContent = "🎤 用說的";
  rec.start();
};

$("#go-charge").onclick = () => {
  const { mood, intensity } = state.pre;
  selectPattern(NEGATIVE.includes(mood) && intensity >= 4 ? 0 : NEGATIVE.includes(mood) && intensity === 3 ? 1 : 2);
  newQuote();
  selectTool(recommendTool(mood, intensity, state.stuck));
  if (state.card) openStrategyCard(state.card);
  go(2);
};

// ---- 工具切換 ----
function selectTool(name) {
  state.tool = name;
  $$(".tools button").forEach((b) => b.classList.toggle("on", b.dataset.tool === name));
  $$(".tool").forEach((p) => p.hidden = p.dataset.panel !== name);
  stopBreathing();
}
$$(".tools button").forEach((b) => b.onclick = () => selectTool(b.dataset.tool));

// ---- B：呼吸泡泡（強度越高，節奏越安撫）----
const PATTERNS = [
  { name: "4-7-8 安撫", phases: [["吸氣", 4, 1.25], ["憋住", 7, 1.25], ["吐氣", 8, 0.75]] },
  { name: "方塊呼吸", phases: [["吸氣", 4, 1.25], ["停一下", 4, 1.25], ["吐氣", 4, 0.75], ["停一下", 4, 0.75]] },
  { name: "3-3 快充", phases: [["吸氣", 3, 1.25], ["吐氣", 3, 0.75]] },
];
let pattern = 0, timer = null, cardTimer = null;

function selectPattern(i) {
  stopBreathing();
  pattern = i;
  $("#patterns").replaceChildren(...PATTERNS.map((p, n) => {
    const b = el("button", p.name, n === i ? "on" : "");
    b.onclick = () => selectPattern(n);
    return b;
  }));
}

function runBreathing(rounds, onDone) {
  const queue = Array.from({ length: rounds }, () => PATTERNS[pattern].phases).flat();
  let left = 0;
  const tick = () => {
    if (left === 0) {
      if (!queue.length) { stopBreathing(); $("#phase").textContent = "做得很好！"; return onDone?.(); }
      const [label, seconds, scale] = queue.shift();
      left = seconds;
      $("#phase").textContent = label;
      $("#bubble").style.transitionDuration = seconds + "s";
      $("#bubble").style.transform = `scale(${scale})`;
      if ($("#voice").checked) speak(label);
    }
    $("#count").textContent = left--;
    timer = setTimeout(tick, 1000);
  };
  tick();
}

function stopBreathing() {
  stopCard();  // 換頁或換工具時，策略卡的計時也一起停
  clearTimeout(timer);
  timer = null;
  $("#bubble").style.transitionDuration = "1s";
  $("#bubble").style.transform = "";
  $("#phase").textContent = "準備好了嗎";
  $("#count").textContent = "";
  $("#breathe").textContent = "開始呼吸";
}

$("#breathe").onclick = () => {
  if (timer) return stopBreathing();
  $("#breathe").textContent = "停止";
  runBreathing(3);
};

// ---- C：打氣小語 ----
// 句子來源：skills/C-打氣小語/打氣小語句庫.md（鄭琇文）
const ENCOURAGE = {
  開心: ["你的好心情很棒！記得這份有精神的感覺。", "看得出你很期待，這是你努力累積來的。",
         "你今天的好心情，是你認真準備換來的！", "帶著這份好心情去挑戰，你會發現自己很有力量。"],
  還好: ["穩穩的很好，照你的步調慢慢來。", "願意停下來看看自己，就是很棒的練習。",
         "不用每天都很棒，願意繼續努力就很了不起。", "一步一步來，你已經在前進的路上了。"],
  緊張: ["會緊張，代表你很在乎，也很認真準備。", "慢慢來沒關係，一次看一題就好。",
         "緊張的時候，大腦正在幫你打起精神，深呼吸，你可以的。", "你已經練習過很多次了，相信自己的努力。"],
  生氣: ["一直卡住真的很煩，你還願意試很不容易。", "生氣沒關係，先停一下再出發。",
         "卡住會生氣很正常，代表你真的很想把它做好。", "先讓自己冷靜一下，回來的你會更有辦法。"],
  難過: ["卡住不代表你笨，是你正在學新東西。", "願意說出難過很勇敢，你不是一個人。",
         "寫錯不是失敗，是你找到還可以進步的地方。", "你已經很努力了，難過的時候休息一下也沒關係。"],
};
const ACTIONS = ["慢慢吸一口氣，再慢慢吐出來。", "喝一口水。", "把題目再讀一次。", "先在難題旁畫星星，跳到下一題。"];

function newQuote() {
  const { mood, intensity } = state.pre;
  const teacher = load(QUOTES).map((q) => "老師說：" + q);
  const choices = [...(ENCOURAGE[mood] || ENCOURAGE.還好), ...teacher].filter((q) => q !== $("#quote").textContent);
  $("#quote").textContent = pick(choices);
  const strong = NEGATIVE.includes(mood) && intensity >= 4;
  $("#action").textContent = strong ? ACTIONS[0] + "也可以找老師或家人說說。" : pick(ACTIONS);
}
$("#another").onclick = newQuote;
$("#speak").onclick = () => speak($("#quote").textContent + $("#action").textContent);

// ---- D：策略卡、拍照、想法扭蛋 ----
let currentCard = null;
$("#card-cats").replaceChildren(...CARD_CATEGORIES.map((c) => {
  const button = el("button", c.icon);
  button.dataset.cat = c.id;
  button.append(el("b", c.label), el("small", c.say));
  button.onclick = () => openStrategyCard(c.id);
  return button;
}));

// 給主畫面和救援機器人使用：打開某一類情境的策略卡
function openStrategyCard(categoryId) {
  stopCard();
  const choices = CARDS.filter((c) => c.category === categoryId && c.id !== currentCard?.id);
  if (!choices.length) return;
  currentCard = pick(choices);
  $$("#card-cats button").forEach((b) => b.classList.toggle("on", b.dataset.cat === categoryId));
  $("#card-title").textContent = currentCard.title;
  $("#card-comfort").textContent = currentCard.comfort;
  $("#card-steps").replaceChildren(...currentCard.steps.map((step) => el("li", step)));
  $("#card-view").hidden = false;
}

function stopCard() {
  clearTimeout(cardTimer);
  cardTimer = null;
  $("#card-start").textContent = "開始 30 秒";
  $("#card-done").textContent = "";
}

$("#card-start").onclick = () => {
  if (cardTimer) return stopCard();
  let left = 30;
  const tick = () => {
    if (left === 0) {
      stopCard();
      $("#card-done").textContent = "30 秒到了，你做得很好！";
      return;
    }
    $("#card-start").textContent = `停止（${left--}）`;
    cardTimer = setTimeout(tick, 1000);
  };
  $("#card-done").textContent = "";
  tick();
};
$("#card-speak").onclick = () => speak(`${currentCard.comfort}。${currentCard.steps.join("。")}`);
$("#card-next").onclick = () => openStrategyCard(currentCard.category);

$("#photo").onchange = (e) => {
  const file = e.target.files[0];
  if (!file) return;
  URL.revokeObjectURL($("#preview").src);
  $("#preview").src = URL.createObjectURL(file);
  $("#preview").hidden = false;
};

const THOUGHTS = [
  "「我一定寫不完」→ 先把會寫的拿穩就好。",
  "「我好笨」→ 我只是這題還沒學會。",
  "「考不好就完了」→ 考試是找出還能練什麼。",
];
$("#gacha").onclick = () => { $("#thought").hidden = false; $("#thought").textContent = pick(THOUGHTS); };

// ---- E：前後對照 ----
// 沒有充電前心情就無法對照，先回第一步補選
$("#go-after").onclick = () => go(hasPre() ? 3 : 1);

function compare({ pre, post }) {
  if (pre.mood === post.mood) {
    const d = post.intensity - pre.intensity;
    const change = d === 0 ? "強度一樣" : `${d < 0 ? "減弱" : "增強"} ${Math.abs(d)} 格`;
    return `前後都是「${pre.mood}」，${change}。`;
  }
  // 不同心情的強度不能相減
  return `心情從「${pre.mood}」變成「${post.mood}」。不同的心情不直接比大小。`;
}

function feedback({ pre, post, tool }) {
  const better = !NEGATIVE.includes(post.mood) || (pre.mood === post.mood && post.intensity < pre.intensity);
  if (better) return `你願意用${tool}照顧自己，很棒！記住這個方法，考場上自己也能做。`;
  const help = post.intensity >= 4 ? "如果還是不舒服，請找老師或家人聊聊。" : "";
  return `做一次還不夠很正常，可以換一個工具試試。${help}`;
}

$("#go-result").onclick = () => {
  $("#compare").replaceChildren(...[["充電前", state.pre], ["充電後", state.post]].map(([label, v]) =>
    bar(`${label} ${MOODS[v.mood]}`, v.intensity, 5)));
  $("#analysis").textContent = compare(state);
  $("#feedback").textContent = feedback(state);
  save(RECORDS, [...load(RECORDS), { time: Date.now(), pre: state.pre, post: state.post, tool: state.tool }]);
  sendRecord();
  go(4);
};

// 隨機代號：只用來分辨是不是同一台裝置，不含任何個資
function deviceId() {
  let id = localStorage.getItem("exit06_device_id");
  if (!/^[a-z0-9]{6,16}$/.test(id || "")) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => (b % 36).toString(36)).join("");
    localStorage.setItem("exit06_device_id", id);
  }
  return id;
}

// 送到雲端試算表；失敗不影響孩子使用（本機仍有紀錄）
function sendRecord() {
  fetch("api/record", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: deviceId(),
      preMood: state.pre.mood, preIntensity: state.pre.intensity,
      tool: state.tool,
      postMood: state.post.mood, postIntensity: state.post.intensity,
      source: state.source, edited: state.edited,
    }),
  }).catch(() => {});
}

function bar(label, value, max) {
  const row = el("div", null, "bar");
  const fill = el("i");
  fill.style.width = max ? (value / max) * 100 + "%" : "0";
  const cell = el("div");
  cell.append(fill);
  row.append(el("span", label), cell, el("span", value));
  return row;
}

function restart() {
  state = fresh();
  $("#said").value = "";
  $("#reply").hidden = true;
  $("#preview").hidden = true;
  $("#photo").value = "";
  $("#thought").hidden = true;
  $("#quote").textContent = "";
  stopCard();
  currentCard = null;
  $("#card-view").hidden = true;
  $$("#card-cats button").forEach((b) => b.classList.remove("on"));
  renderPickers();
  go(1);
}
$("#restart").onclick = restart;

// ---- F：老師端（只顯示匿名統計）----
function drawStats(total, moods, tools, note) {
  const max = (o) => Math.max(1, ...Object.values(o));
  $("#stats-note").textContent = note;
  $("#stats").replaceChildren(
    el("p", `共 ${total} 次充電（充電前心情）`),
    ...Object.entries(moods).map(([m, n]) => bar(`${MOODS[m]} ${m}`, n, max(moods))),
    el("p", "使用的工具"),
    ...Object.entries(tools).map(([t, n]) => bar(t, n, max(tools))));
  const negative = NEGATIVE.reduce((sum, m) => sum + (moods[m] || 0), 0);
  $("#advice").textContent = !total ? "還沒有紀錄。請先到學生端完成一次充電。"
    : negative / total >= 0.5 ? "一半以上是負向心情，建議考前留幾分鐘一起呼吸，並放慢節奏。"
    : "整體心情平穩，可以繼續肯定孩子的努力過程。";
}

async function renderTeacher() {
  const records = load(RECORDS);
  const count = (key, list, pick) => Object.fromEntries(list.map((x) => [x, records.filter((r) => pick(r) === x).length]));
  drawStats(records.length, count("pre", Object.keys(MOODS), (r) => r.pre.mood),
    count("tool", ["呼吸泡泡", "打氣小語", "卡關策略卡"], (r) => r.tool), "雲端資料讀取中…目前先顯示這台裝置的匿名紀錄。");
  try {
    const res = await fetch("api/records");
    const cloud = await res.json();
    if (!res.ok || !cloud.configured) throw new Error("no cloud");
    drawStats(cloud.total, cloud.preMoods, cloud.tools, "資料來自雲端試算表，是所有使用者的匿名統計。");
  } catch {
    $("#stats-note").textContent = "目前只統計「這台裝置」上的匿名紀錄（雲端資料庫尚未連上）。";
  }
  $("#quote-list").replaceChildren(...load(QUOTES).map((q, i) => {
    const li = el("li", q + " ");
    const del = el("button", "刪除");
    del.onclick = () => { const list = load(QUOTES); list.splice(i, 1); save(QUOTES, list); renderTeacher(); };
    li.append(del);
    return li;
  }));
}
$("#quote-form").onsubmit = (e) => {
  e.preventDefault();
  const q = $("#new-quote").value.trim();
  if (q) save(QUOTES, [...load(QUOTES), q]);
  $("#new-quote").value = "";
  renderTeacher();
};
$("#clear").onclick = () => {
  if (confirm("確定清除這台裝置上的所有充電紀錄嗎？")) { save(RECORDS, []); renderTeacher(); }
};

// ---- D：卡關救援機器人 ----
const HELLO = "嗨！是不是有點不知道從哪裡開始？我來幫你！";

function botShow(say, options, stage) {
  $("#bot").hidden = false;
  $("#bot-open").hidden = true;
  $("#bot-say").textContent = "🤖 " + say;
  $("#bot-stage").replaceChildren(...(stage ? [stage] : []));
  $("#bot-options").replaceChildren(...options.map(([label, action]) => {
    const b = el("button", label);
    b.onclick = action;
    return b;
  }));
}

const botStart = () => botShow(HELLO, [
  ["A. 太緊張，不知道選哪個", () => botShow("別擔心！先做 30 秒呼吸，跟著圓圈就好。", [["開始 30 秒呼吸", botBreathe]])],
  ["B. 還是好慌、腦袋空白", () => botGround(0)],
  ["C. 看不懂，或方法不適合我", botBubbles],
]);

function botBreathe() {
  closeBot();
  if (step !== 2) { go(2); newQuote(); }
  selectTool("呼吸泡泡");
  selectPattern(1);
  $("#bubble").scrollIntoView({ block: "center" });
  $("#breathe").textContent = "停止";
  runBreathing(2, botCheck); // 2 輪方塊呼吸 = 32 秒
}

function botCard(categoryId) {
  closeBot();
  if (step !== 2) { go(2); newQuote(); }
  selectTool("卡關策略卡");
  openStrategyCard(categoryId);
  $("#card-view").scrollIntoView({ block: "center" });
}

const GROUND = ["找找看身邊 3 個藍色的東西。", "摸摸桌子，感覺它涼涼的嗎？", "仔細聽，周圍有什麼聲音？"];
const botGround = (i) => botShow(`（${i + 1}/3）${GROUND[i]}`, [["做到了！", () => i < 2 ? botGround(i + 1) : botCheck()]]);

function botBubbles() {
  const box = el("div", null, "pops");
  let left = 8;
  for (let i = 0; i < 8; i++) {
    const b = el("button", "💭");
    b.onclick = () => { b.textContent = "✨"; b.disabled = true; if (--left === 0) botCheck(); };
    box.append(b);
  }
  botShow("把煩惱泡泡一個一個戳破吧！", [], box);
}

const botCheck = () => botShow("現在感覺怎麼樣？", [
  ["好多了，繼續挑戰！", () => botShow("太棒了！送你一枚 🏅 勇氣徽章！", [["收下", closeBot]])],
  ["還是有點卡，換一招", () => pick([() => botGround(0), botBubbles])()],
  ["給我一張策略卡", () => botShow("哪一種最像你現在？", CARD_CATEGORIES.map((c) => [`${c.icon} ${c.label}`, () => botCard(c.id)]))],
]);

function closeBot() {
  $("#bot").hidden = true;
  $("#bot-open").hidden = false;
  resetIdle();
}
$("#bot-open").onclick = botStart;
$("#bot-close").onclick = closeBot;

// 充電畫面閒置 15 秒，機器人主動關心（呼吸進行中不打擾）
let idle;
function resetIdle() {
  clearTimeout(idle);
  idle = setTimeout(() => {
    if (step !== 2 || $("#page-student").hidden || !$("#bot").hidden) return;
    if (timer || cardTimer) return resetIdle();
    botStart();
  }, 15000);
}
["pointerdown", "keydown"].forEach((type) => addEventListener(type, resetIdle));

restart();
