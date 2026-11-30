@echo off
cd /d "%~dp0"
if not exist .venv python -m venv .venv
call .venv\Scripts\activate
python -m pip install -r requirements.txt
if not exist .env (
  echo [提醒] 請先將 .env.example 複製成 .env，並填入 API_FOOTBALL_KEY。
)
for /f "usebackq tokens=1,* delims==" %%A in (".env") do (
  if not "%%A"=="" if not "%%A:~0,1"=="#" set "%%A=%%B"
)
uvicorn main:app --reload --host 127.0.0.1 --port 8000
