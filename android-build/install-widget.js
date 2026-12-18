// Ajoute le widget au projet Android : node install-widget.js <dossier android/>   (peut être relancé sans risque)
const fs = require('fs'), path = require('path');
const dst = process.argv[2]; if (!dst) { console.error('usage: node install-widget.js <dossier android>'); process.exit(1); }
const src = path.join(__dirname, 'widget'), main = path.join(dst, 'app/src/main');
const copy = (from, to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); };
for (const f of ['MonTempsWidget.java', 'WidgetPlugin.java']) copy(path.join(src, 'java', f), path.join(main, 'java/fr/montemps/app', f));
for (const f of ['layout/widget.xml', 'drawable/widget_bg.xml', 'drawable/widget_progress.xml', 'xml/widget_info.xml', 'values/widget_strings.xml']) copy(path.join(src, 'res', f), path.join(main, 'res', f));
// manifeste
const mf = path.join(main, 'AndroidManifest.xml'); let m = fs.readFileSync(mf, 'utf8');
if (!m.includes('MonTempsWidget')) {
  m = m.replace('</application>', `        <receiver android:name=".MonTempsWidget" android:label="Mon Temps" android:exported="true">
            <intent-filter><action android:name="android.appwidget.action.APPWIDGET_UPDATE" /></intent-filter>
            <meta-data android:name="android.appwidget.provider" android:resource="@xml/widget_info" />
        </receiver>
    </application>`);
  fs.writeFileSync(mf, m);
}
// activité principale : enregistre le plugin
fs.writeFileSync(path.join(main, 'java/fr/montemps/app/MainActivity.java'), `package fr.montemps.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(WidgetPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
`);
console.log('widget installé dans', dst);
