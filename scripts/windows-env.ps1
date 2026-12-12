# Dot-source from build scripts; no shell expression construction.
$ErrorActionPreference = 'Stop'
$RapRoot = Split-Path $PSScriptRoot -Parent
$localRustup = Join-Path $RapRoot '.tools/rustup'
if (Test-Path (Join-Path $localRustup 'toolchains/1.97.0-x86_64-pc-windows-msvc')) {
 $env:RUSTUP_HOME = $localRustup
 $env:RUSTUP_TOOLCHAIN = '1.97.0-x86_64-pc-windows-msvc'
}
$env:CARGO_TARGET_DIR = Join-Path $RapRoot '.nsh/cargo-target-windows'
$env:UV_CACHE_DIR = Join-Path $RapRoot '.tools/uv-cache-windows'
$env:UV_PYTHON_INSTALL_DIR = Join-Path $RapRoot '.tools/python-windows'
$env:PYTHONUTF8 = '1'
$env:PYTHONIOENCODING = 'utf-8'
function Invoke-RapTool {
 param([string]$Tool, [string[]]$ToolArgs)
 & $Tool @ToolArgs
 if ($LASTEXITCODE -ne 0) { throw "$Tool failed with exit code $LASTEXITCODE" }
}
function Get-RapNsh {
 $local = Join-Path $RapRoot '.tools/nsh/bin/nsh.exe'
 if (Test-Path $local) { return $local }
 return (Get-Command nsh -ErrorAction Stop).Source
}
function Get-RapPython([string]$Name) { return (Join-Path $RapRoot ".tools/$Name-python/Scripts/python.exe") }
function Assert-RapWindows {
 if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) { throw 'Run this script on Windows.' }
 if (-not [Environment]::Is64BitOperatingSystem) { throw 'Windows x64 is required.' }
 if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { throw 'First release targets Windows x64; ARM64 is not validated.' }
}
