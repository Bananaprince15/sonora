package app.sonora.desktop.data

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.floatPreferencesKey
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import app.sonora.desktop.RemoteServerPrefs
import app.sonora.desktop.SonoraMediaCache
import app.sonora.desktop.ui.theme.AccentOption
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import org.json.JSONArray
import org.json.JSONObject

private val Context.sonoraDataStore: DataStore<Preferences> by preferencesDataStore(
    name = "sonora_compose_prefs"
)

data class SonoraSettingsSnapshot(
    // Audio & Playback
    val audioCodec: String = "opus",
    val eqPreset: String = "Flat",
    val crossfadeSec: Int = 9,
    val volumeNormalization: Boolean = false,
    val gaplessPlayback: Boolean = true,
    val trimDeadSilence: Boolean = false,
    val autoplaySimilarTracks: Boolean = true,
    val usbBitPerfectOutput: Boolean = false,
    val autoSwitchEqByDevice: Boolean = true,
    val preferStudioMasters: Boolean = true,
    val skipSponsorBlock: Boolean = true,
    val stereoBalance: Float = 0.0f,
    val monoDownmix: Boolean = false,
    // Storage & Library
    val offlineMode: Boolean = false,
    val autoDownloadLikedWifi: Boolean = true,
    val audioCacheLimitMb: Long = 2048L,
    // Appearance & Experience
    val chartRegion: String = "global",
    val hideDjRemixes: Boolean = true,
    val lyricsTargetLang: String = "en",
    val newYear2027Edition: Boolean = false,
    val motionAndTiltEffects: Boolean = true,
    val newReleaseNotifications: Boolean = false,
    val accentOption: AccentOption = AccentOption.CORAL,
    // Sources & Advanced
    val musicSource: String = "on_device",
    val remoteServerUrl: String = "",
    // Social identity
    val userHandle: String = "",
    val friendCode: String = ""
)

/**
 * Unified reactive Jetpack DataStore holding all Sonora settings with seamless
 * one-time migration from legacy SharedPreferences and exact fresh-install defaults.
 */
object SonoraPreferences {
    private val KEY_MIGRATED_LEGACY = booleanPreferencesKey("migrated_legacy_sp_v1")

    // Audio & Playback
    private val KEY_AUDIO_CODEC = stringPreferencesKey("audio_codec_pref")
    private val KEY_EQ_PRESET = stringPreferencesKey("eq_preset_name")
    private val KEY_CROSSFADE_SEC = intPreferencesKey("crossfade_seconds")
    private val KEY_NORMALIZATION = booleanPreferencesKey("volume_normalization")
    private val KEY_GAPLESS = booleanPreferencesKey("gapless_playback")
    private val KEY_TRIM_SILENCE = booleanPreferencesKey("trim_dead_silence")
    private val KEY_AUTOPLAY = booleanPreferencesKey("autoplay_similar")
    private val KEY_USB_BIT_PERFECT = booleanPreferencesKey("usb_bit_perfect")
    private val KEY_AUTO_SWITCH_EQ = booleanPreferencesKey("auto_switch_eq_device")
    private val KEY_PREFER_STUDIO_MASTERS = booleanPreferencesKey("prefer_studio_masters")
    private val KEY_SKIP_SPONSORBLOCK = booleanPreferencesKey("skip_sponsorblock")
    private val KEY_STEREO_BALANCE = floatPreferencesKey("stereo_balance")
    private val KEY_MONO_DOWNMIX = booleanPreferencesKey("mono_downmix")

    // Storage & Library
    private val KEY_OFFLINE_MODE = booleanPreferencesKey("offline_mode")
    private val KEY_AUTO_DL_LIKED_WIFI = booleanPreferencesKey("auto_download_liked_wifi")
    private val KEY_CACHE_LIMIT_MB = longPreferencesKey("audio_cache_limit_mb")

    // Appearance & Experience
    private val KEY_ACCENT = stringPreferencesKey("accent_option")
    private val KEY_CHART_REGION = stringPreferencesKey("chart_region")
    private val KEY_HIDE_DJ_REMIXES = booleanPreferencesKey("hide_dj_remixes")
    private val KEY_LYRICS_TARGET_LANG = stringPreferencesKey("lyrics_target_lang")
    private val KEY_NEW_YEAR_2027 = booleanPreferencesKey("new_year_2027_edition")
    private val KEY_MOTION_TILT = booleanPreferencesKey("motion_and_tilt_effects")
    private val KEY_NEW_RELEASE_NOTIFS = booleanPreferencesKey("new_release_notifications")

    // Sources & Social
    private val KEY_MUSIC_SOURCE = stringPreferencesKey("music_source_priority")
    private val KEY_REMOTE_SERVER_URL = stringPreferencesKey("remote_server_url")
    private val KEY_USER_HANDLE = stringPreferencesKey("user_handle")
    private val KEY_FRIEND_CODE = stringPreferencesKey("friend_code")

    // Auxiliary
    private val KEY_RECENT_SEARCHES = stringPreferencesKey("recent_searches_json")
    private val KEY_LAST_TRACK_JSON = stringPreferencesKey("last_track_json")
    private val KEY_HAS_REQUESTED_NOTIF = booleanPreferencesKey("post_notifications_requested_compose")

    const val MAX_RECENT_SEARCHES = 8

    private fun mapSnapshot(prefs: Preferences): SonoraSettingsSnapshot = SonoraSettingsSnapshot(
        audioCodec = if (prefs[KEY_AUDIO_CODEC] == "aac") "aac" else "opus",
        eqPreset = prefs[KEY_EQ_PRESET]?.takeIf { it.isNotBlank() } ?: "Flat",
        crossfadeSec = (prefs[KEY_CROSSFADE_SEC] ?: 9).coerceIn(0, 12),
        volumeNormalization = prefs[KEY_NORMALIZATION] ?: false,
        gaplessPlayback = prefs[KEY_GAPLESS] ?: true,
        trimDeadSilence = prefs[KEY_TRIM_SILENCE] ?: false,
        autoplaySimilarTracks = prefs[KEY_AUTOPLAY] ?: true,
        usbBitPerfectOutput = prefs[KEY_USB_BIT_PERFECT] ?: false,
        autoSwitchEqByDevice = prefs[KEY_AUTO_SWITCH_EQ] ?: true,
        preferStudioMasters = prefs[KEY_PREFER_STUDIO_MASTERS] ?: true,
        skipSponsorBlock = prefs[KEY_SKIP_SPONSORBLOCK] ?: true,
        stereoBalance = (prefs[KEY_STEREO_BALANCE] ?: 0.0f).coerceIn(-1.0f, 1.0f),
        monoDownmix = prefs[KEY_MONO_DOWNMIX] ?: false,
        offlineMode = prefs[KEY_OFFLINE_MODE] ?: false,
        autoDownloadLikedWifi = prefs[KEY_AUTO_DL_LIKED_WIFI] ?: true,
        audioCacheLimitMb = prefs[KEY_CACHE_LIMIT_MB] ?: 2048L,
        chartRegion = when (val r = prefs[KEY_CHART_REGION]?.lowercase()) {
            "global", "lk", "in", "gb" -> r
            else -> "global"
        },
        hideDjRemixes = prefs[KEY_HIDE_DJ_REMIXES] ?: true,
        lyricsTargetLang = prefs[KEY_LYRICS_TARGET_LANG]?.takeIf { it.isNotBlank() } ?: "en",
        newYear2027Edition = prefs[KEY_NEW_YEAR_2027] ?: false,
        motionAndTiltEffects = prefs[KEY_MOTION_TILT] ?: true,
        newReleaseNotifications = prefs[KEY_NEW_RELEASE_NOTIFS] ?: false,
        accentOption = AccentOption.fromKey(prefs[KEY_ACCENT]),
        musicSource = if (prefs[KEY_MUSIC_SOURCE] == "remote") "remote" else "on_device",
        remoteServerUrl = prefs[KEY_REMOTE_SERVER_URL].orEmpty(),
        userHandle = prefs[KEY_USER_HANDLE].orEmpty(),
        friendCode = prefs[KEY_FRIEND_CODE].orEmpty()
    )

    fun settingsSnapshot(context: Context): Flow<SonoraSettingsSnapshot> =
        context.applicationContext.sonoraDataStore.data.map(::mapSnapshot)

    fun accentOption(context: Context): Flow<AccentOption> =
        settingsSnapshot(context).map { it.accentOption }

    fun chartRegion(context: Context): Flow<String> =
        settingsSnapshot(context).map { it.chartRegion }

    fun hideDjRemixes(context: Context): Flow<Boolean> =
        settingsSnapshot(context).map { it.hideDjRemixes }

    fun lyricsTargetLang(context: Context): Flow<String> =
        settingsSnapshot(context).map { it.lyricsTargetLang }

    fun recentSearches(context: Context): Flow<List<String>> =
        context.applicationContext.sonoraDataStore.data.map { prefs ->
            val raw = prefs[KEY_RECENT_SEARCHES].orEmpty()
            if (raw.isBlank()) emptyList() else runCatching {
                val arr = JSONArray(raw)
                buildList {
                    for (i in 0 until arr.length()) {
                        val s = arr.optString(i).trim()
                        if (s.isNotEmpty()) add(s)
                    }
                }
            }.getOrDefault(emptyList())
        }

    fun lastTrackJson(context: Context): Flow<String?> =
        context.applicationContext.sonoraDataStore.data.map { prefs ->
            prefs[KEY_LAST_TRACK_JSON]?.takeIf { it.isNotBlank() }
        }

    /** Seamless one-time migration from legacy SharedPreferences without overwriting user choices. */
    suspend fun migrateLegacyPrefsIfNeeded(context: Context) {
        val appCtx = context.applicationContext
        appCtx.sonoraDataStore.edit { prefs ->
            if (prefs[KEY_MIGRATED_LEGACY] == true) return@edit
            val legacyRemote = appCtx.getSharedPreferences("sonora_remote_api_prefs", Context.MODE_PRIVATE)
            if (legacyRemote.all.isNotEmpty()) {
                if (legacyRemote.contains("audio_codec_preference")) {
                    prefs[KEY_AUDIO_CODEC] = RemoteServerPrefs.getCodecPreference(appCtx)
                }
                if (legacyRemote.contains("audio_eq_preset_name")) {
                    prefs[KEY_EQ_PRESET] = RemoteServerPrefs.getEqPresetName(appCtx)
                }
                if (legacyRemote.contains("audio_crossfade_ms")) {
                    prefs[KEY_CROSSFADE_SEC] = (RemoteServerPrefs.getCrossfadeMs(appCtx) / 1000).coerceIn(0, 12)
                }
                if (legacyRemote.contains("audio_normalization")) {
                    prefs[KEY_NORMALIZATION] = RemoteServerPrefs.getNormalizationEnabled(appCtx)
                }
                if (legacyRemote.contains("audio_skip_silence")) {
                    prefs[KEY_TRIM_SILENCE] = RemoteServerPrefs.getSkipSilenceEnabled(appCtx)
                }
                if (legacyRemote.contains("audio_autoplay_enabled")) {
                    prefs[KEY_AUTOPLAY] = RemoteServerPrefs.getAutoplayEnabled(appCtx)
                }
                if (legacyRemote.contains("audio_usb_bit_perfect")) {
                    prefs[KEY_USB_BIT_PERFECT] = RemoteServerPrefs.getUsbBitPerfectEnabled(appCtx)
                }
                if (legacyRemote.contains("playback_engine_mode")) {
                    prefs[KEY_MUSIC_SOURCE] = RemoteServerPrefs.getPlaybackMode(appCtx)
                }
                if (legacyRemote.contains("server_base_url")) {
                    prefs[KEY_REMOTE_SERVER_URL] = RemoteServerPrefs.getServerUrl(appCtx)
                }
            }
            val legacyAudio = appCtx.getSharedPreferences("sonora_audio_prefs", Context.MODE_PRIVATE)
            if (legacyAudio.contains("audio_cache_cap_mb")) {
                prefs[KEY_CACHE_LIMIT_MB] = SonoraMediaCache.getCacheCapMb(appCtx)
            }
            prefs[KEY_MIGRATED_LEGACY] = true
        }
    }

    suspend fun setAudioCodec(context: Context, codec: String) {
        val clean = if (codec == "aac") "aac" else "opus"
        RemoteServerPrefs.setCodecPreference(context, clean)
        context.applicationContext.sonoraDataStore.edit { it[KEY_AUDIO_CODEC] = clean }
    }

    suspend fun setEqPreset(context: Context, preset: String) {
        val clean = preset.trim().ifBlank { "Flat" }
        RemoteServerPrefs.setEqPresetName(context, clean)
        context.applicationContext.sonoraDataStore.edit { it[KEY_EQ_PRESET] = clean }
    }

    suspend fun setCrossfadeSec(context: Context, sec: Int) {
        val clamped = sec.coerceIn(0, 12)
        RemoteServerPrefs.setCrossfadeMs(context, clamped * 1000)
        context.applicationContext.sonoraDataStore.edit { it[KEY_CROSSFADE_SEC] = clamped }
    }

    suspend fun setNormalization(context: Context, enabled: Boolean) {
        RemoteServerPrefs.setNormalizationEnabled(context, enabled)
        context.applicationContext.sonoraDataStore.edit { it[KEY_NORMALIZATION] = enabled }
    }

    suspend fun setGapless(context: Context, enabled: Boolean) {
        RemoteServerPrefs.setGaplessEnabled(context, enabled)
        context.applicationContext.sonoraDataStore.edit { it[KEY_GAPLESS] = enabled }
    }

    suspend fun setPreferStudioMasters(context: Context, enabled: Boolean) {
        RemoteServerPrefs.setPreferStudioMasters(context, enabled)
        context.applicationContext.sonoraDataStore.edit { it[KEY_PREFER_STUDIO_MASTERS] = enabled }
    }

    suspend fun setSkipSponsorBlock(context: Context, enabled: Boolean) {
        RemoteServerPrefs.setSkipSponsorBlock(context, enabled)
        context.applicationContext.sonoraDataStore.edit { it[KEY_SKIP_SPONSORBLOCK] = enabled }
    }

    suspend fun setStereoBalance(context: Context, balance: Float) {
        val clamped = balance.coerceIn(-1.0f, 1.0f)
        RemoteServerPrefs.setStereoBalance(context, clamped)
        context.applicationContext.sonoraDataStore.edit { it[KEY_STEREO_BALANCE] = clamped }
    }

    suspend fun setMonoDownmix(context: Context, enabled: Boolean) {
        RemoteServerPrefs.setMonoDownmix(context, enabled)
        context.applicationContext.sonoraDataStore.edit { it[KEY_MONO_DOWNMIX] = enabled }
    }

    suspend fun setNewReleaseNotifications(context: Context, enabled: Boolean) {
        context.applicationContext.sonoraDataStore.edit { it[KEY_NEW_RELEASE_NOTIFS] = enabled }
    }

    suspend fun setTrimSilence(context: Context, enabled: Boolean) {
        RemoteServerPrefs.setSkipSilenceEnabled(context, enabled)
        context.applicationContext.sonoraDataStore.edit { it[KEY_TRIM_SILENCE] = enabled }
    }

    suspend fun setAutoplay(context: Context, enabled: Boolean) {
        RemoteServerPrefs.setAutoplayEnabled(context, enabled)
        context.applicationContext.sonoraDataStore.edit { it[KEY_AUTOPLAY] = enabled }
    }

    suspend fun setUsbBitPerfect(context: Context, enabled: Boolean) {
        RemoteServerPrefs.setUsbBitPerfectEnabled(context, enabled)
        context.applicationContext.sonoraDataStore.edit { it[KEY_USB_BIT_PERFECT] = enabled }
    }

    suspend fun setAutoSwitchEqByDevice(context: Context, enabled: Boolean) {
        context.applicationContext.sonoraDataStore.edit { it[KEY_AUTO_SWITCH_EQ] = enabled }
    }

    suspend fun setOfflineMode(context: Context, enabled: Boolean) {
        context.applicationContext.sonoraDataStore.edit { it[KEY_OFFLINE_MODE] = enabled }
    }

    suspend fun setAutoDownloadLikedWifi(context: Context, enabled: Boolean) {
        context.applicationContext.sonoraDataStore.edit { it[KEY_AUTO_DL_LIKED_WIFI] = enabled }
    }

    suspend fun setAudioCacheLimitMb(context: Context, mb: Long) {
        SonoraMediaCache.setCacheCapMb(context, mb)
        context.applicationContext.sonoraDataStore.edit { it[KEY_CACHE_LIMIT_MB] = mb }
    }

    suspend fun setAccentOption(context: Context, accent: AccentOption) {
        context.applicationContext.sonoraDataStore.edit { it[KEY_ACCENT] = accent.key }
    }

    suspend fun setChartRegion(context: Context, region: String) {
        val clean = when (region.lowercase().trim()) {
            "lk", "in", "gb", "global" -> region.lowercase().trim()
            else -> "global"
        }
        context.applicationContext.sonoraDataStore.edit { it[KEY_CHART_REGION] = clean }
    }

    suspend fun setHideDjRemixes(context: Context, hide: Boolean) {
        context.applicationContext.sonoraDataStore.edit { it[KEY_HIDE_DJ_REMIXES] = hide }
    }

    suspend fun setLyricsTargetLang(context: Context, lang: String) {
        context.applicationContext.sonoraDataStore.edit { it[KEY_LYRICS_TARGET_LANG] = lang.trim().lowercase().ifBlank { "en" } }
    }

    suspend fun setNewYear2027(context: Context, enabled: Boolean) {
        context.applicationContext.sonoraDataStore.edit { it[KEY_NEW_YEAR_2027] = enabled }
    }

    suspend fun setMotionAndTilt(context: Context, enabled: Boolean) {
        context.applicationContext.sonoraDataStore.edit { it[KEY_MOTION_TILT] = enabled }
    }

    suspend fun setMusicSource(context: Context, source: String) {
        val clean = if (source == "remote") "remote" else "on_device"
        RemoteServerPrefs.setPlaybackMode(context, clean)
        context.applicationContext.sonoraDataStore.edit { it[KEY_MUSIC_SOURCE] = clean }
    }

    suspend fun setRemoteServerUrl(context: Context, url: String) {
        val normalized = RemoteServerPrefs.setServerUrl(context, url)
        context.applicationContext.sonoraDataStore.edit { it[KEY_REMOTE_SERVER_URL] = normalized }
    }

    suspend fun setSocialIdentity(context: Context, handle: String, friendCode: String) {
        context.applicationContext.sonoraDataStore.edit {
            it[KEY_USER_HANDLE] = handle.trim().removePrefix("@")
            it[KEY_FRIEND_CODE] = friendCode.trim().uppercase()
        }
    }

    suspend fun addRecentSearch(context: Context, query: String) {
        val clean = query.trim()
        if (clean.isEmpty()) return
        context.applicationContext.sonoraDataStore.edit { prefs ->
            val existing = runCatching {
                val arr = JSONArray(prefs[KEY_RECENT_SEARCHES].orEmpty().ifBlank { "[]" })
                MutableList(arr.length()) { arr.optString(it).trim() }.filter { it.isNotEmpty() }
            }.getOrDefault(emptyList())
            val next = (listOf(clean) + existing.filterNot { it.equals(clean, ignoreCase = true) })
                .take(MAX_RECENT_SEARCHES)
            val arr = JSONArray()
            next.forEach { arr.put(it) }
            prefs[KEY_RECENT_SEARCHES] = arr.toString()
        }
    }

    suspend fun removeRecentSearch(context: Context, query: String) {
        context.applicationContext.sonoraDataStore.edit { prefs ->
            val existing = runCatching {
                val arr = JSONArray(prefs[KEY_RECENT_SEARCHES].orEmpty().ifBlank { "[]" })
                MutableList(arr.length()) { arr.optString(it).trim() }.filter { it.isNotEmpty() }
            }.getOrDefault(emptyList())
            val next = existing.filterNot { it.equals(query, ignoreCase = true) }
            val arr = JSONArray()
            next.forEach { arr.put(it) }
            prefs[KEY_RECENT_SEARCHES] = arr.toString()
        }
    }

    suspend fun clearRecentSearches(context: Context) {
        context.applicationContext.sonoraDataStore.edit { it[KEY_RECENT_SEARCHES] = "[]" }
    }

    suspend fun saveLastTrack(context: Context, json: String) {
        context.applicationContext.sonoraDataStore.edit { it[KEY_LAST_TRACK_JSON] = json }
    }

    suspend fun markNotificationRequested(context: Context) {
        context.applicationContext.sonoraDataStore.edit { it[KEY_HAS_REQUESTED_NOTIF] = true }
    }

    fun hasRequestedNotification(context: Context): Flow<Boolean> =
        context.applicationContext.sonoraDataStore.data.map { prefs ->
            prefs[KEY_HAS_REQUESTED_NOTIF] ?: false
        }

    suspend fun exportSettingsSnapshotJson(context: Context): JSONObject {
        val snap = settingsSnapshot(context).first()
        return JSONObject().apply {
            put("audioCodec", snap.audioCodec)
            put("eqPreset", snap.eqPreset)
            put("crossfadeSec", snap.crossfadeSec)
            put("volumeNormalization", snap.volumeNormalization)
            put("gaplessPlayback", snap.gaplessPlayback)
            put("trimDeadSilence", snap.trimDeadSilence)
            put("autoplaySimilarTracks", snap.autoplaySimilarTracks)
            put("usbBitPerfectOutput", snap.usbBitPerfectOutput)
            put("autoSwitchEqByDevice", snap.autoSwitchEqByDevice)
            put("preferStudioMasters", snap.preferStudioMasters)
            put("skipSponsorBlock", snap.skipSponsorBlock)
            put("stereoBalance", snap.stereoBalance.toDouble())
            put("monoDownmix", snap.monoDownmix)
            put("offlineMode", snap.offlineMode)
            put("autoDownloadLikedWifi", snap.autoDownloadLikedWifi)
            put("audioCacheLimitMb", snap.audioCacheLimitMb)
            put("chartRegion", snap.chartRegion)
            put("hideDjRemixes", snap.hideDjRemixes)
            put("lyricsTargetLang", snap.lyricsTargetLang)
            put("newYear2027Edition", snap.newYear2027Edition)
            put("motionAndTiltEffects", snap.motionAndTiltEffects)
            put("newReleaseNotifications", snap.newReleaseNotifications)
            put("accentOption", snap.accentOption.key)
            put("musicSource", snap.musicSource)
            put("remoteServerUrl", snap.remoteServerUrl)
        }
    }

    suspend fun importSettingsSnapshotJson(context: Context, o: JSONObject) {
        if (o.has("audioCodec")) setAudioCodec(context, o.optString("audioCodec", "opus"))
        if (o.has("eqPreset")) setEqPreset(context, o.optString("eqPreset", "Flat"))
        if (o.has("crossfadeSec")) setCrossfadeSec(context, o.optInt("crossfadeSec", 9))
        if (o.has("volumeNormalization")) setNormalization(context, o.optBoolean("volumeNormalization", false))
        if (o.has("gaplessPlayback")) setGapless(context, o.optBoolean("gaplessPlayback", true))
        if (o.has("trimDeadSilence")) setTrimSilence(context, o.optBoolean("trimDeadSilence", false))
        if (o.has("autoplaySimilarTracks")) setAutoplay(context, o.optBoolean("autoplaySimilarTracks", true))
        if (o.has("usbBitPerfectOutput")) setUsbBitPerfect(context, o.optBoolean("usbBitPerfectOutput", false))
        if (o.has("autoSwitchEqByDevice")) setAutoSwitchEqByDevice(context, o.optBoolean("autoSwitchEqByDevice", true))
        if (o.has("preferStudioMasters")) setPreferStudioMasters(context, o.optBoolean("preferStudioMasters", true))
        if (o.has("skipSponsorBlock")) setSkipSponsorBlock(context, o.optBoolean("skipSponsorBlock", true))
        if (o.has("stereoBalance")) setStereoBalance(context, o.optDouble("stereoBalance", 0.0).toFloat())
        if (o.has("monoDownmix")) setMonoDownmix(context, o.optBoolean("monoDownmix", false))
        if (o.has("offlineMode")) setOfflineMode(context, o.optBoolean("offlineMode", false))
        if (o.has("autoDownloadLikedWifi")) setAutoDownloadLikedWifi(context, o.optBoolean("autoDownloadLikedWifi", true))
        if (o.has("audioCacheLimitMb")) setAudioCacheLimitMb(context, o.optLong("audioCacheLimitMb", 2048L))
        if (o.has("chartRegion")) setChartRegion(context, o.optString("chartRegion", "global"))
        if (o.has("hideDjRemixes")) setHideDjRemixes(context, o.optBoolean("hideDjRemixes", true))
        if (o.has("lyricsTargetLang")) setLyricsTargetLang(context, o.optString("lyricsTargetLang", "en"))
        if (o.has("newYear2027Edition")) setNewYear2027(context, o.optBoolean("newYear2027Edition", false))
        if (o.has("motionAndTiltEffects")) setMotionAndTilt(context, o.optBoolean("motionAndTiltEffects", true))
        if (o.has("newReleaseNotifications")) setNewReleaseNotifications(context, o.optBoolean("newReleaseNotifications", false))
        if (o.has("accentOption")) setAccentOption(context, AccentOption.fromKey(o.optString("accentOption")))
        if (o.has("musicSource")) setMusicSource(context, o.optString("musicSource", "on_device"))
        if (o.has("remoteServerUrl")) setRemoteServerUrl(context, o.optString("remoteServerUrl", ""))
    }
}
