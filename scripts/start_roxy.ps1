$ErrorActionPreference = "Stop"

$projectDir = Split-Path -Parent $PSScriptRoot
Set-Location $projectDir

$listening = Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue
if ($listening) {
    Write-Output "ROXY is already running on http://127.0.0.1:8000"
    exit 0
}

$pythonExe = Join-Path $env:LOCALAPPDATA "ROXY\venv\Scripts\python.exe"
if (-not (Test-Path $pythonExe)) {
    Write-Error "ROXY Python virtual environment not found."
    exit 1
}

& $pythonExe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
