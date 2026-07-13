$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

if (-not (Test-Path ".venv\Scripts\python.exe")) {
  python -m venv .venv
  .\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
}

$api = Start-Process -FilePath ".\.venv\Scripts\python.exe" `
  -ArgumentList @("-m", "uvicorn", "backend.main:app", "--host", "127.0.0.1", "--port", "8000") `
  -WorkingDirectory $root -WindowStyle Hidden -PassThru

Write-Host "FluxLab physics service started (PID $($api.Id))."
Write-Host "Starting the simulator at http://127.0.0.1:3000"

npx -y node@22 node_modules/vinext/dist/cli.js dev --host 127.0.0.1 --port 3000
