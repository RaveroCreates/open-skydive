$ErrorActionPreference='Stop'
if($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted'){ throw 'Hosted test only' }
$kws='sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01'
curl.exe -fLsS --retry 3 "https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models/$kws.tar.bz2" -o kws.tar.bz2
if((Get-FileHash kws.tar.bz2).Hash -ne 'f170013b4716e41b62b9bfd809687c207cef798ef9bc6534d524e17af9b6561a'){throw 'KWS digest mismatch'}
tar xf kws.tar.bz2
node ravero/india/prepare.mjs $kws
if($LASTEXITCODE){throw 'prepare'}
$compiler="${env:ProgramFiles(x86)}\NSIS\makensis.exe"
if (!(Test-Path $compiler)) { choco install nsis -y --no-progress }
py -3.11 -m pip install requests
py -3.11 ravero/india/offline.py
if($LASTEXITCODE){throw 'offline build'}
& $compiler /V2 /DOFFLINE out/india/india.nsi
if($LASTEXITCODE){throw 'compile'}
$reg='HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Ravero'
if(Test-Path $reg){throw 'existing install'}
New-Item $reg -Force | Out-Null
Set-ItemProperty $reg InstallLocation "$pwd\portable"
Set-ItemProperty $reg DisplayVersion '1.5.3'
try {
  $p=Start-Process out/india/Ravero-1.5.4-India-Offline.exe -ArgumentList '/S' -PassThru
  for($i=0;$i -lt 36;$i++){
    if($p.WaitForExit(10000)){break}
    Get-Content "$env:LOCALAPPDATA\Ravero\speech-cache-154\step.txt" -ErrorAction SilentlyContinue
  }
  if(!$p.HasExited){throw 'Installer timeout'}
  if ($p.ExitCode -ne 0) {
    Get-ChildItem "$env:LOCALAPPDATA\Ravero\speech-cache-154" -ErrorAction SilentlyContinue
    Get-Content "$env:LOCALAPPDATA\Ravero\speech-cache-154\error.txt" -ErrorAction SilentlyContinue
    throw "Patch failed $($p.ExitCode)"
  }
  if ((Get-ItemProperty $reg).DisplayVersion -ne '1.5.4'){throw 'version'}
  Get-Content portable/resources/india154/threads.txt
} finally {Remove-Item $reg}
