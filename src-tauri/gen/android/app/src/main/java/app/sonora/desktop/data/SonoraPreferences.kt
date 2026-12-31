package app.sonora.desktop.data

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import app.sonora.desktop.ui.theme.AccentOption
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import org.json.JSONArray

private val Context.sonoraDataStore: DataStore<Preferences> by preferencesDataStore(
    name = "sonora_compose_prefs"
)

/**
 * Reactive DataStore<Preferences> backing the native Jetpack Compose UI.
 * Never alters existing SharedPreferences used by the backend engines.
 */
object SonoraPreferences {
    private val KEY_ACCENT = stringPreferencesKey("accent_option")
    private val KEY_CHART_REGION = stringPreferencesKey("chart_region")
    private val KEY_HIDE_DJ_REMIXES = booleanPreferencesKey("hide_dj_remixes")
    private val KEY_RECENT_SEARCHES = stringPreferencesKey("recent_searches_json")
    private val KEY_LAST_TRACK_JSON = stringPreferencesKey("last_track_json")
    private val KEY_HAS_REQUESTED_NOTIF = booleanPreferencesKey("post_notifications_requested_compose")

    const val MAX_RECENT_SEARCHES = 8

    fun accentOption(context: Context): Flow<AccentOption> =
        context.applicationContext.sonoraDataStore.data.map { prefs ->
            AccentOption.fromKey(prefs[KEY_ACCENT])
        }

    fun chartRegion(context: Context): Flow<String> =
        context.applicationContext.sonoraDataStore.data.map { prefs ->
            when (val r = prefs[KEY_CHART_REGION]?.lowercase()) {
                "global", "lk", "in", "gb" -> r
                else -> "global"
            }
        }

    fun hideDjRemixes(context: Context): Flow<Boolean> =
        context.applicationContext.sonoraDataStore.data.map { prefs ->
            prefs[KEY_HIDE_DJ_REMIXES] ?: true
        }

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
}
