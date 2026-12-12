param([switch]$SkipTests)
. "$PSScriptRoot/windows-env.ps1"
Assert-RapWindows
Push-Location $RapRoot
$meta = Get-Content (Join-Path $RapRoot 'nsh.json') -Raw | ConvertFrom-Json
$stage = Join-Path $RapRoot ('.nsh/windows-package-' + $meta.version)
try {
 if (-not $SkipTests) { & "$PSScriptRoot/verify-windows.ps1" }
 $stage = [IO.Path]::GetFullPath($stage)
 $workspace = [IO.Path]::GetFullPath($RapRoot).TrimEnd('\','/') + [IO.Path]::DirectorySeparatorChar
 if (-not $stage.StartsWith($workspace, [StringComparison]::OrdinalIgnoreCase)) { throw 'Package staging directory must be inside the project.' }
 if (Test-Path -LiteralPath $stage) {
  $resolvedStage = (Resolve-Path -LiteralPath $stage).Path
  if ($resolvedStage -ne $stage -or (Get-Item -LiteralPath $stage).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Package staging directory must not be a link.' }
  Remove-Item -LiteralPath $stage -Recurse -Force
 }
 Invoke-RapTool (Get-RapNsh) @('package','--target','windows','--out',$stage)
 $exe = @(Get-ChildItem $stage -Recurse -File -Filter '*.exe' | Where-Object { $_.BaseName -in @('SongStep') })
 if ($exe.Count -ne 1) { throw 'Cannot identify the packaged SongStep executable.' }
 $app = $exe[0].Directory.FullName
 $beat = Get-RapPython 'beat'
 $base = (& $beat -c 'import sys;print(sys.base_prefix)').Trim()
 if ($LASTEXITCODE -ne 0) { throw 'Cannot locate standalone Python base.' }
 # Assemble imports are tested before a final deliverable is published.
 Invoke-RapTool $beat @('scripts/runtime_bundle.py','--app',$app,'--system','windows','--base',$base,'--native-exe',$exe[0].FullName)
 $meta = Get-Content (Join-Path $RapRoot 'nsh.json') -Raw | ConvertFrom-Json
 $out = Join-Path $RapRoot '.nsh/out'; New-Item -ItemType Directory -Force -Path $out | Out-Null
 $zip = Join-Path $out ("SongStep-" + $meta.version + '-windows-x64.zip')
 # NSH's initial ZIP is intentionally ignored: it lacks the model runtimes.
 $tempZip = Join-Path $stage 'complete.zip'
 Invoke-RapTool $beat @('-c','import shutil,sys;shutil.make_archive(sys.argv[1],"zip",sys.argv[2])',($tempZip -replace '\.zip$',''),$app)
 Move-Item -Force $tempZip $zip
 Write-Host "Complete Windows application: $app"
 Write-Host "Distributable ZIP: $zip"
 Write-Host 'Run the Windows native acceptance checklist before distribution (docs/windows.md).'
} finally { Pop-Location }
