$ErrorActionPreference='Stop'
if($env:RUNNER_ENVIRONMENT -ne 'github-hosted'){throw 'Hosted Windows only'}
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
if($LASTEXITCODE){throw 'offline assets'}
node --input-type=module -e "import {prepareCodexBinary} from './desktop/codex-bootstrap.mjs';import {resolve} from 'node:path';await prepareCodexBinary({userDataDir:resolve('portable/resources/codex')})"
if($LASTEXITCODE){throw 'codex staging'}
py -3.11 ravero/standalone/build.py portable
if($LASTEXITCODE){throw 'standalone staging'}
Move-Item portable out/preinstall
& $compiler /V2 out/standalone/setup.nsi
if($LASTEXITCODE){throw 'compile'}
$dir="$env:RUNNER_TEMP\RaveroInstall"
$reg='HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Ravero'
if((Test-Path $reg) -or (Test-Path $dir)){throw 'Unexpected pre-existing Ravero'}
$p=Start-Process "$pwd\out\standalone\Ravero-1.5.8-Setup.exe" -ArgumentList '/S',"/D=$dir" -PassThru -Wait
if ($p.ExitCode -or (Get-ItemProperty $reg).DisplayVersion -ne '1.5.8'){throw 'Clean install failed'}
$pack="$dir\resources\india154"
node ravero/agent/audio.mjs
if($LASTEXITCODE){throw 'Audio setup'}
node ravero/wake/check.mjs $pack "$dir\resources\app\desktop" out/voice-test "$pack\python.exe" 800 801 802 803
if($LASTEXITCODE){throw 'Wake regression'}
