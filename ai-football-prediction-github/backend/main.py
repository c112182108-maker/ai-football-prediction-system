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

API_KEY = os.getenv("API_FOOTBALL_KEY", "").strip()
BASE_URL = "https://v3.football.api-sports.io"
CURRENT_SEASON = int(os.getenv("FOOTBALL_SEASON", str(datetime.now().year)))

LEAGUES = {
    "EPL": {"name": "英格蘭超級聯賽", "api_name": "Premier League", "id": 39},
    "LaLiga": {"name": "西班牙甲級聯賽", "api_name": "La Liga", "id": 140},
    "SerieA": {"name": "義大利甲級聯賽", "api_name": "Serie A", "id": 135},
    "Bundesliga": {"name": "德國甲級聯賽", "api_name": "Bundesliga", "id": 78},
    "Ligue1": {"name": "法國甲級聯賽", "api_name": "Ligue 1", "id": 61},
    "UCL": {"name": "歐洲冠軍聯賽", "api_name": "UEFA Champions League", "id": 2},
}


def require_api_key():
    if not API_KEY:
        raise HTTPException(
            status_code=503,
            detail="後端尚未設定 API_FOOTBALL_KEY。請在部署平台的 Environment Variables 設定 API Key。",
        )


async def api_get(endpoint: str, params: dict[str, Any]) -> dict[str, Any]:
    require_api_key()
    try:
        async with httpx.AsyncClient(timeout=25) as client:
            response = await client.get(
                f"{BASE_URL}/{endpoint}",
                headers={"x-apisports-key": API_KEY},
                params=params,
            )
        if response.status_code == 204:
            return {"response": [], "results": 0, "errors": []}
        response.raise_for_status()
        payload = response.json()
    except httpx.HTTPStatusError as exc:
        code = exc.response.status_code
        if code in (401, 403):
            raise HTTPException(502, "API-Football 驗證失敗，請檢查 API Key 或方案權限。")
        if code == 429:
            raise HTTPException(429, "API-Football 請求次數已達限制，請稍後再試。")
        raise HTTPException(502, f"API-Football 回應錯誤（HTTP {code}）。")
    except httpx.RequestError:
        raise HTTPException(502, "目前無法連線至 API-Football，請稍後再試。")
    except ValueError:
        raise HTTPException(502, "API-Football 回傳的資料格式無法讀取。")

    errors = payload.get("errors")
    if errors:
        detail = "; ".join(str(v) for v in errors.values()) if isinstance(errors, dict) else str(errors)
        raise HTTPException(502, f"API-Football 資料錯誤：{detail}")
    return payload


@app.get("/")
def root():
    return {"service": "AI Football Prediction API", "version": "2.0.0", "docs": "/docs"}


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "api_key_configured": bool(API_KEY),
        "season": CURRENT_SEASON,
        "server_time": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/api/leagues")
def leagues():
    return {
        "season": CURRENT_SEASON,
        "leagues": [{"id": key, "name": value["name"]} for key, value in LEAGUES.items()],
    }


@app.get("/api/teams")
async def teams(league: str = Query(...)):
    if league not in LEAGUES:
        raise HTTPException(400, "不支援的聯賽代碼。")
    comp = LEAGUES[league]
    payload = await api_get("teams", {"league": comp["id"], "season": CURRENT_SEASON})
    rows = payload.get("response", [])
    result = [
        {
            "id": item["team"]["id"],
            "name": item["team"]["name"],
            "country": item["team"].get("country"),
            "logo": item["team"].get("logo"),
        }
        for item in rows
        if item.get("team", {}).get("id") and item.get("team", {}).get("name")
    ]
    result.sort(key=lambda team: team["name"].casefold())
    if not result:
        raise HTTPException(
            404,
            f"API-Football 沒有回傳 {comp['name']} {CURRENT_SEASON} 賽季的球隊。請確認方案是否支援此賽事/賽季。",
        )
    return {"league": comp["name"], "season": CURRENT_SEASON, "count": len(result), "teams": result, "source": "API-Football"}


def poisson(k: int, lam: float) -> float:
    return math.exp(-lam) * lam**k / math.factorial(k)


async def last_ten(team_id: int) -> dict[str, Any]:
    # Deliberately not restricted to one league: this returns the team's latest
    # completed matches across competitions, which is more useful for form.
    payload = await api_get(
        "fixtures",
        {"team": team_id, "last": 10, "status": "FT-AET-PEN", "timezone": "Asia/Taipei"},
    )
    matches = []
    form = []
    goals_for = goals_against = 0
    for item in payload.get("response", []):
        teams_data = item.get("teams", {})
        goals = item.get("goals", {})
        home_team, away_team = teams_data.get("home", {}), teams_data.get("away", {})
        home_goals, away_goals = goals.get("home"), goals.get("away")
        if home_goals is None or away_goals is None:
            continue
        is_home = home_team.get("id") == team_id
        scored, conceded = (home_goals, away_goals) if is_home else (away_goals, home_goals)
        outcome = "W" if scored > conceded else "D" if scored == conceded else "L"
        form.append(outcome)
        goals_for += scored
        goals_against += conceded
        matches.append({
            "date": item.get("fixture", {}).get("date"),
            "competition": item.get("league", {}).get("name"),
            "opponent": away_team.get("name") if is_home else home_team.get("name"),
            "venue": "主場" if is_home else "客場",
            "score": f"{home_goals}-{away_goals}",
            "result": outcome,
        })
    if not matches:
        raise HTTPException(404, f"球隊 ID {team_id} 目前沒有可用的近期完賽紀錄。")
    return {
        "form": form,
        "wins": form.count("W"),
        "draws": form.count("D"),
        "losses": form.count("L"),
        "goals_for": goals_for,
        "goals_against": goals_against,
        "matches": matches,
        "matches_found": len(matches),
    }


async def injuries(team_id: int, league_id: int) -> list[dict[str, Any]]:
    payload = await api_get(
        "injuries",
        {"team": team_id, "league": league_id, "season": CURRENT_SEASON},
    )
    found = []
    for item in payload.get("response", []):
        player = item.get("player", {})
        team = item.get("team", {})
        fixture = item.get("fixture", {})
        found.append({
            "player": player.get("name", "未提供姓名"),
            "status": player.get("type") or "缺陣資訊",
            "reason": player.get("reason") or "API 未提供原因",
            "fixture_date": fixture.get("date"),
            "team": team.get("name"),
        })
    return found


@app.get("/api/predict")
async def predict(league: str, home: int, away: int):
    if league not in LEAGUES:
        raise HTTPException(400, "不支援的聯賽代碼。")
    if home == away:
        raise HTTPException(400, "主隊與客隊不能相同。")

    comp = LEAGUES[league]
    # Validate IDs against the current season's actual competition team list.
    teams_payload = await api_get("teams", {"league": comp["id"], "season": CURRENT_SEASON})
    team_by_id = {
        row["team"]["id"]: row["team"]["name"]
        for row in teams_payload.get("response", [])
        if row.get("team", {}).get("id")
    }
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
                f"平均進失球、主場優勢及本賽事傷兵資料估算。預期進球約為 {home_xg:.2f} : {away_xg:.2f}。"
                "此為課堂研究模型，並非投注建議。"
            ),
            "factors": [
                {"name": "近期積分率差異", "value": round(min(100, abs(home_form_score - away_form_score) * 100))},
                {"name": "進攻/防守差異", "value": round(min(100, abs(home_attack - away_defence) * 20))},
                {"name": "主場優勢", "value": 20},
                {"name": "傷兵人數差異", "value": min(100, abs(len(home_injuries) - len(away_injuries)) * 12)},
            ],
        },
        "data_status": {
            "teams": "API-Football 即時查詢",
            "fixtures": "API-Football 最新可用完賽資料",
            "injuries": "API-Football（資料更新頻率依官方來源，約每 4 小時）",
            "model": "Hybrid Poisson（研究原型，尚未以歷史賽季訓練/驗證）",
            "retrieved_at": datetime.now(timezone.utc).isoformat(),
        },
    }


async def _gather_team_data(home_id: int, away_id: int, league_id: int):
    import asyncio
    return await asyncio.gather(
        last_ten(home_id), last_ten(away_id),
        injuries(home_id, league_id), injuries(away_id, league_id),
    )
