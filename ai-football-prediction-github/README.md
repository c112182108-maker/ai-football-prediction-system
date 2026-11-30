# ⚽ AI Football Prediction System（Live API 版）

這個版本已移除假球隊與 Demo 賽事資料。球隊名單、近期完賽紀錄及傷兵資料都由 API-Football 取得；API 失敗時會顯示錯誤，不會以假資料冒充即時資料。

## 功能

- 五大聯賽及 UEFA Champions League
- 依當前設定賽季取得該賽事完整球隊清單
- 兩隊最近 10 場已完賽比賽（跨賽事），顯示勝和負、比分及對手
- 依選定賽事/賽季查詢球隊傷兵與停賽資料
- 使用近期進失球、積分率、主場優勢及傷兵數量進行 Poisson 預測
- 顯示資料來源及資料取得時間

## 專案結構

```text
frontend/       GitHub Pages 靜態網頁
backend/        FastAPI 後端
render.yaml     Render 部署設定
```

## 本機測試（Windows）

1. 安裝 Python 3.11 或更新版本。
2. 將 `backend/.env.example` 複製為 `backend/.env`。
3. 在 `.env` 填入 `API_FOOTBALL_KEY=你的金鑰`。不要將 `.env` 上傳 GitHub。
4. 雙擊 `backend/run.bat` 啟動後端。
5. 使用 VS Code Live Server 開啟 `frontend/index.html`。
6. 本機 `frontend/config.js` 的 `API_BASE_URL` 留空即可，預設連到 `http://127.0.0.1:8000`。

## 部署成學校可直接開啟的網頁

### A. 部署後端到 Render

1. 將整個專案推送到 GitHub Repository。
2. 登入 Render，選擇 **New + → Blueprint**，連接該 GitHub Repository。
3. Render 會讀取根目錄的 `render.yaml` 建立 Web Service。
4. 在 Render 的 Environment 設定 `API_FOOTBALL_KEY`，值填入你自己的 API Key。
5. 部署完成後，取得類似 `https://ai-football-prediction-api.onrender.com` 的網址。
6. 開啟 `https://你的Render網址/api/health`，確認 `api_key_configured` 是 `true`。

### B. 部署前端到 GitHub Pages

1. 編輯 `frontend/config.js`，將 `window.API_BASE_URL` 改成 Render 後端網址（不要在結尾加 `/`）。
2. 將變更推送到 GitHub。
3. GitHub Repository → **Settings → Pages**。
4. Build and deployment 的 Source 選 **GitHub Actions**。
5. 將專案推送到 `main` 分支後，Actions 會自動將 `frontend/` 部署到 GitHub Pages。
6. 等待 `Deploy frontend to GitHub Pages` 工作完成，使用 GitHub Pages 顯示的網址開啟網站。

## API 資料與更新限制

- API-Football 文件指出 fixtures 資料更新頻率可達每 15 秒，但實際延遲依賽事而異。
- injuries 端點官方標示約每 4 小時更新，且資料完整度依聯賽而異。
- Teams endpoint 更新數次/週；網站每次載入會向 API 查詢目前設定賽季的隊伍。
- 免費方案有每日請求額度限制。載入球隊、查詢兩隊近期戰績與傷兵都會消耗 API 請求；請避免反覆重新整理。
- `FOOTBALL_SEASON=2026` 是 API 的賽季代碼（例如 2026-27 賽季以 2026 表示）。如果要測試其他賽季，請改環境變數。

## 模型說明與限制

目前使用可解釋的 Hybrid Poisson 研究原型，並非已完成訓練及歷史驗證的機器學習模型。勝平負機率是模型估算值，不代表真實賠率或保證結果。傷兵名單為所選賽事/賽季的 API 回傳資料；空清單代表 API 沒有回傳紀錄，不應直接解讀為全隊無傷兵。

## API 文件

- API-Football v3: https://www.api-football.com/documentation-v3
- Render FastAPI deployment: https://render.com/docs/deploy-fastapi
