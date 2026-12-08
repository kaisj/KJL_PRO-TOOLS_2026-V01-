# Local smoke check for KJL Pro Tools (Windows/PowerShell)
# Runs static checks, builds frontend, boots backend, and probes /api/health + connection-test.py.
# Exit code != 0 means a check failed.

[CmdletBinding()]
param(
  [switch]$SkipBuild,
  [switch]$SkipBackendProbe
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

function Step([string]$name) {
  Write-Host "`n=== $name ===" -ForegroundColor Cyan
}

function Assert-LastExit([string]$name) {
  if ($LASTEXITCODE -ne 0) { throw "$name failed (exit $LASTEXITCODE)" }
}

$py = if (Get-Command python -ErrorAction SilentlyContinue) { "python" } else { "python3" }

Step "Python syntax (py_compile)"
& $py -m py_compile main_interface.py cad_plugin_client.py preview_cache.py connection-test.py
Assert-LastExit "py_compile"

Step "Node/dev script syntax"
node --check dev.js
Assert-LastExit "node --check dev.js"

Step "TypeScript typecheck (tsc --noEmit)"
if (Test-Path "node_modules/.bin/tsc") {
  & node ./node_modules/typescript/bin/tsc -p tsconfig.json --noEmit
} else {
  npx -y tsc -p tsconfig.json --noEmit
}
Assert-LastExit "tsc --noEmit"

if (-not $SkipBuild) {
  Step "Frontend build (vite build)"
  npm run build
  Assert-LastExit "npm run build"
} else {
  Step "Frontend build skipped (-SkipBuild)"
}

if (-not $SkipBackendProbe) {
  Step "Backend boot + connection probe"
  $flaskOut = Join-Path $env:TEMP "kjl-smoke-flask.out.log"
  $flaskErr = Join-Path $env:TEMP "kjl-smoke-flask.err.log"
  Remove-Item $flaskOut,$flaskErr -ErrorAction SilentlyContinue
  $proc = Start-Process -FilePath $py -ArgumentList @("-u","main_interface.py") -WorkingDirectory $root -PassThru -RedirectStandardOutput $flaskOut -RedirectStandardError $flaskErr
  try {
    $ready = $false
    for ($i = 0; $i -lt 40; $i++) {
      Start-Sleep -Milliseconds 500
      try {
        $resp = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:5000/api/health" -Method GET -TimeoutSec 2
        if ($resp.StatusCode -eq 200) { $ready = $true; break }
      } catch { }
      if ($proc.HasExited) { break }
    }
    if (-not $ready) {
      Write-Host "--- flask stdout (tail) ---" -ForegroundColor Yellow
      if (Test-Path $flaskOut) { Get-Content $flaskOut -Tail 60 }
      Write-Host "--- flask stderr (tail) ---" -ForegroundColor Yellow
      if (Test-Path $flaskErr) { Get-Content $flaskErr -Tail 60 }
      throw "Backend did not become ready on http://127.0.0.1:5000/api/health"
    }
    Write-Host "Backend health endpoint responded." -ForegroundColor Green

    & $py connection-test.py
    Assert-LastExit "connection-test.py"
  } finally {
    if ($proc -and -not $proc.HasExited) {
      Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
      Start-Sleep -Milliseconds 300
    }
  }
} else {
  Step "Backend probe skipped (-SkipBackendProbe)"
}

Step "SMOKE CHECK PASSED"
