import fs from 'node:fs';
import path from 'node:path';

const manifestPath = path.resolve('src-tauri/gen/android/app/src/main/AndroidManifest.xml');
if (!fs.existsSync(manifestPath)) {
  console.error(`Android manifest not found at ${manifestPath}`);
  process.exit(1);
}

let xml = fs.readFileSync(manifestPath, 'utf8');
const entries = [
  '<uses-permission android:name="android.permission.RECORD_AUDIO" />',
  '<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />',
  '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
  '<uses-feature android:name="android.hardware.microphone" android:required="false" />',
];
const missing = entries.filter((entry) => !xml.includes(entry));
if (missing.length > 0) {
  const internet = '<uses-permission android:name="android.permission.INTERNET" />';
  const block = missing.map((entry) => `    ${entry}`).join('\n');
  if (xml.includes(internet)) {
    xml = xml.replace(internet, `${internet}\n${block}`);
  } else {
    xml = xml.replace('<application', `${block}\n    <application`);
  }
  fs.writeFileSync(manifestPath, xml);
}

const updated = fs.readFileSync(manifestPath, 'utf8');
if (!entries.every((entry) => updated.includes(entry))) {
  console.error('Android manifest patch did not apply cleanly.');
  process.exit(1);
}
