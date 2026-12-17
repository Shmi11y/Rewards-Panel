param(
    [Parameter(Mandatory)][string]$Package,
    [string]$BrowserCache
)

$ErrorActionPreference = 'Stop'
$bundle = [IO.Directory]::CreateTempSubdirectory('rewards-smoke-').FullName
Expand-Archive -LiteralPath $Package -DestinationPath $bundle
$root = Join-Path $bundle 'RewardsPanel'
Push-Location $root
try {
    Get-Content -Raw -Encoding utf8 (Join-Path $PSScriptRoot 'smoke-network.cjs') | & ./app/node.exe -
    if ($LASTEXITCODE) { throw 'Dashboard recovery test failed' }
    & ./app/node.exe (Join-Path $PSScriptRoot 'smoke-assistant.cjs')
    if ($LASTEXITCODE) { throw 'Assistant reporting test failed' }
}
finally { Pop-Location }
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path $root 'browser'
if ($BrowserCache) {
    Copy-Item -LiteralPath $BrowserCache -Destination $env:PLAYWRIGHT_BROWSERS_PATH -Recurse
}
else {
    & (Join-Path $root 'app/node.exe') (Join-Path $root 'app/node_modules/patchright/cli.js') install chromium --only-shell
    if ($LASTEXITCODE) { throw 'Unable to install the smoke test browser' }
}
$fixture = (Join-Path $PSScriptRoot 'windows-task-fixture.cjs').Replace('\', '/')
$env:NODE_OPTIONS = '--require "' + $fixture + '"'
$env:REWARDS_DATA_DIR = Join-Path $bundle 'test-data'
$env:REWARDS_DISABLE_NATIVE_NOTIFICATIONS = '1'
$env:APPDATA = Join-Path $bundle 'appdata'
$env:LOCALAPPDATA = Join-Path $bundle 'localappdata'
New-Item -ItemType Directory -Path $env:APPDATA,$env:LOCALAPPDATA | Out-Null
$listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
$listener.Start()
$env:REWARDS_PORT = $listener.LocalEndpoint.Port
$listener.Stop()
$python = Join-Path $root 'runtime/python/python.exe'
$log = Join-Path $bundle 'server.log'
$errors = Join-Path $bundle 'server-errors.log'
$arguments = '-B -X utf8 -u -c "import sys; sys.path.insert(0, ''panel''); import server; server.main()"'
$server = Start-Process -FilePath $python -ArgumentList $arguments -WorkingDirectory $root -WindowStyle Hidden -PassThru -RedirectStandardOutput $log -RedirectStandardError $errors
try {
    & $python -B (Join-Path $PSScriptRoot 'smoke-panel.py') windows (Join-Path $env:REWARDS_DATA_DIR '.api-token') --check-windows-task
    if ($LASTEXITCODE) { throw "Windows portable package smoke test failed in $bundle" }
}
finally {
    if (-not $server.HasExited) { & taskkill.exe /PID $server.Id /T /F | Out-Null }
    if ($env:CI -ne 'true') { Write-Host "Isolated test files are in $bundle" }
    Get-Content -Encoding utf8 -LiteralPath $log,$errors
}
