const API = "https://ai-football-prediction-system.onrender.com";

const $ = id => document.getElementById(id);
const leagueEl = $("league");
const homeEl = $("home");
const awayEl = $("away");

let currentData = null;
let injuryPlayers = [];

const version = document.createElement("div");
version.textContent = "AI Football Prediction V4.0";
version.style.cssText = "padding:12px;color:#60a5fa;font-weight:bold;text-align:center";
document.body.prepend(version);

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

function text(id, value) {
  if ($(id)) $(id).textContent = value;
}

function html(id, value) {
  if ($(id)) $(id).innerHTML = value;
}

async function getJSON(url) {
  const res = await fetch(url, {cache: "no-store"});
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.detail || `HTTP ${res.status}`);
  }
  return data;
}

function notice(message) {
  let el = $("pageNotice");
  if (!el) {
    el = document.createElement("p");
    el.id = "pageNotice";
    el.style.color = "#94a3b8";
    leagueEl.parentElement.appendChild(el);
  }
  el.textContent = message;
}

async function loadLeagues() {
  try {
    const data = await getJSON(`${API}/api/leagues`);
    leagueEl.innerHTML = data.leagues.map(x =>
      `<option value="${escapeHTML(x.id)}">${escapeHTML(x.name)}</option>`
    ).join("");
    await loadTeams();
  } catch (error) {
    notice("聯賽載入失敗：" + error.message);
  }
}

async function loadTeams() {
  currentData = null;
  injuryPlayers = [];
  $("injuryEditorV4")?.remove();
  $("v4Details")?.remove();
  $("dashboard")?.classList.add("hidden");

  homeEl.innerHTML = "<option>載入中...</option>";
  awayEl.innerHTML = "<option>載入中...</option>";

  try {
    const data = await getJSON(
      `${API}/api/teams?league=${encodeURIComponent(leagueEl.value)}`
    );

    const options = data.teams.map(team =>
      `<option value="${escapeHTML(team.id)}">${escapeHTML(team.name)}</option>`
    ).join("");

    homeEl.innerHTML = options;
    awayEl.innerHTML = options;

    if (data.teams.length > 1) awayEl.selectedIndex = 1;

    notice(`ESPN · ${data.season} 賽季 · ${data.teams.length} 支球隊`);
  } catch (error) {
    homeEl.innerHTML = '<option value="">載入失敗</option>';
    awayEl.innerHTML = '<option value="">載入失敗</option>';
    notice("球隊載入失敗：" + error.message);
  }
}

function formHTML(form) {
  return (form || []).map(x =>
    `<b class="${x === "W" ? "win" : x === "D" ? "drawx" : "loss"}">${escapeHTML(x)}</b>`
  ).join("");
}

async function analyze() {
  if (!homeEl.value || !awayEl.value) {
    notice("請選擇主隊與客隊");
    return;
  }

  if (homeEl.value === awayEl.value) {
    notice("主隊與客隊不能相同");
    return;
  }

  $("loading")?.classList.remove("hidden");
  $("dashboard")?.classList.add("hidden");
  $("analyze").disabled = true;

  try {
    const params = new URLSearchParams({
      league: leagueEl.value,
      home: homeEl.value,
      away: awayEl.value
    });

    currentData = await getJSON(`${API}/api/predict?${params}`);
    injuryPlayers = [];

    renderBase(currentData);
    createInjuryPanel();
    notice("比賽資料載入成功 · V4.0");
  } catch (error) {
    notice("預測失敗：" + error.message);
  } finally {
    $("loading")?.classList.add("hidden");
    $("analyze").disabled = false;
  }
}

function setBar(id, value) {
  if ($(id)) $(id).style.width = `${value}%`;
}

function renderBase(data) {
  const home = data.home;
  const away = data.away;
  const p = data.prediction;

  $("dashboard")?.classList.remove("hidden");

  text("competition", `${data.league_name} · ${data.season}`);
  text("homeName", home.name);
  text("awayName", away.name);
  text("homeCrest", home.name[0]);
  text("awayCrest", away.name[0]);

  text("homeFormTitle", home.name);
  text("awayFormTitle", away.name);

  html("homeForm", formHTML(home.last10.form));
  html("awayForm", formHTML(away.last10.form));

  text("homeRecord",
    `${home.last10.wins} 勝 ${home.last10.draws} 和 ${home.last10.losses} 負 · ${home.last10.goals_for} 進球 / ${home.last10.goals_against} 失球`
  );

  text("awayRecord",
    `${away.last10.wins} 勝 ${away.last10.draws} 和 ${away.last10.losses} 負 · ${away.last10.goals_for} 進球 / ${away.last10.goals_against} 失球`
  );

  text("homeInjuryTitle", home.name);
  text("awayInjuryTitle", away.name);

  html("homeInjuries", "傷兵資料請使用 V4 手動輸入");
  html("awayInjuries", "傷兵資料請使用 V4 手動輸入");

  text("injuryUpdated", "FotMob 人工參考模式，非自動同步");

  updatePrediction(p);

  html("factors", (p.factors || []).map(item => `
    <div class="factor">
      <div class="factor-line">
        <span>${escapeHTML(item.name)}</span>
        <b>${escapeHTML(item.value)}</b>
      </div>
      <div class="bar">
        <i style="width:${Math.min(100, Math.max(0, Number(item.value) || 0))}%"></i>
      </div>
    </div>
  `).join(""));

  html("dataStatus",
    Object.entries(data.data_status || {}).map(([key, value]) =>
      `<div class="status-item">
        <span>${escapeHTML(key)}</span>
        <b>${escapeHTML(value)}</b>
      </div>`
    ).join("")
  );
}

function updatePrediction(p) {
  text("homeWin", `${p.home_win}%`);
  text("draw", `${p.draw}%`);
  text("awayWin", `${p.away_win}%`);

  setBar("homeBar", p.home_win);
  setBar("drawBar", p.draw);
  setBar("awayBar", p.away_win);

  text("score", `${p.score_home} - ${p.score_away}`);
  text("explanation", p.explanation || "");
  text("confidence", "統計模型 · V4.0");

  $("v4Details")?.remove();

  const panel = document.createElement("section");
  panel.id = "v4Details";
  panel.style.cssText =
    "padding:18px;margin:16px 0;border:1px solid #334155;border-radius:12px;line-height:1.8";

  let content = "<h2>最可能的五種比分</h2>";

  if (Array.isArray(p.top_scores)) {
    content += p.top_scores.slice(0, 5).map(s => `
      <div style="display:flex;align-items:center;gap:12px;margin:12px 0">
        <b style="min-width:60px">${escapeHTML(s.score)}</b>
        <div style="flex:1;background:#334155;height:10px;border-radius:6px">
          <div style="width:${Math.min(100, Number(s.probability)*4)}%;background:#3b82f6;height:10px;border-radius:6px"></div>
        </div>
        <span>${escapeHTML(s.probability)}%</span>
      </div>
    `).join("");
  } else {
    content += "<p>後端尚未回傳五種比分資料，請確認 Render 已部署 V3 main.py。</p>";
  }

  if (Array.isArray(p.expected_goals)) {
    content += `
      <h3>預期進球數</h3>
      <p>主隊：${escapeHTML(p.expected_goals[0])}</p>
      <p>客隊：${escapeHTML(p.expected_goals[1])}</p>
    `;
  }

  panel.innerHTML = content;

  if ($("explanation")) {
    $("explanation").after(panel);
  } else {
    $("dashboard").appendChild(panel);
  }
}

function createInjuryPanel() {
  $("injuryEditorV4")?.remove();

  const panel = document.createElement("section");
  panel.id = "injuryEditorV4";
  panel.style.cssText = `
    background:#111c30;
    color:#e2e8f0;
    padding:24px;
    margin:20px 0;
    border:1px solid #3b82f6;
    border-radius:16px;
    line-height:1.8;
  `;

  const fieldStyle = "padding:10px;background:#1e293b;color:white;border:1px solid #475569;border-radius:8px;width:100%;box-sizing:border-box";

  const buttonStyle = "padding:12px;background:#2563eb;color:white;border:0;border-radius:8px;cursor:pointer;margin:6px 4px";

  panel.innerHTML = `
    <h2 style="color:#60a5fa">V4.0 傷兵影響分析</h2>

    <p>參考 FotMob 最新傷兵名單，手動輸入缺席球員。</p>

    <a href="https://www.fotmob.com/"
       target="_blank"
       rel="noopener noreferrer"
       style="color:#60a5fa">
       開啟 FotMob 查詢傷兵
    </a>

    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin-top:16px">

      <div>
        <label>所屬球隊</label>
        <select id="injuryTeam" style="${fieldStyle}">
          <option value="home">${escapeHTML(currentData.home.name)}</option>
          <option value="away">${escapeHTML(currentData.away.name)}</option>
        </select>
      </div>

      <div>
        <label>球員姓名</label>
        <input id="injuryName" maxlength="80"
          placeholder="輸入球員姓名"
          style="${fieldStyle}">
      </div>

      <div>
        <label>主力程度</label>
        <select id="injuryRole" style="${fieldStyle}">
          <option value="0.18">核心主力</option>
          <option value="0.10">固定先發</option>
          <option value="0.05">輪換球員</option>
          <option value="0.02">替補球員</option>
        </select>
      </div>

      <div>
        <label>球員位置</label>
        <select id="injuryPosition" style="${fieldStyle}">
          <option value="attack">前鋒／邊鋒</option>
          <option value="mid">中場</option>
          <option value="def">後衛／防守中場</option>
          <option value="gk">門將</option>
        </select>
      </div>

      <div>
        <label>缺席狀態</label>
        <select id="injuryStatus" style="${fieldStyle}">
          <option value="1">傷病缺席</option>
          <option value="1.0">停賽</option>
          <option value="0.5">出戰存疑</option>
        </select>
      </div>

    </div>

    <button type="button" id="addInjury" style="${buttonStyle}">
      ＋ 新增球員
    </button>

    <button type="button" id="applyInjury" style="${buttonStyle}">
      重新計算勝率
    </button>

    <button type="button" id="resetInjury"
      style="${buttonStyle};background:#475569">
      清除全部傷兵
    </button>

    <h3>缺席球員名單</h3>
    <div id="injuryList"></div>

    <div id="injuryResult"
      style="background:#1e293b;padding:16px;border-radius:10px;margin-top:16px">
      尚未進行傷兵修正。
    </div>

    <small style="color:#94a3b8">
      傷兵權重為人工設定的研究模型參數，尚未經歷史回測。
      未輸入球員不代表沒有傷兵。
      傷病影響可能已部分反映於近期戰績。
    </small>
  `;

  $("dashboard").prepend(panel);

  $("addInjury").onclick = addInjury;
  $("applyInjury").onclick = applyInjuries;

  $("resetInjury").onclick = () => {
    injuryPlayers = [];
    renderInjuryList();
    renderBase(currentData);
    text("injuryResult", "已恢復基準預測");
  };

  renderInjuryList();

  if (!validExpectedGoals()) {
    text("injuryResult",
      "後端缺少預期進球資料，請先將 Render 更新至 V3 main.py。"
    );
  }
}

function validExpectedGoals() {
  const x = currentData?.prediction?.expected_goals;
  return Array.isArray(x) && x.length === 2 &&
    x.every(v => Number.isFinite(Number(v)) && Number(v) > 0);
}

function selectedLabel(id) {
  return $(id).selectedOptions[0].text;
}

function addInjury() {
  const name = $("injuryName").value.trim();
  const team = $("injuryTeam").value;

  if (!name) {
    alert("請輸入球員姓名");
    return;
  }

  if (injuryPlayers.some(p =>
    p.team === team && p.name.toLowerCase() === name.toLowerCase()
  )) {
    alert("這名球員已經新增");
    return;
  }

  injuryPlayers.push({
    name,
    team,
    role: Number($("injuryRole").value),
    roleLabel: selectedLabel("injuryRole"),
    position: $("injuryPosition").value,
    positionLabel: selectedLabel("injuryPosition"),
    status: Number($("injuryStatus").value),
    statusLabel: selectedLabel("injuryStatus")
  });

  $("injuryName").value = "";
  renderInjuryList();
  applyInjuries();
}

function renderInjuryList() {
  const list = $("injuryList");
  if (!list) return;

  list.replaceChildren();

  if (!injuryPlayers.length) {
    list.textContent = "尚未新增球員";
    return;
  }

  injuryPlayers.forEach((p, index) => {
    const row = document.createElement("div");

    row.style.cssText =
      "padding:12px;margin:8px 0;background:#1e293b;border-radius:8px";

    const teamName = p.team === "home"
      ? currentData.home.name
      : currentData.away.name;

    row.innerHTML = `
      <strong>${escapeHTML(p.name)}</strong>
      <br>
      ${escapeHTML(teamName)} ·
      ${escapeHTML(p.roleLabel)} ·
      ${escapeHTML(p.positionLabel)} ·
      ${escapeHTML(p.statusLabel)}
      <br>
    `;

    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "移除";
    remove.style.cssText =
      "background:#991b1b;color:white;padding:6px 12px;border:0;border-radius:6px;cursor:pointer";

    remove.onclick = () => {
      injuryPlayers.splice(index, 1);
      renderInjuryList();
      applyInjuries();
    };

    row.appendChild(remove);
    list.appendChild(row);
  });
}

function poissonDistribution(lambda) {
  const result = [Math.exp(-lambda)];

  for (let k = 1; k < 16; k++) {
    result.push(result[k - 1] * lambda / k);
  }

  return result;
}

function applyInjuries() {
  if (!currentData || !validExpectedGoals()) {
    text("injuryResult",
      "無法修正：後端未提供 V3 預期進球數據。"
    );
    return;
  }

  const base = currentData.prediction;

  if (!injuryPlayers.length) {
    renderBase(currentData);
    text("injuryResult", "目前為原始基準預測，尚未輸入傷兵。");
    return;
  }

  const effects = {
    home: {attack: 0, defense: 0},
    away: {attack: 0, defense: 0}
  };

  injuryPlayers.forEach(p => {
    const weight = p.role * p.status;

    if (p.position === "attack") {
      effects[p.team].attack += weight;
    }

    if (p.position === "mid") {
      effects[p.team].attack += weight * 0.65;
      effects[p.team].defense += weight * 0.35;
    }

    if (p.position === "def" || p.position === "gk") {
      effects[p.team].defense += weight;
    }
  });

  const cap = value => Math.min(0.45, value);
  const clamp = value => Math.max(0.15, Math.min(5, value));

  const homeBase = Number(base.expected_goals[0]);
  const awayBase = Number(base.expected_goals[1]);

  const homeXG = clamp(
    homeBase * Math.exp(
      -cap(effects.home.attack) +
      cap(effects.away.defense)
    )
  );

  const awayXG = clamp(
    awayBase * Math.exp(
      -cap(effects.away.attack) +
      cap(effects.home.defense)
    )
  );

  const hp = poissonDistribution(homeXG);
  const ap = poissonDistribution(awayXG);

  let homeWin = 0;
  let draw = 0;
  let awayWin = 0;

  const scores = [];

  for (let h = 0; h < 16; h++) {
    for (let a = 0; a < 16; a++) {
      const probability = hp[h] * ap[a];

      scores.push({h, a, probability});

      if (h > a) homeWin += probability;
      else if (h === a) draw += probability;
      else awayWin += probability;
    }
  }

  const total = homeWin + draw + awayWin;

  scores.sort((a, b) => b.probability - a.probability);

  const percent = x => Number((x / total * 100).toFixed(1));

  const hWin = percent(homeWin);
  const d = percent(draw);
  const aWin = Number((100 - hWin - d).toFixed(1));

  const updated = {
    ...base,
    home_win: hWin,
    draw: d,
    away_win: aWin,
    score_home: scores[0].h,
    score_away: scores[0].a,
    expected_goals: [
      homeXG.toFixed(2),
      awayXG.toFixed(2)
    ],
    top_scores: scores.slice(0, 5).map(s => ({
      score: `${s.h} : ${s.a}`,
      probability: percent(s.probability)
    })),
    explanation: `傷兵修正後預期進球：${homeXG.toFixed(2)} : ${awayXG.toFixed(2)}。根據缺席球員的主力程度及位置重新計算。`
  };

  updatePrediction(updated);

  const renderTeamInjuries = team => {
    const players = injuryPlayers.filter(p => p.team === team);

    if (!players.length) {
      return "尚未輸入傷兵，不代表沒有傷兵";
    }

    return players.map(p => `
      <div class="injury">
        <strong>${escapeHTML(p.name)}</strong>
        · ${escapeHTML(p.roleLabel)}
        · ${escapeHTML(p.positionLabel)}
        · ${escapeHTML(p.statusLabel)}
      </div>
    `).join("");
  };

  html("homeInjuries", renderTeamInjuries("home"));
  html("awayInjuries", renderTeamInjuries("away"));

  text("injuryUpdated",
    "傷兵名單由使用者參考 FotMob 手動輸入"
  );

  html("injuryResult", `
    <h3 style="color:#60a5fa">傷兵修正前後比較</h3>

    <p>主勝：${base.home_win}% → <strong>${hWin}%</strong></p>
    <p>和局：${base.draw}% → <strong>${d}%</strong></p>
    <p>客勝：${base.away_win}% → <strong>${aWin}%</strong></p>

    <hr>

    <p>原始預期進球：${homeBase.toFixed(2)} : ${awayBase.toFixed(2)}</p>

    <p>修正預期進球：${homeXG.toFixed(2)} : ${awayXG.toFixed(2)}</p>

    <p>原始比分：${base.score_home} : ${base.score_away}</p>

    <p>修正比分：
      <strong style="color:#60a5fa;font-size:22px">
        ${scores[0].h} : ${scores[0].a}
      </strong>
    </p>

    <p>已納入 ${injuryPlayers.length} 名缺席球員。</p>
  `);
}

leagueEl.addEventListener("change", loadTeams);
$("analyze").addEventListener("click", analyze);

[homeEl, awayEl].forEach(el => {
  el.addEventListener("change", () => {
    currentData = null;
    injuryPlayers = [];
    $("injuryEditorV4")?.remove();
    $("v4Details")?.remove();
    $("dashboard")?.classList.add("hidden");
  });
});

loadLeagues();
