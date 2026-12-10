[CmdletBinding()]
param(
    [switch]$SkipBuild,
    [switch]$BuildOnly,
    [string]$AutoCADDir = "",
    [ValidateSet("Release", "Debug")]
    [string]$Configuration = "Release"
)

$ErrorActionPreference = "Stop"

# Tout est resolu relativement a l'emplacement reel du script ($PSScriptRoot),
# quel que soit le repertoire courant ou le nom du dossier parent (espaces, "(2)", etc.).
$PluginRoot = $PSScriptRoot
$ProjectDir = Join-Path $PluginRoot "KJLProToolsBridge"
$ProjectFile = Join-Path $ProjectDir "KJLProToolsBridge.csproj"
$BuildRoot = Join-Path $ProjectDir ("bin\" + $Configuration)
$TargetRoot = Join-Path $env:APPDATA "Autodesk\ApplicationPlugins"

if (-not (Test-Path -LiteralPath $ProjectFile)) {
    throw "Projet C# introuvable : $ProjectFile"
}

function Find-AutoCADInstallation {
    param(
        [string[]]$CandidateDirs,
        [string[]]$RegistrySeriesPrefixes,
        [int]$TargetFrameworkAcadMajor,
        [string]$ExplicitDir
    )

    if (-not [string]::IsNullOrWhiteSpace($ExplicitDir)) {
        $trimmed = $ExplicitDir.Trim().TrimEnd('\', '/')
        $accore = Join-Path $trimmed "accoremgd.dll"
        if (-not (Test-Path -LiteralPath $accore)) {
            throw "accoremgd.dll introuvable dans le dossier -AutoCADDir fourni : $trimmed"
        }
        $major = [System.Diagnostics.FileVersionInfo]::GetVersionInfo($accore).FileMajorPart
        if (($major -eq 25 -or $major -eq 26) -and $major -ne $TargetFrameworkAcadMajor) {
            return $null
        }
        return $trimmed
    }

    foreach ($dir in $CandidateDirs) {
        if (-not [string]::IsNullOrWhiteSpace($dir) -and (Test-Path -LiteralPath (Join-Path $dir "accoremgd.dll"))) {
            return $dir
        }
    }

    $regBase = "HKLM:\SOFTWARE\Autodesk\AutoCAD"
    if (Test-Path -LiteralPath $regBase) {
        foreach ($prefix in $RegistrySeriesPrefixes) {
            $releaseKeys = Get-ChildItem -LiteralPath $regBase -ErrorAction SilentlyContinue |
                Where-Object { $_.PSChildName -like "$prefix*" }
            foreach ($relKey in $releaseKeys) {
                $subKeys = Get-ChildItem -LiteralPath $relKey.PSPath -ErrorAction SilentlyContinue
                foreach ($subKey in $subKeys) {
                    try {
                        $props = Get-ItemProperty -LiteralPath $subKey.PSPath -ErrorAction SilentlyContinue
                        $acadLoc = $props.AcadLocation
                        if (-not [string]::IsNullOrWhiteSpace($acadLoc)) {
                            $acadLoc = $acadLoc.Trim().TrimEnd('\', '/')
                            if (Test-Path -LiteralPath (Join-Path $acadLoc "accoremgd.dll")) {
                                return $acadLoc
                            }
                        }
                    } catch {
                    }
                }
            }
        }
    }

    return $null
}

function Get-InstalledDotNetMajors {
    param([string]$DotNetExe)
    $majors = @()
    if ([string]::IsNullOrWhiteSpace($DotNetExe)) {
        return $majors
    }
    try {
        $sdkLines = & $DotNetExe --list-sdks 2>$null
        foreach ($line in $sdkLines) {
            if ($line -match '^(\d+)\.') {
                $majors += [int]$Matches[1]
            }
        }
    } catch {
    }
    return ($majors | Select-Object -Unique)
}

function Copy-DirectoryContentsLiteral {
    param(
        [string]$SourceDir,
        [string]$DestinationDir
    )

    New-Item -ItemType Directory -Force -Path $DestinationDir | Out-Null
    $items = Get-ChildItem -LiteralPath $SourceDir -Force
    foreach ($item in $items) {
        $destItem = Join-Path $DestinationDir $item.Name
        if ($item.PSIsContainer) {
            Copy-DirectoryContentsLiteral -SourceDir $item.FullName -DestinationDir $destItem
        } else {
            Copy-Item -LiteralPath $item.FullName -Destination $destItem -Force
        }
    }
}

$bundles = @(
    @{
        Name = "KJLProTools2026.bundle"
        Framework = "net8.0-windows"
        RequiredSdkMajor = 8
        AcadFileMajor = 25
        Description = "AutoCAD 2025/2026 (.NET 8)"
        RegistryPrefixes = @("R25.")
        CandidateDirs = @(
            (Join-Path $env:ProgramFiles "Autodesk\AutoCAD 2025"),
            (Join-Path $env:ProgramFiles "Autodesk\AutoCAD 2026")
        )
    },
    @{
        Name = "KJLProTools2027.bundle"
        Framework = "net10.0-windows"
        RequiredSdkMajor = 10
        AcadFileMajor = 26
        Description = "AutoCAD 2027 (.NET 10)"
        RegistryPrefixes = @("R26.")
        CandidateDirs = @(
            (Join-Path $env:ProgramFiles "Autodesk\AutoCAD 2027")
        )
    }
)

Write-Host "=== Deploiement relatif KJL Pro Tools Bridge ===" -ForegroundColor Cyan
Write-Host "Dossier plugin : $PluginRoot"

$dotnetCmd = Get-Command dotnet -ErrorAction SilentlyContinue
$dotnetExe = if ($dotnetCmd) { $dotnetCmd.Source } else { $null }
$sdkMajors = Get-InstalledDotNetMajors -DotNetExe $dotnetExe

if (-not $BuildOnly) {
    $runningAcad = Get-Process -Name "acad" -ErrorAction SilentlyContinue
    if ($runningAcad) {
        Write-Warning "AutoCAD est actuellement ouvert (PID: $($runningAcad.Id -join ', ')). Si une DLL est deja chargee, fermez AutoCAD puis relancez ce script."
    }
}

$installedCount = 0
$builtCount = 0

foreach ($bundle in $bundles) {
    $sourceBundle = Join-Path $PluginRoot $bundle.Name
    $sourceContents = Join-Path $sourceBundle "Contents"
    $buildOutput = Join-Path $BuildRoot $bundle.Framework
    $targetBundle = Join-Path $TargetRoot $bundle.Name
    $buildDll = Join-Path $buildOutput "KJLProToolsBridge.dll"
    $bundledDll = Join-Path $sourceContents "KJLProToolsBridge.dll"

    $detectedAcadDir = Find-AutoCADInstallation `
        -CandidateDirs $bundle.CandidateDirs `
        -RegistrySeriesPrefixes $bundle.RegistryPrefixes `
        -TargetFrameworkAcadMajor $bundle.AcadFileMajor `
        -ExplicitDir $AutoCADDir

    if (-not $SkipBuild) {
        if ($detectedAcadDir -and $dotnetExe) {
            $hasSdk = ($sdkMajors -contains $bundle.RequiredSdkMajor) -or ($sdkMajors.Count -eq 0)
            if (-not $hasSdk -and $bundle.RequiredSdkMajor -lt 10) {
                # Un SDK superieur (.NET 9/10) peut compiler net8.0-windows dans certains cas
                $hasSdk = ($sdkMajors | Where-Object { $_ -ge $bundle.RequiredSdkMajor }).Count -gt 0
            }

            if ($hasSdk) {
                Write-Host "[BUILD] $($bundle.Description) via $detectedAcadDir ..." -ForegroundColor Yellow
                & $dotnetExe build $ProjectFile -c $Configuration -f $bundle.Framework "-p:AutoCADDir=$detectedAcadDir" --nologo
                if ($LASTEXITCODE -ne 0) {
                    throw "Echec de compilation pour $($bundle.Description) ($($bundle.Framework))."
                }
                $builtCount++
            } else {
                Write-Host "[INFO] SDK .NET $($bundle.RequiredSdkMajor) absent pour $($bundle.Description) ; utilisation des fichiers compiles si disponibles." -ForegroundColor DarkYellow
            }
        } elseif (-not $detectedAcadDir) {
            Write-Host "[INFO] $($bundle.Description) non detecte sur cette machine." -ForegroundColor DarkGray
        } elseif (-not $dotnetExe) {
            Write-Host "[INFO] CLI 'dotnet' absente ; tentative de deploiement depuis les binaires existants." -ForegroundColor DarkYellow
        }
    }

    if ($BuildOnly) {
        continue
    }

    $hasBuildOutput = Test-Path -LiteralPath $buildDll
    $hasBundledOutput = Test-Path -LiteralPath $bundledDll

    if ($hasBuildOutput) {
        New-Item -ItemType Directory -Force -Path $sourceContents | Out-Null
        foreach ($file in @("KJLProToolsBridge.dll", "KJLProToolsBridge.deps.json", "KJLProToolsBridge.pdb")) {
            $buildFile = Join-Path $buildOutput $file
            if (Test-Path -LiteralPath $buildFile) {
                Copy-Item -LiteralPath $buildFile -Destination (Join-Path $sourceContents $file) -Force
            }
        }
    } elseif ($hasBundledOutput -and ($SkipBuild -or -not $dotnetExe -or $detectedAcadDir)) {
        Write-Warning "Sortie '$Configuration\$($bundle.Framework)' absente ; copie du DLL precompile present dans $($bundle.Name)\Contents."
    } else {
        continue
    }

    try {
        New-Item -ItemType Directory -Force -Path $TargetRoot | Out-Null
        Copy-DirectoryContentsLiteral -SourceDir $sourceBundle -DestinationDir $targetBundle
        Write-Host "[OK] $($bundle.Description) installe dans : $targetBundle" -ForegroundColor Green
        $installedCount++
    } catch [System.IO.IOException] {
        throw "Impossible de copier $($bundle.Name) vers '$targetBundle' car un fichier est verrouille (fermez AutoCAD puis relancez)."
    }
}

if ($BuildOnly) {
    if ($builtCount -eq 0) {
        throw "Aucune cible .NET n'a pu etre compilee. Verifiez l'installation d'AutoCAD et du SDK .NET ou passez -AutoCADDir."
    }
    Write-Host "Compilation terminee ($builtCount cible(s))." -ForegroundColor Green
    exit 0
}

if ($installedCount -eq 0) {
    throw "Aucun bundle n'a ete installe. Verifiez qu'AutoCAD et le SDK .NET sont installes (ou passez -AutoCADDir `"C:\...\AutoCAD 202x`" ou -SkipBuild)."
}

Write-Host ""
Write-Host "Deploiement termine ($installedCount bundle(s) installe(s))." -ForegroundColor Green
Write-Host "Les bundles seront charges au prochain demarrage d'AutoCAD."
Write-Host "Pour une session deja ouverte, utilisez NETLOAD puis la commande KJLBRIDGE."
