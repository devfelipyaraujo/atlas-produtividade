import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ALLOWED_PERMISSIONS = [
  'android.permission.INTERNET',
  'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.VIBRATE',
];

/**
 * Atualiza o AndroidManifest.xml de forma idempotente:
 * 1) Garante permissões essenciais de rede/notificação
 * 2) Define android:allowBackup="false" por privacidade
 * 3) Registra o deep link OAuth Google: com.atlas.produtividade://auth-callback
 * 4) Configura android:windowSoftInputMode="adjustResize"
 */
export function patchManifestXmlContent(rawXml) {
  let xml = String(rawXml || '');

  for (const perm of ALLOWED_PERMISSIONS) {
    if (!xml.includes(`"${perm}"`)) {
      xml = xml.replace(
        '<application',
        `    <uses-permission android:name="${perm}" />\n    <application`,
      );
    }
  }

  if (/android:allowBackup\s*=\s*"[^"]*"/.test(xml)) {
    xml = xml.replace(/android:allowBackup\s*=\s*"[^"]*"/g, 'android:allowBackup="false"');
  } else if (xml.includes('<application')) {
    xml = xml.replace('<application', '<application\n        android:allowBackup="false"');
  }

  if (!xml.includes('android:scheme="com.atlas.produtividade"')) {
    const deepLinkFilter = `            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="com.atlas.produtividade" android:host="auth-callback" />
            </intent-filter>
        </activity>`;
    xml = xml.replace('</activity>', deepLinkFilter);
  }

  if (/android:windowSoftInputMode\s*=\s*"[^"]*"/.test(xml)) {
    xml = xml.replace(
      /android:windowSoftInputMode\s*=\s*"[^"]*"/g,
      'android:windowSoftInputMode="adjustResize"',
    );
  } else if (xml.includes('<activity')) {
    xml = xml.replace('<activity', '<activity\n            android:windowSoftInputMode="adjustResize"');
  }

  return xml;
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  const androidMain = path.join(process.cwd(), 'android', 'app', 'src', 'main');
  const manifestPath = path.join(androidMain, 'AndroidManifest.xml');
  const javaPkgDir = path.join(androidMain, 'java', 'com', 'atlas', 'produtividade');

  if (!fs.existsSync(manifestPath)) {
    throw new Error(`AndroidManifest.xml não encontrado em ${manifestPath}`);
  }

  // 1) Atualizar AndroidManifest.xml
  const patchedManifest = patchManifestXmlContent(fs.readFileSync(manifestPath, 'utf8'));
  fs.writeFileSync(manifestPath, patchedManifest, 'utf8');
  console.log('[ATLAS Android] AndroidManifest.xml atualizado com deep link OAuth com.atlas.produtividade://auth-callback.');

  fs.mkdirSync(javaPkgDir, { recursive: true });

  // 2) Criar AtlasAuthBrowserPlugin.java (Chrome Custom Tabs seguro para login Google/Gmail)
  const authBrowserPluginJava = `package com.atlas.produtividade;

import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import androidx.browser.customtabs.CustomTabColorSchemeParams;
import androidx.browser.customtabs.CustomTabsIntent;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "AtlasAuthBrowser")
public class AtlasAuthBrowserPlugin extends Plugin {
    private static volatile String pendingCallbackUrl = null;

    public static synchronized void setPendingCallbackUrl(String url) {
        pendingCallbackUrl = url;
    }

    @PluginMethod
    public synchronized void consumePendingCallback(PluginCall call) {
        String url = pendingCallbackUrl;
        pendingCallbackUrl = null;
        JSObject res = new JSObject();
        res.put("url", url != null ? url : "");
        call.resolve(res);
    }

    @PluginMethod
    public void open(PluginCall call) {
        String url = call.getString("url", "");
        if (url == null || url.trim().isEmpty()) {
            call.reject("URL de autenticação vazia.");
            return;
        }
        try {
            Uri uri = Uri.parse(url);
            String scheme = uri.getScheme();
            if (scheme == null || !scheme.equalsIgnoreCase("https")) {
                call.reject("Apenas URLs HTTPS são permitidas para autenticação.");
                return;
            }
            Context ctx = getActivity() != null ? getActivity() : getContext();
            CustomTabColorSchemeParams darkParams = new CustomTabColorSchemeParams.Builder()
                .setToolbarColor(Color.parseColor("#090D16"))
                .build();
            CustomTabsIntent customTabsIntent = new CustomTabsIntent.Builder()
                .setDefaultColorSchemeParams(darkParams)
                .setShowTitle(true)
                .build();
            if (getActivity() == null) {
                customTabsIntent.intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            }
            customTabsIntent.launchUrl(ctx, uri);
            JSObject res = new JSObject();
            res.put("opened", true);
            call.resolve(res);
        } catch (Exception e) {
            try {
                Intent fallback = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(fallback);
                JSObject res = new JSObject();
                res.put("opened", true);
                res.put("fallback", true);
                call.resolve(res);
            } catch (Exception e2) {
                call.reject("Falha ao abrir navegador para login Google: " + e2.getMessage());
            }
        }
    }
}
`;

  fs.writeFileSync(path.join(javaPkgDir, 'AtlasAuthBrowserPlugin.java'), authBrowserPluginJava, 'utf8');
  console.log('[ATLAS Android] AtlasAuthBrowserPlugin.java criado.');

  // 3) Atualizar MainActivity.java (WindowInsets, Back button, Deep Link OAuth Google)
  const mainActivityJava = `package com.atlas.produtividade;

import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import androidx.activity.OnBackPressedCallback;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(AtlasAuthBrowserPlugin.class);
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        int bgColor = Color.parseColor("#090D16");
        window.setStatusBarColor(bgColor);
        window.setNavigationBarColor(bgColor);

        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }

        View content = findViewById(android.R.id.content);
        if (content != null) {
            content.setBackgroundColor(bgColor);
            ViewCompat.setOnApplyWindowInsetsListener(content, (v, insets) -> {
                Insets sysBars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
                Insets imeInsets = insets.getInsets(WindowInsetsCompat.Type.ime());
                int bottomPad = Math.max(sysBars.bottom, imeInsets.bottom);
                v.setPadding(sysBars.left, sysBars.top, sysBars.right, bottomPad);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(content);
        }

        handleAuthDeepLinkIntent(getIntent());

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().evaluateJavascript(
                        "(window.__atlasHandleBackButton ? window.__atlasHandleBackButton() : 'ALLOW_EXIT')",
                        result -> {
                            if (result == null || "null".equals(result) || result.contains("ALLOW_EXIT")) {
                                runOnUiThread(() -> finish());
                            }
                        }
                    );
                } else {
                    finish();
                }
            }
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleAuthDeepLinkIntent(intent);
    }

    private void handleAuthDeepLinkIntent(Intent intent) {
        if (intent == null) return;
        Uri data = intent.getData();
        if (data == null) return;
        if (!"com.atlas.produtividade".equalsIgnoreCase(data.getScheme())) return;
        final String fullUrl = data.toString();
        intent.setData(null);
        AtlasAuthBrowserPlugin.setPendingCallbackUrl(fullUrl);
        if (getBridge() != null && getBridge().getWebView() != null) {
            final String jsQuoted = JSONObject.quote(fullUrl);
            getBridge().getWebView().post(() -> {
                getBridge().getWebView().evaluateJavascript(
                    "window.__atlasPendingOAuthCallbackUrl = " + jsQuoted + "; window.dispatchEvent(new CustomEvent('atlas-oauth-callback', { detail: { url: " + jsQuoted + " } }));",
                    null
                );
            });
        }
    }
}
`;

  fs.writeFileSync(path.join(javaPkgDir, 'MainActivity.java'), mainActivityJava, 'utf8');
  console.log('[ATLAS Android] MainActivity.java atualizado.');

  // 3B) Cor de fundo escura (#090D16) para ícone adaptativo Android
  const valuesDir = path.join(androidMain, 'res', 'values');
  fs.mkdirSync(valuesDir, { recursive: true });
  fs.writeFileSync(
    path.join(valuesDir, 'ic_launcher_background.xml'),
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#090D16</color>\n</resources>\n`,
    'utf8',
  );

  // 4) Configurar versionCode, versionName, androidx.browser e signingConfigs.release no build.gradle
  const appGradlePath = path.join(process.cwd(), 'android', 'app', 'build.gradle');
  if (fs.existsSync(appGradlePath)) {
    const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'));
    const semver = String(pkg.version || '1.0.0').trim();
    const parts = semver.split('.').map((n) => Number(n) || 0);
    const verCode = Math.max(1, parts[0] * 10000 + parts[1] * 100 + parts[2]);

    let gradle = fs.readFileSync(appGradlePath, 'utf8');
    gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${verCode}`);
    gradle = gradle.replace(/versionName\s+"[^"]+"/, `versionName "${semver}"`);

    if (!gradle.includes('signingConfigs {')) {
      const signingBlock = `    signingConfigs {
        release {
            def ksPath = System.getenv("ANDROID_KEYSTORE_PATH")
            if (ksPath != null && !ksPath.isEmpty()) {
                storeFile file(ksPath)
                storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias System.getenv("ANDROID_KEY_ALIAS")
                keyPassword System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }
    buildTypes {`;
      gradle = gradle.replace('    buildTypes {', signingBlock);
    }

    if (!gradle.includes('signingConfig signingConfigs.release')) {
      gradle = gradle.replace(
        /(buildTypes\s*\{\s*\r?\n\s*release\s*\{)/,
        `$1\n            if (System.getenv("ANDROID_KEYSTORE_PATH")) {\n                signingConfig signingConfigs.release\n            }`,
      );
    }

    if (!gradle.includes('androidx.browser:browser')) {
      gradle = gradle.replace(
        /dependencies\s*\{/,
        'dependencies {\n    implementation "androidx.browser:browser:1.8.0"',
      );
    }

    fs.writeFileSync(appGradlePath, gradle, 'utf8');
    console.log(`[ATLAS Android] build.gradle configurado: versionCode=${verCode}, versionName=${semver}.`);
  }
}
