// 考前充電站：試算表資料分析
// 用法：在原本的 Apps Script 專案新增一個檔案貼上這段，執行 analyze()，
// 或重新整理試算表後用選單「分析 → 重新產生分析表」。結果會寫到「分析」工作表。
// 不會改動原始資料，也不影響寫入資料用的網頁應用程式。

const ANALYZE_FROM = "";   // 只分析這個日期之後的資料，例如 "2026-12-14"；留空代表全部
const MOODS_ = ["開心", "還好", "緊張", "生氣", "難過"];
const NEG_ = ["緊張", "生氣", "難過"];
const TOOLS_ = ["呼吸泡泡", "打氣小語", "卡關策略卡"];

function onOpen() {
  SpreadsheetApp.getUi().createMenu("分析").addItem("重新產生分析表", "analyze").addToUi();
}

// 欄位順序：0 時間、1 代號、2 充電前心情、3 充電前強度、4 工具、5 充電後心情、6 充電後強度、7 判斷來源
function compute_(rows) {
  const count = (list, pick) => Object.fromEntries(list.map((x) => [x, rows.filter((r) => pick(r) === x).length]));
  const pct = (n, total) => (total ? Math.round((n / total) * 100) + "%" : "-");
  const total = rows.length;
  const gemini = rows.filter((r) => String(r[7]).startsWith("Gemini"));
  const geminiEdited = gemini.filter((r) => String(r[7]).includes("孩子修改"));
  const preNeg = rows.filter((r) => NEG_.includes(r[2]));
  const recovered = preNeg.filter((r) => !NEG_.includes(r[5]));
  const same = rows.filter((r) => r[2] === r[5]);
  const diff = same.map((r) => Number(r[6]) - Number(r[3]));
  const byTool = TOOLS_.map((t) => {
    const mine = rows.filter((r) => r[4] === t);
    const neg = mine.filter((r) => NEG_.includes(r[2]));
    const ok = neg.filter((r) => !NEG_.includes(r[5]));
    return [t, mine.length, neg.length, ok.length, pct(ok.length, neg.length)];
  });
  return {
    total, pct,
    devices: new Set(rows.map((r) => r[1])).size,
    sources: {
      gemini: gemini.length,
      rules: rows.filter((r) => r[7] === "規則版").length,
      manual: rows.filter((r) => r[7] === "手動選擇").length,
    },
    geminiEdited: geminiEdited.length,
    pre: count(MOODS_, (r) => r[2]),
    post: count(MOODS_, (r) => r[5]),
    tools: count(TOOLS_, (r) => r[4]),
    preNeg: preNeg.length, recovered: recovered.length,
    same: same.length,
    down: diff.filter((d) => d < 0).length,
    flat: diff.filter((d) => d === 0).length,
    up: diff.filter((d) => d > 0).length,
    meanDiff: diff.length ? Math.round((diff.reduce((a, b) => a + b, 0) / diff.length) * 100) / 100 : null,
    byTool,
  };
}

// 在原始資料右邊補上 I～K 三個輔助欄位（只填已經有資料的列）
function fillHelperColumns() {
  const data = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  data.getRange(1, 9, 1, 3).setValues([["前後同心情", "同心情強度變化", "由負向變平穩或開心"]]).setFontWeight("bold");
  const n = data.getLastRow() - 1;
  if (n < 1) return;
  const values = data.getRange(2, 1, n, 8).getValues().map((r) => {
    if (r[2] === "") return ["", "", ""];
    const same = r[2] === r[5];
    const change = same ? Number(r[6]) - Number(r[3]) : "";            // 負數代表減弱
    const recovered = NEG_.includes(r[2]) ? (NEG_.includes(r[5]) ? "否" : "是") : "";  // 充電前不是負向就留白
    return [same ? "是" : "否", change, recovered];
  });
  data.getRange(2, 9, n, 3).setValues(values);
}

function writeTable_(sheet, row, title, header, body) {
  sheet.getRange(row, 1).setValue(title).setFontWeight("bold").setFontSize(12);
  sheet.getRange(row + 1, 1, 1, header.length).setValues([header]).setFontWeight("bold").setBackground("#e9e0ff");
  if (body.length) sheet.getRange(row + 2, 1, body.length, header.length).setValues(body);
  return { next: row + body.length + 4, headerRow: row + 1, rows: body.length };
}

function analyze() {
  fillHelperColumns();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let rows = ss.getSheets()[0].getDataRange().getValues().slice(1).filter((r) => r[2] !== "");
  if (ANALYZE_FROM) {
    const from = new Date(ANALYZE_FROM);
    rows = rows.filter((r) => new Date(r[0]) >= from);
  }
  const out = ss.getSheetByName("分析") || ss.insertSheet("分析");
  out.clear();
  out.getCharts().forEach((c) => out.removeChart(c));
  out.setColumnWidth(1, 210);

  if (!rows.length) {
    out.getRange(1, 1).setValue("目前沒有資料可以分析。");
    return;
  }
  const d = compute_(rows);
  let row = 1;
  out.getRange(row, 1).setValue("考前充電站 資料分析" + (ANALYZE_FROM ? `（${ANALYZE_FROM} 之後）` : "")).setFontWeight("bold").setFontSize(14);
  row += 2;

  row = writeTable_(out, row, "一、總覽", ["項目", "數值"], [
    ["充電總次數", d.total],
    ["不同代號數（約等於裝置數，不等於人數）", d.devices],
    ["心情由 Gemini 判斷", d.sources.gemini],
    ["心情由規則版判斷（Gemini 失敗或被限流）", d.sources.rules],
    ["孩子完全手動選擇", d.sources.manual],
    ["Gemini 判斷後孩子有修改", `${d.geminiEdited}（占 Gemini 判斷的 ${d.pct(d.geminiEdited, d.sources.gemini)}）`],
  ]).next;

  const moodRows = (obj) => MOODS_.map((m) => [m, obj[m], d.pct(obj[m], d.total)]);
  const preT = writeTable_(out, row, "二、充電前心情", ["心情", "次數", "比例"], moodRows(d.pre));
  const preChartRow = preT.headerRow;
  row = preT.next;
  const toolT = writeTable_(out, row, "三、使用的工具", ["工具", "次數", "比例"], TOOLS_.map((t) => [t, d.tools[t], d.pct(d.tools[t], d.total)]));
  const toolChartRow = toolT.headerRow;
  row = toolT.next;
  const postT = writeTable_(out, row, "四、充電後心情", ["心情", "次數", "比例"], moodRows(d.post));
  const postChartRow = postT.headerRow;
  row = postT.next;

  row = writeTable_(out, row, "五、充電前後變化", ["項目", "數值"], [
    ["充電前是負向（緊張／生氣／難過）的次數", d.preNeg],
    ["其中充電後變成開心或還好", `${d.recovered}（${d.pct(d.recovered, d.preNeg)}）`],
    ["前後是同一種心情的次數", d.same],
    ["　其中強度下降", d.down],
    ["　其中強度不變", d.flat],
    ["　其中強度上升", d.up],
    ["　同種心情的平均強度變化（負數代表減弱）", d.meanDiff === null ? "-" : d.meanDiff],
  ]).next;

  row = writeTable_(out, row, "六、各工具之後的變化（只看充電前是負向的）", ["工具", "使用次數", "其中充電前負向", "其中走出負向", "走出負向比例"], d.byTool).next;

  out.getRange(row, 1).setValue("提醒：樣本很少且沒有對照組，只能說「初步觀察」，不能說「證實有效」。不同心情的強度不可直接相減，所以強度變化只看同一種心情。").setFontStyle("italic");

  const chart = (headerRow, n, title, col) => out.insertChart(
    out.newChart().setChartType(Charts.ChartType.COLUMN)
      .addRange(out.getRange(headerRow, 1, n + 1, 2))
      .setOption("title", title).setOption("legend", { position: "none" })
      .setPosition(headerRow, col, 0, 0).build());
  chart(preChartRow, MOODS_.length, "充電前心情", 6);
  chart(toolChartRow, TOOLS_.length, "使用的工具", 6);
  chart(postChartRow, MOODS_.length, "充電後心情", 6);
}
