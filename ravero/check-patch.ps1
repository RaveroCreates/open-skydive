# Exercise both update paths in the disposable Windows runner only.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows') {throw 'CI only'}
$reg = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Ravero'
$dir = "$env:RUNNER_TEMP\RaveroInstall"
if ((Get-ItemProperty $reg).InstallLocation -ne $dir) { throw 'Unexpected fixture location' }
$payload = "$pwd\out\installer\payload"
$patch = "$pwd\out\patch"
$files = 'desktop/main.mjs','desktop/codex-bootstrap.mjs','desktop/codex-planner.mjs','ui/ravero-connect.mjs'
New-Item -ItemType Directory -Force $patch | Out-Null
Copy-Item ravero/patch/*.nsi $patch
Copy-Item out/installer/remove.nsh $patch
$compiler = "${env:ProgramFiles(x86)}\NSIS\makensis.exe"
function Invoke-Repair($file,$expect) {
  $p = Start-Process -FilePath $file -ArgumentList '/S' -Wait -PassThru
  if ($p.ExitCode -ne $expect) {throw "Patch returned $($p.ExitCode), expected $expect"}
}
$base = (Get-FileHash "$dir\Ravero.exe").Hash
$sentinel = "$dir\untouched.txt"
Set-Content $sentinel 'preserve'
foreach($kind in 'tiny','offline') {
  foreach ($file in $files) {
    $dest = "$patch\$kind\resources\app\$file"
    New-Item -ItemType Directory -Force (Split-Path $dest) | Out-Null
    Copy-Item "$payload\resources\app\$file" $dest
  }
  if ($kind -eq 'offline') {
    Copy-Item "$payload\resources\codex" "$patch\offline\resources\codex" -Recurse
    $exe = "$patch\Ravero-1.5-Offline-Patch.exe"
  } else {
    $exe = "$patch\Ravero-1.5-Mini-Patch.exe"
    Move-Item "$dir\resources\codex" "$env:RUNNER_TEMP\original-cli"
  }
  & $compiler /V2 "$patch\$kind.nsi"
  if ($LASTEXITCODE) {throw 'Patch compile failed'}
  Invoke-Repair $exe 2
  Set-ItemProperty $reg DisplayVersion '1.5.0'
  foreach($file in $files) { Set-Content "$dir\resources\app\$file" 'old module' }
  $lock = [IO.File]::Open("$dir\Ravero.exe",'Open','Read','Read')
  try { Invoke-Repair $exe 3 } finally { $lock.Dispose() }
  Invoke-Repair $exe 0
  foreach ($file in $files) {
    if ((Get-FileHash "$dir\resources\app\$file").Hash -ne (Get-FileHash "$payload\resources\app\$file").Hash) { throw "Mismatch $file" }
  }
  if ((Get-FileHash "$dir\Ravero.exe").Hash -ne $base -or (Get-Content $sentinel) -ne 'preserve') {throw 'Unrelated files changed'}
  Write-Host "$kind patch verified with version and locked-app checks"
}
if ((Get-FileHash "$dir\resources\codex\bin\codex.exe").Hash -ne (Get-FileHash "$payload\resources\codex\bin\codex.exe").Hash) {throw 'Wrong Codex binary'}
node ravero/check-setup.mjs
if ($LASTEXITCODE) {throw 'Patched login check failed'}
