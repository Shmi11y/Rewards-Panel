param(
    [Parameter(Mandatory)][string]$OutputPath,
    [string]$BasePackage
)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$output = [IO.Path]::GetFullPath($OutputPath)
if ($BasePackage) { $BasePackage = (Resolve-Path -LiteralPath $BasePackage).Path }
$baseDigest = 'da52b5c5bbdd2bcdaa5d4879b25eddcb3a02c6f68c53a81502207608655631d5'
$staging = [IO.Directory]::CreateTempSubdirectory('rewards-build-')

Push-Location $repo
try {
    $sourcePaths = @(
        'README.md', 'VERSION', 'LICENSE', 'THIRD-PARTY-NOTICES.md', 'requirements.txt', 'Run-Task.bat',
        ':(top,glob)*.py', ':(top,glob)*.js', ':(top,glob)*.cjs', 'panel', 'assets', 'browser-assistant', 'docs'
    )
    $files = git ls-files -- @sourcePaths
    if ($LASTEXITCODE) { throw 'Failed to list tracked Windows package files' }
    $omitted = @('assets/ui/silver-day.webp', 'assets/ui/silver-night.webp', 'docs/home-silver.png',
        'docs/update-download.png', 'docs/about.png', 'docs/about-troubleshooting.png',
        'docs/accounts-v015.jpg', 'docs/home-latest-v015.jpg', 'docs/home-latest.png', 'docs/home.png')
    $files = $files | Where-Object { $_ -notin $omitted }
    # Package tracked files only. Fail before downloading the runtime or compiling the engine.
    $required = @(
        'assets/icon.svg', 'assets/icon.ico', 'assets/icon.png', 'assets/ui/appearance.js',
        'assets/ui/panel.css', 'assets/ui/tide.css', 'assets/ui/liquid-glass-kit.js',
        'assets/ui/Tide-LICENSE.txt', 'assets/ui/Liquid-Glass-Kit-LICENSE.txt',
        'docs/general.png', 'docs/home-minimal.png'
    )
    foreach ($style in 'liquid', 'minimal') {
        $required += "assets/ui/$style-day.webp", "assets/ui/$style-night.webp"
    }
    $missing = @($required | Where-Object { $_ -cnotin $files -or -not (Test-Path -LiteralPath $_ -PathType Leaf) })
    $untracked = git ls-files --others --exclude-standard -- assets/ui
    if ($LASTEXITCODE) { throw 'Failed to inspect Windows UI sources' }
    if ($missing.Count -or $untracked) {
        throw "Missing or untracked Windows assets. Check the source tree and Git index: $(($missing + @($untracked) | Sort-Object -Unique) -join ', ')"
    }
    if (-not $BasePackage) {
        $BasePackage = Join-Path $staging.FullName 'base.zip'
        $baseUrl = 'https://github.com/Shmi11y/Rewards-Panel/releases/download/v0.1.22/RewardsPanel-windows-x64-lite.zip'
        Invoke-WebRequest -Uri $baseUrl -OutFile $BasePackage
    }
    if ((Get-FileHash -LiteralPath $BasePackage -Algorithm SHA256).Hash -ne $baseDigest) {
        throw 'Windows base package SHA-256 mismatch'
    }
    $payload = Join-Path $staging.FullName 'payload'
    Expand-Archive -LiteralPath $BasePackage -DestinationPath $payload
    $root = Join-Path $payload 'RewardsPanel'
    # Older base packages include obsolete screenshots. Only ship current tracked docs.
    $baseDocs = Join-Path $root 'docs'
    if (Test-Path -LiteralPath $baseDocs) {
        Move-Item -LiteralPath $baseDocs -Destination (Join-Path $staging.FullName 'base-docs')
    }
    $upstream = 'https://github.com/huaisha1224/Microsoft-Rewards.git'
    # Match the upstream revision used by install-linux.sh.
    $revision = '65cc9773e1c096b994df74b2f8e34ef0b8769e18'
    $engine = Join-Path $staging.FullName 'engine'
    git init -q $engine
    if ($LASTEXITCODE) { throw 'Failed to initialize the engine checkout' }
    git -C $engine fetch --depth 1 $upstream $revision
    if ($LASTEXITCODE) { throw 'Failed to fetch the pinned engine' }
    git -C $engine checkout --detach FETCH_HEAD
    if ($LASTEXITCODE) { throw 'Failed to check out the pinned engine' }
    $deps = Join-Path $PSScriptRoot 'engine-deps.cjs'
    & node.exe $deps stage $engine
    if ($LASTEXITCODE) { throw 'Engine release manifest check failed' }
    Push-Location $engine
    try {
        npm.cmd ci --include=dev --ignore-scripts
        if ($LASTEXITCODE) { throw 'Failed to install engine dependencies' }
        npm.cmd run build
        if ($LASTEXITCODE) { throw 'Failed to compile the engine' }
        npm.cmd prune --omit=dev --ignore-scripts
        if ($LASTEXITCODE) { throw 'Failed to prepare engine runtime dependencies' }
    }
    finally {
        Pop-Location
    }
    & (Join-Path $root 'app/node.exe') (Join-Path $PSScriptRoot 'patch-patchright.cjs') $engine
    if ($LASTEXITCODE) { throw 'Failed to apply the Patchright TLS metadata patch' }
    $app = Join-Path $root 'app'
    foreach ($dir in 'dist', 'node_modules') {
        $previous = Join-Path $app $dir
        if ((Resolve-Path -LiteralPath $previous).Path -ne $previous) {
            throw "Unexpected engine directory: $previous"
        }
        Move-Item -LiteralPath $previous -Destination (Join-Path $staging.FullName "base-$dir")
        Move-Item -LiteralPath (Join-Path $engine $dir) -Destination $app
    }
    foreach ($file in 'package.json', 'package-lock.json', 'config.example.json') {
        Copy-Item -LiteralPath (Join-Path $engine $file) -Destination $app -Force
    }
    foreach ($file in $files) {
        $destination = Join-Path $root $file
        [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($destination)) | Out-Null
        Copy-Item -LiteralPath (Join-Path $repo $file) -Destination $destination -Force
    }

    & (Join-Path $app 'node.exe') $deps verify $app
    if ($LASTEXITCODE) { throw 'Packaged engine dependency check failed' }
    # Exercise the packaged runtime and transitive imports before creating the ZIP.
    Push-Location $app
    try {
        & ./node.exe -e "require('./dist/browser/Browser'); require('./dist/util/Load'); require('./dist/util/SessionStore')"
        if ($LASTEXITCODE) { throw 'Packaged task engine modules could not be loaded' }
    }
    finally {
        Pop-Location
    }

    $csc = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
    $compiler = @('/nologo', '/target:winexe', '/platform:x64', '/optimize+', "/win32icon:$(Join-Path $root 'assets\icon.ico')")
    $launcherPath = Join-Path $repo 'launcher\RewardsLauncher.cs'
    & $csc @compiler "/out:$(Join-Path $root 'Rewards.exe')" '/r:System.Windows.Forms.dll' '/r:System.Drawing.dll' $launcherPath
    if ($LASTEXITCODE) { throw 'Rewards.exe compilation failed' }
    $restore = @('/r:System.IO.Compression.dll', '/r:System.IO.Compression.FileSystem.dll', '/r:System.Management.dll')
    $restorePath = Join-Path $repo 'launcher\RestorePrevious.cs'
    & $csc @compiler @restore "/out:$(Join-Path $root 'Restore-Previous.exe')" $restorePath
    if ($LASTEXITCODE) { throw 'Restore-Previous.exe compilation failed' }

    # Keep the top-level folder required by the portable updater.
    $candidate = Join-Path $staging.FullName 'package.zip'
    [IO.Compression.ZipFile]::CreateFromDirectory($root, $candidate, [IO.Compression.CompressionLevel]::Optimal, $true)
    $python = Join-Path $root 'runtime/python/python.exe'
    & $python -B tools/verify-windows-package.py $candidate
    if ($LASTEXITCODE) { throw 'Windows ZIP verification failed' }
    [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($output)) | Out-Null
    Move-Item -LiteralPath $candidate -Destination $output -Force
    Get-FileHash -LiteralPath $output -Algorithm SHA256
}
finally {
    Pop-Location
    $resolved = (Resolve-Path -LiteralPath $staging.FullName).Path
    if ($resolved -eq $staging.FullName -and $staging.Name.StartsWith('rewards-build-')) {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
