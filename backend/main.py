import math
import os
from datetime import datetime, timezone
from typing import Any

import httpx
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI(title="AI Football Prediction API", version="2.0.0")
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
    except (httpx.HTTPError, ValueError):
        raise HTTPException(502, "ESPN 資料暫時無法取得。")

@app.get("/")
def root():
    return {"service": "AI Football Prediction API", "source": "ESPN"}

@app.get("/api/health")
def health():
    return {"status": "ok", "source": "ESPN", "season": CURRENT_SEASON}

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
    rows = sorted(matches.values(), key=lambda x:x["date"], reverse=True)[:10]
    if not rows: raise HTTPException(404, "ESPN 未提供近期完賽紀錄")
    form = [x["result"] for x in rows]
    return {"form":form,"wins":form.count("W"),"draws":form.count("D"),"losses":form.count("L"),"goals_for":sum(x["gf"] for x in rows),"goals_against":sum(x["ga"] for x in rows),"matches":rows,"matches_found":len(rows)}

async def _gather_team_data(home, away, league):
    import asyncio
    h,a = await asyncio.gather(last_ten(home,league),last_ten(away,league))
    return h,a,[],[]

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

    home_form_score = (home_form["wins"] * 3 + home_form["draws"]) / max(1, home_form["matches_found"] * 3)
    away_form_score = (away_form["wins"] * 3 + away_form["draws"]) / max(1, away_form["matches_found"] * 3)
    home_attack = home_form["goals_for"] / max(1, home_form["matches_found"])
    away_attack = away_form["goals_for"] / max(1, away_form["matches_found"])
    home_defence = home_form["goals_against"] / max(1, home_form["matches_found"])
    away_defence = away_form["goals_against"] / max(1, away_form["matches_found"])
    home_injury_penalty = min(0.30, len(home_injuries) * 0.035)
    away_injury_penalty = min(0.30, len(away_injuries) * 0.035)

    home_xg = max(0.20, min(3.5, 1.25 + 0.55 * (home_attack - away_defence) + 0.30 * (home_form_score - away_form_score) + 0.20 - home_injury_penalty))
    away_xg = max(0.20, min(3.5, 1.05 + 0.55 * (away_attack - home_defence) + 0.30 * (away_form_score - home_form_score) - away_injury_penalty))

    home_win = draw = away_win = 0.0
    best_probability, best_score = -1.0, (0, 0)
    for hg in range(8):
        for ag in range(8):
            probability = poisson(hg, home_xg) * poisson(ag, away_xg)
            if probability > best_probability:
                best_probability, best_score = probability, (hg, ag)
            if hg > ag:
                home_win += probability
            elif hg == ag:
                draw += probability
            else:
                away_win += probability
    total = home_win + draw + away_win
    percentages = [round(home_win / total * 100), round(draw / total * 100), round(away_win / total * 100)]
    # Ensure displayed integer probabilities add up to exactly 100.
    percentages[2] = 100 - percentages[0] - percentages[1]

    return {
        "league_name": comp["name"],
        "season": CURRENT_SEASON,
        "home": {"name": home_name, "last10": home_form, "injuries": home_injuries},
        "away": {"name": away_name, "last10": away_form, "injuries": away_injuries},
        "prediction": {
            "home_win": percentages[0], "draw": percentages[1], "away_win": percentages[2],
            "score_home": best_score[0], "score_away": best_score[1],
            "confidence": None,
            "explanation": (
                f"模型使用兩隊最近 {home_form['matches_found']} / {away_form['matches_found']} 場完賽紀錄、"
                f"平均進失球、主場優勢估算；傷兵未驗證，不納入模型。預期進球約為 {home_xg:.2f} : {away_xg:.2f}。"
                "此為課堂研究模型，並非投注建議。"
            ),
            "factors": [
                {"name": "近期積分率差異", "value": round(min(100, abs(home_form_score - away_form_score) * 100))},
                {"name": "進攻/防守差異", "value": round(min(100, abs(home_attack - away_defence) * 20))},
                {"name": "主場優勢", "value": 20},

            ],
        },
        "data_status": {
            "teams": "ESPN 球隊名單（未獨立核對完整性）",
            "fixtures": "ESPN 最新可用完賽資料（所選賽事）",
            "injuries": "尚未驗證傷兵來源；不代表無傷兵，不納入預測",
            "model": "Hybrid Poisson（研究原型，尚未以歷史賽季訓練/驗證）",
            "retrieved_at": datetime.now(timezone.utc).isoformat(),
        },
    }


