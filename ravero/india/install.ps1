param([Parameter(Mandatory=$true)][string]$Destination)
$ErrorActionPreference='Stop'
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.IO.Compression.FileSystem
$cache=Join-Path $env:LOCALAPPDATA 'Ravero\speech-cache-154'
$stage="$Destination.tmp-$PID"
New-Item -ItemType Directory -Path $cache,$stage -Force | Out-Null
function FileDigest([string]$p) {
  $digest=[Security.Cryptography.SHA256]::Create()
  $stream=[IO.File]::OpenRead($p)
  try {return [BitConverter]::ToString($digest.ComputeHash($stream)).Replace('-','')}
  finally {$stream.Dispose();$digest.Dispose()}
}
function Get-VoiceData($entry, [string]$outFile) {
  if ($entry.name -ne 'model.bin') {
    & "$env:WINDIR\System32\curl.exe" -fLsS --connect-timeout 20 --speed-time 45 --speed-limit 2048 --proto '=https' --proto-redir '=https' --output $outFile $entry.url
    if ($LASTEXITCODE -ne 0) { throw "Transfer failed for $($entry.name)" }
    return
  }
  & "$stage\python.exe" "$PSScriptRoot\download.py" $outFile
  if($LASTEXITCODE -ne 0){throw 'Resumable voice download interrupted'}
}
try {
  $files=Get-Content -Raw "$PSScriptRoot\files.json" | ConvertFrom-Json
  foreach ($file in $files) {
    $target=Join-Path $cache $file.name
    $file.name | Set-Content "$cache\step.txt"
    Write-Host "Checking $($file.name) ..."
    if (!(Test-Path $target) -or (FileDigest $target) -ne $file.sha) {
      $ok=$false
      foreach ($attempt in 1..3) {
        try {
          $local=Join-Path "$PSScriptRoot\offline" $file.name
          if(Test-Path $local){[IO.File]::Copy($local,"$target.part",$true)}
          else {Get-VoiceData $file "$target.part"}
          if ((Get-Item "$target.part").Length -ne $file.size -or (FileDigest "$target.part") -ne $file.sha) {throw 'Voice file verification failed'}
          [IO.File]::Copy("$target.part",$target,$true); [IO.File]::Delete("$target.part")
          for($k=0;$k -lt $file.chunks.Count;$k++){Remove-Item -LiteralPath "$target.part.$k" -ErrorAction SilentlyContinue}
          $ok=$true
          break
        } catch { $_ | Out-String | Add-Content "$cache\error.txt"
          Write-Warning $_; Start-Sleep -Seconds 2 }

      }
      if (!$ok) { throw "Download failed for $($file.name)" }
    }
    if ($file.name -match '\.(whl|zip)$'){
      [IO.Compression.ZipFile]::ExtractToDirectory($target,$stage)
    } else { Copy-Item $target $stage }
  }
  Copy-Item "$PSScriptRoot\kws" $stage -Recurse
  'CPU calibration' | Set-Content "$cache\step.txt"
  Write-Host "Testing local speech speed on 2, 3 and 4 CPU threads ..."
  $env:OPENBLAS_NUM_THREADS='1'
  & "$stage\python.exe" "$PSScriptRoot\india.py" $stage --tune
  if($LASTEXITCODE -ne 0){throw 'The voice runtime could not start'}
  if(Test-Path $Destination){throw 'Voice folder already exists'}
  Move-Item -LiteralPath $stage -Destination $Destination
  foreach($file in $files){Remove-Item -LiteralPath (Join-Path $cache $file.name) -ErrorAction SilentlyContinue}
} catch {
  $_ | Out-String | Add-Content "$cache\error.txt"
  Write-Host $_
  if(Test-Path $stage){Remove-Item -LiteralPath $stage -Recurse -Force}
  exit 1
}
