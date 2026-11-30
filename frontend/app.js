const API = (window.API_BASE_URL || "http://127.0.0.1:8000").replace(/\/$/, "");
const leagueEl = document.querySelector("#league");
const homeEl = document.querySelector("#home");
const awayEl = document.querySelector("#away");

async function getJSON(url) {
  const response = await fetch(url);
  let data;
  try { data = await response.json(); } catch { data = {}; }
  if (!response.ok) throw new Error(data.detail || `伺服器錯誤 (${response.status})`);
  return data;
}

async function loadLeagues() {
  try {
    const data = await getJSON(`${API}/api/leagues`);
    leagueEl.innerHTML = data.leagues.map(x => `<option value="${x.id}">${x.name}</option>`).join("");
    await loadTeams();
  } catch (error) {
    showPageError(`無法載入聯賽：${error.message}`);
  }
}

async function loadTeams() {
  homeEl.innerHTML = `<option>載入球隊中…</option>`;
  awayEl.innerHTML = `<option>載入球隊中…</option>`;
  try {
    const data = await getJSON(`${API}/api/teams?league=${encodeURIComponent(leagueEl.value)}`);
    const options = data.teams.map(team => `<option value="${team.id}">${escapeHTML(team.name)}</option>`).join("");
    homeEl.innerHTML = options;
    awayEl.innerHTML = options;
    if (data.teams.length > 1) awayEl.selectedIndex = 1;
    setNotice(`${data.league} · ${data.season} 賽季 · 已載入 ${data.count} 支球隊（ESPN）`);
  } catch (error) {
    homeEl.innerHTML = `<option value="">球隊載入失敗</option>`;
    awayEl.innerHTML = `<option value="">球隊載入失敗</option>`;
    showPageError(`球隊清單載入失敗：${error.message}`);
  }
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
}
function setNotice(message) {
  let node = document.querySelector("#pageNotice");
  if (!node) {
    node = document.createElement("p");
    node.id = "pageNotice";
    node.className = "muted";
    leagueEl.parentElement.appendChild(node);
  }
  node.textContent = message;
}
function showPageError(message) {
  setNotice(message);
}

leagueEl.addEventListener("change", loadTeams);
document.querySelector("#analyze").addEventListener("click", analyze);

function formHTML(form) {
  return form.map(x => `<b class="${x === "W" ? "win" : x === "D" ? "drawx" : "loss"}">${x}</b>`).join("");
}
function injuriesHTML(items) {
  if (!items.length) return `<div class="injury">傷兵資料尚未驗證，不代表沒有傷兵；本次預測未納入傷兵</div>`;
  return items.map(x => `<div class="injury"><strong>${escapeHTML(x.player)}</strong> · ${escapeHTML(x.status)} · ${escapeHTML(x.reason)}</div>`).join("");
}
function setBar(id, value) { document.querySelector(id).style.width = `${value}%`; }

async function analyze() {
  if (!homeEl.value || !awayEl.value) return showPageError("請先確認主隊與客隊已成功載入。");
  document.querySelector("#loading").classList.remove("hidden");
  document.querySelector("#dashboard").classList.add("hidden");
  try {
    const url = `${API}/api/predict?league=${encodeURIComponent(leagueEl.value)}&home=${encodeURIComponent(homeEl.value)}&away=${encodeURIComponent(awayEl.value)}`;
    const data = await getJSON(url);
    render(data);
  } catch (error) {
    showPageError(`查詢失敗：${error.message}`);
  } finally {
    document.querySelector("#loading").classList.add("hidden");
  }
}

function render(data) {
  document.querySelector("#dashboard").classList.remove("hidden");
  const home = data.home, away = data.away, prediction = data.prediction;
  document.querySelector("#competition").textContent = `${data.league_name} · ${data.season}`;
  document.querySelector("#homeName").textContent = home.name;
  document.querySelector("#awayName").textContent = away.name;
  document.querySelector("#homeCrest").textContent = home.name[0];
  document.querySelector("#awayCrest").textContent = away.name[0];
  document.querySelector("#homeFormTitle").textContent = home.name;
  document.querySelector("#awayFormTitle").textContent = away.name;
  document.querySelector("#homeForm").innerHTML = formHTML(home.last10.form);
  document.querySelector("#awayForm").innerHTML = formHTML(away.last10.form);
  document.querySelector("#homeRecord").textContent = `${home.last10.wins} 勝 ${home.last10.draws} 和 ${home.last10.losses} 負 · ${home.last10.goals_for} 進球 / ${home.last10.goals_against} 失球（${home.last10.matches_found} 場）`;
  document.querySelector("#awayRecord").textContent = `${away.last10.wins} 勝 ${away.last10.draws} 和 ${away.last10.losses} 負 · ${away.last10.goals_for} 進球 / ${away.last10.goals_against} 失球（${away.last10.matches_found} 場）`;
  document.querySelector("#homeInjuryTitle").textContent = home.name;
  document.querySelector("#awayInjuryTitle").textContent = away.name;
  document.querySelector("#homeInjuries").innerHTML = injuriesHTML(home.injuries);
  document.querySelector("#awayInjuries").innerHTML = injuriesHTML(away.injuries);
  document.querySelector("#injuryUpdated").textContent = `資料取得時間：${new Date(data.data_status.retrieved_at).toLocaleString("zh-TW")} · ${data.data_status.injuries}`;
  document.querySelector("#homeWin").textContent = `${prediction.home_win}%`;
  document.querySelector("#draw").textContent = `${prediction.draw}%`;
  document.querySelector("#awayWin").textContent = `${prediction.away_win}%`;
  setBar("#homeBar", prediction.home_win);
  setBar("#drawBar", prediction.draw);
  setBar("#awayBar", prediction.away_win);
  document.querySelector("#confidence").textContent = prediction.top_scores ? `單一比分機率 ${prediction.top_scores[0].probability}%` : "研究原型";
  document.querySelector("#score").textContent = `${prediction.score_home} - ${prediction.score_away}`;
  const explanation = document.querySelector("#explanation");
  explanation.textContent = prediction.explanation;
  document.querySelector("#v3Details")?.remove();
  if (prediction.top_scores) {
    const details = document.createElement("div");
    details.id = "v3Details";
    details.style.cssText = "margin:16px 0;line-height:1.8";
    const profiles = prediction.profiles || [];
    details.innerHTML = `<h3>最可能的五種比分</h3>` + prediction.top_scores.map(s => `<div style="display:flex;gap:12px;align-items:center;margin:6px 0"><b style="min-width:60px">${escapeHTML(s.score)}</b><div style="flex:1;background:#233047;height:8px;border-radius:5px"><div style="width:${Number(s.probability)}%;background:#4386ec;height:8px;border-radius:5px"></div></div><span>${Number(s.probability)}%</span></div>`).join("") + `<h3>預測依據</h3>` + profiles.map((p,i)=>`<div><b>${escapeHTML(i===0?home.name:away.name)}</b> · 排名 ${p.rank??"未取得"} · 模型攻擊率 ${p.attack} · 失球率 ${p.concede} · 賽季積分率估計 ${p.ppg} 分/場 · 主客場樣本 ${p.venue_matches} 場<br><small>${escapeHTML(p.source)}</small></div>`).join("");
    explanation.after(details);
  }
  document.querySelector("#factors").innerHTML = prediction.factors.map(item => `<div class="factor"><div class="factor-line"><span>${escapeHTML(item.name)}</span><b>${item.value}</b></div><div class="bar"><i style="width:${item.value}%"></i></div></div>`).join("");
  document.querySelector("#dataStatus").innerHTML = Object.entries(data.data_status).map(([key, value]) => `<div class="status-item"><span>${escapeHTML(key)}</span><b class="ok">${escapeHTML(value)}</b></div>`).join("");
}

loadLeagues();
