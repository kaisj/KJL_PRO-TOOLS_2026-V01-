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
        [int[]]$AllowedAcadMajors,
        [string]$ExplicitDir
    )

    if (-not [string]::IsNullOrWhiteSpace($ExplicitDir)) {
        $trimmed = $ExplicitDir.Trim().TrimEnd('\', '/')
        $accore = Join-Path $trimmed "accoremgd.dll"
        if (-not (Test-Path -LiteralPath $accore)) {
            throw "accoremgd.dll introuvable dans le dossier -AutoCADDir fourni : $trimmed"
        }
        $major = [System.Diagnostics.FileVersionInfo]::GetVersionInfo($accore).FileMajorPart
        if ($AllowedAcadMajors -and ($AllowedAcadMajors -notcontains $major)) {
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

function Register-AcadDemandLoad {
    param(
        [string[]]$RegistrySeriesPrefixes,
        [string]$LoaderDllPath,
        [string]$Description
    )

    if (-not (Test-Path -LiteralPath $LoaderDllPath)) {
        return 0
    }

    $registered = 0
    foreach ($hkcuRoot in @("HKCU:\Software\Autodesk\AutoCAD", "HKCU:\Software\Autodesk\AutoCAD Structural Detailing")) {
        if (-not (Test-Path -LiteralPath $hkcuRoot)) {
            continue
        }
        foreach ($prefix in $RegistrySeriesPrefixes) {
            $relKeys = Get-ChildItem -LiteralPath $hkcuRoot -ErrorAction SilentlyContinue |
                Where-Object { $_.PSChildName -like "$prefix*" }
            foreach ($relKey in $relKeys) {
                $prodKeys = Get-ChildItem -LiteralPath $relKey.PSPath -ErrorAction SilentlyContinue |
                    Where-Object { $_.PSChildName -like "ACAD-*" -or $_.PSChildName -like "ACAD-*:*" }
                foreach ($prodKey in $prodKeys) {
                    try {
                        $appsPath = Join-Path $prodKey.PSPath "Applications"
                        if (-not (Test-Path -LiteralPath $appsPath)) {
                            New-Item -Path $appsPath -Force | Out-Null
                        }
                        $appKey = Join-Path $appsPath "KJLProToolsBridge"
                        New-Item -Path $appKey -Force | Out-Null
                        New-ItemProperty -Path $appKey -Name "DESCRIPTION" -Value $Description -PropertyType String -Force | Out-Null
                        New-ItemProperty -Path $appKey -Name "LOADER" -Value $LoaderDllPath -PropertyType String -Force | Out-Null
                        New-ItemProperty -Path $appKey -Name "MANAGED" -Value 1 -PropertyType DWord -Force | Out-Null
                        # LOADCTRLS=14: startup (2) + command invocation (4) + user/application request (8).
                        # Autodesk defines bit 0x02 as loading the assembly when AutoCAD starts.
                        New-ItemProperty -Path $appKey -Name "LOADCTRLS" -Value 14 -PropertyType DWord -Force | Out-Null

                        $cmdsKey = Join-Path $appKey "Commands"
                        New-Item -Path $cmdsKey -Force | Out-Null
                        New-ItemProperty -Path $cmdsKey -Name "KJLBRIDGE" -Value "KJLBRIDGE" -PropertyType String -Force | Out-Null
                        $registered++
                    } catch {
                    }
                }
            }
        }
    }
    return $registered
}

$bundles = @(
    @{
        Name = "KJLProTools2015.bundle"
        Framework = "net45"
        AcadVariant = "2015"
        OutputSubdir = "acad2015"
        RequiredSdkMajor = 6
        AllowedAcadMajors = @(20)
        RegisterDemandLoad = $true
        Description = "AutoCAD / Structural Detailing 2015 (.NET Framework 4.5)"
        RegistryPrefixes = @("R20.0", "R20.")
        CandidateDirs = @(
            (Join-Path $env:ProgramFiles "Autodesk\AutoCAD 2015"),
            (Join-Path $env:ProgramFiles "Autodesk\AutoCAD Structural Detailing 2015")
        )
    },
    @{
        Name = "KJLProTools2023.bundle"
        Framework = "net48"
        AcadVariant = "2023"
        OutputSubdir = "acad2023"
        RequiredSdkMajor = 6
        AllowedAcadMajors = @(24)
        RegisterDemandLoad = $true
        Description = "Civil 3D / AutoCAD 2021-2024 (.NET Framework 4.8)"
        RegistryPrefixes = @("R24.2", "R24.")
        CandidateDirs = @(
            (Join-Path $env:ProgramFiles "Autodesk\AutoCAD 2023"),
            (Join-Path $env:ProgramFiles "Autodesk\AutoCAD Civil 3D 2023"),
            (Join-Path $env:ProgramFiles "Autodesk\Civil 3D 2023"),
            (Join-Path $env:ProgramFiles "Autodesk\AutoCAD 2024"),
            (Join-Path $env:ProgramFiles "Autodesk\AutoCAD 2022"),
            (Join-Path $env:ProgramFiles "Autodesk\AutoCAD 2021")
        )
    },
    @{
        Name = "KJLProTools2026.bundle"
        Framework = "net8.0-windows"
        AcadVariant = ""
        OutputSubdir = ""
        RequiredSdkMajor = 8
        AllowedAcadMajors = @(25)
        RegisterDemandLoad = $true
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
        AcadVariant = ""
        OutputSubdir = ""
        RequiredSdkMajor = 10
        AllowedAcadMajors = @(26)
        RegisterDemandLoad = $true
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
    $runningAcad = Get-Process -Name "acad", "acadlt" -ErrorAction SilentlyContinue
    if ($runningAcad) {
        Write-Warning "AutoCAD / Civil 3D est actuellement ouvert (PID: $($runningAcad.Id -join ', ')). Si une DLL est deja chargee, fermez AutoCAD puis relancez ce script."
    }
}

$installedCount = 0
$builtCount = 0

foreach ($bundle in $bundles) {
    $sourceBundle = Join-Path $PluginRoot $bundle.Name
    $sourceContents = Join-Path $sourceBundle "Contents"
    $subFolder = if ($bundle.OutputSubdir) { $bundle.OutputSubdir } else { $bundle.Framework }
    $buildOutput = Join-Path $BuildRoot $subFolder
    $targetBundle = Join-Path $TargetRoot $bundle.Name
    $buildDll = Join-Path $buildOutput "KJLProToolsBridge.dll"
    $bundledDll = Join-Path $sourceContents "KJLProToolsBridge.dll"

    $detectedAcadDir = Find-AutoCADInstallation `
        -CandidateDirs $bundle.CandidateDirs `
        -RegistrySeriesPrefixes $bundle.RegistryPrefixes `
        -AllowedAcadMajors $bundle.AllowedAcadMajors `
        -ExplicitDir $AutoCADDir

    if (-not $SkipBuild) {
        if ($detectedAcadDir -and $dotnetExe) {
            $hasSdk = ($sdkMajors -contains $bundle.RequiredSdkMajor) -or ($sdkMajors.Count -eq 0)
            if (-not $hasSdk -and $bundle.RequiredSdkMajor -lt 10) {
                # Un SDK superieur (.NET 8/9/10) peut compiler net48 / net8.0-windows
                $hasSdk = ($sdkMajors | Where-Object { $_ -ge $bundle.RequiredSdkMajor }).Count -gt 0
            }

            if ($hasSdk) {
                Write-Host "[BUILD] $($bundle.Description) via $detectedAcadDir ..." -ForegroundColor Yellow
                $buildArgs = @(
                    "build",
                    $ProjectFile,
                    "-c", $Configuration,
                    "-f", $bundle.Framework,
                    "-p:AutoCADDir=$detectedAcadDir",
                    "--nologo"
                )
                if ($bundle.AcadVariant) {
                    $buildArgs += "-p:AcadVariant=$($bundle.AcadVariant)"
                }
                if ($bundle.OutputSubdir) {
                    $buildArgs += "-p:AcadOutputSubdir=$($bundle.OutputSubdir)"
                }
                & $dotnetExe @buildArgs
                if ($LASTEXITCODE -ne 0) {
                    throw "Echec de compilation pour $($bundle.Description) ($($bundle.Framework))."
                }
                $builtCount++
            } else {
                Write-Host "[INFO] SDK .NET $($bundle.RequiredSdkMajor)+ absent pour $($bundle.Description) ; utilisation des fichiers compiles si disponibles." -ForegroundColor DarkYellow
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
        Get-ChildItem -LiteralPath $sourceContents -File -ErrorAction SilentlyContinue |
            Where-Object { $_.Extension -in @(".dll", ".pdb", ".json") } |
            Remove-Item -Force -ErrorAction SilentlyContinue
        Get-ChildItem -LiteralPath $buildOutput -File |
            Where-Object { $_.Extension -in @(".dll", ".pdb") -or $_.Name -eq "KJLProToolsBridge.deps.json" } |
            ForEach-Object {
                Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $sourceContents $_.Name) -Force
            }
    } elseif ($hasBundledOutput -and ($SkipBuild -or -not $dotnetExe -or $detectedAcadDir)) {
        Write-Warning "Sortie '$Configuration\$subFolder' absente ; copie du DLL precompile present dans $($bundle.Name)\Contents."
    } else {
        continue
    }

    try {
        New-Item -ItemType Directory -Force -Path $TargetRoot | Out-Null
        $targetContents = Join-Path $targetBundle "Contents"
        if (Test-Path -LiteralPath $targetContents) {
            Get-ChildItem -LiteralPath $targetContents -File -ErrorAction SilentlyContinue |
                Where-Object { $_.Extension -in @(".dll", ".pdb", ".json") } |
                Remove-Item -Force -ErrorAction SilentlyContinue
        }
        Copy-DirectoryContentsLiteral -SourceDir $sourceBundle -DestinationDir $targetBundle
        if (Get-Command Unblock-File -ErrorAction SilentlyContinue) {
            Get-ChildItem -LiteralPath $targetContents -File -ErrorAction SilentlyContinue |
                Where-Object { $_.Extension -in @(".dll", ".xml") } |
                ForEach-Object { try { Unblock-File -LiteralPath $_.FullName -ErrorAction SilentlyContinue } catch {} }
        }
        if ($bundle.RegisterDemandLoad) {
            $targetDll = Join-Path $targetContents "KJLProToolsBridge.dll"
            $regCount = Register-AcadDemandLoad -RegistrySeriesPrefixes $bundle.RegistryPrefixes -LoaderDllPath $targetDll -Description $bundle.Description
            if ($regCount -gt 0) {
                Write-Host "[OK] Chargement automatique HKCU enregistre pour $regCount profil(s) $($bundle.Name)." -ForegroundColor DarkGreen
            }
        }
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
