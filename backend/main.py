import math
import os
from datetime import datetime, timezone
from typing import Any

import httpx
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI(title="AI Football Prediction API", version="5.2.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("CORS_ORIGINS", "*").split(","),
    allow_credentials=False,
    allow_methods=["GET"],
    allow_headers=["*"],
)

CURRENT_SEASON = datetime.now(timezone.utc).year - (datetime.now(timezone.utc).month < 7)
BASE_URL = "https://site.api.espn.com/apis/site/v2/sports/soccer"

LEAGUES = {
    "EPL": {"name": "英格蘭超級聯賽", "api_name": "Premier League", "id": "eng.1"},
    "LaLiga": {"name": "西班牙甲級聯賽", "api_name": "La Liga", "id": "esp.1"},
    "SerieA": {"name": "義大利甲級聯賽", "api_name": "Serie A", "id": "ita.1"},
    "Bundesliga": {"name": "德國甲級聯賽", "api_name": "Bundesliga", "id": "ger.1"},
    "Ligue1": {"name": "法國甲級聯賽", "api_name": "Ligue 1", "id": "fra.1"},
    "UCL": {"name": "歐洲冠軍聯賽", "api_name": "UEFA Champions League", "id": "uefa.champions"},
}


async def espn(path, **params):
    try:
        async with httpx.AsyncClient(timeout=25, follow_redirects=True) as client:
            r = await client.get(f"{BASE_URL}/{path}", params=params)
            r.raise_for_status()
            return r.json()
    except (httpx.HTTPError, ValueError) as exc:
        print(f"ESPN {path}: {type(exc).__name__}: {exc}", flush=True)
        raise HTTPException(502, "ESPN 資料暫時無法取得。")

@app.get("/")
def root():
    return {"service": "AI Football Prediction API", "source": "ESPN"}

@app.get("/api/health")
def health():
    return {"status": "ok", "source": "ESPN", "season": CURRENT_SEASON, "version": "5.2.0"}

@app.get("/api/leagues")
def leagues():
    return {"season": CURRENT_SEASON, "leagues": [{"id": k, "name": v["name"]} for k,v in LEAGUES.items()]}

@app.get("/api/teams")
async def teams(league: str = Query(...)):
    if league not in LEAGUES:
        raise HTTPException(400, "不支援的聯賽")
    comp = LEAGUES[league]
    data = await espn(f"{comp['id']}/teams", limit=1000)
    result = []
    for sport in data.get("sports", []):
        for competition in sport.get("leagues", []):
            for row in competition.get("teams", []):
                t = row.get("team", {})
                if t.get("id") and t.get("displayName"):
                    result.append({"id": int(t["id"]), "name": t["displayName"], "logo": next((x.get("href") for x in t.get("logos", [])), None)})
    result = sorted({t["id"]:t for t in result}.values(), key=lambda t:t["name"].casefold())
    if not result:
        raise HTTPException(502, "ESPN 未提供球隊名單")
    return {"league": comp["name"], "season": CURRENT_SEASON, "count": len(result), "teams": result, "source": "ESPN"}

def poisson(k: int, lam: float) -> float:
    return math.exp(-lam) * lam**k / math.factorial(k)


async def last_ten(team_id, league_id):
    matches = {}
    for season in (CURRENT_SEASON, CURRENT_SEASON - 1):
        data = await espn(f"{league_id}/teams/{team_id}/schedule", season=season)
        for event in data.get("events", []):
            c = next(iter(event.get("competitions", [])), {})
            if not c.get("status", event.get("status", {})).get("type", {}).get("completed"):
                continue
            sides = c.get("competitors", [])
            h = next((x for x in sides if x.get("homeAway") == "home"), None)
            a = next((x for x in sides if x.get("homeAway") == "away"), None)
            if not h or not a: continue
            try:
                def score(x):
                    v = x.get("score")
                    return int(float(v.get("value", v.get("displayValue")) if isinstance(v, dict) else v))
                hg, ag = score(h), score(a)
                hid, aid = int(h["team"]["id"]), int(a["team"]["id"])
            except (ValueError, TypeError, KeyError): continue
            if team_id not in (hid, aid): continue
            own, other = (hg, ag) if hid == team_id else (ag, hg)
            opp = a if hid == team_id else h
            matches[event["id"]] = {"date": event.get("date", ""), "competition": league_id, "opponent": opp["team"].get("displayName"), "venue": "主場" if hid == team_id else "客場", "score": f"{hg}-{ag}", "result": "W" if own>other else "D" if own==other else "L", "gf": own, "ga": other}
        if len(matches) >= 10: break
    all_rows = sorted(matches.values(), key=lambda x:x["date"], reverse=True)
    rows = all_rows[:10]
    if not rows: raise HTTPException(404, "ESPN 未提供近期完賽紀錄")
    form = [x["result"] for x in rows]
    return {"form":form,"wins":form.count("W"),"draws":form.count("D"),"losses":form.count("L"),"goals_for":sum(x["gf"] for x in rows),"goals_against":sum(x["ga"] for x in rows),"matches":rows,"matches_found":len(rows), "history":all_rows}

async def _gather_team_data(home, away, league):
    import asyncio
    h,a = await asyncio.gather(last_ten(home,league),last_ten(away,league))
    return h,a,[],[]


async def standings(league_id):
    try:
        async with httpx.AsyncClient(timeout=15, follow_redirects=True) as client:
            r = await client.get(f"https://site.api.espn.com/apis/v2/sports/soccer/{league_id}/standings", params={"season":CURRENT_SEASON})
            r.raise_for_status()
            data = r.json()
        result = {}
        def walk(node):
            if not isinstance(node, dict): return
            for entry in node.get("standings", {}).get("entries", []):
                try:
                    stats = {x["name"]: float(x["value"]) for x in entry.get("stats", []) if isinstance(x.get("value"), (float,int))}
                    n = stats.get("gamesPlayed", 0)
                    if n > 0 and all(k in stats for k in ("points", "pointsFor", "pointsAgainst")):
                        result[int(entry["team"]["id"])] = {"n":n,"gf":stats["pointsFor"]/n,"ga":stats["pointsAgainst"]/n,"ppg":stats["points"]/n,"rank":stats.get("rank")}
                except (KeyError, ValueError, TypeError): continue
            for child in node.get("children", []): walk(child)
        walk(data)
        return result
    except (httpx.HTTPError, ValueError, TypeError, AttributeError): return {}

def profile(form, table, venue):
    def rates(rows):
        n=len(rows)
        # Shrink small samples toward a neutral baseline.
        return ((sum(x['gf'] for x in rows)+3*1.35)/(n+3), (sum(x['ga'] for x in rows)+3*1.35)/(n+3), (sum(3 if x['result']=='W' else 1 if x['result']=='D' else 0 for x in rows)+3*1.35)/(n+3))
    history=form['history']; recent=form['matches']
    rg,rd,rp=rates(recent)
    sg,sd,sp=rates(history)
    if table:
        n=table['n']; w=n/(n+5)
        sg=w*table['gf']+(1-w)*1.35
        sd=w*table['ga']+(1-w)*1.35
        sp=w*table['ppg']+(1-w)*1.35
    vg,vd,vp=rates([x for x in history if x['venue']==venue])
    return {"attack":round(.60*sg+.25*rg+.15*vg,3), "concede":round(.60*sd+.25*rd+.15*vd,3), "ppg":round(sp,3), "recent_ppg":round(rp,3), "rank":table.get('rank') if table else None, "source":"ESPN 積分表" if table else f"可用完賽紀錄（{len(history)} 場）", "venue_matches":sum(x['venue']==venue for x in history)}

def expected_goals(h,a):
    # Higher opponent concession increases expected goals. No team-name overrides.
    strength=max(-1.5,min(1.5,(h['ppg']-a['ppg'])/1.5))
    def clamp(x): return max(.15,min(5.0,x))
    return (clamp(h['attack']*a['concede']/1.35*1.10*math.exp(.22*strength)), clamp(a['attack']*h['concede']/1.35/1.10*math.exp(-.22*strength)))

# Competition-local Elo: chronological, no future information in backtest.
import time
from datetime import timedelta
_cache = {}

async def league_history(code):
    import asyncio
    now = datetime.now(timezone.utc)
    if code in _cache and time.monotonic()-_cache[code][0] < 900:
        return _cache[code][1]
    start = datetime(CURRENT_SEASON-1, 7, 1, tzinfo=timezone.utc)
    windows = []
    while start < now:
        end = min(start+timedelta(days=6), now)
        windows.append(f"{start:%Y%m%d}-{end:%Y%m%d}")
        start += timedelta(days=7)
    sem = asyncio.Semaphore(6)
    async with httpx.AsyncClient(timeout=8, follow_redirects=True) as client:
        async def request(window):
            async with sem:
                try:
                    r = await client.get(f"{BASE_URL}/{code}/scoreboard",
                                         params={"dates":window,"limit":100})
                    r.raise_for_status()
                    events = r.json().get("events")
                    if not isinstance(events,list) or len(events)>=100:
                        return None
                    return events
                except (httpx.HTTPError, ValueError, TypeError, AttributeError) as exc:
                    print(f"ESPN history {code} {window}: {exc}", flush=True)
                    return None
        groups = [windows[i:i+4] for i in range(0,len(windows),4)]
        async def fetch_group(group):
            span = group[0].split("-")[0]+"-"+group[-1].split("-")[1]
            events = await request(span)
            if events is not None:
                return [(span,events)]
            return list(zip(group,await asyncio.gather(*(request(w) for w in group))))
        batches = await asyncio.gather(*(fetch_group(g) for g in groups))
    rows = {}
    failed = []
    skipped = 0
    total = 0
    # Only use the contiguous suffix after the last failed interval.
    for batch in batches:
        for window, events in batch:
            total += 1
            if events is None:
                failed.append(window)
                rows.clear()
                continue
            for e in events:
                try:
                    c=e["competitions"][0]
                    status=(c.get("status") or e.get("status",{})).get("type",{})
                    if not status.get("completed"): continue
                    if status.get("name") not in ("STATUS_FULL_TIME","STATUS_FINAL") and status.get("id") not in ("3",3): continue
                    h=next(x for x in c["competitors"] if x["homeAway"]=="home")
                    a=next(x for x in c["competitors"] if x["homeAway"]=="away")
                    def sc(x):
                        v=x["score"]
                        return int(float(v.get("value",v.get("displayValue")) if isinstance(v,dict) else v))
                    if datetime.fromisoformat(e["date"].replace("Z","+00:00")) >= now: continue
                    rows[e["id"]]=(e["date"],int(h["team"]["id"]),int(a["team"]["id"]),sc(h),sc(a))
                except (KeyError,ValueError,TypeError,IndexError,StopIteration,AttributeError):
                    skipped += 1
    result=sorted(rows.values())
    coverage={"total":total,"success":total-len(failed),"failed":failed,"skipped":skipped}
    print(f"ESPN history {code}: {coverage}, matches={len(result)}",flush=True)
    payload=(result,coverage)
    if result:
        _cache[code]=(time.monotonic(),payload)
    return payload

def elo_analysis(rows, home, away):
    ratings={}; recent={}; h2h=[]; counts={}; correct=exact=top5=tested=0; loss=0.
    def rating(t): return ratings.get(t,1500.)
    def lambdas(h,a):
        d=max(-1.2,min(1.2,(rating(h)-rating(a))/400))
        return 1.48*math.exp(.55*d),1.18*math.exp(-.55*d)
    for date,h,a,hg,ag in rows:
        rh,ra=rating(h),rating(a)
        if counts.get(h,0)>=10 and counts.get(a,0)>=10:
            x,y=lambdas(h,a)
            cells=sorted([(poisson(i,x)*poisson(j,y),i,j) for i in range(12) for j in range(12)],reverse=True)
            probs=[sum(p for p,i,j in cells if (0 if i>j else 1 if i==j else 2)==k) for k in range(3)]
            actual=0 if hg>ag else 1 if hg==ag else 2
            correct+=max(range(3),key=lambda k:probs[k])==actual
            exact+=cells[0][1:]==(hg,ag);top5+=any((i,j)==(hg,ag) for _,i,j in cells[:5]);tested+=1
            loss-=math.log(max(1e-12,probs[actual]))
        recent.setdefault(h,[]).append(ra);recent.setdefault(a,[]).append(rh)
        if {h,a}=={home,away}: h2h.append(dict(date=date,score=f'{hg} : {ag}',home_id=h))
        expected=1/(1+10**((ra-rh-55)/400)); actual=1 if hg>ag else .5 if hg==ag else 0
        delta=20*(actual-expected);ratings[h]=rh+delta;ratings[a]=ra-delta
        counts[h]=counts.get(h,0)+1;counts[a]=counts.get(a,0)+1
    def avg(t):
        vals=recent.get(t,[])[-10:];return round(sum(vals)/len(vals)) if vals else None
    return dict(elo=[round(rating(home)),round(rating(away))],samples=[counts.get(home,0),counts.get(away,0)],opponent_elo=[avg(home),avg(away)],h2h=list(reversed(h2h[-5:])),history_count=len(rows),backtest=dict(n=tested,outcome=round(100*correct/tested,1) if tested else None,exact=round(100*exact/tested,1) if tested else None,top5=round(100*top5/tested,1) if tested else None,log_loss=round(loss/tested,3) if tested else None))

@app.get("/api/predict")
async def predict(league: str, home: int, away: int):
    if league not in LEAGUES:
        raise HTTPException(400, "不支援的聯賽代碼。")
    if home == away:
        raise HTTPException(400, "主隊與客隊不能相同。")

    comp = LEAGUES[league]
    # Validate IDs against the current season's actual competition team list.
    teams_payload = await teams(league)
    team_by_id = {row["id"]: row["name"] for row in teams_payload["teams"]}
    if home not in team_by_id or away not in team_by_id:
        raise HTTPException(400, "所選球隊不屬於目前聯賽/賽季，請重新載入球隊清單。")

    home_name, away_name = team_by_id[home], team_by_id[away]
    home_form, away_form, home_injuries, away_injuries = await _gather_team_data(home, away, comp["id"])

    table = await standings(comp["id"])
    hs = profile(home_form, table.get(home), "主場")
    aws = profile(away_form, table.get(away), "客場")
    home_xg, away_xg = expected_goals(hs, aws)
    analysis = None
    history_status = "尚未取得歷史資料"
    try:
        history_rows, coverage = await league_history(comp['id'])
        history_status = f"歷史區間成功 {coverage['success']}/{coverage['total']}；失敗 {len(coverage['failed'])}；完賽 {len(history_rows)} 場"
        if coverage["failed"]:
            history_status += "；僅使用最後一次失敗後的連續可用區間"
        if coverage["skipped"]:
            history_status += f"；無法解析 {coverage['skipped']} 場，暫停 Elo 與回測"
        elif history_rows:
            candidate = elo_analysis(history_rows, home, away)
            if min(candidate["samples"]) >= 5:
                analysis = candidate
                analysis["coverage"] = coverage
                analysis["history_start"] = history_rows[0][0]
                analysis["history_end"] = history_rows[-1][0]
            else:
                history_status += f"；雙方樣本 {candidate['samples']}，不足 5 場"
        else:
            history_status += "；無可用完賽"
    except HTTPException as exc:
        history_status = f"歷史查詢失敗：{exc.detail}"
        print(history_status, flush=True)
    if analysis and min(analysis['samples']) >= 5:
        diff = (analysis['elo'][0]-analysis['elo'][1])/400
        opp = analysis['opponent_elo']
        difficulty = (opp[0]-opp[1])/400 if None not in opp else 0
        adjust = max(-.40,min(.40,.28*diff+.12*difficulty))
        home_xg=max(.15,min(5,home_xg*math.exp(adjust)))
        away_xg=max(.15,min(5,away_xg*math.exp(-adjust)))
    home_win = draw = away_win = 0.0
    scores = []
    for hg in range(16):
        for ag in range(16):
            probability = poisson(hg, home_xg) * poisson(ag, away_xg)
            scores.append((probability, hg, ag))
            if hg > ag: home_win += probability
            elif hg == ag: draw += probability
            else: away_win += probability
    total = home_win + draw + away_win
    scores.sort(reverse=True)
    best_probability, *best_score = scores[0]
    percentages = [round(home_win / total * 100), round(draw / total * 100), 0]
    percentages[2] = 100 - percentages[0] - percentages[1]
    top = [{"score": f"{h} : {a}", "probability": round(prob/total*100, 1)} for prob,h,a in scores[:5]]
    for f in (home_form, away_form): f.pop("history", None)
    return {
        "league_name": comp["name"],
        "season": CURRENT_SEASON,
        "home": {"name": home_name, "last10": home_form, "injuries": home_injuries},
        "away": {"name": away_name, "last10": away_form, "injuries": away_injuries},
        "prediction": {
            "home_win": percentages[0], "draw": percentages[1], "away_win": percentages[2],
            "score_home": best_score[0], "score_away": best_score[1],
            "confidence": None,
            "expected_goals": [round(home_xg,2), round(away_xg,2)],
            "top_scores": top,
            "profiles": [hs, aws],
            "analysis_v5": analysis,
            "explanation": (
                f"預期進球：{home_xg:.2f} : {away_xg:.2f}。以賽季攻防、近期表現及主客場數據估算；"
                "對手失球越多，本隊預期進球越高。比分為機率最高的單一結果，不等於勝率最高的結果。"
                "Elo 與對手強度在歷史樣本足夠時加入；傷兵可由前端手動修正；模型係數尚未校準。"
            ),
            "factors": [
                {"name": "賽季積分率差異（百分點）", "value": round(abs(hs['ppg']-aws['ppg'])/3*100)},
                {"name": "近期積分率差異（百分點）", "value": round(abs(hs['recent_ppg']-aws['recent_ppg'])/3*100)},
            ],
        },
        "data_status": {
            "teams": "ESPN 球隊名單（未獨立核對完整性）",
            "fixtures": "ESPN 最新可用完賽資料（所選賽事）",
            "standings": "ESPN 積分表；缺資料時以可用完賽紀錄替代，詳見分析",
            "injuries": "尚未驗證傷兵來源；不代表無傷兵，不納入預測",
            "model": "V5.2 Poisson + 賽事內 Elo（未校準）",
            "history": history_status,
            "retrieved_at": datetime.now(timezone.utc).isoformat(),
        },
    }


