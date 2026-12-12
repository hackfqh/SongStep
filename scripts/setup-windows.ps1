# Prerequisites: Windows x64, NSH 0.8.1, Rust MSVC + VS C++ Build Tools, uv.
. "$PSScriptRoot/windows-env.ps1"
Assert-RapWindows
Push-Location $RapRoot
try {
 foreach ($tool in @('uv','cargo','rustc')) { Get-Command $tool -ErrorAction Stop | Out-Null }
 Invoke-RapTool (Get-RapNsh) @('--version')
 Invoke-RapTool uv @('venv','.tools/beat-python','--python','3.11','--managed-python','--allow-existing')
 $beat = Get-RapPython 'beat'
 Invoke-RapTool uv @('pip','install','--python',$beat,'--torch-backend','cpu','-r','analysis/requirements-lock.txt')
 Invoke-RapTool uv @('venv','.tools/align-python','--python',$beat,'--allow-existing')
 Invoke-RapTool uv @('pip','install','--python',(Get-RapPython 'align'),'--torch-backend','cpu','--no-deps','-r','analysis/alignment-lock.txt')
 Invoke-RapTool uv @('venv','.tools/separate-python','--python',$beat,'--allow-existing')
 Invoke-RapTool uv @('pip','install','--python',(Get-RapPython 'separate'),'--torch-backend','cpu','-r','analysis/separation-lock.txt')
 Invoke-RapTool $beat @('scripts/prepare-models.py','beat')
 Invoke-RapTool $beat @('scripts/prepare-models.py','align')
 # Validate native wheels/imports immediately. Separation models download on use.
 foreach ($entry in @(@('beat','import torch,soundfile,beat_this'),@('align','import torch,stable_whisper,whisperx'),@('separate','import torch,audio_separator,soundfile'))) {
  Invoke-RapTool (Get-RapPython $entry[0]) @('-c',$entry[1])
 }
 Write-Host 'Windows CPU environments and verified beat/alignment models are ready.'
} finally { Pop-Location }
