/**
 * 考前充電站 — 充電前後對照與系統動力學分析 (recharge.js)
 *
 * 設計原則：
 * 1. 不同心情的強度（1–5 顆電池）不可直接相減判定改善程度。
 * 2. 不使用因果循環圖中尚未驗證的百分比計算情緒變化。
 * 3. 動態標示因果循環圖僅作機制說明，不視為已證實的因果效果。
 * 4. 僅儲存匿名紀錄於 localStorage，並預留其他組員 Skill 與 AI 模型串接介面。
 */

(function () {
  "use strict";

  const STORAGE_KEY = "exit06_charging_station_records_v1";

  const MOODS = [
    { id: "開心", emoji: "😊", valence: "positive", valenceLabel: "正向心情", color: "#10b981", softBg: "#d1fae5" },
    { id: "還好", emoji: "😌", valence: "neutral", valenceLabel: "平穩心情", color: "#0284c7", softBg: "#e0f2fe" },
    { id: "緊張", emoji: "😰", valence: "negative", valenceLabel: "高張力", color: "#f59e0b", softBg: "#fef3c7" },
    { id: "生氣", emoji: "😠", valence: "negative", valenceLabel: "高張力", color: "#ef4444", softBg: "#fee2e2" },
    { id: "難過", emoji: "😢", valence: "negative", valenceLabel: "高張力", color: "#6366f1", softBg: "#e0e7ff" },
  ];

  const INTENSITY_LABELS = {
    1: "1 顆電池（很微弱）",
    2: "2 顆電池（有一點）",
    3: "3 顆電池（中等明顯）",
    4: "4 顆電池（滿強烈的）",
    5: "5 顆電池（非常強烈）",
  };

  const TOOLS = [
    {
      id: "呼吸泡泡",
      icon: "🫧",
      desc: "跟著泡泡節奏慢慢吸氣、吐氣，幫身體降溫。",
      mechanismNote: "透過放慢呼吸節奏降低生理喚起度，對應 B1 平衡循環中的「生理降溫與情緒平復」。",
      highlightMode: "b1-body",
    },
    {
      id: "打氣小語",
      icon: "💬",
      desc: "讀一句肯定自己努力的話，讓心裡多一點安全感。",
      mechanismNote: "透過接納與鼓勵降低威脅感與自我懷疑，對應 B1 平衡循環，並減弱 R1 中的威脅感。",
      highlightMode: "b1-emotion",
    },
    {
      id: "卡關策略卡",
      icon: "🧭",
      desc: "換個方法面對卡住的題目，減輕大腦負擔。",
      mechanismNote: "透過「先跳過、再讀一次、拆步驟」降低認知負荷，對應 B1 平衡循環並協助打斷 R1 卡關螺旋。",
      highlightMode: "b1-cognitive",
    },
  ];

  const ENCOURAGEMENT_QUOTES = [
    "會緊張，代表你很在乎這次的努力！慢慢來，先吸一口氣再出發。",
    "卡住不代表你不夠聰明，而是你的大腦正在學新東西喔！",
    "你已經願意停下來照顧自己的心情，這就是很棒的勇氣。",
    "一次只要先看眼前的這一小步就好，不用急著把全部都做完。",
  ];

  const STRATEGY_TIPS = [
    { title: "先跳過這一題", detail: "在題號旁邊做個小記號，先寫有把握的題目，等一下再回來。" },
    { title: "把題目再讀一次", detail: "用手指頭指著字，慢慢讀一次，把重要的關鍵字圈起來。" },
    { title: "把大題目拆成小步驟", detail: "先問自己：『這題已經給我什麼線索？』寫出第一步就很棒。" },
  ];

  // =========================================================
  // 預留與其他組員 Skill 及 AI 模型串接的標準介面
  // =========================================================
  const bridgeRegistry = {
    skills: {
      "A-心情判斷": null,
      "B-呼吸引導": null,
      "C-打氣小語": null,
      "D-卡關策略": null,
      "F-全班分析": null,
    },
    aiProvider: null,
  };

  window.ChargingStationBridge = {
    /**
     * 註冊組員的 Skill 模組
     * @param {string} skillName - 例如 "C-打氣小語"、"B-呼吸引導"
     * @param {Function} handler - 非同步處理函式 (payload) => Promise<any>
     */
    registerSkillAdapter(skillName, handler) {
      if (typeof handler !== "function") {
        throw new Error("Skill handler must be a function.");
      }
      bridgeRegistry.skills[skillName] = handler;
      renderBridgeStatus();
    },

    /**
     * 註冊外部 AI 模型產生器（用於客製化回饋或系統動力學解釋）
     * @param {Function} providerFn - async (context) => { feedbackText?: string, cldSummary?: string }
     */
    setAIProvider(providerFn) {
      if (typeof providerFn !== "function") {
        throw new Error("AI provider must be a function.");
      }
      bridgeRegistry.aiProvider = providerFn;
      renderBridgeStatus();
    },

    /**
     * 呼叫已掛載的組員 Skill（若未掛載則回傳 null，由本地介面處理）
     */
    async invokeSkill(skillName, payload) {
      const handler = bridgeRegistry.skills[skillName];
      if (!handler) return null;
      return await handler(payload);
    },

    /**
     * 匯出匿名充電紀錄給「F-全班分析」使用
     */
    exportAnonymousRecords() {
      return loadRecords();
    },

    /**
     * 檢視目前介接狀態
     */
    getStatus() {
      return {
        skills: Object.fromEntries(
          Object.entries(bridgeRegistry.skills).map(([k, v]) => [k, Boolean(v)])
        ),
        aiProviderConnected: Boolean(bridgeRegistry.aiProvider),
      };
    },
  };

  // =========================================================
  // 應用程式狀態
  // =========================================================
  const state = {
    step: 1,
    preMood: null,
    preIntensity: null,
    tool: null,
    postMood: null,
    postIntensity: null,
    breathingTimerId: null,
    quoteIndex: 0,
  };

  // DOM 參照
  const el = {
    stepPills: document.querySelectorAll("[data-step-pill]"),
    steps: {
      1: document.getElementById("step-1"),
      2: document.getElementById("step-2"),
      3: document.getElementById("step-3"),
      4: document.getElementById("step-4"),
    },
    preMoodGrid: document.getElementById("pre-mood-grid"),
    preBatteryPicker: document.getElementById("pre-battery-picker"),
    preIntensityText: document.getElementById("pre-intensity-text"),
    toolGrid: document.getElementById("tool-grid"),
    btnToStep2: document.getElementById("btn-to-step2"),

    activeToolName: document.getElementById("active-tool-name"),
    activeToolDesc: document.getElementById("active-tool-desc"),
    toolActivityStage: document.getElementById("tool-activity-stage"),
    btnBackStep1: document.getElementById("btn-back-step1"),
    btnToStep3: document.getElementById("btn-to-step3"),

    preSummaryBadge: document.getElementById("pre-summary-badge"),
    postMoodGrid: document.getElementById("post-mood-grid"),
    postBatteryPicker: document.getElementById("post-battery-picker"),
    postIntensityText: document.getElementById("post-intensity-text"),
    btnBackStep2: document.getElementById("btn-back-step2"),
    btnShowResult: document.getElementById("btn-show-result"),

    comparisonChart: document.getElementById("comparison-chart"),
    changeAnalysisBox: document.getElementById("change-analysis-box"),
    personalizedFeedback: document.getElementById("personalized-feedback"),
    cldToolLabel: document.getElementById("cld-tool-label"),
    dynamicCldContainer: document.getElementById("dynamic-cld-container"),
    cldNarrative: document.getElementById("cld-narrative"),
    btnRestart: document.getElementById("btn-restart"),

    historyList: document.getElementById("history-list"),
    historyCountBadge: document.getElementById("history-count-badge"),
    btnClearHistory: document.getElementById("btn-clear-history"),
    bridgeStatusList: document.getElementById("bridge-status-list"),
  };

  // =========================================================
  // 初始化與 UI 建構
  // =========================================================
  function init() {
    renderMoodButtons(el.preMoodGrid, "preMood");
    renderMoodButtons(el.postMoodGrid, "postMood");
    renderBatteryButtons(el.preBatteryPicker, "preIntensity", el.preIntensityText);
    renderBatteryButtons(el.postBatteryPicker, "postIntensity", el.postIntensityText);
    renderToolButtons();
    bindEvents();
    renderHistory();
    renderBridgeStatus();
    goToStep(1);
  }

  function renderMoodButtons(container, stateKey) {
    container.innerHTML = "";
    MOODS.forEach((mood) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mood-btn";
      btn.dataset.moodId = mood.id;
      btn.setAttribute("role", "radio");
      btn.setAttribute("aria-checked", "false");
      btn.innerHTML = `
        <span class="mood-emoji">${mood.emoji}</span>
        <span class="mood-name">${mood.id}</span>
        <span class="mood-valence">${mood.valenceLabel}</span>
      `;
      btn.addEventListener("click", () => {
        state[stateKey] = mood.id;
        updateSelectedButtons(container, ".mood-btn", "moodId", mood.id);
        validateStepButtons();
      });
      container.appendChild(btn);
    });
  }

  function renderBatteryButtons(container, stateKey, labelEl) {
    container.innerHTML = "";
    for (let i = 1; i <= 5; i += 1) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "battery-btn";
      btn.dataset.level = String(i);
      btn.setAttribute("role", "radio");
      btn.setAttribute("aria-checked", "false");
      btn.innerHTML = `
        <span class="battery-icon">🔋</span>
        <span class="battery-label">${i} 顆</span>
      `;
      btn.addEventListener("click", () => {
        state[stateKey] = i;
        labelEl.textContent = INTENSITY_LABELS[i];
        const allBtns = container.querySelectorAll(".battery-btn");
        allBtns.forEach((b) => {
          const lv = Number(b.dataset.level);
          b.classList.toggle("lit", lv <= i);
          b.classList.toggle("selected", lv === i);
          b.setAttribute("aria-checked", lv === i ? "true" : "false");
        });
        validateStepButtons();
      });
      container.appendChild(btn);
    }
  }

  function renderToolButtons() {
    el.toolGrid.innerHTML = "";
    TOOLS.forEach((tool) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tool-btn";
      btn.dataset.toolId = tool.id;
      btn.setAttribute("role", "radio");
      btn.setAttribute("aria-checked", "false");
      btn.innerHTML = `
        <span class="tool-icon">${tool.icon}</span>
        <span class="tool-title">${tool.id}</span>
        <span class="tool-desc">${tool.desc}</span>
      `;
      btn.addEventListener("click", () => {
        state.tool = tool.id;
        updateSelectedButtons(el.toolGrid, ".tool-btn", "toolId", tool.id);
        validateStepButtons();
      });
      el.toolGrid.appendChild(btn);
    });
  }

  function updateSelectedButtons(container, selector, dataKey, activeVal) {
    container.querySelectorAll(selector).forEach((btn) => {
      const isSelected = btn.dataset[dataKey] === activeVal;
      btn.classList.toggle("selected", isSelected);
      btn.setAttribute("aria-checked", isSelected ? "true" : "false");
    });
  }

  function validateStepButtons() {
    el.btnToStep2.disabled = !(state.preMood && state.preIntensity && state.tool);
    el.btnShowResult.disabled = !(state.postMood && state.postIntensity);
  }

  function bindEvents() {
    el.btnToStep2.addEventListener("click", async () => {
      await setupActivityStage();
      goToStep(2);
    });
    el.btnBackStep1.addEventListener("click", () => {
      stopBreathingAnimation();
      goToStep(1);
    });
    el.btnToStep3.addEventListener("click", () => {
      stopBreathingAnimation();
      const preMoodObj = getMoodObj(state.preMood);
      el.preSummaryBadge.textContent = `${preMoodObj.emoji} ${state.preMood}（強度 ${state.preIntensity}/5）`;
      goToStep(3);
    });
    el.btnBackStep2.addEventListener("click", async () => {
      await setupActivityStage();
      goToStep(2);
    });
    el.btnShowResult.addEventListener("click", async () => {
      await finalizeAndRenderResult();
      goToStep(4);
    });
    el.btnRestart.addEventListener("click", resetFlow);
    el.btnClearHistory.addEventListener("click", () => {
      if (loadRecords().length === 0) return;
      localStorage.removeItem(STORAGE_KEY);
      renderHistory();
    });
  }

  function goToStep(stepNum) {
    state.step = stepNum;
    Object.entries(el.steps).forEach(([key, section]) => {
      section.hidden = Number(key) !== stepNum;
    });
    el.stepPills.forEach((pill) => {
      const pNum = Number(pill.dataset.stepPill);
      pill.classList.toggle("active", pNum === stepNum);
      pill.classList.toggle("done", pNum < stepNum);
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // =========================================================
  // 步驟 2：充電活動互動（含組員 Skill 串接掛鉤）
  // =========================================================
  async function setupActivityStage() {
    stopBreathingAnimation();
    const toolObj = TOOLS.find((t) => t.id === state.tool);
    el.activeToolName.textContent = `${toolObj.icon} ${toolObj.id}`;
    el.activeToolDesc.textContent = toolObj.desc;

    if (state.tool === "呼吸泡泡") {
      // 預留呼叫 B-呼吸引導 Skill
      await window.ChargingStationBridge.invokeSkill("B-呼吸引導", {
        mood: state.preMood,
        intensity: state.preIntensity,
      });
      renderBreathingActivity();
    } else if (state.tool === "打氣小語") {
      const customQuote = await window.ChargingStationBridge.invokeSkill("C-打氣小語", {
        mood: state.preMood,
        intensity: state.preIntensity,
      });
      renderQuoteActivity(customQuote);
    } else {
      const customStrategies = await window.ChargingStationBridge.invokeSkill("D-卡關策略", {
        mood: state.preMood,
        intensity: state.preIntensity,
      });
      renderStrategyActivity(customStrategies);
    }
  }

  function renderBreathingActivity() {
    el.toolActivityStage.innerHTML = `
      <div class="breathing-circle-wrap">
        <div id="breath-circle" class="breathing-circle">準備開始</div>
        <p id="breath-guide-text" class="card-desc">點擊下方按鈕，跟著泡泡一起慢慢做 1 輪呼吸（吸氣 4 秒 ➔ 停住 4 秒 ➔ 吐氣 6 秒）。</p>
        <button id="btn-start-breath" class="btn btn-primary" type="button">🫧 開始呼吸練習</button>
      </div>
    `;
    const circle = document.getElementById("breath-circle");
    const guide = document.getElementById("breath-guide-text");
    const startBtn = document.getElementById("btn-start-breath");

    startBtn.addEventListener("click", () => {
      startBtn.disabled = true;
      runBreathingCycle(circle, guide, startBtn);
    });
  }

  function runBreathingCycle(circle, guide, startBtn) {
    stopBreathingAnimation();
    const phases = [
      { cls: "inhale", label: "慢慢吸氣…", msg: "用鼻子慢慢吸氣，讓肚子像氣球一樣鼓起來（4 秒）", ms: 4000 },
      { cls: "hold", label: "輕輕停住…", msg: "輕輕屏住呼吸，感覺肩膀慢慢放下來（4 秒）", ms: 4000 },
      { cls: "exhale", label: "慢慢吐氣…", msg: "用嘴巴把緊張呼出來，就像吹熄蠟燭一樣（6 秒）", ms: 6000 },
    ];
    let idx = 0;

    function nextPhase() {
      if (idx >= phases.length) {
        circle.className = "breathing-circle";
        circle.textContent = "完成一輪 ✨";
        guide.textContent = "做得很好！可以再練習一輪，或直接點擊下方按鈕去打卡。";
        startBtn.disabled = false;
        startBtn.textContent = "🫧 再做一輪";
        return;
      }
      const p = phases[idx];
      circle.className = `breathing-circle ${p.cls}`;
      circle.textContent = p.label;
      guide.textContent = p.msg;
      idx += 1;
      state.breathingTimerId = window.setTimeout(nextPhase, p.ms);
    }

    nextPhase();
  }

  function stopBreathingAnimation() {
    if (state.breathingTimerId) {
      window.clearTimeout(state.breathingTimerId);
      state.breathingTimerId = null;
    }
  }

  function renderQuoteActivity(externalQuote) {
    const initialText =
      (externalQuote && externalQuote.text) ||
      ENCOURAGEMENT_QUOTES[state.quoteIndex % ENCOURAGEMENT_QUOTES.length];

    el.toolActivityStage.innerHTML = `
      <div id="quote-box" class="quote-box">${escapeHtml(initialText)}</div>
      <button id="btn-next-quote" class="btn btn-secondary" type="button">💬 換一句打氣小語</button>
    `;

    document.getElementById("btn-next-quote").addEventListener("click", () => {
      state.quoteIndex = (state.quoteIndex + 1) % ENCOURAGEMENT_QUOTES.length;
      document.getElementById("quote-box").textContent = ENCOURAGEMENT_QUOTES[state.quoteIndex];
    });
  }

  function renderStrategyActivity(externalStrategies) {
    const tips = Array.isArray(externalStrategies) && externalStrategies.length > 0
      ? externalStrategies
      : STRATEGY_TIPS;

    el.toolActivityStage.innerHTML = `
      <p class="card-desc">點選一張現在最想試試看的解題小撇步：</p>
      <div class="strategy-cards">
        ${tips
          .map(
            (tip, i) => `
          <button type="button" class="strategy-card" data-tip-idx="${i}">
            <strong>🧭 ${escapeHtml(tip.title)}</strong>
            <p class="card-desc" style="margin-top:6px;">${escapeHtml(tip.detail)}</p>
          </button>
        `
          )
          .join("")}
      </div>
    `;

    el.toolActivityStage.querySelectorAll(".strategy-card").forEach((card) => {
      card.addEventListener("click", () => {
        el.toolActivityStage.querySelectorAll(".strategy-card").forEach((c) => c.classList.remove("picked"));
        card.classList.add("picked");
      });
    });
  }

  // =========================================================
  // 步驟 4：情緒變化分析、圖表、回饋與動態因果圖
  // =========================================================
  async function finalizeAndRenderResult() {
    const analysis = analyzeEmotionChange(
      state.preMood,
      state.preIntensity,
      state.postMood,
      state.postIntensity
    );

    renderComparisonChart(analysis);
    renderAnalysisBox(analysis);

    const feedbackParagraphs = await generateFeedback(analysis);
    el.personalizedFeedback.innerHTML = feedbackParagraphs
      .map((p) => `<p>${escapeHtml(p)}</p>`)
      .join("");

    el.cldToolLabel.textContent = state.tool;
    renderDynamicCLD(state.tool, analysis);

    saveAnonymousRecord({
      id: `rec_${Date.now()}`,
      timestamp: new Date().toISOString(),
      preMood: state.preMood,
      preIntensity: state.preIntensity,
      tool: state.tool,
      postMood: state.postMood,
      postIntensity: state.postIntensity,
      categoryLabel: analysis.shortBadge,
      isCalmed: analysis.isCalmed,
    });
    renderHistory();
  }

  /**
   * 情緒變化分析引擎
   * 嚴格遵守：
   * 1. 不同情緒的強度不可直接相減。
   * 2. 不使用 CLD 未經驗證百分比進行計算。
   */
  function analyzeEmotionChange(preMood, preInt, postMood, postInt) {
    const preObj = getMoodObj(preMood);
    const postObj = getMoodObj(postMood);
    const sameMood = preMood === postMood;

    if (sameMood) {
      const diff = postInt - preInt; // 僅限完全相同的情緒軸線才比較增減方向
      if (preObj.valence === "negative") {
        if (diff < 0) {
          return {
            type: "same_negative_decreased",
            sameMood: true,
            sameAxisDelta: diff,
            isCalmed: true,
            shortBadge: `同情緒降溫 (${Math.abs(diff)} 格)`,
            headline: `同一情緒「${preMood}」強度減弱`,
            detail: `充電前後都是「${preMood}」，在同一種情緒下強度從 ${preInt} 顆電池降為 ${postInt} 顆電池（減弱 ${Math.abs(diff)} 格），顯示情緒張力有獲得緩衝。`,
          };
        }
        if (diff === 0) {
          return {
            type: "same_negative_flat",
            sameMood: true,
            sameAxisDelta: 0,
            isCalmed: false,
            shortBadge: "同情緒持平",
            headline: `同一情緒「${preMood}」強度維持不變`,
            detail: `充電前後都是「${preMood}（強度 ${postInt}/5）」，代表剛才的緊張或挫折感還在，一次練習還沒完全退去是正常的。`,
          };
        }
        return {
          type: "same_negative_increased",
          sameMood: true,
          sameAxisDelta: diff,
          isCalmed: false,
          shortBadge: "情緒張力上升",
          headline: `同一情緒「${preMood}」強度升高`,
          detail: `充電前後都是「${preMood}」，強度由 ${preInt} 升為 ${postInt} 顆電池，表示焦慮或挫折感正在累積，需要更適合你的安撫方式或找大人幫忙。`,
        };
      }

      return {
        type: "same_positive_or_neutral",
        sameMood: true,
        sameAxisDelta: diff,
        isCalmed: true,
        shortBadge: "維持穩定正向",
        headline: `維持在平穩／正向的「${postMood}」`,
        detail: `充電前後都保持「${postMood}」（${preInt}/5 ➔ ${postInt}/5），不需要用加減分數評比，穩定就是很棒的狀態！`,
      };
    }

    // 跨情緒轉換：嚴禁相減！改採定性轉換方向判斷
    if (preObj.valence === "negative" && (postObj.valence === "neutral" || postObj.valence === "positive")) {
      return {
        type: "negative_to_positive_or_neutral",
        sameMood: false,
        sameAxisDelta: null,
        isCalmed: true,
        shortBadge: `${preMood} ➔ ${postMood}`,
        headline: `心情從「${preMood}」轉換為「${postMood}」`,
        detail: `你原本感到「${preMood}（強度 ${preInt}/5）」，充電後轉換為「${postMood}（強度 ${postInt}/5）」。因為兩種心情性質不同，我們不直接相減數字，但從狀態轉換可以看見，高張力的不舒服感已經退去囉！`,
      };
    }

    if (preObj.valence === "negative" && postObj.valence === "negative") {
      return {
        type: "negative_to_other_negative",
        sameMood: false,
        sameAxisDelta: null,
        isCalmed: false,
        shortBadge: `${preMood} ➔ ${postMood}`,
        headline: `心情從「${preMood}」轉為「${postMood}」`,
        detail: `充電前是「${preMood}（強度 ${preInt}/5）」，充電後變成「${postMood}（強度 ${postInt}/5）」。不同情緒的強度不能直接相減判定變好或變壞；這個轉變代表你還承受著壓力，只是感受換了一種樣子表現出來。`,
      };
    }

    if ((preObj.valence === "positive" || preObj.valence === "neutral") && postObj.valence === "negative") {
      return {
        type: "positive_or_neutral_to_negative",
        sameMood: false,
        sameAxisDelta: null,
        isCalmed: false,
        shortBadge: `${preMood} ➔ ${postMood}`,
        headline: `心情從「${preMood}」轉為「${postMood}」`,
        detail: `原本是「${preMood}（強度 ${preInt}/5）」，現在感受到「${postMood}（強度 ${postInt}/5）」。不同心情不能直接相減；突然感到緊張或難過並不是你的錯，代表現在需要停下來休息或換個方法。`,
      };
    }

    return {
      type: "positive_neutral_shift",
      sameMood: false,
      sameAxisDelta: null,
      isCalmed: true,
      shortBadge: `${preMood} ➔ ${postMood}`,
      headline: `心情從「${preMood}」轉換為「${postMood}」`,
      detail: `從「${preMood}（${preInt}/5）」轉換到「${postMood}（${postInt}/5）」，整體維持在穩定或正向的感受區間（不同心情不直接相減）。`,
    };
  }

  function renderAnalysisBox(analysis) {
    el.changeAnalysisBox.innerHTML = `
      <h3>${escapeHtml(analysis.headline)}</h3>
      <p>${escapeHtml(analysis.detail)}</p>
    `;
  }

  /**
   * 繪製充電前後比較圖表（HTML5 Canvas，無外部依賴，離線可用）
   */
  function renderComparisonChart(analysis) {
    const canvas = el.comparisonChart;
    const ctx = canvas.getContext("2d");
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // 背景
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);

    const preObj = getMoodObj(state.preMood);
    const postObj = getMoodObj(state.postMood);

    // 標題
    ctx.fillStyle = "#0f172a";
    ctx.font = "bold 17px 'Noto Sans TC', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("充電前 vs 充電後：心情與電量強度對照", w / 2, 32);

    // 格線
    const chartBottom = 245;
    const chartTop = 75;
    const maxBarHeight = chartBottom - chartTop;
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1;
    ctx.font = "12px 'Noto Sans TC', sans-serif";
    ctx.fillStyle = "#64748b";
    ctx.textAlign = "right";

    for (let lv = 1; lv <= 5; lv += 1) {
      const y = chartBottom - (lv / 5) * maxBarHeight;
      ctx.beginPath();
      ctx.moveTo(85, y);
      ctx.lineTo(w - 60, y);
      ctx.stroke();
      ctx.fillText(`${lv} 格`, 75, y + 4);
    }

    // 基線
    ctx.strokeStyle = "#94a3b8";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(85, chartBottom);
    ctx.lineTo(w - 60, chartBottom);
    ctx.stroke();

    // 左柱（充電前）與右柱（充電後）
    drawMoodBar(ctx, 180, chartBottom, maxBarHeight, preObj, state.preIntensity, "充電前");
    drawMoodBar(ctx, 520, chartBottom, maxBarHeight, postObj, state.postIntensity, "充電後");

    // 中間轉換標示（嚴禁跨情緒相減）
    ctx.textAlign = "center";
    ctx.fillStyle = "#334155";
    ctx.font = "bold 14px 'Noto Sans TC', sans-serif";
    ctx.fillText(`使用工具：${state.tool}`, w / 2, 130);

    ctx.fillStyle = analysis.sameMood ? "#0284c7" : "#ea580c";
    ctx.font = "bold 15px 'Noto Sans TC', sans-serif";
    ctx.fillText("➔", w / 2, 158);

    ctx.font = "bold 13px 'Noto Sans TC', sans-serif";
    if (analysis.sameMood) {
      const deltaText =
        analysis.sameAxisDelta === 0
          ? "同情緒強度持平"
          : `同情緒變化：${analysis.sameAxisDelta > 0 ? "+" : ""}${analysis.sameAxisDelta} 格`;
      ctx.fillText(deltaText, w / 2, 184);
    } else {
      ctx.fillText("不同心情不直接相減", w / 2, 184);
      ctx.fillStyle = "#64748b";
      ctx.font = "12px 'Noto Sans TC', sans-serif";
      ctx.fillText(`(${state.preMood} ➔ ${state.postMood})`, w / 2, 204);
    }
  }

  function drawMoodBar(ctx, centerX, bottomY, maxH, moodObj, intensity, stageLabel) {
    const barW = 92;
    const barH = (intensity / 5) * maxH;
    const x = centerX - barW / 2;
    const y = bottomY - barH;

    // 柱體
    ctx.fillStyle = moodObj.color;
    roundRect(ctx, x, y, barW, barH, 10);
    ctx.fill();

    // 柱頂數字與表情
    ctx.textAlign = "center";
    ctx.fillStyle = "#0f172a";
    ctx.font = "bold 15px 'Noto Sans TC', sans-serif";
    ctx.fillText(`${moodObj.emoji} ${moodObj.id} (${intensity})`, centerX, y - 10);

    // 底部標籤
    ctx.fillStyle = "#334155";
    ctx.font = "bold 14px 'Noto Sans TC', sans-serif";
    ctx.fillText(stageLabel, centerX, bottomY + 24);
    ctx.fillStyle = "#64748b";
    ctx.font = "12px 'Noto Sans TC', sans-serif";
    ctx.fillText(moodObj.valenceLabel, centerX, bottomY + 44);
  }

  function roundRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  /**
   * 產生適齡個人化回饋（支援外部 AI 模型，預設為本地規則）
   */
  async function generateFeedback(analysis) {
    if (bridgeRegistry.aiProvider) {
      try {
        const aiRes = await bridgeRegistry.aiProvider({
          preMood: state.preMood,
          preIntensity: state.preIntensity,
          tool: state.tool,
          postMood: state.postMood,
          postIntensity: state.postIntensity,
          analysis,
        });
        if (aiRes && Array.isArray(aiRes.paragraphs) && aiRes.paragraphs.length > 0) {
          return aiRes.paragraphs;
        }
      } catch (err) {
        console.warn("External AI provider failed, falling back to local feedback.", err);
      }
    }

    const lines = [];
    if (analysis.type === "negative_to_positive_or_neutral") {
      lines.push(
        `你願意在覺得「${state.preMood}」的時候，停下來試試「${state.tool}」，這份照顧自己的勇氣真的很棒！`
      );
      lines.push(
        `現在心情轉換成「${state.postMood}」，代表你的身體和大腦有慢慢放鬆下來。下次進考場沒有螢幕陪著你時，也可以把剛剛的練習記在心裡自己做一次喔！`
      );
    } else if (analysis.type === "same_negative_decreased") {
      lines.push(
        `你剛才的「${state.preMood}」從 ${state.preIntensity} 顆電池降到 ${state.postIntensity} 顆電池，真的有幫自己踩了一點煞車喔！`
      );
      lines.push(
        `還有一點點「${state.postMood}」是很正常的，這代表你很在乎這件事。接下來可以再做三次深呼吸，或先從最有把握的題目開始寫！`
      );
    } else if (
      analysis.type === "same_negative_flat" ||
      analysis.type === "same_negative_increased" ||
      analysis.type === "negative_to_other_negative" ||
      analysis.type === "positive_or_neutral_to_negative"
    ) {
      lines.push(
        `做完「${state.tool}」後，心裡還是覺得「${state.postMood}（強度 ${state.postIntensity}/5）」，這種感覺一定很不好受，但這絕對不是你的錯！`
      );
      lines.push(
        `有時候一種工具沒辦法馬上讓心情降溫，我們可以換一招（例如試試「呼吸泡泡」讓身體先休息一下，或先喝口水離開座位）。如果強度來到 4～5 顆電池且一直很不舒服，記得主動告訴老師、爸媽或輔導室老師，讓大人陪你一起面對喔。`
      );
    } else {
      lines.push(
        `看到你目前處在「${state.postMood}」的狀態，還願意花時間練習「${state.tool}」，就像是平時先幫自己存好情緒能量一樣！`
      );
      lines.push(
        `把這個讓自己安心的小方法記下來，之後遇到卡關或考試時，你就能靠自己的力量穩住心情。`
      );
    }

    return lines;
  }

  // =========================================================
  // 動態系統動力學因果循環圖（依使用工具高亮路徑）
  // =========================================================
  function renderDynamicCLD(selectedTool, analysis) {
    const toolObj = TOOLS.find((t) => t.id === selectedTool);
    const activeB1 = analysis.isCalmed;
    const activeR1 = !analysis.isCalmed;

    // 依工具動態決定高亮樣式
    const r1Class = activeR1 ? "cld-active cld-pulse" : "cld-dim";
    const b1Class = "cld-active cld-pulse";
    const r2Class = "cld-dim";

    el.dynamicCldContainer.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1180 620" role="img" aria-label="簡化版系統動力學因果循環圖">
        <defs>
          <marker id="d-arrow-r1" viewBox="0 0 12 12" refX="10" refY="6" markerWidth="7.5" markerHeight="7.5" orient="auto-start-reverse">
            <path d="M 1 1.5 L 11 6 L 1 10.5 L 3.4 6 Z" fill="#DC2626"/>
          </marker>
          <marker id="d-arrow-b1" viewBox="0 0 12 12" refX="10" refY="6" markerWidth="7.5" markerHeight="7.5" orient="auto-start-reverse">
            <path d="M 1 1.5 L 11 6 L 1 10.5 L 3.4 6 Z" fill="#0284C7"/>
          </marker>
          <marker id="d-arrow-r2" viewBox="0 0 12 12" refX="10" refY="6" markerWidth="7.5" markerHeight="7.5" orient="auto-start-reverse">
            <path d="M 1 1.5 L 11 6 L 1 10.5 L 3.4 6 Z" fill="#7C3AED"/>
          </marker>
        </defs>

        <rect width="1180" height="620" rx="14" fill="#FFFFFF" stroke="#CBD5E1"/>

        <!-- R1 循環群組 -->
        <g class="${r1Class}">
          <path d="M 380 250 Q 335 190 275 155" fill="none" stroke="#DC2626" stroke-width="3" marker-end="url(#d-arrow-r1)"/>
          <path d="M 145 160 Q 110 215 115 270" fill="none" stroke="#DC2626" stroke-width="2.8" stroke-dasharray="6,4" marker-end="url(#d-arrow-r1)"/>
          <path d="M 115 350 Q 110 410 155 460" fill="none" stroke="#DC2626" stroke-width="2.8" stroke-dasharray="6,4" marker-end="url(#d-arrow-r1)"/>
          <path d="M 275 465 Q 340 415 380 335" fill="none" stroke="#DC2626" stroke-width="3" marker-end="url(#d-arrow-r1)"/>

          <circle cx="332" cy="195" r="12" fill="#FEF2F2" stroke="#DC2626" stroke-width="1.6"/>
          <text x="332" y="199" text-anchor="middle" font-size="13" font-weight="800" fill="#B91C1C">+</text>
          <circle cx="116" cy="215" r="12" fill="#FEF2F2" stroke="#DC2626" stroke-width="1.6" stroke-dasharray="3,2"/>
          <text x="116" y="219" text-anchor="middle" font-size="13" font-weight="800" fill="#B91C1C">−</text>
          <circle cx="118" cy="405" r="12" fill="#FEF2F2" stroke="#DC2626" stroke-width="1.6" stroke-dasharray="3,2"/>
          <text x="118" y="409" text-anchor="middle" font-size="13" font-weight="800" fill="#B91C1C">−</text>
          <circle cx="332" cy="408" r="12" fill="#FEF2F2" stroke="#DC2626" stroke-width="1.6"/>
          <text x="332" y="412" text-anchor="middle" font-size="13" font-weight="800" fill="#B91C1C">+</text>

          <rect x="110" y="95" width="185" height="62" rx="10" fill="#FFFFFF" stroke="#DC2626" stroke-width="2"/>
          <text x="202" y="122" text-anchor="middle" font-size="14" font-weight="800" fill="#0F172A">認知負荷與卡關</text>
          <text x="202" y="142" text-anchor="middle" font-size="10.5" fill="#64748B">Cognitive Load</text>

          <rect x="40" y="275" width="165" height="72" rx="10" fill="#FFFBEB" stroke="#D97706" stroke-width="2" stroke-dasharray="5,3"/>
          <text x="122" y="302" text-anchor="middle" font-size="14" font-weight="800" fill="#78350F">測驗表現</text>
          <text x="122" y="320" text-anchor="middle" font-size="10.5" fill="#92400E">Test Performance</text>
          <text x="122" y="336" text-anchor="middle" font-size="10" font-weight="700" fill="#C2410C">※ 理論假設</text>

          <rect x="115" y="462" width="185" height="62" rx="10" fill="#FFFFFF" stroke="#DC2626" stroke-width="2"/>
          <text x="207" y="489" text-anchor="middle" font-size="14" font-weight="800" fill="#0F172A">威脅感與挫敗感</text>
          <text x="207" y="509" text-anchor="middle" font-size="10.5" fill="#64748B">Perceived Threat</text>

          <circle cx="272" cy="308" r="20" fill="#FEF2F2" stroke="#DC2626" stroke-width="1.6"/>
          <text x="272" y="313" text-anchor="middle" font-size="13" font-weight="900" fill="#B91C1C">R1</text>
        </g>

        <!-- 核心節點 N1：考試焦慮 / 情緒張力 -->
        <g class="cld-active">
          <rect x="340" y="254" width="210" height="78" rx="12" fill="#FFF1F2" stroke="#BE123C" stroke-width="2.6"/>
          <text x="445" y="285" text-anchor="middle" font-size="15" font-weight="800" fill="#881337">考試焦慮／情緒張力</text>
          <text x="445" y="305" text-anchor="middle" font-size="11" fill="#9F1239">Exam Anxiety / Tension</text>
          <text x="445" y="322" text-anchor="middle" font-size="10.5" font-weight="700" fill="#BE123C">
            ${escapeHtml(state.preMood)}(${state.preIntensity}) ➔ ${escapeHtml(state.postMood)}(${state.postIntensity})
          </text>
        </g>

        <!-- B1 循環群組（依使用者選用的工具動態標示） -->
        <g class="${b1Class}">
          <path d="M 485 254 Q 535 165 620 130" fill="none" stroke="#0284C7" stroke-width="3.4" marker-end="url(#d-arrow-b1)"/>
          <path d="M 730 165 L 730 250" fill="none" stroke="#0284C7" stroke-width="3.4" marker-end="url(#d-arrow-b1)"/>
          <path d="M 620 293 L 554 293" fill="none" stroke="#0284C7" stroke-width="3.4" marker-end="url(#d-arrow-b1)"/>

          <!-- 覺察延遲 -->
          <rect x="492" y="182" width="84" height="20" rx="10" fill="#0284C7"/>
          <text x="534" y="196" text-anchor="middle" font-size="10" font-weight="700" fill="#FFFFFF">|| 覺察延遲</text>

          <circle cx="574" cy="158" r="12" fill="#F0F9FF" stroke="#0284C7" stroke-width="1.8"/>
          <text x="574" y="162" text-anchor="middle" font-size="13" font-weight="800" fill="#0369A1">+</text>
          <circle cx="730" cy="208" r="12" fill="#F0F9FF" stroke="#0284C7" stroke-width="1.8"/>
          <text x="730" y="212" text-anchor="middle" font-size="13" font-weight="800" fill="#0369A1">+</text>
          <circle cx="586" cy="293" r="12" fill="#F0F9FF" stroke="#0284C7" stroke-width="1.8"/>
          <text x="586" y="297" text-anchor="middle" font-size="13" font-weight="800" fill="#0369A1">−</text>

          <rect x="622" y="92" width="220" height="72" rx="11" fill="#E0F2FE" stroke="#0284C7" stroke-width="2.6"/>
          <text x="732" y="118" text-anchor="middle" font-size="13.5" font-weight="800" fill="#0C4A6E">使用充電工具：${escapeHtml(selectedTool)}</text>
          <text x="732" y="137" text-anchor="middle" font-size="10.5" fill="#0369A1">Use of Charging Tools (本次選擇)</text>
          <text x="732" y="153" text-anchor="middle" font-size="10" font-weight="700" fill="#0284C7">★ 已標示相關介入路徑</text>

          <rect x="622" y="254" width="216" height="70" rx="11" fill="#FFFFFF" stroke="#0284C7" stroke-width="2.2"/>
          <text x="730" y="283" text-anchor="middle" font-size="14" font-weight="800" fill="#0C4A6E">生理降溫與情緒平復</text>
          <text x="730" y="303" text-anchor="middle" font-size="10.5" fill="#0369A1">Physiological Calming</text>

          <circle cx="645" cy="222" r="20" fill="#E0F2FE" stroke="#0284C7" stroke-width="1.8"/>
          <text x="645" y="227" text-anchor="middle" font-size="13" font-weight="900" fill="#0369A1">B1</text>
        </g>

        <!-- R2 循環群組（理論假設） -->
        <g class="${r2Class}">
          <path d="M 842 128 Q 975 135 1030 220" fill="none" stroke="#7C3AED" stroke-width="2.6" stroke-dasharray="6,4" marker-end="url(#d-arrow-r2)"/>
          <path d="M 1035 296 Q 1040 410 995 480" fill="none" stroke="#7C3AED" stroke-width="2.6" stroke-dasharray="6,4" marker-end="url(#d-arrow-r2)"/>
          <path d="M 780 495 Q 580 485 488 336" fill="none" stroke="#7C3AED" stroke-width="2.6" stroke-dasharray="6,4" marker-end="url(#d-arrow-r2)"/>

          <circle cx="962" cy="152" r="12" fill="#FAF5FF" stroke="#7C3AED" stroke-width="1.6" stroke-dasharray="3,2"/>
          <text x="962" y="156" text-anchor="middle" font-size="13" font-weight="800" fill="#6D28D9">+</text>
          <circle cx="1032" cy="392" r="12" fill="#FAF5FF" stroke="#7C3AED" stroke-width="1.6" stroke-dasharray="3,2"/>
          <text x="1032" y="396" text-anchor="middle" font-size="13" font-weight="800" fill="#6D28D9">−</text>
          <circle cx="615" cy="450" r="12" fill="#FAF5FF" stroke="#7C3AED" stroke-width="1.6" stroke-dasharray="3,2"/>
          <text x="615" y="454" text-anchor="middle" font-size="13" font-weight="800" fill="#6D28D9">−</text>

          <rect x="920" y="224" width="215" height="70" rx="11" fill="#FAF5FF" stroke="#7C3AED" stroke-width="2" stroke-dasharray="5,3"/>
          <text x="1027" y="251" text-anchor="middle" font-size="14" font-weight="800" fill="#4C1D95">外部工具依賴傾向</text>
          <text x="1027" y="270" text-anchor="middle" font-size="10.5" fill="#6D28D9">Tool Dependency (理論假設)</text>

          <rect x="782" y="460" width="215" height="70" rx="11" fill="#FAF5FF" stroke="#7C3AED" stroke-width="2" stroke-dasharray="5,3"/>
          <text x="889" y="487" text-anchor="middle" font-size="14" font-weight="800" fill="#4C1D95">自主調節自我效能</text>
          <text x="889" y="506" text-anchor="middle" font-size="10.5" fill="#6D28D9">Autonomous Self-Efficacy (理論假設)</text>

          <circle cx="888" cy="378" r="20" fill="#FAF5FF" stroke="#7C3AED" stroke-width="1.6" stroke-dasharray="4,3"/>
          <text x="888" y="383" text-anchor="middle" font-size="13" font-weight="900" fill="#6D28D9">R2</text>
        </g>

        <!-- 底部簡明圖例 -->
        <text x="40" y="588" font-size="12" fill="#334155" font-weight="600">
          圖例：＋ 同向變化 ｜ − 反向變化 ｜ 實線：本系統設計機制 ｜ 虛線：尚未經實證驗證之理論假設（測驗表現、R2 工具依賴）
        </text>
      </svg>
    `;

    el.cldNarrative.innerHTML = `
      <strong>本次工具對應的系統機制說明（僅供理論理解，非已證實因果）：</strong>
      <ul>
        <li><strong>選用工具（${escapeHtml(selectedTool)}）</strong>：${escapeHtml(toolObj.mechanismNote)}</li>
        <li><strong>R1 與 B1 的動態</strong>：${
          activeB1
            ? "從充電前後狀態來看，目前傾向符合 B1 平衡循環的舒緩方向；但仍需注意這只是單次自我回報，不代表已證實工具一定能改變測驗表現。"
            : "充電後仍保有負向張力，代表 R1 焦慮或挫折循環可能仍在運作，或 B1 平衡效果有時間延遲，建議換一種工具或尋求大人陪伴。"
        }</li>
        <li><strong>R2 工具依賴提醒（理論假設）</strong>：長期依賴外部工具可能降低自主調節信心（此為理論假設，尚未經實證驗證），因此我們鼓勵把方法記在心裡、慢慢內化成自己的能力。</li>
      </ul>
    `;
  }

  // =========================================================
  // localStorage 匿名紀錄管理
  // =========================================================
  function loadRecords() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveAnonymousRecord(record) {
    const records = loadRecords();
    records.unshift(record);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records.slice(0, 50)));
  }

  function renderHistory() {
    const records = loadRecords();
    el.historyCountBadge.textContent = `共 ${records.length} 筆`;

    if (records.length === 0) {
      el.historyList.innerHTML = `<p class="empty-hint">目前還沒有充電紀錄，完成一次打卡後就會出現在這裡喔！</p>`;
      return;
    }

    el.historyList.innerHTML = records
      .map((r) => {
        const preEmoji = getMoodObj(r.preMood).emoji;
        const postEmoji = getMoodObj(r.postMood).emoji;
        const timeStr = formatTime(r.timestamp);
        const tagCls = r.isCalmed ? "history-tag calm" : "history-tag keep";
        return `
          <div class="history-item">
            <div>
              <div>
                <strong>${preEmoji} ${escapeHtml(r.preMood)} (${r.preIntensity}/5)</strong>
                ➔ 使用「${escapeHtml(r.tool)}」➔
                <strong>${postEmoji} ${escapeHtml(r.postMood)} (${r.postIntensity}/5)</strong>
              </div>
              <div class="history-meta">匿名紀錄・${escapeHtml(timeStr)}</div>
            </div>
            <span class="${tagCls}">${escapeHtml(r.categoryLabel)}</span>
          </div>
        `;
      })
      .join("");
  }

  function renderBridgeStatus() {
    if (!el.bridgeStatusList) return;
    const status = window.ChargingStationBridge.getStatus();
    const items = Object.entries(status.skills).map(([name, connected]) => {
      return `<li><code>${escapeHtml(name)}</code>：${connected ? "✅ 已掛載外部 Skill" : "⚪ 預留插槽（使用內建介面）"}</li>`;
    });
    items.push(
      `<li><code>AI 模型提供者 (setAIProvider)</code>：${
        status.aiProviderConnected ? "✅ 已連接外部 AI 模型" : "⚪ 預留插槽（使用本地安全規則引擎）"
      }</li>`
    );
    el.bridgeStatusList.innerHTML = items.join("");
  }

  function resetFlow() {
    stopBreathingAnimation();
    state.preMood = null;
    state.preIntensity = null;
    state.tool = null;
    state.postMood = null;
    state.postIntensity = null;

    [el.preMoodGrid, el.postMoodGrid].forEach((grid) => {
      grid.querySelectorAll(".mood-btn").forEach((b) => {
        b.classList.remove("selected");
        b.setAttribute("aria-checked", "false");
      });
    });
    [el.preBatteryPicker, el.postBatteryPicker].forEach((picker) => {
      picker.querySelectorAll(".battery-btn").forEach((b) => {
        b.classList.remove("lit", "selected");
        b.setAttribute("aria-checked", "false");
      });
    });
    el.toolGrid.querySelectorAll(".tool-btn").forEach((b) => {
      b.classList.remove("selected");
      b.setAttribute("aria-checked", "false");
    });

    el.preIntensityText.textContent = "請點選電池";
    el.postIntensityText.textContent = "請點選電池";
    validateStepButtons();
    goToStep(1);
  }

  // =========================================================
  // 工具函式
  // =========================================================
  function getMoodObj(moodId) {
    return MOODS.find((m) => m.id === moodId) || MOODS[1];
  }

  function formatTime(isoStr) {
    try {
      const d = new Date(isoStr);
      return d.toLocaleString("zh-TW", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return isoStr;
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  init();
})();
