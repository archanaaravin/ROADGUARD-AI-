#!/usr/bin/env bash
# ROADGUARD AI launcher for macOS / Linux (Windows users: double-click run.bat)
set -e
cd "$(dirname "$0")"
PY=${PYTHON:-python3}
[ -x .venv/bin/python ] || $PY -m venv .venv
VPY=.venv/bin/python
[ -f .venv/core.ok ] || { $VPY -m pip install --upgrade pip >/dev/null; $VPY -m pip install -r backend/requirements.txt; touch .venv/core.ok; }
if [ "$1" != "--no-ai" ] && [ ! -f .venv/ai.ok ]; then
  $VPY -m pip install -r backend/requirements-ai.txt && touch .venv/ai.ok || echo "AI packages not installed; synthetic demo still works."
fi
[ -f backend/.env ] || cp backend/.env.example backend/.env
( sleep 4; (xdg-open http://127.0.0.1:8000/ || open http://127.0.0.1:8000/) >/dev/null 2>&1 ) &
cd backend && exec ../$VPY -m uvicorn app.main:app --host 127.0.0.1 --port 8000
