$ErrorActionPreference="Stop"
$sdk="$env:LOCALAPPDATA\Android\Sdk"
$adb="$sdk\platform-tools\adb.exe"
$bt="$sdk\build-tools\36.0.0"
$jar="$sdk\platforms\android-36\android.jar"
$env:JAVA_HOME='C:\Program Files\Android\Android Studio\jbr'
$jdk="$env:JAVA_HOME\bin"
$serial="emulator-5582"
if((& $adb -s $serial shell getprop ro.boot.qemu.avd_name).Trim() -ne 'PlayLocal'){throw "Expected isolated PlayLocal AVD"}
$dir=Join-Path $env:TEMP "Play_AVD_1229\probe"
New-Item -ItemType Directory -Force -Path "$dir/assets","$dir/classes" | Out-Null
Copy-Item "$PSScriptRoot/../dist/index.html" "$dir/assets/index.html"
Push-Location $dir
try {
@"
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="uk.thewyj.playprobe">
<uses-sdk android:minSdkVersion="29" android:targetSdkVersion="35"/>
<application android:theme="@android:style/Theme.Material.Light.NoActionBar" android:hardwareAccelerated="false">
<activity android:name=".Probe" android:exported="true"/>
</application></manifest>
"@ | Set-Content AndroidManifest.xml -Encoding ascii
@"
package uk.thewyj.playprobe;
import android.app.Activity;
import android.os.Bundle;
import android.webkit.WebView;
public class Probe extends Activity {
 public void onCreate(Bundle state){
 super.onCreate(state);
 WebView.setWebContentsDebuggingEnabled(true);
 WebView v = new WebView(this);
 v.getSettings().setJavaScriptEnabled(true);
 v.getSettings().setDomStorageEnabled(true);
 v.getSettings().setAllowFileAccess(true);
 setContentView(v);
 v.loadUrl("file:///android_asset/index.html");
 }
}
"@ | Set-Content Probe.java -Encoding ascii
& "$jdk/javac.exe" -source 8 -target 8 -classpath $jar -d classes Probe.java
& "$bt/d8.bat" --lib $jar --min-api 29 --output . classes/uk/thewyj/playprobe/Probe.class
& "$bt/aapt2.exe" link -I $jar -A assets -o base.apk --manifest AndroidManifest.xml
& "$jdk/jar.exe" uf base.apk classes.dex
& "$bt/zipalign.exe" -f 4 base.apk aligned.apk
if(!(Test-Path 'test.jks')){& "$jdk/keytool.exe" -genkeypair -keystore test.jks -storepass android -keypass android -alias probe -keyalg RSA -validity 4 -dname CN=LocalProbe}
& "$bt/apksigner.bat" sign --ks test.jks --ks-pass pass:android --out test.apk aligned.apk
& $adb -s $serial install -r test.apk
& $adb -s $serial shell am start -n uk.thewyj.playprobe/.Probe
} finally {Pop-Location}
