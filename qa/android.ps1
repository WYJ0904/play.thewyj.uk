# Read-only snapshots on a user-selected Android device. No app install, reset or port changes.
param(
 [Parameter(Mandatory)][string]$Serial,
 [Parameter(Mandatory)][ValidateSet('Chrome','Samsung')][string]$Browser,
 [Parameter(Mandatory)][ValidateSet('cold','start','10min','20min','30min','recovered')][string]$Point,
 [string]$Adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
)
$ErrorActionPreference='Stop'
function Read-AndroidSample([string[]]$Arguments){
 $output=& $Adb -s $Serial @Arguments 2>&1
 if($LASTEXITCODE -ne 0){throw "adb failed $($Arguments -join ' ') $output"}
 return ($output -join "`n").Trim()
}
if((Read-AndroidSample @('get-state')) -ne 'device'){ throw 'Device unavailable' }
$package=if($Browser -eq 'Chrome'){'com.android.chrome'}else{'com.sec.android.app.sbrowser'}
$version=Read-AndroidSample @('shell','dumpsys','package',$package)
if($version -notmatch 'versionName=([^\s]+)'){throw "No browser version for $package"}
$browserVersion=$Matches[1]
$battery=Read-AndroidSample @('shell','dumpsys','battery')
$record=[ordered]@{
 time=(Get-Date).ToString('o')
 point=$Point
 model=Read-AndroidSample @('shell','getprop','ro.product.model')
 emulator=Read-AndroidSample @('shell','getprop','ro.kernel.qemu')
 android=Read-AndroidSample @('shell','getprop','ro.build.version.release')
 package=$package
 version=$browserVersion
 display=Read-AndroidSample @('shell','wm','size')
 battery=($battery -split "`n" | Where-Object {$_ -match 'powered:|temperature:|level:|scale:|status:|Charge counter:|voltage:'})
 memory=(Read-AndroidSample @('shell','dumpsys','meminfo',$package)) -split "`n" | Where-Object {$_ -match 'TOTAL PSS|TOTAL RSS|TOTAL SWAP|Native Heap|Java Heap'}
}
if(!$record.battery -or !$record.memory){throw 'Incomplete sample. Verify active browser and permissions.'}
$folder=Join-Path $PSScriptRoot '../evidence/p5/android'
[void][IO.Directory]::CreateDirectory($folder)
$name=(Get-Date -Format 'yyyyMMdd-HHmmss-fff')+"-$Browser-$Point.json"
$record|ConvertTo-Json -Depth 4|Out-File -FilePath (Join-Path $folder $name) -NoClobber -Encoding utf8
Write-Output $name
