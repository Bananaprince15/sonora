package app.sonora.desktop

import android.content.Context
import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.URLEncoder
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.TimeUnit
import kotlin.math.abs

data class OpenSubsonicConfig(
    val serverUrl: String,
    val username: String,
    val password: String,
    val enabled: Boolean,
    val preferCloudFirst: Boolean
)

/**
 * Native Kotlin OpenSubsonic / Navidrome client using standard Subsonic salted MD5 token auth
 * (`t = md5(password + salt)`, `v = 1.16.1`, `c = Sonora`, `f = json`).
 */
object OpenSubsonicClient {
    private const val TAG = "SonoraSubsonic"
    private const val PREFS_NAME = "sonora_opensubsonic_prefs"
    private const val KEY_URL = "server_url"
    private const val KEY_USER = "username"
    private const val KEY_PASS = "password"
    private const val KEY_ENABLED = "enabled"
    private const val KEY_PREFER_FIRST = "prefer_cloud_first"

    private val httpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(15, TimeUnit.SECONDS)
            .followRedirects(true)
            .followSslRedirects(true)
            .build()
    }

    fun getConfig(context: Context): OpenSubsonicConfig {
        val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val url = (prefs.getString(KEY_URL, "") ?: "").trim().trimEnd('/')
        val user = (prefs.getString(KEY_USER, "") ?: "").trim()
        val pass = prefs.getString(KEY_PASS, "") ?: ""
        val enabled = prefs.getBoolean(KEY_ENABLED, false) && url.isNotEmpty() && user.isNotEmpty()
        val preferFirst = prefs.getBoolean(KEY_PREFER_FIRST, true)
        return OpenSubsonicConfig(url, user, pass, enabled, preferFirst)
    }

    fun saveConfig(context: Context, cfg: OpenSubsonicConfig): OpenSubsonicConfig {
        val cleanUrl = cfg.serverUrl.trim().trimEnd('/')
            .let { if (it.isNotEmpty() && !it.startsWith("http://", true) && !it.startsWith("https://", true)) "https://$it" else it }
        val cleanUser = cfg.username.trim()
        val cleanEnabled = cfg.enabled && cleanUrl.isNotEmpty() && cleanUser.isNotEmpty()
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_URL, cleanUrl)
            .putString(KEY_USER, cleanUser)
            .putString(KEY_PASS, cfg.password)
            .putBoolean(KEY_ENABLED, cleanEnabled)
            .putBoolean(KEY_PREFER_FIRST, cfg.preferCloudFirst)
            .apply()
        return OpenSubsonicConfig(cleanUrl, cleanUser, cfg.password, cleanEnabled, cfg.preferCloudFirst)
    }

    fun configToJson(context: Context): String {
        val c = getConfig(context)
        return JSONObject().apply {
            put("serverUrl", c.serverUrl)
            put("username", c.username)
            put("password", c.password)
            put("enabled", c.enabled)
            put("preferCloudFirst", c.preferCloudFirst)
        }.toString()
    }

    private fun md5Hex(input: String): String {
        val bytes = MessageDigest.getInstance("MD5").digest(input.toByteArray(Charsets.UTF_8))
        return bytes.joinToString("") { "%02x".format(it) }
    }

    private fun buildAuthQuery(username: String, password: String): String {
        val salt = UUID.randomUUID().toString().replace("-", "").take(12)
        val token = md5Hex(password + salt)
        val encUser = URLEncoder.encode(username, "UTF-8")
        return "u=$encUser&t=$token&s=$salt&v=1.16.1&c=Sonora&f=json"
    }

    fun buildStreamUrl(cfg: OpenSubsonicConfig, songId: String): String {
        val encId = URLEncoder.encode(songId, "UTF-8")
        return "${cfg.serverUrl}/rest/stream?id=$encId&format=raw&${buildAuthQuery(cfg.username, cfg.password)}"
    }

    fun buildCoverArtUrl(cfg: OpenSubsonicConfig, coverArtId: String?, size: Int = 1200): String? {
        if (coverArtId.isNullOrBlank()) return null
        val encId = URLEncoder.encode(coverArtId, "UTF-8")
        return "${cfg.serverUrl}/rest/getCoverArt?id=$encId&size=$size&${buildAuthQuery(cfg.username, cfg.password)}"
    }

    private fun normalize(s: String): String {
        return s.lowercase().replace(Regex("[^a-z0-9\\s]"), " ").replace(Regex("\\s+"), " ").trim()
    }

    suspend fun testConnection(rawUrl: String, username: String, password: String): Result<String> =
        withContext(Dispatchers.IO) {
            val base = rawUrl.trim().trimEnd('/')
                .let { if (it.isNotEmpty() && !it.startsWith("http://", true) && !it.startsWith("https://", true)) "https://$it" else it }
            if (base.isEmpty() || username.isBlank()) {
                return@withContext Result.failure(IllegalArgumentException("Enter Server URL and Username."))
            }
            val q = buildAuthQuery(username.trim(), password)
            val endpoints = listOf("$base/rest/ping?$q", "$base/rest/ping.view?$q")
            var lastErr = "Connection failed"
            for (ep in endpoints) {
                try {
                    val req = Request.Builder().url(ep).get().build()
                    httpClient.newCall(req).execute().use { resp ->
                        val body = resp.body?.string().orEmpty()
                        if (!resp.isSuccessful) {
                            lastErr = "HTTP ${resp.code}"
                            continue
                        }
                        val sr = JSONObject(body).optJSONObject("subsonic-response")
                        if (sr?.optString("status") == "ok") {
                            val ver = sr.optString("type").takeIf { it.isNotBlank() } ?: "OpenSubsonic"
                            return@withContext Result.success("Connected ($ver)")
                        }
                        val msg = sr?.optJSONObject("error")?.optString("message")
                        lastErr = if (!msg.isNullOrBlank()) msg else "Authentication failed"
                        return@withContext Result.failure(IOException(lastErr))
                    }
                } catch (err: Throwable) {
                    lastErr = err.localizedMessage ?: err.javaClass.simpleName
                }
            }
            Result.failure(IOException(lastErr))
        }

    suspend fun findExactTrackMatch(
        context: Context,
        title: String,
        artist: String,
        durationMs: Long,
        requestId: String = ""
    ): ResolvedOfficialTrack? = withContext(Dispatchers.IO) {
        val cfg = getConfig(context)
        if (!cfg.enabled || !cfg.preferCloudFirst) return@withContext null

        val cleanTitle = RemoteAudioSourceRepository.sanitizeCatalogTitle(title)
        val primaryArtist = RemoteAudioSourceRepository.extractPrimaryArtist(artist)
        val targetTitle = normalize(cleanTitle)
        val targetArtist = normalize(primaryArtist)
        if (targetTitle.isEmpty()) return@withContext null

        try {
            val encQuery = URLEncoder.encode("$cleanTitle $primaryArtist".trim(), "UTF-8")
            val url = "${cfg.serverUrl}/rest/search3?query=$encQuery&songCount=5&albumCount=0&artistCount=0&${buildAuthQuery(cfg.username, cfg.password)}"
            val req = Request.Builder().url(url).get().build()
            httpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@withContext null
                val body = resp.body?.string().orEmpty()
                val songs = JSONObject(body)
                    .optJSONObject("subsonic-response")
                    ?.optJSONObject("searchResult3")
                    ?.optJSONArray("song") ?: return@withContext null

                for (i in 0 until songs.length()) {
                    val s = songs.optJSONObject(i) ?: continue
                    val id = s.optString("id").trim()
                    if (id.isEmpty()) continue
                    val candTitle = normalize(s.optString("title"))
                    val candArtist = normalize(s.optString("artist"))
                    val candDurMs = s.optLong("duration", 0L) * 1000L

                    val titleExact = candTitle == targetTitle
                    val artistOk = targetArtist.isEmpty() || candArtist.contains(targetArtist) || targetArtist.contains(candArtist)
                    val durOk = durationMs <= 0L || candDurMs <= 0L || abs(candDurMs - durationMs) <= 15_000L

                    if (titleExact && artistOk && durOk) {
                        val suffix = s.optString("suffix", "flac").lowercase()
                        val contentType = s.optString("contentType", "").ifBlank {
                            when (suffix) {
                                "flac" -> "audio/flac"
                                "wav" -> "audio/wav"
                                "alac" -> "audio/alac"
                                "opus" -> "audio/opus"
                                "m4a", "aac" -> "audio/mp4"
                                else -> "audio/mpeg"
                            }
                        }
                        val bitRate = s.optInt("bitRate", 0).takeIf { it > 0 }
                        val sampleRate = s.optInt("samplingRate", 0).takeIf { it > 0 }
                        val bitDepth = s.optInt("bitDepth", 0).takeIf { it >= 16 }
                        val streamUrl = buildStreamUrl(cfg, id)

                        PlaybackLogBuffer.log(
                            source = "OpenSubsonic",
                            requestId = requestId,
                            videoId = id,
                            mime = contentType,
                            bitrateKbps = bitRate,
                            sampleRateHz = sampleRate,
                            message = "Hi-Fi Cloud match: '${s.optString("title")}' ($suffix)"
                        )

                        return@withContext ResolvedOfficialTrack(
                            matchedTrackId = "subsonic:$id",
                            matchedTitle = s.optString("title", title),
                            matchedChannel = "OpenSubsonic · ${suffix.uppercase()}",
                            serverUrl = cfg.serverUrl,
                            serverIndex = -2,
                            stream = AudioStream(
                                url = streamUrl,
                                mimeType = contentType,
                                bitrateKbps = bitRate,
                                sampleRateHz = sampleRate,
                                bitDepth = bitDepth,
                                sourceTag = "OpenSubsonic"
                            )
                        )
                    }
                }
            }
        } catch (err: Throwable) {
            Log.w(TAG, "OpenSubsonic exact match failed: ${err.message}")
        }
        null
    }

    suspend fun browseLibraryJson(context: Context): String = withContext(Dispatchers.IO) {
        val cfg = getConfig(context)
        if (!cfg.enabled) {
            return@withContext JSONObject().apply {
                put("ok", false)
                put("error", "OpenSubsonic is not connected. Configure it in Settings.")
                put("albums", JSONArray())
                put("playlists", JSONArray())
            }.toString()
        }

        val albumsArr = JSONArray()
        val playlistsArr = JSONArray()
        try {
            val auth = buildAuthQuery(cfg.username, cfg.password)
            val albReq = Request.Builder().url("${cfg.serverUrl}/rest/getAlbumList2?type=newest&size=40&$auth").get().build()
            httpClient.newCall(albReq).execute().use { resp ->
                if (resp.isSuccessful) {
                    val list = JSONObject(resp.body?.string().orEmpty())
                        .optJSONObject("subsonic-response")
                        ?.optJSONObject("albumList2")
                        ?.optJSONArray("album")
                    if (list != null) {
                        for (i in 0 until list.length()) {
                            val a = list.optJSONObject(i) ?: continue
                            val id = a.optString("id")
                            if (id.isEmpty()) continue
                            albumsArr.put(JSONObject().apply {
                                put("id", id)
                                put("title", a.optString("name", a.optString("title", "Album")))
                                put("artist", a.optString("artist", "Unknown Artist"))
                                put("songCount", a.optInt("songCount", 0))
                                put("year", a.optInt("year", 0).takeIf { it > 0 } ?: JSONObject.NULL)
                                put("artworkUrl", buildCoverArtUrl(cfg, a.optString("coverArt", id), size = 400) ?: JSONObject.NULL)
                            })
                        }
                    }
                }
            }

            val plReq = Request.Builder().url("${cfg.serverUrl}/rest/getPlaylists?$auth").get().build()
            httpClient.newCall(plReq).execute().use { resp ->
                if (resp.isSuccessful) {
                    val list = JSONObject(resp.body?.string().orEmpty())
                        .optJSONObject("subsonic-response")
                        ?.optJSONObject("playlists")
                        ?.optJSONArray("playlist")
                    if (list != null) {
                        for (i in 0 until list.length()) {
                            val p = list.optJSONObject(i) ?: continue
                            val id = p.optString("id")
                            if (id.isEmpty()) continue
                            playlistsArr.put(JSONObject().apply {
                                put("id", id)
                                put("name", p.optString("name", "Playlist"))
                                put("songCount", p.optInt("songCount", 0))
                                put("artworkUrl", buildCoverArtUrl(cfg, p.optString("coverArt", id), size = 400) ?: JSONObject.NULL)
                            })
                        }
                    }
                }
            }

            JSONObject().apply {
                put("ok", true)
                put("albums", albumsArr)
                put("playlists", playlistsArr)
            }.toString()
        } catch (err: Throwable) {
            JSONObject().apply {
                put("ok", false)
                put("error", err.localizedMessage ?: "Failed to load Hi-Fi Cloud library.")
                put("albums", JSONArray())
                put("playlists", JSONArray())
            }.toString()
        }
    }

    suspend fun getCollectionTracksJson(context: Context, kind: String, id: String): String =
        withContext(Dispatchers.IO) {
            val cfg = getConfig(context)
            if (!cfg.enabled) {
                return@withContext """{"ok":false,"error":"OpenSubsonic not connected","tracks":[]}"""
            }
            val tracksArr = JSONArray()
            try {
                val encId = URLEncoder.encode(id, "UTF-8")
                val auth = buildAuthQuery(cfg.username, cfg.password)
                val endpoint = if (kind == "playlist") {
                    "${cfg.serverUrl}/rest/getPlaylist?id=$encId&$auth"
                } else {
                    "${cfg.serverUrl}/rest/getAlbum?id=$encId&$auth"
                }
                val req = Request.Builder().url(endpoint).get().build()
                httpClient.newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) {
                        return@withContext """{"ok":false,"error":"HTTP ${resp.code}","tracks":[]}"""
                    }
                    val sr = JSONObject(resp.body?.string().orEmpty()).optJSONObject("subsonic-response")
                    val list = if (kind == "playlist") {
                        sr?.optJSONObject("playlist")?.optJSONArray("entry")
                    } else {
                        sr?.optJSONObject("album")?.optJSONArray("song")
                    }
                    if (list != null) {
                        for (i in 0 until list.length()) {
                            val s = list.optJSONObject(i) ?: continue
                            val songId = s.optString("id")
                            if (songId.isEmpty()) continue
                            val suffix = s.optString("suffix", "flac").lowercase()
                            tracksArr.put(JSONObject().apply {
                                put("id", "subsonic:$songId")
                                put("title", s.optString("title", "Untitled"))
                                put("artistName", s.optString("artist", "Unknown Artist"))
                                put("albumTitle", s.optString("album", "Hi-Fi Cloud"))
                                put("durationMs", s.optLong("duration", 0L) * 1000L)
                                put("artworkPath", buildCoverArtUrl(cfg, s.optString("coverArt", songId)) ?: JSONObject.NULL)
                                put("sourceUri", buildStreamUrl(cfg, songId))
                                put("codec", suffix)
                                put("bitrateKbps", s.optInt("bitRate", 0).takeIf { it > 0 } ?: JSONObject.NULL)
                                put("sampleRate", s.optInt("samplingRate", 0).takeIf { it > 0 } ?: JSONObject.NULL)
                                put("providerId", "personal_cloud")
                            })
                        }
                    }
                }
                JSONObject().apply {
                    put("ok", true)
                    put("tracks", tracksArr)
                }.toString()
            } catch (err: Throwable) {
                JSONObject().apply {
                    put("ok", false)
                    put("error", err.localizedMessage ?: "Failed loading collection")
                    put("tracks", JSONArray())
                }.toString()
            }
        }
}
