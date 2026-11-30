const API = (window.API_BASE_URL || "https://ai-football-prediction-system.onrender.com").replace(/\/$/, "");
const leagueEl = document.querySelector("#league");
const homeEl = document.querySelector("#home");
const awayEl = document.querySelector("#away");

async function getJSON(url) {
  const response = await fetch(url, {cache:"no-store"});
  let data;
  try { data = await response.json(); } catch { data = {}; }
  if (!response.ok) throw new Error(data.detail || `伺服器錯誤 (${response.status})`);
  return data;
}


const rosterCache = new Map();
let teamLogos = new Map();
let rosterGeneration = 0;
let predictionGeneration = 0;
const positionNames = {gk:"門將",def:"後衛／防守中場",mid:"中場",attack:"前鋒／邊鋒"};

async function getRoster(league, team) {
  const key = league + ":" + team;
  const cached = rosterCache.get(key);
  if (cached && Date.now() - cached.time < 300000) return cached.promise;
  const params = new URLSearchParams({league,team});
  const promise = getJSON(API + "/api/roster?" + params).then(data => {
    if (String(data.team_id) !== String(team) || !Array.isArray(data.players) || !data.players.length) {
      throw new Error("未取得可用球員資料");
    }
    return data;
  });
  rosterCache.set(key,{time:Date.now(),promise});
  promise.catch(() => { if(rosterCache.get(key)?.promise===promise) rosterCache.delete(key); });
  return promise;
}

function selectedMatch() {
  return {league:leagueEl.value, home:homeEl.value, away:awayEl.value};
}

function matchKey(m) {return [m.league,m.home,m.away].join(":");}

function invalidateMatch() {
  predictionGeneration++;
  document.querySelector("#dashboard").classList.add("hidden");
  document.querySelector("#loading").classList.add("hidden");
  document.querySelector("#analyze").disabled = false;
}

async function loadRosters() {
  const generation = ++rosterGeneration;
  const match = selectedMatch();
  let panel = document.querySelector("#squadPanel");
  if (!panel) {
    panel = document.createElement("section");
    panel.id = "squadPanel";
    panel.className = "card";
    panel.style.cssText = "margin:16px 0;padding:20px;line-height:1.6";
    document.querySelector("#loading").before(panel);
  }
  if (!match.league || !/^\d+$/.test(match.home) || !/^\d+$/.test(match.away)) {
    panel.hidden=true;
    return;
  }
  panel.hidden=false;
  panel.innerHTML = '<h2>球隊陣容</h2><p>ESPN 球員名單，非本場確認先發或傷兵名單。點擊球隊可展開查看。</p><div class="squadColumns"></div>';
  const columns=panel.querySelector(".squadColumns");
  const selections=[["home",homeEl.selectedOptions[0]?.text],["away",awayEl.selectedOptions[0]?.text]];
  await Promise.all(selections.map(async ([side,name])=>{
    const col=document.createElement("details");
    col.open=false;
    const heading=document.createElement("summary");
    heading.textContent=name+" · 載入中…";
    const body=document.createElement("div");
    col.append(heading,body);
    columns.append(col);
    try {
      const data=await getRoster(match.league,match[side]);
      if(generation!==rosterGeneration)return;
      heading.textContent=name+" · "+data.players.length+" 人";
      const meta=document.createElement("small");
      meta.textContent="來源：ESPN · "+(data.season?"賽季："+data.season+" · ":"")+"取得："+new Date(data.retrieved_at).toLocaleString("zh-TW");
      body.append(meta);
      const list=document.createElement("div");
      list.className="squad-list";
      for(const player of data.players){
        const row=document.createElement("div");
        row.className="squad-player";
        const number=document.createElement("span");
        number.className="squad-number";
        number.textContent=player.jersey||"—";
        const info=document.createElement("span");
        info.textContent=player.name+" · "+(positionNames[player.category]||player.position||"位置未提供")+(player.age!=null?" · "+player.age+" 歲":"");
        row.append(number,info);
        list.append(row);
      }
      body.append(list);
    } catch(error) {
      if(generation!==rosterGeneration)return;
      heading.textContent=name+" · 名單暫不可用";
      body.textContent=error.message+"。仍可使用傷兵手動輸入及比分預測。";
    }
  }));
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
  invalidateMatch();
  const requestedLeague=leagueEl.value;
  homeEl.innerHTML = `<option value="">載入球隊中…</option>`;
  awayEl.innerHTML = `<option value="">載入球隊中…</option>`;
  loadRosters();
  try {
    const data = await getJSON(`${API}/api/teams?league=${encodeURIComponent(leagueEl.value)}`);
    if(requestedLeague!==leagueEl.value)return;
    teamLogos = new Map(data.teams.map(team=>[String(team.id),team.logo]));
    const options = data.teams.map(team => `<option value="${team.id}">${escapeHTML(team.name)}</option>`).join("");
    homeEl.innerHTML = options;
    awayEl.innerHTML = options;
    if (data.teams.length > 1) awayEl.selectedIndex = 1;
    setNotice(`${data.league} · ${data.season} 賽季 · 已載入 ${data.count} 支球隊（ESPN）`);
    loadRosters();
  } catch (error) {
    if(requestedLeague!==leagueEl.value)return;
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
[homeEl,awayEl].forEach(el=>el.addEventListener("change",()=>{invalidateMatch();loadRosters();}));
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
  if(homeEl.value===awayEl.value)return showPageError("主隊與客隊不能相同。");
  const generation=++predictionGeneration;
  const match=selectedMatch();
  document.querySelector("#analyze").disabled=true;
  document.querySelector("#loading").classList.remove("hidden");
  document.querySelector("#dashboard").classList.add("hidden");
  try {
    const url = `${API}/api/predict?league=${encodeURIComponent(leagueEl.value)}&home=${encodeURIComponent(homeEl.value)}&away=${encodeURIComponent(awayEl.value)}`;
    const data = await getJSON(url);
    if(generation===predictionGeneration && matchKey(match)===matchKey(selectedMatch())){render(data,match);setNotice("分析完成 · 資料狀態請見下方");document.querySelector("#dashboard").scrollIntoView({behavior:"smooth",block:"start"});}
  } catch (error) {
    if(generation===predictionGeneration)showPageError(`查詢失敗：${error.message}`);
  } finally {
    if(generation===predictionGeneration){document.querySelector("#loading").classList.add("hidden");document.querySelector("#analyze").disabled=false;}
  }
}

function setCrest(id, teamId, name){
  const node=document.querySelector(id);
  node.classList.remove("has-logo");
  node.textContent=name.charAt(0).toUpperCase();
  const url=teamLogos.get(String(teamId));
  if(typeof url!=="string")return;
  try{
    const safe=new URL(url);
    if(safe.protocol!=="https:"||!/(^|\.)espncdn\.com$|(^|\.)espn\.com$/i.test(safe.hostname))return;
    const image=document.createElement("img");
    image.alt=name+" 隊徽";
    image.decoding="async";
    image.addEventListener("error",()=>{if(node.contains(image)){node.classList.remove("has-logo");node.textContent=name.charAt(0).toUpperCase();}});
    node.classList.add("has-logo");
    node.replaceChildren(image);
    image.src=safe.href;
  }catch{}
}

function renderBase(data) {
  const old=document.querySelector('#v5Analytics'); if(old)old.remove();
  const section=document.createElement('section');section.id='v5Analytics';section.className='card';
  const a=data.prediction.analysis_v5, xg=data.prediction.expected_goals;
  section.innerHTML='<h2>實力與歷史分析</h2>';
  if(a){
    const b=a.backtest;
    const pct=v=>v==null?'無資料':`${v}%`;
    section.innerHTML+=`<p>${escapeHTML(data.data_status?.history || '')}</p><p>實際分析期間：${escapeHTML(a.history_start?.slice(0,10) || '未提供')} 至 ${escapeHTML(a.history_end?.slice(0,10) || '未提供')}</p>`;
    section.innerHTML+=`<p>賽事內 Elo：${escapeHTML(data.home.name)} ${a.elo[0]} / ${escapeHTML(data.away.name)} ${a.elo[1]}（樣本 ${a.samples.join(' / ')} 場）</p><p>近十場對手平均賽前 Elo：${a.opponent_elo.map(v=>v??'無資料').join(' / ')}</p><h3>近期交手（所選賽事）</h3>${a.h2h.map(m=>`<p>${escapeHTML(m.date.slice(0,10))} · ${escapeHTML(m.home_id==Number(homeEl.value)?data.home.name:data.away.name)} 主場 ${escapeHTML(m.score)}</p>`).join('')||'<p>可用歷史無交手</p>'}<h3>Elo-Poisson 基準模型歷史回測</h3><p>歷史 ${a.history_count} 場；測試 ${b.n} 場；勝和負 ${pct(b.outcome)}；精確比分 ${pct(b.exact)}；前五比分 ${pct(b.top5)}；Log loss ${b.log_loss??'無資料'}</p><small>逐場使用賽前 Elo；雙方至少十場後才納入測試。此為 Elo 基準模型回測，不是完整傷兵或 V5 混合模型的準確率。Elo 僅在同一賽事內比較。</small>`;
  }else section.innerHTML+='<p>歷史分析暫不可用：'+escapeHTML(data.data_status?.history || '後端尚未提供歷史資料狀態')+'</p>';
  if(Array.isArray(xg)&&xg.every(v=>Number.isFinite(Number(v))&&Number(v)>0)){
    const prob=(l,k)=>{let p=Math.exp(-l);for(let i=1;i<=k;i++)p*=l/i;return p;};
    let table='<h3>比分機率熱力圖</h3><p>列：主隊進球；欄：客隊進球。僅顯示 0–5 球。</p><table class="heat-table"><tr><th>主/客</th>'+Array.from({length:6},(_,i)=>`<th>${i}</th>`).join('')+'</tr>';
    for(let i=0;i<6;i++){table+=`<tr><th>${i}</th>`;for(let j=0;j<6;j++){const v=prob(Number(xg[0]),i)*prob(Number(xg[1]),j);table+=`<td style="background:rgba(23,98,71,${Math.min(.86,.06+v*6)});color:${v>.09?'#fff':'#17251f'}">${(v*100).toFixed(1)}%</td>`;}table+='</tr>';}section.innerHTML+=table+'</table>';
  }
  document.querySelector('#dashboard').append(section);
  document.querySelector("#dashboard").classList.remove("hidden");
  const home = data.home, away = data.away, prediction = data.prediction;
  document.querySelector("#competition").textContent = `${data.league_name} · ${data.season}`;
  document.querySelector("#homeName").textContent = home.name;
  document.querySelector("#awayName").textContent = away.name;
  setCrest("#homeCrest",homeEl.value,home.name);
  setCrest("#awayCrest",awayEl.value,away.name);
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
    const profiles = prediction.profiles || [];
    details.innerHTML = '<div><h3>最可能的五種比分</h3>' + prediction.top_scores.map(s => `<div class="score-row"><b>${escapeHTML(s.score)}</b><div class="bar"><i style="width:${Math.max(0,Math.min(100,Number(s.probability)))}%"></i></div><span>${Number(s.probability)}%</span></div>`).join("") + '</div><div><h3>預測依據</h3>' + profiles.map((p,i)=>`<div class="profile-row"><b>${escapeHTML(i===0?home.name:away.name)}</b>排名 ${escapeHTML(p.rank??"未取得")} · 攻擊率 ${Number(p.attack)} · 失球率 ${Number(p.concede)}<br>估計積分 ${Number(p.ppg)} 分/場 · 主客場樣本 ${Number(p.venue_matches)} 場<br><small>${escapeHTML(p.source)}</small></div>`).join("") + '</div>';
    explanation.after(details);
  }
  document.querySelector("#factors").innerHTML = prediction.factors.map(item => `<div class="factor"><div class="factor-line"><span>${escapeHTML(item.name)}</span><b>${item.value}</b></div><div class="bar"><i style="width:${item.value}%"></i></div></div>`).join("");
  document.querySelector("#dataStatus").innerHTML = Object.entries(data.data_status).map(([key, value]) => `<div class="status-item"><span>${escapeHTML(key)}</span><b class="ok">${escapeHTML(value)}</b></div>`).join("");
}


// V4: manual FotMob reference, never claims an automatic injury feed.
function render(data, match) {
  renderBase(data);
  document.querySelector('#injuryEditorV4')?.remove();
  const panel=document.createElement('section');
  panel.id='injuryEditorV4';
  panel.className='card';
  const xg=data.prediction.expected_goals;
  panel.innerHTML=`<h2>陣容情境模擬</h2><p>請依 <a href="https://www.fotmob.com/" target="_blank" rel="noopener noreferrer">FotMob</a> 所選比賽的缺席名單，從球員清單選擇或手動輸入。非自動同步。未輸入不代表無傷兵。</p><p>基準預測已包含近期表現，額外調整可能重複計入既有傷病影響。</p><div class="v4rows"></div><div class="injury-actions"><button type="button" class="v4add">新增缺席球員</button><button type="button" class="v4apply">重新計算勝率</button><button type="button" class="v4reset">清除傷兵</button></div><div class="v4summary" aria-live="polite"></div>`;
  document.querySelector('.prediction').after(panel);
  const rows=panel.querySelector('.v4rows'), summary=panel.querySelector('.v4summary');
  if(!Array.isArray(xg)||xg.length!==2||!xg.every(v=>Number.isFinite(v)&&v>0)){
    summary.textContent='後端未回傳 V3 預期進球，請先部署 V3 main.py。不可用假資料計算。';
    panel.querySelectorAll('button').forEach(b=>b.disabled=true);return;
  }
  function add(){
    const row=document.createElement('div');

    row.innerHTML=`<select aria-label="球隊" class="side"><option value="home">${escapeHTML(data.home.name)}</option><option value="away">${escapeHTML(data.away.name)}</option></select><select class="rosterChoice" aria-label="選擇球員"><option value="">手動輸入球員</option></select><input class="player" aria-label="球員姓名" placeholder="球員姓名" maxlength="80"><select class="role" aria-label="主力程度"><option value="">選擇主力程度</option><option value="0.18">核心主力</option><option value="0.10">固定先發</option><option value="0.05">輪換球員</option><option value="0.02">替補球員</option></select><select class="position" aria-label="位置"><option value="">選擇位置</option><option value="attack">前鋒／邊鋒</option><option value="mid">中場</option><option value="def">後衛／防守中場</option><option value="gk">門將</option></select><select class="status" aria-label="缺席狀態"><option value="1">傷病缺席</option><option value="1.0">停賽</option><option value="0.5">出戰存疑</option></select><button type="button">移除</button>`;
    row.querySelector('button').onclick=()=>{row.remove();summary.textContent='名單已變更，請重新計算。';};
    row.addEventListener('input',()=>summary.textContent='名單已變更，請重新計算。');
    rows.append(row);
    const sideField=row.querySelector(".side");
    const choice=row.querySelector(".rosterChoice");
    const playerField=row.querySelector(".player");
    const posField=row.querySelector(".position");
    const roleField=row.querySelector(".role");
    let selectionGeneration=0;
    let playerMap=new Map();
    async function populate(){
      const generation=++selectionGeneration;
      const side=sideField.value;
      choice.replaceChildren(new Option("手動輸入球員",""));
      playerMap=new Map();
      playerField.value="";
      posField.value="";
      roleField.value="";
      choice.disabled=true;
      try{
        const squad=await getRoster(match.league,match[side]);
        if(generation!==selectionGeneration||!row.isConnected)return;
        playerMap=new Map(squad.players.map(p=>[String(p.id),p]));
        for(const p of squad.players)choice.add(new Option((p.jersey?p.jersey+" · ":"")+p.name+" · "+(positionNames[p.category]||p.position||"位置未知"),String(p.id)));
      }catch(error){
        if(generation===selectionGeneration&&row.isConnected)choice.options[0].text="名單暫不可用，請手動輸入";
      }finally{if(generation===selectionGeneration)choice.disabled=false;}
    }
    sideField.addEventListener("change",populate);
    choice.addEventListener("change",()=>{
      const player=playerMap.get(choice.value);
      playerField.value=player?.name||"";
      posField.value=player?.category||"";
      roleField.value="";
      summary.textContent="請確認球員位置、主力程度及缺席狀態，再重新計算。";
    });
    playerField.addEventListener("input",()=>{if(choice.value&&playerMap.get(choice.value)?.name!==playerField.value)choice.value="";});
    populate();
  }
  function apply(){
    const effects={home:{attack:0,def:0},away:{attack:0,def:0}}, names=new Set(), lists={home:[],away:[]};
    for(const row of rows.children){
      const get=k=>row.querySelector('.'+k);const side=get('side').value,name=get('player').value.trim();
      if(!name){summary.textContent='請填寫所有球員姓名，或移除空白列。';return;}
      const key=side+':'+name.toLowerCase();if(names.has(key)){summary.textContent='同一球員不可重複輸入。';return;}names.add(key);
      if(!get("role").value||!get("position").value){summary.textContent="請確認每位球員的主力程度與位置。";return;}
      const w=Number(get('role').value)*Number(get('status').value),pos=get('position').value;
      effects[side].attack+=w*(pos==='attack'?1:pos==='mid'?.65:0);
      effects[side].def+=w*(pos==='def'||pos==='gk'?1:pos==='mid'?.35:0);
      lists[side].push({player:name,status:get('status').selectedOptions[0].text,reason:get('role').selectedOptions[0].text+'／'+get('position').selectedOptions[0].text});
    }
    const cap=v=>Math.min(.45,v), clamp=v=>Math.max(.15,Math.min(5,v));
    const h=clamp(xg[0]*Math.exp(-cap(effects.home.attack)+cap(effects.away.def))),a=clamp(xg[1]*Math.exp(-cap(effects.away.attack)+cap(effects.home.def)));
    function distribution(l){const p=[Math.exp(-l)];for(let i=1;i<16;i++)p.push(p[i-1]*l/i);return p;}
    const hp=distribution(h),ap=distribution(a), scores=[], totals=[0,0,0];
    hp.forEach((p,i)=>ap.forEach((q,j)=>{const v=p*q;scores.push({i,j,v});totals[i>j?0:i===j?1:2]+=v;}));
    const total=totals.reduce((x,y)=>x+y,0); scores.sort((x,y)=>y.v-x.v);
    const pct=totals.map(v=>Math.round(v/total*1000)/10);pct[2]=Math.round((100-pct[0]-pct[1])*10)/10;
    const adjusted=JSON.parse(JSON.stringify(data));const p=adjusted.prediction;
    Object.assign(p,{expected_goals:[h,a],home_win:pct[0],draw:pct[1],away_win:pct[2],score_home:scores[0].i,score_away:scores[0].j,top_scores:scores.slice(0,5).map(s=>({score:`${s.i} : ${s.j}`,probability:Math.round(s.v/total*1000)/10})),explanation:`基準預期進球 ${xg[0]} : ${xg[1]} → 修正後 ${h.toFixed(2)} : ${a.toFixed(2)}。手動傷兵情境，權重未經回測。`});
    adjusted.home.injuries=lists.home;adjusted.away.injuries=lists.away;
    adjusted.data_status.injuries=names.size?'使用者手動輸入（FotMob 參考，未獨立驗證）':'未輸入傷兵；不代表沒有傷兵';
    adjusted.data_status.model='V5 手動傷兵情境 Poisson（未校準）';
    renderBase(adjusted);
    const base=data.prediction;
    summary.textContent=`基準 → 修正：主勝 ${base.home_win}% → ${pct[0]}%；和局 ${base.draw}% → ${pct[1]}%；客勝 ${base.away_win}% → ${pct[2]}%。已輸入 ${names.size} 人。`;
  }
  panel.querySelector('.v4add').onclick=add;
  panel.querySelector('.v4apply').onclick=apply;
  panel.querySelector('.v4reset').onclick=()=>{rows.replaceChildren();renderBase(data);summary.textContent='已恢復基準預測；未輸入傷兵不代表沒有傷兵。';};
  summary.textContent='基準預測尚未加入手動傷兵修正。';
}
loadLeagues();

document.querySelector("#uiVersion").textContent="· UI 5.5";
