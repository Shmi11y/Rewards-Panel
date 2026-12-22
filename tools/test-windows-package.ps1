param(
    [Parameter(Mandatory)][string]$Package,
    [string]$BrowserCache
)

$ErrorActionPreference = 'Stop'
$names = @('REWARDS_APP_ROOT','REWARDS_DATA_DIR','REWARDS_DISABLE_NATIVE_NOTIFICATIONS','REWARDS_TOKEN',
    'NODE_OPTIONS','NODE_PATH','PYTHONPATH','PYTHONHOME','USERPROFILE','HOME','APPDATA','LOCALAPPDATA',
    'PLAYWRIGHT_BROWSERS_PATH','REWARDS_PORT')
$original = @{}
foreach ($name in $names) { $original[$name] = [Environment]::GetEnvironmentVariable($name) }
try {
    $bundle = [IO.Directory]::CreateTempSubdirectory('rewards-smoke-').FullName
    Expand-Archive -LiteralPath $Package -DestinationPath $bundle
    $root = Join-Path $bundle 'RewardsPanel'
    $env:REWARDS_APP_ROOT = $root
    $env:REWARDS_DATA_DIR = Join-Path $bundle 'test-data'
    $env:REWARDS_DISABLE_NATIVE_NOTIFICATIONS = '1'
    $env:REWARDS_TOKEN = $null
    $env:NODE_OPTIONS = $null
    $env:NODE_PATH = $null
    $env:PYTHONPATH = $null
    $env:PYTHONHOME = $null
    $env:USERPROFILE = $bundle
    $env:HOME = $bundle
    $env:APPDATA = Join-Path $bundle 'appdata'
    $env:LOCALAPPDATA = Join-Path $bundle 'localappdata'
    New-Item -ItemType Directory -Path $env:APPDATA,$env:LOCALAPPDATA | Out-Null
    $env:PLAYWRIGHT_BROWSERS_PATH = Join-Path $root 'browser'
    Push-Location $root
    try {
        Get-Content -Raw -Encoding utf8 (Join-Path $PSScriptRoot 'smoke-network.cjs') | & ./app/node.exe -
        if ($LASTEXITCODE) { throw 'Dashboard recovery test failed' }
        & ./app/node.exe (Join-Path $PSScriptRoot 'smoke-assistant.cjs')
        if ($LASTEXITCODE) { throw 'Assistant reporting test failed' }
    }
    finally { Pop-Location }
    if ($BrowserCache) {
        Copy-Item -LiteralPath $BrowserCache -Destination $env:PLAYWRIGHT_BROWSERS_PATH -Recurse
    }
    else {
        & (Join-Path $root 'app/node.exe') (Join-Path $root 'app/node_modules/patchright/cli.js') install chromium --only-shell
        if ($LASTEXITCODE) { throw 'Unable to install the smoke test browser' }
    }
    $fixture = (Join-Path $PSScriptRoot 'windows-task-fixture.cjs').Replace('\', '/')
    $env:NODE_OPTIONS = '--require "' + $fixture + '"'
    $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
    $listener.Start()
    $env:REWARDS_PORT = $listener.LocalEndpoint.Port
    $listener.Stop()
    $python = Join-Path $root 'runtime/python/python.exe'
    & $python -B -X utf8 (Join-Path $PSScriptRoot 'test-desktop.py') $root
    if ($LASTEXITCODE) { throw 'Windows desktop shell checks failed' }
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
}
finally {
    foreach ($name in $names) { [Environment]::SetEnvironmentVariable($name, $original[$name]) }
}
