[CmdletBinding()]
param(
    [switch]$SkipBuild,
    [switch]$BuildOnly,
    [string]$AutoCADDir = "",
    [ValidateSet("Release", "Debug")]
    [string]$Configuration = "Release"
)

$ErrorActionPreference = "Stop"
$TargetScript = Join-Path $PSScriptRoot "acad_plugin\install_bundle.ps1"

if (-not (Test-Path -LiteralPath $TargetScript)) {
    throw "Script introuvable : $TargetScript"
}

& $TargetScript @PSBoundParameters
