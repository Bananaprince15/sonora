package app.sonora.desktop

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.os.Bundle
import android.view.ViewGroup
import android.webkit.WebSettings
import android.webkit.WebView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import kotlin.math.max

class MainActivity : TauriActivity() {

    private var androidBridge: SonoraAndroidBridge? = null
    private var activeWebView: WebView? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        applyDarkSystemChrome()
    }

    override fun onResume() {
        super.onResume()
        // Re-assert dark status/navigation bars & request insets after Tauri/tao window resume
        applyDarkSystemChrome()
        activeWebView?.let { wv ->
            applyPhysicalSystemBarMargins(wv, ViewCompat.getRootWindowInsets(window.decorView))
            ViewCompat.requestApplyInsets(window.decorView)
        }
    }

    private fun applyDarkSystemChrome() {
        window.decorView.setBackgroundColor(Color.parseColor("#000000"))
        window.statusBarColor = Color.parseColor("#000000")
        window.navigationBarColor = Color.parseColor("#000000")
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }
    }

    private fun fallbackStatusBarHeightPx(): Int {
        val resId = resources.getIdentifier("status_bar_height", "dimen", "android")
        return if (resId > 0) resources.getDimensionPixelSize(resId)
        else (28 * resources.displayMetrics.density).toInt()
    }

    /**
     * Physically offsets the WebView bounds via MarginLayoutParams (and parent background)
     * so Chromium's (0,0) viewport ALWAYS starts below the Android status/notification bar
     * and ends above the navigation bar (WebView.setPadding alone is ignored by Chromium!).
     */
    private fun applyPhysicalSystemBarMargins(webView: WebView, rootInsets: WindowInsetsCompat?) {
        val bars = rootInsets?.getInsets(
            WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
        )
        val topPx = max(bars?.top ?: 0, fallbackStatusBarHeightPx())
        val bottomPx = bars?.bottom ?: 0
        val leftPx = bars?.left ?: 0
        val rightPx = bars?.right ?: 0

        (webView.parent as? ViewGroup)?.setBackgroundColor(Color.parseColor("#000000"))

        val lp = webView.layoutParams
        if (lp is ViewGroup.MarginLayoutParams) {
            if (lp.topMargin != topPx || lp.bottomMargin != bottomPx || lp.leftMargin != leftPx || lp.rightMargin != rightPx) {
                lp.setMargins(leftPx, topPx, rightPx, bottomPx)
                webView.layoutParams = lp
                webView.requestLayout()
            }
        }
    }

    @SuppressLint("JavascriptInterface", "SetJavaScriptEnabled")
    override fun onWebViewCreate(webView: WebView) {
        super.onWebViewCreate(webView)
        activeWebView = webView
        webView.setBackgroundColor(Color.parseColor("#000000"))
        webView.settings.domStorageEnabled = true
        webView.settings.mediaPlaybackRequiresUserGesture = false
        webView.settings.allowContentAccess = true
        webView.settings.allowFileAccess = true
        webView.settings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW

        // Clear stale cached WebView assets once whenever the APK versionCode increments
        try {
            val prefs = getSharedPreferences("sonora_build_meta", Context.MODE_PRIVATE)
            val savedVer = prefs.getInt("last_version_code", -1)
            if (savedVer != BuildConfig.VERSION_CODE) {
                webView.clearCache(true)
                prefs.edit().putInt("last_version_code", BuildConfig.VERSION_CODE).apply()
            }
        } catch (_: Throwable) {
        }

        val bridge = SonoraAndroidBridge(this, webView)
        androidBridge = bridge
        webView.addJavascriptInterface(bridge, "__SONORA_ANDROID__")

        applyPhysicalSystemBarMargins(webView, ViewCompat.getRootWindowInsets(window.decorView))

        ViewCompat.setOnApplyWindowInsetsListener(window.decorView) { _, insets ->
            applyPhysicalSystemBarMargins(webView, insets)
            insets
        }
        webView.post {
            applyPhysicalSystemBarMargins(webView, ViewCompat.getRootWindowInsets(window.decorView))
            ViewCompat.requestApplyInsets(window.decorView)
        }
    }

    override fun onDestroy() {
        activeWebView = null
        androidBridge?.destroy()
        androidBridge = null
        super.onDestroy()
    }
}
