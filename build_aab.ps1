# Play Store Release Bundle (AAB) Builder for BestBill
# Uses VITE_BUILD_TARGET=playstore without affecting build_apk.ps1 or testing APKs.

$ErrorActionPreference = "Stop"

$RootDir = $PSScriptRoot
$FrontendDir = Join-Path $RootDir "frontend"
$AndroidDir = Join-Path $FrontendDir "android"
$KeystoreProps = Join-Path $AndroidDir "keystore.properties"
$AppBuildGradle = Join-Path $AndroidDir "app\build.gradle"
$SdkDir = Join-Path $RootDir "sdk\android-sdk"
$JdkDir = Join-Path $RootDir "sdk\jdk-21"

if (-not (Test-Path $KeystoreProps)) {
    Write-Host "ERROR: Release signing config missing at $KeystoreProps" -ForegroundColor Red
    Write-Host "Run .\setup_playstore_keystore.ps1 once to create your Play Store upload keystore." -ForegroundColor Yellow
    exit 1
}

if (-not (Test-Path $JdkDir)) {
    Write-Host "ERROR: JDK 21 not found at $JdkDir" -ForegroundColor Red
    exit 1
}

if (-not (Test-Path $SdkDir)) {
    Write-Host "ERROR: Android SDK not found at $SdkDir" -ForegroundColor Red
    exit 1
}

$VersionName = "1.22"
if (Test-Path $AppBuildGradle) {
    $GradleText = Get-Content -Path $AppBuildGradle -Raw
    if ($GradleText -match 'versionName\s+"([^"]+)"') {
        $VersionName = $Matches[1]
    }
}

$env:JAVA_HOME = $JdkDir
$env:ANDROID_HOME = $SdkDir
$env:PATH = "$JdkDir\bin;" + $env:PATH

$LocalPropsPath = Join-Path $AndroidDir "local.properties"
if (-not (Test-Path $LocalPropsPath)) {
    $SdkProp = ($SdkDir -replace '\\', '/')
    $Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($LocalPropsPath, "sdk.dir=$SdkProp`r`n", $Utf8NoBom)
}

$PrevBuildTarget = $env:VITE_BUILD_TARGET
$env:VITE_BUILD_TARGET = "playstore"

try {
    Write-Host "[1/3] Building Play Store web bundle (VITE_BUILD_TARGET=playstore)..." -ForegroundColor Cyan
    Push-Location $FrontendDir
    try {
        npm run build
        if ($LASTEXITCODE -ne 0) { throw "npm run build failed with exit code $LASTEXITCODE" }

        Write-Host "[2/3] Syncing assets to Capacitor Android project..." -ForegroundColor Cyan
        npx cap sync android
        if ($LASTEXITCODE -ne 0) { throw "npx cap sync android failed with exit code $LASTEXITCODE" }
    } finally {
        Pop-Location
    }

    Write-Host "[3/3] Compiling signed release App Bundle (.aab)..." -ForegroundColor Cyan
    Push-Location $AndroidDir
    try {
        .\gradlew.bat clean bundleRelease --no-daemon
        if ($LASTEXITCODE -ne 0) { throw "Gradle bundleRelease failed with exit code $LASTEXITCODE" }
    } finally {
        Pop-Location
    }

    $SourceAab = Join-Path $AndroidDir "app\build\outputs\bundle\release\app-release.aab"
    $OutputAab = Join-Path $RootDir "BestBill_PlayStore_v$VersionName.aab"
    if (-not (Test-Path $SourceAab)) {
        throw "Expected AAB was not produced at $SourceAab"
    }

    Copy-Item -Path $SourceAab -Destination $OutputAab -Force
    $SizeMb = [Math]::Round(((Get-Item $OutputAab).Length / 1MB), 2)
    Write-Host ""
    Write-Host "SUCCESS! Play Store AAB generated:" -ForegroundColor Green
    Write-Host "  Output : $OutputAab ($SizeMb MB)" -ForegroundColor Green
} finally {
    if ($null -eq $PrevBuildTarget) {
        Remove-Item Env:VITE_BUILD_TARGET -ErrorAction SilentlyContinue
    } else {
        $env:VITE_BUILD_TARGET = $PrevBuildTarget
    }
}
