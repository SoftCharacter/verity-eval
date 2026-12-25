@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================================
echo   Verity · 明鉴大模型安全评测平台
echo   服务地址: http://localhost:3100
echo ============================================================
start "" http://localhost:3100
npm.cmd start
pause
