param(
  [ValidateRange(1024, 65535)][int]$WebPort = 3002,
  [ValidateRange(1024, 65535)][int]$ApiPort = 8003,
  [ValidateRange(1, 8)][int]$Threads = 4,
  [ValidateSet('symbolic', 'quadrature')][string]$Engine = 'quadrature',
  [ValidateSet('reference', 'optimized')][string]$Optimizations = 'reference'
)

# Separate opt-in development instance; never stops the original FluxLab or
# installs software, changes security controls, or requests an OS restart.
$ErrorActionPreference = 'Stop'
$Engine = $Engine.ToLowerInvariant()
$Optimizations = $Optimizations.ToLowerInvariant()
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location -LiteralPath $root
if ($WebPort -eq $ApiPort) { throw 'The web and API ports must differ.' }
$apiUrl = "http://127.0.0.1:$ApiPort"
$webUrl = "http://127.0.0.1:$WebPort"
$hasher = [System.Security.Cryptography.SHA256]::Create()
try { $workspaceId = -join ($hasher.ComputeHash([Text.Encoding]::UTF8.GetBytes($root.ToLowerInvariant())) | ForEach-Object { $_.ToString('x2') }) }
finally { $hasher.Dispose() }

function Read-Health([string]$Url) {
  try { return Invoke-RestMethod -Uri "$Url/api/health" -TimeoutSec 2 }
  catch { return $null }
}
function Test-Web([string]$Url) {
  try { return (Invoke-WebRequest -Uri $Url -TimeoutSec 2).StatusCode -eq 200 }
  catch { return $false }
}

$health = Read-Health $apiUrl
$webReady = Test-Web $webUrl
if ($health -and $health.nonlinear_cpu -and $health.workspace_id -eq $workspaceId -and $health.nonlinear_engine -eq $Engine -and $health.nonlinear_optimizations -eq $Optimizations -and $webReady) {
  Write-Host "CPU FluxLab is already running: $webUrl"
  exit 0
}
foreach ($port in @($WebPort, $ApiPort)) {
  $owner = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  $usable = if ($port -eq $WebPort) { $webReady } else { $health -and $health.nonlinear_cpu -and $health.workspace_id -eq $workspaceId -and $health.nonlinear_engine -eq $Engine -and $health.nonlinear_optimizations -eq $Optimizations }
  if ($owner -and -not $usable) {
    throw "Port $port is occupied by an incompatible instance. Nothing was stopped; choose different -WebPort/-ApiPort values."
  }
}

$python = Join-Path $root '.venv\Scripts\python.exe'
$cpuPython = Join-Path $root '.venv-material-validation\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $python) -or -not (Test-Path -LiteralPath $cpuPython)) {
  throw 'The existing FluxLab and isolated CPU environments are required; see backend/requirements-nonlinear.txt. This launcher does not install dependencies.'
}
$node = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
if (-not $node) {
  $bundled = Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe'
  if (Test-Path -LiteralPath $bundled) { $node = $bundled }
}
if (-not $node) { throw 'An installed Node.js 22+ runtime is required.' }
$major = & $node -p 'process.versions.node.split(".")[0]'
if ([int]$major -lt 22) { throw 'The selected Node.js runtime is older than 22; no application was started.' }
if (-not (Test-Path -LiteralPath (Join-Path $root 'node_modules\vinext\dist\cli.js'))) {
  throw 'The existing frontend dependencies are required; no installation was attempted.'
}

$keys = @('FLUXLAB_NONLINEAR_CPU', 'FLUXLAB_NONLINEAR_PYTHON', 'FLUXLAB_FRONTEND_PORT', 'FLUXLAB_FEM_THREADS', 'FLUXLAB_FEM_ENGINE', 'FLUXLAB_FEM_OPTIMIZATIONS', 'NEXT_PUBLIC_FLUXLAB_API')
$saved = @{}
foreach ($key in $keys) { $saved[$key] = [Environment]::GetEnvironmentVariable($key, 'Process') }
try {
  $env:FLUXLAB_NONLINEAR_CPU = '1'
  $env:FLUXLAB_NONLINEAR_PYTHON = $cpuPython
  $env:FLUXLAB_FRONTEND_PORT = "$WebPort"
  $env:FLUXLAB_FEM_THREADS = "$Threads"
  $env:FLUXLAB_FEM_ENGINE = $Engine
  $env:FLUXLAB_FEM_OPTIMIZATIONS = $Optimizations
  $env:NEXT_PUBLIC_FLUXLAB_API = $apiUrl
  New-Item -ItemType Directory -Path (Join-Path $root '.tmp') -Force | Out-Null
  if (-not $health) {
    Start-Process -FilePath $python -ArgumentList @('-m','uvicorn','backend.main:app','--host','127.0.0.1','--port',"$ApiPort") `
      -WorkingDirectory $root -WindowStyle Hidden `
      -RedirectStandardOutput (Join-Path $root ".tmp\cpu-api-$ApiPort.out.log") `
      -RedirectStandardError (Join-Path $root ".tmp\cpu-api-$ApiPort.err.log") | Out-Null
  }
  if (-not $webReady) {
    $cli = Join-Path $root 'node_modules\vinext\dist\cli.js'
    Start-Process -FilePath $node -ArgumentList @(('"{0}"' -f $cli),'dev','--hostname','127.0.0.1','--port',"$WebPort") `
      -WorkingDirectory $root -WindowStyle Hidden `
      -RedirectStandardOutput (Join-Path $root ".tmp\cpu-web-$WebPort.out.log") `
      -RedirectStandardError (Join-Path $root ".tmp\cpu-web-$WebPort.err.log") | Out-Null
  }
} finally {
  foreach ($key in $keys) { [Environment]::SetEnvironmentVariable($key, $saved[$key], 'Process') }
}

$deadline = [DateTime]::UtcNow.AddSeconds(30)
do {
  $health = Read-Health $apiUrl
  $webReady = Test-Web $webUrl
  if ($health -and $health.nonlinear_cpu -and $health.workspace_id -eq $workspaceId -and $health.nonlinear_engine -eq $Engine -and $health.nonlinear_optimizations -eq $Optimizations -and $webReady) { break }
  Start-Sleep -Milliseconds 150
} while ([DateTime]::UtcNow -lt $deadline)
if (-not ($health -and $health.nonlinear_cpu -and $health.workspace_id -eq $workspaceId -and $health.nonlinear_engine -eq $Engine -and $health.nonlinear_optimizations -eq $Optimizations -and $webReady)) {
  throw 'The CPU test instance is not ready. See .tmp/cpu-*.log; no existing processes were stopped.'
}
Write-Host "CPU FluxLab is ready: $webUrl"
Write-Host 'AISI 1008 uses its sourced nonlinear curve. Other snapshots remain linear. Bench validation is pending.'
