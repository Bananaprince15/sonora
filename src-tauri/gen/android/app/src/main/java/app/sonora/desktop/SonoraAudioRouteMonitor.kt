package app.sonora.desktop

import android.content.Context
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import org.json.JSONObject

/**
 * Monitors active Android audio output routes via AudioManager.AudioDeviceCallback
 * and persists per-output-device 10-band EQ profiles (Speaker / Bluetooth / Wired / USB-C DAC).
 */
class SonoraAudioRouteMonitor(
    context: Context,
    private val onRouteChanged: (JSONObject) -> Unit
) {
    companion object {
        private const val TAG = "SonoraAudioRoute"
        private const val PREFS_NAME = "sonora_device_eq_profiles"
        private const val KEY_AUTO_SWITCH = "auto_switch_enabled"
        private const val KEY_PROFILES_JSON = "profiles_json"

        const val ROUTE_SPEAKER = "speaker"
        const val ROUTE_BLUETOOTH = "bluetooth"
        const val ROUTE_WIRED = "wired"
        const val ROUTE_USB_DAC = "usb_dac"

        fun labelForRoute(route: String): String = when (route) {
            ROUTE_USB_DAC -> "USB-C DAC"
            ROUTE_BLUETOOTH -> "Bluetooth"
            ROUTE_WIRED -> "Wired Headphones"
            else -> "Phone Speaker"
        }
    }

    private val appContext = context.applicationContext
    private val audioManager = appContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
    private val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val mainHandler = Handler(Looper.getMainLooper())

    @Volatile
    private var lastRoute: String = detectCurrentRoute()
    private var registered: Boolean = false

    private val deviceCallback = object : AudioDeviceCallback() {
        override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>?) {
            evaluateRouteChange(applyAutoProfile = true)
        }

        override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>?) {
            evaluateRouteChange(applyAutoProfile = true)
        }
    }

    fun start() {
        if (registered) return
        try {
            audioManager?.registerAudioDeviceCallback(deviceCallback, mainHandler)
            registered = true
            lastRoute = detectCurrentRoute()
        } catch (err: Throwable) {
            Log.w(TAG, "AudioDeviceCallback registration failed: ${err.message}")
        }
    }

    fun stop() {
        if (!registered) return
        try {
            audioManager?.unregisterAudioDeviceCallback(deviceCallback)
        } catch (_: Throwable) {
        } finally {
            registered = false
        }
    }

    fun isAutoSwitchEnabled(): Boolean = prefs.getBoolean(KEY_AUTO_SWITCH, true)

    fun setAutoSwitchEnabled(enabled: Boolean): JSONObject {
        prefs.edit().putBoolean(KEY_AUTO_SWITCH, enabled).apply()
        return buildStateJson(appliedProfile = null, changed = false)
    }

    fun getProfilesMap(): JSONObject {
        val raw = prefs.getString(KEY_PROFILES_JSON, null)
        return try {
            if (raw.isNullOrBlank()) JSONObject() else JSONObject(raw)
        } catch (_: Throwable) {
            JSONObject()
        }
    }

    fun saveProfile(routeKey: String, profileJson: String): JSONObject {
        val safeKey = when (routeKey.trim().lowercase()) {
            ROUTE_USB_DAC, ROUTE_BLUETOOTH, ROUTE_WIRED, ROUTE_SPEAKER -> routeKey.trim().lowercase()
            else -> detectCurrentRoute()
        }
        val map = getProfilesMap()
        try {
            map.put(safeKey, JSONObject(profileJson))
            prefs.edit().putString(KEY_PROFILES_JSON, map.toString()).apply()
        } catch (err: Throwable) {
            Log.w(TAG, "Invalid device EQ profile JSON: ${err.message}")
        }
        return buildStateJson(appliedProfile = null, changed = false)
    }

    fun detectCurrentRoute(): String {
        val mgr = audioManager ?: return ROUTE_SPEAKER
        return try {
            val devices = mgr.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
            var hasUsb = false
            var hasBt = false
            var hasWired = false
            for (d in devices) {
                when (d.type) {
                    AudioDeviceInfo.TYPE_USB_DEVICE,
                    AudioDeviceInfo.TYPE_USB_HEADSET,
                    AudioDeviceInfo.TYPE_USB_ACCESSORY -> hasUsb = true
                    AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
                    AudioDeviceInfo.TYPE_BLUETOOTH_SCO -> hasBt = true
                    AudioDeviceInfo.TYPE_WIRED_HEADSET,
                    AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
                    AudioDeviceInfo.TYPE_LINE_ANALOG,
                    AudioDeviceInfo.TYPE_LINE_DIGITAL -> hasWired = true
                    else -> {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
                            (d.type == AudioDeviceInfo.TYPE_BLE_HEADSET || d.type == AudioDeviceInfo.TYPE_BLE_SPEAKER)
                        ) {
                            hasBt = true
                        }
                    }
                }
            }
            when {
                hasUsb -> ROUTE_USB_DAC
                hasWired -> ROUTE_WIRED
                hasBt -> ROUTE_BLUETOOTH
                else -> ROUTE_SPEAKER
            }
        } catch (_: Throwable) {
            ROUTE_SPEAKER
        }
    }

    fun buildStateJson(appliedProfile: JSONObject?, changed: Boolean): JSONObject {
        val route = detectCurrentRoute()
        lastRoute = route
        return JSONObject().apply {
            put("route", route)
            put("label", labelForRoute(route))
            put("autoSwitchEnabled", isAutoSwitchEnabled())
            put("profiles", getProfilesMap())
            put("changed", changed)
            if (appliedProfile != null) {
                put("appliedProfile", appliedProfile)
            }
        }
    }

    private fun evaluateRouteChange(applyAutoProfile: Boolean) {
        val nextRoute = detectCurrentRoute()
        if (nextRoute == lastRoute) return
        lastRoute = nextRoute

        var applied: JSONObject? = null
        if (applyAutoProfile && isAutoSwitchEnabled()) {
            val saved = getProfilesMap().optJSONObject(nextRoute)
            if (saved != null) {
                applied = saved
                try {
                    SonoraPlaybackCoordinator.service?.applyDspSettings(saved)
                } catch (err: Throwable) {
                    Log.w(TAG, "Auto-applying device EQ failed: ${err.message}")
                }
            }
        }

        val payload = buildStateJson(appliedProfile = applied, changed = true)
        onRouteChanged(payload)
    }
}
