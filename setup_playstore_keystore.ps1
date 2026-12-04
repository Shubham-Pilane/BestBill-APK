# Interactive Upload Keystore Setup for BestBill Google Play Store Releases
# Stores the keystore outside the git workspace and writes gitignored frontend\android\keystore.properties.

$ErrorActionPreference = "Stop"

$RootDir = $PSScriptRoot
$KeytoolExe = Join-Path $RootDir "sdk\jdk-21\bin\keytool.exe"
$PropertiesPath = Join-Path $RootDir "frontend\android\keystore.properties"

if (-not (Test-Path $KeytoolExe)) {
    Write-Host "ERROR: keytool.exe not found at $KeytoolExe" -ForegroundColor Red
    exit 1
}

function ConvertFrom-SecureToPlain([Security.SecureString]$SecureStr) {
    $Bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($SecureStr)
    try {
        return [Runtime.InteropServices.Marshal]::PtrToStringAuto($Bstr)
    } finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($Bstr)
    }
}

function Escape-JavaProperty([string]$Value) {
    if ($null -eq $Value) { return "" }
    $sb = New-Object System.Text.StringBuilder
    for ($i = 0; $i -lt $Value.Length; $i++) {
        $ch = $Value[$i]
        switch ($ch) {
            '\' { [void]$sb.Append('\\') }
            '=' { [void]$sb.Append('\=') }
            ':' { [void]$sb.Append('\:') }
            '#' { [void]$sb.Append('\#') }
            '!' { [void]$sb.Append('\!') }
            default { [void]$sb.Append($ch) }
        }
    }
    return $sb.ToString()
}

Write-Host "=== BestBill Google Play Store Upload Keystore Setup ===" -ForegroundColor Cyan
Write-Host ""

$DefaultKeystore = "D:\BestBill-keys\bestbill-upload.jks"
$InputKeystore = Read-Host "Keystore file path [$DefaultKeystore]"
$KeystorePath = if ([string]::IsNullOrWhiteSpace($InputKeystore)) { $DefaultKeystore } else { $InputKeystore.Trim() }

$DefaultAlias = "bestbill-upload"
$InputAlias = Read-Host "Key alias [$DefaultAlias]"
$KeyAlias = if ([string]::IsNullOrWhiteSpace($InputAlias)) { $DefaultAlias } else { $InputAlias.Trim() }

$LinkExisting = $false
if (Test-Path $KeystorePath) {
    Write-Host ""
    Write-Host "Keystore already exists at: $KeystorePath" -ForegroundColor Yellow
    $Choice = Read-Host "Link this existing keystore without overwriting it? (Y/N) [Y]"
    if ([string]::IsNullOrWhiteSpace($Choice) -or $Choice.Trim().ToUpperInvariant() -eq "Y") {
        $LinkExisting = $true
    } else {
        Write-Host "Aborted without modifying existing keystore." -ForegroundColor Yellow
        exit 0
    }
}

$StorePass = ""
$KeyPass = ""
while ($true) {
    $SecStorePass = Read-Host "Enter keystore password (min 6 characters)" -AsSecureString
    $StorePass = ConvertFrom-SecureToPlain $SecStorePass
    if ($StorePass.Length -lt 6) {
        Write-Host "Password must be at least 6 characters." -ForegroundColor Red
        continue
    }
    if (-not $LinkExisting) {
        $SecConfirm = Read-Host "Confirm keystore password" -AsSecureString
        $ConfirmPass = ConvertFrom-SecureToPlain $SecConfirm
        if ($StorePass -cne $ConfirmPass) {
            Write-Host "Passwords did not match. Please try again." -ForegroundColor Red
            continue
        }
    }
    break
}

$SameKeyPass = Read-Host "Use the same password for the key alias (recommended for PKCS12)? (Y/N) [Y]"
if ([string]::IsNullOrWhiteSpace($SameKeyPass) -or $SameKeyPass.Trim().ToUpperInvariant() -eq "Y") {
    $KeyPass = $StorePass
} else {
    while ($true) {
        $SecKeyPass = Read-Host "Enter key password (min 6 characters)" -AsSecureString
        $KeyPass = ConvertFrom-SecureToPlain $SecKeyPass
        if ($KeyPass.Length -lt 6) {
            Write-Host "Password must be at least 6 characters." -ForegroundColor Red
            continue
        }
        break
    }
}

if (-not $LinkExisting) {
    $KeystoreDir = Split-Path -Parent $KeystorePath
    if (-not [string]::IsNullOrWhiteSpace($KeystoreDir) -and -not (Test-Path $KeystoreDir)) {
        New-Item -ItemType Directory -Path $KeystoreDir -Force | Out-Null
    }

    Write-Host ""
    Write-Host "Organization certificate details (press Enter to accept defaults):" -ForegroundColor Cyan
    $CN = Read-Host "  Common Name (CN) [BestBill POS]"; if ([string]::IsNullOrWhiteSpace($CN)) { $CN = "BestBill POS" }
    $OU = Read-Host "  Organizational Unit (OU) [Engineering]"; if ([string]::IsNullOrWhiteSpace($OU)) { $OU = "Engineering" }
    $O  = Read-Host "  Organization (O) [BestBill Solutions]"; if ([string]::IsNullOrWhiteSpace($O)) { $O = "BestBill Solutions" }
    $L  = Read-Host "  City/Locality (L) [Pune]"; if ([string]::IsNullOrWhiteSpace($L)) { $L = "Pune" }
    $ST = Read-Host "  State (ST) [Maharashtra]"; if ([string]::IsNullOrWhiteSpace($ST)) { $ST = "Maharashtra" }
    $C  = Read-Host "  Country Code (C) [IN]"; if ([string]::IsNullOrWhiteSpace($C)) { $C = "IN" }

    $DName = "CN=$CN, OU=$OU, O=$O, L=$L, ST=$ST, C=$C"

    Write-Host ""
    Write-Host "Generating upload keystore..." -ForegroundColor Yellow
    & $KeytoolExe -genkeypair -v `
        -keystore $KeystorePath `
        -storetype PKCS12 `
        -keyalg RSA `
        -keysize 2048 `
        -validity 10000 `
        -alias $KeyAlias `
        -storepass $StorePass `
        -keypass $KeyPass `
        -dname $DName

    if ($LASTEXITCODE -ne 0) {
        Write-Host "ERROR: keytool failed to generate keystore." -ForegroundColor Red
        exit $LASTEXITCODE
    }
} else {
    Write-Host ""
    Write-Host "Verifying alias in existing keystore..." -ForegroundColor Yellow
    & $KeytoolExe -list -keystore $KeystorePath -alias $KeyAlias -storepass $StorePass | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Write-Host "ERROR: Could not verify keystore/alias with provided password." -ForegroundColor Red
        exit $LASTEXITCODE
    }
}

$NormalizedStoreFile = ($KeystorePath -replace '\\', '/')
$PropsLines = @(
    "# Gitignored Google Play upload signing config",
    ("storeFile=" + (Escape-JavaProperty $NormalizedStoreFile)),
    ("storePassword=" + (Escape-JavaProperty $StorePass)),
    ("keyAlias=" + (Escape-JavaProperty $KeyAlias)),
    ("keyPassword=" + (Escape-JavaProperty $KeyPass))
)
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($PropertiesPath, ($PropsLines -join "`r`n") + "`r`n", $Utf8NoBom)

Write-Host ""
Write-Host "SUCCESS! Keystore configured:" -ForegroundColor Green
Write-Host "  Keystore : $KeystorePath"
Write-Host "  Alias    : $KeyAlias"
Write-Host "  Config   : $PropertiesPath (gitignored)"
Write-Host ""
Write-Host "IMPORTANT: Back up '$KeystorePath' and its passwords securely." -ForegroundColor Yellow
Write-Host "Next step: Run .\build_aab.ps1 to generate your signed Play Store .aab bundle." -ForegroundColor Cyan
