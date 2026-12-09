param(
  [ValidateSet("Production", "Development")]
  [string]$Mode = "Production"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

function Find-NodeExecutable {
  $command = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($command) { return $command.Source }
  $runtimeRoot = "C:\Program Files\WindowsApps"
  if (Test-Path $runtimeRoot) {
    $candidate = Get-ChildItem -LiteralPath $runtimeRoot -Directory -Filter "OpenAI.CodexPrimaryRuntime*" -ErrorAction SilentlyContinue |
      Sort-Object Name -Descending |
      ForEach-Object { Get-ChildItem -LiteralPath $_.FullName -Recurse -Filter node.exe -ErrorAction SilentlyContinue | Select-Object -First 1 } |
      Select-Object -First 1
    if ($candidate) { return $candidate.FullName }
  }
  throw "Node.js 22 or newer is required to start FluxLab."
}

$nodeExecutable = Find-NodeExecutable

function Get-PortOwner([int]$Port) {
  $listener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $listener) { return $null }
  return Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)" -ErrorAction SilentlyContinue
}

function Test-WorkspaceProcess($Process, [string]$Kind) {
  if (-not $Process) { return $false }
  if ($Kind -eq "api") {
    return $Process.CommandLine -like "*$root*" -and $Process.CommandLine -like "*uvicorn backend.main:app*"
  }
  return $Process.CommandLine -like "*$root*" -and `
    ($Process.CommandLine -like "*vinext*" -or $Process.CommandLine -like "*fluxlab-production-server.mjs*")
}

function Test-Http([string]$Uri) {
  try {
    $response = Invoke-WebRequest -UseBasicParsing -Uri $Uri -TimeoutSec 1
    return $response.StatusCode -ge 200 -and $response.StatusCode -lt 400
  } catch { return $false }
}

function Stop-WorkspaceProcess($Process, [string]$Kind) {
  if (-not $Process) { return }
  if (-not (Test-WorkspaceProcess $Process $Kind)) {
    throw "Port used by an application outside this FluxLab workspace (PID $($Process.ProcessId))."
  }
  Stop-Process -Id $Process.ProcessId -Force -ErrorAction SilentlyContinue
}

function Get-InputHash([string[]]$Paths) {
  $items = foreach ($path in $Paths) {
    if (Test-Path $path -PathType Container) {
      Get-ChildItem $path -Recurse -File | Sort-Object FullName
    } elseif (Test-Path $path -PathType Leaf) {
      Get-Item $path
    }
  }
  $lines = foreach ($item in $items) {
    "$($item.FullName.Substring($root.Length)):$((Get-FileHash -Algorithm SHA256 $item.FullName).Hash)"
  }
  $bytes = [Text.Encoding]::UTF8.GetBytes(($lines -join "`n"))
  $sha = [Security.Cryptography.SHA256]::Create()
  try { return ([BitConverter]::ToString($sha.ComputeHash($bytes))).Replace("-", "") }
  finally { $sha.Dispose() }
}

# The common duplicate-launch path is read-only and intentionally avoids the
# comparatively slow Windows process inventory. Exact health checks are enough
# to reuse an already complete pair; ownership is verified before any repair.
if ((Test-Http "http://127.0.0.1:8000/api/health") -and (Test-Http "http://127.0.0.1:3000/")) {
  Write-Host "FluxLab is already healthy at http://127.0.0.1:3000."
  exit 0
}

$apiOwner = Get-PortOwner 8000
$webOwner = Get-PortOwner 3000
$internalWebOwner = Get-PortOwner 3001
$apiHealthy = $apiOwner -and (Test-Http "http://127.0.0.1:8000/api/health")
$webHealthy = $webOwner -and (Test-Http "http://127.0.0.1:3000/")
$workspaceApi = Test-WorkspaceProcess $apiOwner "api"
$workspaceWeb = Test-WorkspaceProcess $webOwner "web"
$workspaceInternalWeb = Test-WorkspaceProcess $internalWebOwner "web"
if ($apiOwner -and -not $workspaceApi) {
  throw "Port 8000 is already in use by another application (PID $($apiOwner.ProcessId))."
}
if ($webOwner -and -not $workspaceWeb) {
  throw "Port 3000 is already in use by another application (PID $($webOwner.ProcessId))."
}
if ($internalWebOwner -and -not $workspaceInternalWeb) {
  throw "FluxLab's private production port 3001 is already in use by another application (PID $($internalWebOwner.ProcessId))."
}

if ($apiHealthy -and $webHealthy) {
  Write-Host "FluxLab is already healthy at http://127.0.0.1:3000 (API PID $($apiOwner.ProcessId), web PID $($webOwner.ProcessId))."
  exit 0
}
if ($apiOwner -and -not $apiHealthy) { Stop-WorkspaceProcess $apiOwner "api"; $apiOwner = $null }
if ($webOwner -and -not $webHealthy) { Stop-WorkspaceProcess $webOwner "web"; $webOwner = $null }
# A complete healthy instance returned above. At this point an internal Vinext
# listener without its public proxy is a stale partial startup and can be
# repaired without interrupting an active FluxLab frontend.
if ($internalWebOwner -and -not $webHealthy) {
  Stop-WorkspaceProcess $internalWebOwner "web"
  $internalWebOwner = $null
}

if (-not (Test-Path ".venv\Scripts\python.exe")) { python -m venv .venv }
$requirementsHash = (Get-FileHash -Algorithm SHA256 "backend\requirements.txt").Hash
$requirementsStamp = ".venv\.fluxlab-requirements.sha256"
if (-not (Test-Path $requirementsStamp) -or (Get-Content $requirementsStamp -Raw).Trim() -ne $requirementsHash) {
  .\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
  Set-Content -Path $requirementsStamp -Value $requirementsHash -NoNewline
}

if (-not (Test-Path "node_modules")) {
  $npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
  if (-not $npm) { throw "FluxLab dependencies are missing and npm is not available." }
  & $npm.Source ci
}
if ($Mode -eq "Production") {
  $frontendHash = Get-InputHash @("app", "public", "build", "worker", "scripts", ".openai\hosting.json", "package.json", "package-lock.json", "vite.config.ts", "tsconfig.json")
  $buildStamp = ".vinext\.fluxlab-production.sha256"
  if (-not (Test-Path "dist\client") -or -not (Test-Path $buildStamp) -or (Get-Content $buildStamp -Raw).Trim() -ne $frontendHash) {
    & $nodeExecutable "node_modules\vinext\dist\cli.js" build
    New-Item -ItemType Directory -Force ".vinext" | Out-Null
    Set-Content -Path $buildStamp -Value $frontendHash -NoNewline
  }
}

$startedApi = $null
if (-not $apiHealthy) {
  $startedApi = Start-Process -FilePath ".\.venv\Scripts\python.exe" `
    -ArgumentList @("-m", "uvicorn", "backend.main:app", "--host", "127.0.0.1", "--port", "8000") `
    -WorkingDirectory $root -WindowStyle Hidden -PassThru
}

$webCommand = if ($Mode -eq "Development") { "dev" } else { "start" }
$startedWeb = $null
if (-not $webHealthy) {
  $vinextCli = Join-Path $root "node_modules\vinext\dist\cli.js"
  $webArguments = if ($Mode -eq "Development") {
    @(('"{0}"' -f $vinextCli), $webCommand, "--host", "127.0.0.1", "--port", "3000")
  } else {
    @('"{0}"' -f (Join-Path $root "scripts\fluxlab-production-server.mjs"))
  }
  $startedWeb = Start-Process -FilePath $nodeExecutable `
    -ArgumentList $webArguments `
    -WorkingDirectory $root -WindowStyle Hidden -PassThru
}

$deadline = [DateTime]::UtcNow.AddSeconds(15)
do {
  $apiHealthy = Test-Http "http://127.0.0.1:8000/api/health"
  $webHealthy = Test-Http "http://127.0.0.1:3000/"
  if ($apiHealthy -and $webHealthy) { break }
  Start-Sleep -Milliseconds 100
} while ([DateTime]::UtcNow -lt $deadline)

if (-not ($apiHealthy -and $webHealthy)) {
  if ($startedWeb) { Stop-Process -Id $startedWeb.Id -Force -ErrorAction SilentlyContinue }
  if ($startedApi) { Stop-Process -Id $startedApi.Id -Force -ErrorAction SilentlyContinue }
  throw "FluxLab did not become healthy within fifteen seconds."
}

Write-Host "FluxLab $Mode mode is ready at http://127.0.0.1:3000"
if (-not $startedWeb) { exit 0 }

try {
  Wait-Process -Id $startedWeb.Id
} finally {
  if ($startedApi) { Stop-Process -Id $startedApi.Id -Force -ErrorAction SilentlyContinue }
}
