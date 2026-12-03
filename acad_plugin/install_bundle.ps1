$ErrorActionPreference = "Stop"
$BuildRoot = Join-Path $PSScriptRoot "KJLProToolsBridge\bin\Release"
$TargetRoot = Join-Path $env:APPDATA "Autodesk\ApplicationPlugins"
$bundles = @(
    @{
        Name = "KJLProTools2026.bundle"
        Framework = "net8.0-windows"
        Description = "AutoCAD 2025/2026 (.NET 8)"
    },
    @{
        Name = "KJLProTools2027.bundle"
        Framework = "net10.0-windows"
        Description = "AutoCAD 2027 (.NET 10)"
    }
)

foreach ($bundle in $bundles) {
    $sourceBundle = Join-Path $PSScriptRoot $bundle.Name
    $sourceContents = Join-Path $sourceBundle "Contents"
    $buildOutput = Join-Path $BuildRoot $bundle.Framework
    $targetBundle = Join-Path $TargetRoot $bundle.Name
    $buildDll = Join-Path $buildOutput "KJLProToolsBridge.dll"

    if (-not (Test-Path $buildDll)) {
        throw "KJLProToolsBridge.dll introuvable dans $buildOutput. Compilez d'abord le plugin."
    }

    New-Item -ItemType Directory -Force -Path $sourceContents | Out-Null
    foreach ($file in @("KJLProToolsBridge.dll", "KJLProToolsBridge.deps.json", "KJLProToolsBridge.pdb")) {
        $buildFile = Join-Path $buildOutput $file
        if (Test-Path $buildFile) {
            Copy-Item -Path $buildFile -Destination (Join-Path $sourceContents $file) -Force
        }
    }

    New-Item -ItemType Directory -Force -Path $TargetRoot | Out-Null
    New-Item -ItemType Directory -Force -Path $targetBundle | Out-Null
    Copy-Item -Path (Join-Path $sourceBundle "*") -Destination $targetBundle -Recurse -Force
    Write-Host "[OK] $($bundle.Description) installe dans : $targetBundle" -ForegroundColor Green
}

Write-Host "Les bundles seront charges au prochain demarrage d'AutoCAD."
Write-Host "Pour une session deja ouverte, utilisez NETLOAD sur le DLL de la version correspondante."
