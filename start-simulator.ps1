$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

function Stop-FluxLabApiListener {
  $listeners = @(Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue)
  foreach ($listener in $listeners) {
    $process = Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)" -ErrorAction SilentlyContinue
    $isWorkspaceApi = $process `
      -and $process.CommandLine -like "*$root*" `
      -and $process.CommandLine -like "*uvicorn backend.main:app*"

    if (-not $isWorkspaceApi) {
      throw "Port 8000 is already in use by another application (PID $($listener.OwningProcess)). Stop it or change the FluxLab API port."
    }

    Stop-Process -Id $listener.OwningProcess -Force -ErrorAction SilentlyContinue
  }

  if ($listeners.Count -gt 0) {
    Start-Sleep -Milliseconds 400
  }
}

if (-not (Test-Path ".venv\Scripts\python.exe")) {
  python -m venv .venv
}

# Keep existing environments synchronized when solver dependencies change.
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt

# A previous frontend terminal can leave its detached API running. Replace only
# a listener that is demonstrably this workspace's FluxLab service.
Stop-FluxLabApiListener

$api = Start-Process -FilePath ".\.venv\Scripts\python.exe" `
  -ArgumentList @("-m", "uvicorn", "backend.main:app", "--host", "127.0.0.1", "--port", "8000") `
  -WorkingDirectory $root -WindowStyle Hidden -PassThru

Write-Host "FluxLab physics service started (PID $($api.Id))."
Write-Host "Starting the simulator at http://127.0.0.1:3000"

$webExitCode = 0
try {
  npx -y node@22 node_modules/vinext/dist/cli.js dev --host 127.0.0.1 --port 3000
  $webExitCode = $LASTEXITCODE
} finally {
  Stop-FluxLabApiListener
  Stop-Process -Id $api.Id -Force -ErrorAction SilentlyContinue
}

exit $webExitCode
