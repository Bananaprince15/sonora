package app.sonora.desktop

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.util.Log
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.ActivityResult
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import app.sonora.desktop.data.SonoraCoilSetup
import app.sonora.desktop.data.SonoraPreferences
import app.sonora.desktop.ui.SonoraApp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.firstOrNull
import kotlinx.coroutines.launch

/**
 * Native Jetpack Compose entry point (Phase 1 of 3).
 * Renders `SonoraApp` directly via `setContent` with ZERO WebView loaded,
 * while keeping SonoraPlaybackService (Media3 Foreground Service) and all
 * backend engines completely intact.
 */
class MainActivity : AppCompatActivity() {

    companion object {
        private const val TAG = "SonoraMain"
    }

    private lateinit var permissionLauncher: ActivityResultLauncher<Array<String>>
    private lateinit var activityLauncher: ActivityResultLauncher<Intent>
    private var permissionListener: ((Boolean?) -> Unit)? = null
    private var activityListener: ((ActivityResult?) -> Unit)? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT)
        )
        super.onCreate(savedInstanceState)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.isNavigationBarContrastEnforced = false
            window.isStatusBarContrastEnforced = false
        }

        permissionLauncher = registerForActivityResult(
            ActivityResultContracts.RequestMultiplePermissions()
        ) { results ->
            val allGranted = results.values.all { it }
            val cb = permissionListener
            permissionListener = null
            cb?.invoke(allGranted)
        }

        activityLauncher = registerForActivityResult(
            ActivityResultContracts.StartActivityForResult()
        ) { result ->
            val cb = activityListener
            activityListener = null
            cb?.invoke(result)
        }

        try {
            OnDeviceYouTubeExtractor.ensureInitialized()
        } catch (err: Throwable) {
            Log.e(TAG, "NewPipe init warning onCreate", err)
        }

        SonoraCoilSetup.init(applicationContext)
        requestNotificationPermissionOnceIfNeeded()
        handleIncomingIntent(intent)

        setContent {
            SonoraApp(
                onExitToBackground = {
                    if (!isFinishing && !isDestroyed) {
                        moveTaskToBack(true)
                    }
                }
            )
        }
    }

    private fun requestNotificationPermissionOnceIfNeeded() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
        val granted = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED
        if (granted) return
        lifecycleScope.launch(Dispatchers.IO) {
            val already = SonoraPreferences.hasRequestedNotification(applicationContext).firstOrNull() == true
            if (!already) {
                SonoraPreferences.markNotificationRequested(applicationContext)
                runOnUiThread {
                    if (!isFinishing && !isDestroyed) {
                        runCatching {
                            permissionLauncher.launch(arrayOf(Manifest.permission.POST_NOTIFICATIONS))
                        }
                    }
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIncomingIntent(intent)
    }

    private fun handleIncomingIntent(intent: Intent?) {
        if (intent?.getBooleanExtra(SonoraWidgetProvider.EXTRA_OPEN_NOW_PLAYING, false) == true) {
            intent.removeExtra(SonoraWidgetProvider.EXTRA_OPEN_NOW_PLAYING)
            SonoraPlaybackCoordinator.emitOpenNowPlaying()
        }
    }

    // Compatibility helpers retained so legacy SonoraAndroidBridge.kt continues compiling until Phase 3.
    fun launchActivityForResult(intent: Intent, callback: (ActivityResult?) -> Unit) {
        activityListener = callback
        activityLauncher.launch(intent)
    }

    fun requestPermissions(permissions: Array<String>, callback: (Boolean?) -> Unit) {
        permissionListener = callback
        permissionLauncher.launch(permissions)
    }

    fun setGyroEnabled(enabled: Boolean) {
        // Gyro tilt listener arrives natively with full Fluid Mesh Now Playing in Phase 2.
    }

    // NEVER pause ExoPlayer or stop SonoraPlaybackService when backgrounded or destroyed.
    override fun onStop() {
        super.onStop()
    }

    override fun onDestroy() {
        super.onDestroy()
    }
}
