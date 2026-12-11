// A 心情判斷：依 skills/A-心情判斷/SKILL.md 的規則做的簡易版。
// 之後接 Gemini 時，只要換掉 analyzeMood()，回傳相同欄位即可。
function analyzeMood(text) {
  const t = (text || "").trim();
  const result = { mood: null, intensity: null, tool: null, reply: "", need_confirm: false, alert: false };

  const danger = /想死|不想活|自殺|傷害自己|打我|被打|欺負|霸凌/.test(t);

  // 先拿掉否定句，避免「我不緊張」被判成緊張
  const clean = t.replace(/(不|沒有|沒)(會|太|很|怎麼)?(緊張|生氣|難過|開心|害怕|怕|煩)/g, "");
  const words = {
    難過: /難過|傷心|想哭|哭|好笨|很笨|失望|沮喪|委屈|孤單|氣餒/g,
    生氣: /生氣|好煩|很煩|超煩|有點煩|煩死|氣死|火大|不想(寫|考|讀|念|上學)|討厭考試|一直錯/g,
    緊張: /緊張|害怕|怕|擔心|焦慮|心跳|心臟|睡不著|空白|肚子痛|流汗|考不好|看不懂|不會寫|卡住|壓力|不安|發抖|忘光|來不及/g,
    開心: /開心|高興|期待|太棒|考得不錯|我會寫/g,
    還好: /還好|普通|沒什麼|還可以/g,
  };
  let best = 0;
  for (const [mood, re] of Object.entries(words)) {
    const n = (clean.match(re) || []).length;
    if (n > best) { best = n; result.mood = mood; }
  }
  const stuck = /看不懂|不會寫|不會算|卡住|算不出|寫不出/.test(t);

  if (result.mood) {
    if (/超級|受不了|哭|完全/.test(clean)) result.intensity = 5;
    else if (/一點點/.test(clean)) result.intensity = 1;
    else if (/有點|有些/.test(clean)) result.intensity = 2;
    else if (/很|好(?!像)|超|非常|心跳|心臟|肚子痛|流汗/.test(clean.replace(/還好/g, ""))) result.intensity = 4;
    else result.intensity = 3;
  }

  if (danger) {
    result.alert = true;
    result.reply = "謝謝你說出來，這很重要，請馬上告訴老師或爸媽。";
    return result;
  }
  if (!result.mood) {
    result.need_confirm = true;
    result.reply = "我想多了解你，點一個最像你現在的表情吧！";
    return result;
  }
  result.tool = recommendTool(result.mood, result.intensity, stuck);
  result.reply = result.mood === "還好" ? "聽起來你現在還可以。" : `聽起來你現在有${result.mood}的感覺。`;
  return result;
}

function recommendTool(mood, intensity, stuck) {
  const negative = ["緊張", "生氣", "難過"].includes(mood);
  if (negative && intensity >= 4) return "呼吸泡泡";
  if (stuck) return "卡關策略卡";
  if ((mood === "緊張" || mood === "生氣") && intensity === 3) return "呼吸泡泡";
  return "打氣小語";
}

if (typeof module !== "undefined") module.exports = { analyzeMood, recommendTool };
