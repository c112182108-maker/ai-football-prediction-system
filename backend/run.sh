#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
if [ -f .env ]; then set -a; source .env; set +a; else echo "請先複製 .env.example 為 .env 並設定 API_FOOTBALL_KEY"; fi
uvicorn main:app --reload --host 127.0.0.1 --port 8000
