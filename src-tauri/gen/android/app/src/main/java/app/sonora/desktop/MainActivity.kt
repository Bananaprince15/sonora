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
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import app.sonora.desktop.data.NewReleasesWorker
import app.sonora.desktop.data.SonoraCoilSetup
import app.sonora.desktop.data.SonoraPreferences
import app.sonora.desktop.ui.SonoraApp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.firstOrNull
import kotlinx.coroutines.launch

/**
 * 100% Native Jetpack Compose entry point for SONORA.
 * Renders `SonoraApp` directly via `setContent` backed by `SonoraPlaybackService`
 * (Media3 Foreground Service), Room, DataStore, Coil, WorkManager, and NewPipeExtractor.
 */
class MainActivity : AppCompatActivity() {

    companion object {
        private const val TAG = "SonoraMain"
    }

    private lateinit var permissionLauncher: ActivityResultLauncher<Array<String>>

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
        ) { _ ->
            // Playback is never blocked if notification permission is denied.
        }

        lifecycleScope.launch(Dispatchers.IO) {
            runCatching { SonoraPreferences.migrateLegacyPrefsIfNeeded(applicationContext) }
        }

        try {
            OnDeviceYouTubeExtractor.ensureInitialized()
        } catch (err: Throwable) {
            Log.e(TAG, "NewPipe init warning onCreate", err)
        }

        SonoraCoilSetup.init(applicationContext)
        NewReleasesWorker.schedulePeriodic(applicationContext)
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
        if (intent == null) return
        if (intent.getBooleanExtra(SonoraWidgetProvider.EXTRA_OPEN_NOW_PLAYING, false)) {
            intent.removeExtra(SonoraWidgetProvider.EXTRA_OPEN_NOW_PLAYING)
            SonoraPlaybackCoordinator.emitOpenNowPlaying()
        }
        when (intent.action) {
            Intent.ACTION_SEND -> {
                val sharedText = intent.getStringExtra(Intent.EXTRA_TEXT)
                if (!sharedText.isNullOrBlank()) {
                    intent.removeExtra(Intent.EXTRA_TEXT)
                    IncomingLinkRouter.enqueueRawInput(sharedText)
                }
            }
            Intent.ACTION_VIEW -> {
                val dataStr = intent.dataString
                if (!dataStr.isNullOrBlank()) {
                    intent.data = null
                    IncomingLinkRouter.enqueueRawInput(dataStr)
                }
            }
        }
    }

    // NEVER pause ExoPlayer or stop SonoraPlaybackService when backgrounded or destroyed.
    override fun onStop() {
        super.onStop()
    }

    override fun onDestroy() {
        super.onDestroy()
    }
}
