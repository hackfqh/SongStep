. "$PSScriptRoot/windows-env.ps1"
Assert-RapWindows
Push-Location $RapRoot
$oldDraft = $env:RAP_DRAFT_DIR; $oldSettings = $env:RAP_SETTINGS_DIR
$temp = Join-Path $RapRoot ('.nsh/windows-verify-' + [guid]::NewGuid().ToString('N'))
try {
 New-Item -ItemType Directory -Force -Path $temp | Out-Null
 $env:RAP_DRAFT_DIR = Join-Path $temp 'drafts'; $env:RAP_SETTINGS_DIR = Join-Path $temp 'settings'
 Invoke-RapTool (Get-RapPython 'beat') @('-m','unittest','discover','-s','tests/analysis')
 $nsh = Get-RapNsh
 Invoke-RapTool $nsh @('check')
 Invoke-RapTool $nsh @('test','--jobs','1')
} finally {
 $env:RAP_DRAFT_DIR = $oldDraft; $env:RAP_SETTINGS_DIR = $oldSettings
 if (Test-Path $temp) { Remove-Item -Recurse -Force $temp }
 Pop-Location
}
