package app.sonora.desktop

import android.annotation.SuppressLint
import android.graphics.Color
import android.os.Bundle
import android.webkit.WebView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {

    private var androidBridge: SonoraAndroidBridge? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.BLACK
        window.navigationBarColor = Color.BLACK
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }
    }

    @SuppressLint("JavascriptInterface", "SetJavaScriptEnabled")
    override fun onWebViewCreate(webView: WebView) {
        super.onWebViewCreate(webView)
        webView.setBackgroundColor(Color.parseColor("#0A0B0E"))
        webView.settings.domStorageEnabled = true
        webView.settings.mediaPlaybackRequiresUserGesture = false
        webView.settings.allowContentAccess = true
        webView.settings.allowFileAccess = true

        val bridge = SonoraAndroidBridge(this, webView)
        androidBridge = bridge
        webView.addJavascriptInterface(bridge, "__SONORA_ANDROID__")

        // Apply system window insets cleanly as CSS custom properties so bottom nav & header
        // respect Android status bars, camera cutouts, and gesture navigation bars.
        ViewCompat.setOnApplyWindowInsetsListener(webView) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val density = resources.displayMetrics.density.coerceAtLeast(1f)
            val topCss = (bars.top / density).toInt()
            val bottomCss = (bars.bottom / density).toInt()
            v.post {
                webView.evaluateJavascript(
                    "document.documentElement.style.setProperty('--android-inset-top','${topCss}px');" +
                        "document.documentElement.style.setProperty('--android-inset-bottom','${bottomCss}px');",
                    null
                )
            }
            insets
        }
    }

    override fun onDestroy() {
        androidBridge?.destroy()
        androidBridge = null
        super.onDestroy()
    }
}
