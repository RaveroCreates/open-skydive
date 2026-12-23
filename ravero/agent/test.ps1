$ErrorActionPreference='Stop'
if($env:RUNNER_ENVIRONMENT -ne 'github-hosted'){throw 'Hosted Windows only'}
$kws='sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01'
curl.exe -fLsS --retry 3 "https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models/$kws.tar.bz2" -o kws.tar.bz2
if((Get-FileHash kws.tar.bz2).Hash -ne 'f170013b4716e41b62b9bfd809687c207cef798ef9bc6534d524e17af9b6561a'){throw 'KWS digest mismatch'}
tar xf kws.tar.bz2
node ravero/india/prepare.mjs $kws
if($LASTEXITCODE){throw 'prepare'}
node ravero/agent/build.mjs
$compiler="${env:ProgramFiles(x86)}\NSIS\makensis.exe"
if (!(Test-Path $compiler)) { choco install nsis -y --no-progress }
& $compiler /V2 out/agent/agent.nsi
if($LASTEXITCODE){throw 'compile'}
$dir="$pwd\portable"
$app="$dir\resources\app"
$pack="$dir\resources\india154"
New-Item -ItemType Directory -Path $app -Force | Out-Null


& out/india/setup/install.ps1 -Destination $pack
if(!(Test-Path "$pack\threads.txt")){throw 'Voice fixture missing'}
$reg='HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Ravero'
if(Test-Path $reg){throw 'existing install'}
New-Item $reg -Force | Out-Null
Set-ItemProperty $reg InstallLocation $dir
Set-ItemProperty $reg DisplayVersion '1.5.6'
try {
  $base=(Get-FileHash "$pack\model.bin").Hash
  foreach($f in 'india.mjs','ravero.mjs','main.mjs','kws-apps.txt'){Set-Content "$app\desktop\$f" 'old'}
  $p=Start-Process out/agent/Ravero-1.5.7-Agent-Patch.exe -ArgumentList '/S' -PassThru -Wait
  if ($p.ExitCode -ne 0 -or (Get-ItemProperty $reg).DisplayVersion -ne '1.5.7'){throw 'Patch failed'}
  if((Get-FileHash "$pack\model.bin").Hash -ne $base){throw 'Model changed'}
  Get-ChildItem out/agent/input -Recurse -File | ForEach-Object {
    $dest=$_.FullName.Replace("$pwd\out\agent\input",$dir)
    if((Get-FileHash $dest).Hash -ne (Get-FileHash $_.FullName).Hash){throw "Mismatch $dest"}
  }
  Write-Host 'Patch applied and model preserved'
}finally{Remove-Item $reg}
node ravero/agent/audio.mjs
if($LASTEXITCODE){throw 'Could not prepare synthetic audio'}
node ravero/wake/check.mjs $pack "$app\desktop" out/voice-test "$pack\python.exe" 800 801 802 803
if($LASTEXITCODE){throw 'Complex Hinglish wake regression'}
