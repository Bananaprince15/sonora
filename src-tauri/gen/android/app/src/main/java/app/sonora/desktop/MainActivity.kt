package app.sonora.desktop

import android.annotation.SuppressLint
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.net.http.SslError
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.ViewGroup
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.ListenableFuture
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject
import kotlin.math.max

class MainActivity : TauriActivity(), SensorEventListener {

    companion object {
        private const val TAG = "SonoraWebView"
    }

    override val handleBackNavigation: Boolean = false

    private var androidBridge: SonoraAndroidBridge? = null
    private var mediaControllerFuture: ListenableFuture<MediaController>? = null
    private var mediaController: MediaController? = null
    private var activeWebView: WebView? = null
    private var backCallback: OnBackPressedCallback? = null

    private var sensorManager: SensorManager? = null
    private var rotationSensor: Sensor? = null
    private var gyroRequested: Boolean = false
    private var isActivityResumed: Boolean = false
    private var lastGyroEmitMs: Long = 0L
    private val rotMatrix = FloatArray(9)
    private val orientationAngles = FloatArray(3)
    private var pendingOpenNowPlaying: Boolean = false
    private var recreatingAfterWebViewCrash: Boolean = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        try {
            OnDeviceYouTubeExtractor.ensureInitialized()
        } catch (err: Throwable) {
            Log.e("SonoraExtractor", "Deferred NewPipe init failed onCreate", err)
        }
        applyDarkSystemChrome()
        sensorManager = getSystemService(Context.SENSOR_SERVICE) as? SensorManager
        rotationSensor = sensorManager?.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR)
        registerBackNavigationCallback()
        handleIncomingIntent(intent)
    }

    private fun registerBackNavigationCallback() {
        val cb = object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val wv = activeWebView
                if (wv == null || isFinishing || isDestroyed) {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                    isEnabled = true
                    return
                }
                wv.evaluateJavascript(
                    "(function(){try{return Boolean(window.__sonoraHandleBack && window.__sonoraHandleBack());}catch(e){return false;}})()"
                ) { raw ->
                    val handled = raw?.trim()?.equals("true", ignoreCase = true) == true
                    if (!handled) {
                        runOnUiThread {
                            if (!isFinishing && !isDestroyed) {
                                moveTaskToBack(true)
                            }
                        }
                    }
                }
            }
        }
        backCallback = cb
        onBackPressedDispatcher.addCallback(this, cb)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIncomingIntent(intent)
    }

    private fun handleIncomingIntent(intent: Intent?) {
        if (intent?.getBooleanExtra(SonoraWidgetProvider.EXTRA_OPEN_NOW_PLAYING, false) == true) {
            intent.removeExtra(SonoraWidgetProvider.EXTRA_OPEN_NOW_PLAYING)
            if (activeWebView != null) {
                SonoraPlaybackCoordinator.emitOpenNowPlaying()
            } else {
                pendingOpenNowPlaying = true
            }
        }
    }

    private fun emitAppVisibility(visible: Boolean) {
        val wv = activeWebView ?: return
        if (isFinishing || isDestroyed) return
        wv.post {
            if (!isFinishing && !isDestroyed) {
                try {
                    wv.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('sonora:app-visibility', { detail: { visible: $visible } }));",
                        null
                    )
                } catch (_: Throwable) {
                }
            }
        }
    }

    private fun connectMediaController() {
        if (mediaControllerFuture != null) return
        try {
            val token = SessionToken(
                applicationContext,
                ComponentName(applicationContext, SonoraPlaybackService::class.java)
            )
            val future = MediaController.Builder(applicationContext, token).buildAsync()
            mediaControllerFuture = future
            future.addListener({
                if (!isDestroyed) {
                    mediaController = runCatching { future.get() }.getOrNull()
                }
            }, ContextCompat.getMainExecutor(this))
        } catch (err: Throwable) {
            Log.w(TAG, "MediaController connection failed: ${err.message}")
            mediaControllerFuture = null
        }
    }

    override fun onStart() {
        super.onStart()
        connectMediaController()
        emitAppVisibility(true)
    }

    override fun onResume() {
        super.onResume()
        isActivityResumed = true
        applyDarkSystemChrome()
        activeWebView?.let { wv ->
            applyPhysicalSystemBarMargins(wv, ViewCompat.getRootWindowInsets(window.decorView))
            ViewCompat.requestApplyInsets(window.decorView)
        }
        updateGyroRegistration()
        emitAppVisibility(true)
        androidBridge?.pushFullSnapshotNow()
    }

    override fun onPause() {
        isActivityResumed = false
        sensorManager?.unregisterListener(this)
        emitAppVisibility(false)
        super.onPause()
    }

    override fun onStop() {
        sensorManager?.unregisterListener(this)
        emitAppVisibility(false)
        super.onStop()
    }

    fun setGyroEnabled(enabled: Boolean) {
        runOnUiThread {
            gyroRequested = enabled
            updateGyroRegistration()
        }
    }

    private fun updateGyroRegistration() {
        val mgr = sensorManager ?: return
        val sensor = rotationSensor ?: return
        mgr.unregisterListener(this)
        if (gyroRequested && isActivityResumed) {
            mgr.registerListener(this, sensor, 33_333) // ~30Hz throttled
        }
    }

    override fun onSensorChanged(event: SensorEvent?) {
        if (event?.sensor?.type != Sensor.TYPE_ROTATION_VECTOR) return
        val now = System.currentTimeMillis()
        if (now - lastGyroEmitMs < 32L) return
        lastGyroEmitMs = now

        val wv = activeWebView ?: return
        if (isFinishing || isDestroyed) return
        try {
            SensorManager.getRotationMatrixFromVector(rotMatrix, event.values)
            SensorManager.getOrientation(rotMatrix, orientationAngles)
            val pitchDeg = Math.toDegrees(orientationAngles[1].toDouble()).coerceIn(-45.0, 45.0)
            val rollDeg = Math.toDegrees(orientationAngles[2].toDouble()).coerceIn(-45.0, 45.0)
            val payload = JSONObject().apply {
                put("pitch", pitchDeg)
                put("roll", rollDeg)
            }.toString()
            wv.post {
                if (!isFinishing && !isDestroyed) {
                    wv.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('sonora:android-gyro', { detail: $payload }));",
                        null
                    )
                }
            }
        } catch (_: Throwable) {
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

    private fun applyDarkSystemChrome() {
        window.decorView.setBackgroundColor(Color.parseColor("#09090B"))
        window.statusBarColor = Color.parseColor("#09090B")
        window.navigationBarColor = Color.parseColor("#09090B")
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

        (webView.parent as? ViewGroup)?.setBackgroundColor(Color.parseColor("#09090B"))

        val lp = webView.layoutParams
        if (lp is ViewGroup.MarginLayoutParams) {
            if (lp.topMargin != topPx || lp.bottomMargin != bottomPx || lp.leftMargin != leftPx || lp.rightMargin != rightPx) {
                lp.setMargins(leftPx, topPx, rightPx, bottomPx)
                webView.layoutParams = lp
                webView.requestLayout()
            }
        }
    }

    private inner class SonoraWebViewClientWrapper(
        private val delegate: WebViewClient?
    ) : WebViewClient() {

        override fun shouldInterceptRequest(
            view: WebView,
            request: WebResourceRequest
        ): WebResourceResponse? = delegate?.shouldInterceptRequest(view, request)

        override fun shouldOverrideUrlLoading(
            view: WebView,
            request: WebResourceRequest
        ): Boolean = delegate?.shouldOverrideUrlLoading(view, request) ?: false

        override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
            delegate?.onPageStarted(view, url, favicon)
        }

        override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) {
            delegate?.doUpdateVisitedHistory(view, url, isReload)
        }

        override fun onPageFinished(view: WebView, url: String) {
            delegate?.onPageFinished(view, url)
            emitAppVisibility(isActivityResumed)
            androidBridge?.pushFullSnapshotNow()
        }

        override fun onReceivedError(
            view: WebView,
            request: WebResourceRequest,
            error: WebResourceError
        ) {
            delegate?.onReceivedError(view, request, error)
        }

        override fun onReceivedHttpError(
            view: WebView,
            request: WebResourceRequest,
            errorResponse: WebResourceResponse
        ) {
            delegate?.onReceivedHttpError(view, request, errorResponse)
        }

        override fun onReceivedSslError(
            view: WebView,
            handler: SslErrorHandler,
            error: SslError
        ) {
            if (delegate != null) {
                delegate.onReceivedSslError(view, handler, error)
            } else {
                super.onReceivedSslError(view, handler, error)
            }
        }

        override fun onLoadResource(view: WebView, url: String) {
            delegate?.onLoadResource(view, url)
        }

        override fun onScaleChanged(view: WebView, oldScale: Float, newScale: Float) {
            delegate?.onScaleChanged(view, oldScale, newScale)
        }

        override fun onRenderProcessGone(
            view: WebView,
            detail: RenderProcessGoneDetail
        ): Boolean {
            Log.e(
                TAG,
                "WebView render process gone (didCrash=${detail.didCrash()}, priority=${detail.rendererPriorityAtExit()}); recreating Activity without stopping MediaSessionService"
            )
            if (recreatingAfterWebViewCrash) return true
            recreatingAfterWebViewCrash = true
            try {
                (view.parent as? ViewGroup)?.removeView(view)
                view.destroy()
            } catch (err: Throwable) {
                Log.w(TAG, "Error cleaning up crashed WebView: ${err.message}")
            }
            activeWebView = null
            androidBridge?.destroy()
            androidBridge = null
            runOnUiThread {
                if (!isFinishing && !isDestroyed) {
                    recreate()
                }
            }
            return true
        }
    }

    @SuppressLint("JavascriptInterface", "SetJavaScriptEnabled")
    override fun onWebViewCreate(webView: WebView) {
        super.onWebViewCreate(webView)
        recreatingAfterWebViewCrash = false
        activeWebView = webView
        webView.setBackgroundColor(Color.parseColor("#09090B"))
        // Perf: force GPU-composited layer; never expose remote debugging in release builds.
        webView.setLayerType(android.view.View.LAYER_TYPE_HARDWARE, null)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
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

        // Wrap Tauri's RustWebViewClient to inject onPageFinished rehydration & onRenderProcessGone recovery
        val existingClient = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            runCatching { webView.webViewClient }.getOrNull()
        } else {
            null
        }
        webView.webViewClient = SonoraWebViewClientWrapper(existingClient)

        applyPhysicalSystemBarMargins(webView, ViewCompat.getRootWindowInsets(window.decorView))

        ViewCompat.setOnApplyWindowInsetsListener(window.decorView) { _, insets ->
            applyPhysicalSystemBarMargins(webView, insets)
            insets
        }
        webView.post {
            applyPhysicalSystemBarMargins(webView, ViewCompat.getRootWindowInsets(window.decorView))
            ViewCompat.requestApplyInsets(window.decorView)
            if (pendingOpenNowPlaying) {
                pendingOpenNowPlaying = false
                webView.postDelayed({
                    SonoraPlaybackCoordinator.emitOpenNowPlaying()
                }, 400L)
            }
        }
    }

    override fun onDestroy() {
        sensorManager?.unregisterListener(this)
        // Release UI MediaController handle only — NEVER pause/stop SonoraPlaybackService here.
        mediaControllerFuture?.let { future ->
            runCatching { MediaController.releaseFuture(future) }
        }
        mediaControllerFuture = null
        mediaController = null
        activeWebView = null
        androidBridge?.destroy()
        androidBridge = null
        super.onDestroy()
    }
}
