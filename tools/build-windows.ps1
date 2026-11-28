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
    $sourcePaths = @(
        'README.md', 'VERSION', 'LICENSE', 'THIRD-PARTY-NOTICES.md', 'requirements.txt', 'Run-Task.bat',
        ':(top,glob)*.py', ':(top,glob)*.js', ':(top,glob)*.cjs', 'panel', 'assets', 'browser-assistant', 'docs'
    )
    $files = git ls-files -- @sourcePaths
    if ($LASTEXITCODE) { throw 'Failed to list tracked Windows package files' }
    foreach ($file in $files) {
        $destination = Join-Path $root $file
        [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($destination)) | Out-Null
        Copy-Item -LiteralPath (Join-Path $repo $file) -Destination $destination -Force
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
