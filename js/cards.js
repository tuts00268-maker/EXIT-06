// D 卡關策略：30 秒應對策略卡
// 依 skills/D-卡關策略/test-anxiety-strategy-cards.zip 的規則製作：
// 四種卡關情境、每張一句安撫話加 3 個步驟（每步 15 字內），
// 且都能坐在座位上安靜完成（不起身、不喝水、不出聲、不用額外道具）。
const CARD_CATEGORIES = [
  { id: "brain-freeze", icon: "🧠", label: "腦袋當機", say: "腦袋一片空白", match: /空白|忘|想不起/ },
  { id: "body-tension", icon: "💓", label: "身體緊繃", say: "心跳快、手流汗", match: /心跳|心臟|手心|流汗|肚子|發抖/ },
  { id: "tunnel-vision", icon: "🌀", label: "卡在同一題", say: "越想越慌", match: /卡住|卡關|不會|看不懂|算不|一直錯/ },
  { id: "catastrophizing", icon: "☁️", label: "一直擔心", say: "考不好怎麼辦", match: /考不好|怎麼辦|被罵|分數|失望/ },
];

const CARDS = [
  { id: "card-a1", category: "brain-freeze", title: "筆尖點點名", comfort: "大腦只是暫時塞車，東西沒有不見。",
    steps: ["看著手裡的筆尖", "在心裡慢慢數到五", "找一題最短的先寫"] },
  { id: "card-a2", category: "brain-freeze", title: "先寫一點點", comfort: "想不起來很常見，先從一點點開始。",
    steps: ["在題目圈一個重點", "寫下你知道的一件事", "看看還能接著寫什麼"] },
  { id: "card-b1", category: "body-tension", title: "肩膀鬆鬆術", comfort: "心跳變快，是身體在幫你打起精神。",
    steps: ["肩膀往上抬，數三下", "慢慢放下，吐一口氣", "感覺肩膀變輕了"] },
  { id: "card-b2", category: "body-tension", title: "手掌開花", comfort: "身體緊緊的很正常，我們慢慢鬆開。",
    steps: ["握緊拳頭數三下", "慢慢打開手掌", "吸氣再吐氣，做兩次"] },
  { id: "card-c1", category: "tunnel-vision", title: "畫星星跳過", comfort: "先放著不是放棄，是聰明的安排。",
    steps: ["在題號旁畫小星星", "先做下一題", "寫完會的再回來"] },
  { id: "card-c2", category: "tunnel-vision", title: "切成小塊", comfort: "卡住代表這題需要換個方法看。",
    steps: ["只讀題目第一句", "圈出它在問什麼", "寫下第一個步驟"] },
  { id: "card-d1", category: "catastrophizing", title: "回到現在", comfort: "會擔心很正常，現在先顧眼前這題。",
    steps: ["心裡說：先做這題", "摸摸桌面涼涼的感覺", "眼睛只看這一行字"] },
  { id: "card-d2", category: "catastrophizing", title: "一小步任務", comfort: "分數晚點再想，先完成一小步。",
    steps: ["挑一題有把握的", "只想這一題怎麼寫", "寫完在心裡說讚"] },
];

// 從孩子說的話猜最接近的情境；猜不到回傳 null，讓孩子自己點
const guessCategory = (text) => CARD_CATEGORIES.find((c) => c.match.test(text || ""))?.id ?? null;

if (typeof module !== "undefined") module.exports = { CARD_CATEGORIES, CARDS, guessCategory };
