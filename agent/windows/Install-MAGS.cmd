@echo off
setlocal
title OfficeLab - MAGS-PC
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0Install-OfficeAgent.ps1" -ServerId "mags-pc" -DisplayName "MAGS-PC"
if errorlevel 1 (
  echo.
  echo Installationen blev ikke fuldfoert. Se fejlen ovenfor.
  pause
  exit /b 1
)
echo.
echo OfficeLab-agenten er startet. Se https://office.mercantec.tech
pause
