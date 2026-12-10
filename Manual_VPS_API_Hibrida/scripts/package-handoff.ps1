# ============================================================================
# package-handoff.ps1
# Empaqueta el handoff de la API hibrida (Unidad 3) para entregarlo a quien
# va a probarla. Deja fuera secretos, dependencias, artefactos de trabajo de
# Archify y resultados pesados (salvo que se pidan).
#
# Uso:
#   powershell -ExecutionPolicy Bypass -File scripts/package-handoff.ps1
#   powershell -ExecutionPolicy Bypass -File scripts/package-handoff.ps1 `
#     -OutputPath C:\entregas\API-Hibrida-U3.zip -IncludeEvidence
#
# El ZIP resultante contiene una carpeta raiz `Manual_VPS_API_Hibrida/`.
# ============================================================================
[CmdletBinding()]
param(
    [string]$OutputPath,
    [switch]$IncludeEvidence
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$rootName = Split-Path -Leaf $root

if (-not $OutputPath) {
    $parent = Split-Path -Parent $root
    $stamp = Get-Date -Format 'yyyyMMdd-HHmm'
    $OutputPath = Join-Path $parent ("{0}-handoff-{1}.zip" -f $rootName, $stamp)
}

$required = @('README.md', 'docker-compose.yml', '.env.example', 'docs', 'api')
$missing = @($required | Where-Object { -not (Test-Path (Join-Path $root $_)) })
if ($missing.Count -gt 0) {
    throw "Faltan rutas obligatorias en el paquete: $($missing -join ', ')"
}

$staging = Join-Path ([System.IO.Path]::GetTempPath()) ("handoff-" + [guid]::NewGuid().ToString('N'))
$package = Join-Path $staging $rootName
New-Item -ItemType Directory -Path $package -Force | Out-Null

function Copy-Tree {
    param(
        [Parameter(Mandatory)][string]$Source,
        [Parameter(Mandatory)][string]$Destination,
        [string[]]$ExcludeDirs = @(),
        [string[]]$ExcludeFiles = @()
    )
    if (-not (Test-Path $Source)) { return }
    $robocopyArgs = @($Source, $Destination, '/E', '/NFL', '/NDL', '/NJH', '/NJS', '/NC', '/NS', '/NP')
    if ($ExcludeDirs.Count -gt 0) { $robocopyArgs += @('/XD') + $ExcludeDirs }
    if ($ExcludeFiles.Count -gt 0) { $robocopyArgs += @('/XF') + $ExcludeFiles }
    & robocopy @robocopyArgs | Out-Null
    if ($LASTEXITCODE -ge 8) {
        throw "robocopy fallo con codigo $LASTEXITCODE al copiar $Source"
    }
}

# --- Archivos raiz ---------------------------------------------------------
Copy-Item (Join-Path $root 'README.md') $package -Force
Copy-Item (Join-Path $root 'docker-compose.yml') $package -Force
Copy-Item (Join-Path $root '.env.example') $package -Force
Copy-Item (Join-Path $root '.gitignore') $package -Force

$reportPdf = Join-Path $root 'Reporte_Unidad3_Equipo.pdf'
$reportHtml = Join-Path $root 'Reporte_Unidad3_Equipo.html'
if (Test-Path $reportPdf) {
    Copy-Item $reportPdf $package -Force
} else {
    Write-Warning 'No existe Reporte_Unidad3_Equipo.pdf; se incluye el HTML si esta disponible.'
}
if (Test-Path $reportHtml) {
    Copy-Item $reportHtml $package -Force
}

# --- Documentacion ---------------------------------------------------------
# Se excluyen los JSON de trabajo de Archify; se conservan los HTML entregables.
Copy-Tree -Source (Join-Path $root 'docs') -Destination (Join-Path $package 'docs') `
    -ExcludeDirs @('.archify') `
    -ExcludeFiles @('*.finalize.json', '*.finalize-summary.json', '*.browser-check.json', '*.delivery.json', '*.delivery-pending.json')

# --- Codigo de la API ------------------------------------------------------
# Nunca se copian secretos ni node_modules. La evidencia es opcional.
$apiExcludeDirs = @('node_modules', '.git', 'coverage', 'dist')
$apiExcludeFiles = @('.env', '.env.vps', '.env.local', 'npm-debug.log*')
if (-not $IncludeEvidence) {
    $apiExcludeDirs += 'results'
}
Copy-Tree -Source (Join-Path $root 'api') -Destination (Join-Path $package 'api') `
    -ExcludeDirs $apiExcludeDirs -ExcludeFiles $apiExcludeFiles

# --- Carpeta tests/ de referencia -----------------------------------------
$testsExcludeDirs = @()
if (-not $IncludeEvidence) { $testsExcludeDirs += 'results' }
Copy-Tree -Source (Join-Path $root 'tests') -Destination (Join-Path $package 'tests') `
    -ExcludeDirs $testsExcludeDirs

# --- Verificacion de privacidad -------------------------------------------
$forbidden = Get-ChildItem $package -Recurse -Force -File -ErrorAction SilentlyContinue |
    Where-Object {
        $_.Name -in @('.env', '.env.vps', '.env.local') -or
        $_.FullName -match '\\node_modules\\' -or
        $_.FullName -match '\\\.git\\' -or
        $_.FullName -match '\\\.archify\\'
    }
if ($forbidden) {
    $forbidden | ForEach-Object { Write-Error "Archivo prohibido en el paquete: $($_.FullName)" }
    throw 'El paquete contiene archivos prohibidos; revisa las exclusiones.'
}

# --- Comprimir -------------------------------------------------------------
$outputDir = Split-Path -Parent $OutputPath
if ($outputDir -and -not (Test-Path $outputDir)) {
    New-Item -ItemType Directory -Path $outputDir -Force | Out-Null
}
if (Test-Path $OutputPath) { Remove-Item $OutputPath -Force }

Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory(
    $staging,
    $OutputPath,
    [System.IO.Compression.CompressionLevel]::Optimal,
    $true
)

$files = Get-ChildItem $package -Recurse -Force -File
$sizeMb = [math]::Round((($files | Measure-Object Length -Sum).Sum / 1MB), 2)
$zipMb = [math]::Round(((Get-Item $OutputPath).Length / 1MB), 2)

Write-Host ''
Write-Host '=== Paquete de handoff generado ===' -ForegroundColor Green
Write-Host ("Ruta     : {0}" -f $OutputPath)
Write-Host ("Archivos : {0}" -f $files.Count)
Write-Host ("Tamano   : {0} MB (zip {1} MB)" -f $sizeMb, $zipMb)
Write-Host ("Evidencia: {0}" -f ($(if ($IncludeEvidence) { 'incluida' } else { 'omitida (usa -IncludeEvidence)' })))
Write-Host ''
Write-Host 'Contenido de primer nivel:'
Get-ChildItem $package -Force | Sort-Object PSIsContainer, Name | ForEach-Object {
    $tag = if ($_.PSIsContainer) { '[dir] ' } else { '[file]' }
    Write-Host ("  {0} {1}" -f $tag, $_.Name)
}
Write-Host ''
Write-Host 'Siguiente paso: comparte el ZIP por el canal acordado y no incluyas credenciales reales en el mismo mensaje.'

Remove-Item $staging -Recurse -Force
