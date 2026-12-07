@echo off
setlocal
set "player=%~dp0desktop\player\ShimejiPlayer.exe"
if exist "%player%" (
  if "%~1"=="" (
    start "" "%player%"
  ) else (
    start "" "%player%" "%~f1"
  )
  exit /b
)
if "%~1"=="" (
  dotnet run --project "%~dp0desktop\ShimejiPlayer.csproj" -c Release
) else (
  dotnet run --project "%~dp0desktop\ShimejiPlayer.csproj" -c Release -- "%~f1"
)
if errorlevel 1 pause
