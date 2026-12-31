package app.sonora.desktop.data

import android.content.Context
import android.net.Uri
import androidx.room.withTransaction
import app.sonora.desktop.db.LikedSongEntity
import app.sonora.desktop.db.LyricsOffsetEntity
import app.sonora.desktop.db.PinnedItemEntity
import app.sonora.desktop.db.PlayHistoryEntity
import app.sonora.desktop.db.PlaylistEntity
import app.sonora.desktop.db.PlaylistTrackEntity
import app.sonora.desktop.db.SonoraDatabase
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

data class BackupSummary(
    val ok: Boolean,
    val likedCount: Int = 0,
    val playlistCount: Int = 0,
    val playlistTrackCount: Int = 0,
    val pinnedCount: Int = 0,
    val historyCount: Int = 0,
    val offsetCount: Int = 0,
    val error: String? = null
)

/**
 * Pure Kotlin JSON Backup & Restore engine running safely inside Room `withTransaction`.
 * Preserves all existing Liked Songs, Playlists, Pins, Play History, Lyrics Offsets,
 * and DataStore preferences with zero destructive wipes.
 */
object SonoraBackupManager {

    suspend fun exportToUri(context: Context, destUri: Uri): BackupSummary = withContext(Dispatchers.IO) {
        try {
            val appCtx = context.applicationContext
            val db = SonoraDatabase.getInstance(appCtx)

            val liked = db.likedSongDao().getAll()
            val playlists = db.playlistDao().getAllPlaylists()
            val plTracks = playlists.flatMap { pl ->
                db.playlistDao().getTracksForPlaylist(pl.id)
            }
            val pins = db.pinnedItemDao().getAll()
            val history = db.playHistoryDao().getAllForBackup()
            val offsets = db.lyricsOffsetDao().getAll()
            val prefsJson = SonoraPreferences.exportSettingsSnapshotJson(appCtx)

            val root = JSONObject().apply {
                put("schema", "sonora-backup-v2")
                put("exportedAt", System.currentTimeMillis())
                put("preferences", prefsJson)
                put("likedSongs", JSONArray().apply {
                    liked.forEach { e ->
                        put(JSONObject().apply {
                            put("canonicalId", e.canonicalId)
                            put("title", e.title)
                            put("artist", e.artist)
                            put("album", e.album)
                            put("artworkUrl", e.artworkUrl ?: JSONObject.NULL)
                            put("durationMs", e.durationMs)
                            put("collectionId", e.collectionId ?: JSONObject.NULL)
                            put("sourceType", e.sourceType)
                            put("streamRef", e.streamRef ?: JSONObject.NULL)
                            put("likedAt", e.likedAt)
                        })
                    }
                })
                put("playlists", JSONArray().apply {
                    playlists.forEach { pl ->
                        put(JSONObject().apply {
                            put("id", pl.id)
                            put("name", pl.name)
                            put("description", pl.description)
                            put("artworkUrl", pl.artworkUrl ?: JSONObject.NULL)
                            put("source", pl.source)
                            put("sourceUrl", pl.sourceUrl ?: JSONObject.NULL)
                            put("createdAt", pl.createdAt)
                            put("updatedAt", pl.updatedAt)
                        })
                    }
                })
                put("playlistTracks", JSONArray().apply {
                    plTracks.forEach { t ->
                        put(JSONObject().apply {
                            put("playlistId", t.playlistId)
                            put("canonicalId", t.canonicalId)
                            put("title", t.title)
                            put("artist", t.artist)
                            put("album", t.album)
                            put("artworkUrl", t.artworkUrl ?: JSONObject.NULL)
                            put("durationMs", t.durationMs)
                            put("position", t.position)
                            put("addedAt", t.addedAt)
                        })
                    }
                })
                put("pinnedItems", JSONArray().apply {
                    pins.forEach { p ->
                        put(JSONObject().apply {
                            put("pinId", p.pinId)
                            put("itemType", p.itemType)
                            put("itemId", p.itemId)
                            put("title", p.title)
                            put("subtitle", p.subtitle)
                            put("artworkUrl", p.artworkUrl ?: JSONObject.NULL)
                            put("collectionId", p.collectionId ?: JSONObject.NULL)
                            put("position", p.position)
                            put("pinnedAt", p.pinnedAt)
                        })
                    }
                })
                put("playHistory", JSONArray().apply {
                    history.forEach { h ->
                        put(JSONObject().apply {
                            put("canonicalId", h.canonicalId)
                            put("title", h.title)
                            put("artist", h.artist)
                            put("album", h.album)
                            put("artworkUrl", h.artworkUrl ?: JSONObject.NULL)
                            put("listenedMs", h.listenedMs)
                            put("completed", h.completed)
                            put("playedAt", h.playedAt)
                        })
                    }
                })
                put("lyricsOffsets", JSONArray().apply {
                    offsets.forEach { o ->
                        put(JSONObject().apply {
                            put("canonicalId", o.canonicalId)
                            put("offsetMs", o.offsetMs)
                            put("updatedAt", o.updatedAt)
                        })
                    }
                })
            }

            appCtx.contentResolver.openOutputStream(destUri)?.bufferedWriter(Charsets.UTF_8)?.use { writer ->
                writer.write(root.toString(2))
                writer.flush()
            } ?: return@withContext BackupSummary(ok = false, error = "Unable to open destination file.")

            BackupSummary(
                ok = true,
                likedCount = liked.size,
                playlistCount = playlists.size,
                playlistTrackCount = plTracks.size,
                pinnedCount = pins.size,
                historyCount = history.size,
                offsetCount = offsets.size
            )
        } catch (err: Throwable) {
            BackupSummary(ok = false, error = err.localizedMessage ?: "Export failed")
        }
    }

    suspend fun importFromUri(context: Context, sourceUri: Uri): BackupSummary = withContext(Dispatchers.IO) {
        try {
            val appCtx = context.applicationContext
            val raw = appCtx.contentResolver.openInputStream(sourceUri)
                ?.bufferedReader(Charsets.UTF_8)
                ?.use { it.readText() }
                ?.trim()
                .orEmpty()
            if (raw.isEmpty()) {
                return@withContext BackupSummary(ok = false, error = "Selected backup file is empty.")
            }

            val root = JSONObject(raw)
            val db = SonoraDatabase.getInstance(appCtx)

            val likedList = parseLikedSongs(root.optJSONArray("likedSongs") ?: root.optJSONArray("liked"))
            val playlistList = parsePlaylists(root.optJSONArray("playlists"))
            val plTrackList = parsePlaylistTracks(root.optJSONArray("playlistTracks"))
            val pinList = parsePins(root.optJSONArray("pinnedItems") ?: root.optJSONArray("pins"))
            val historyList = parseHistory(root.optJSONArray("playHistory") ?: root.optJSONArray("history"))
            val offsetList = parseOffsets(root.optJSONArray("lyricsOffsets"))

            db.withTransaction {
                if (likedList.isNotEmpty()) db.likedSongDao().upsertAll(likedList)
                playlistList.forEach { db.playlistDao().upsertPlaylist(it) }
                if (plTrackList.isNotEmpty()) {
                    plTrackList.chunked(250).forEach { db.playlistDao().upsertTracks(it) }
                }
                if (pinList.isNotEmpty()) db.pinnedItemDao().upsertAll(pinList)
                if (historyList.isNotEmpty()) db.playHistoryDao().upsertAll(historyList)
                offsetList.forEach { db.lyricsOffsetDao().upsert(it) }
            }

            root.optJSONObject("preferences")?.let { prefsObj ->
                SonoraPreferences.importSettingsSnapshotJson(appCtx, prefsObj)
            }

            BackupSummary(
                ok = true,
                likedCount = likedList.size,
                playlistCount = playlistList.size,
                playlistTrackCount = plTrackList.size,
                pinnedCount = pinList.size,
                historyCount = historyList.size,
                offsetCount = offsetList.size
            )
        } catch (err: Throwable) {
            BackupSummary(ok = false, error = err.localizedMessage ?: "Invalid backup JSON file.")
        }
    }

    private fun parseLikedSongs(arr: JSONArray?): List<LikedSongEntity> {
        if (arr == null) return emptyList()
        return buildList {
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                val id = o.optString("canonicalId").ifBlank { o.optString("id") }.trim()
                if (id.isEmpty()) continue
                add(
                    LikedSongEntity(
                        canonicalId = id,
                        title = o.optString("title", "Untitled"),
                        artist = o.optString("artist", "Unknown Artist"),
                        album = o.optString("album", "Single"),
                        artworkUrl = o.optString("artworkUrl").takeIf { it.isNotBlank() && it != "null" },
                        durationMs = o.optLong("durationMs", 0L),
                        collectionId = o.optString("collectionId").takeIf { it.isNotBlank() && it != "null" },
                        sourceType = o.optString("sourceType", "backup"),
                        streamRef = o.optString("streamRef").takeIf { it.isNotBlank() && it != "null" },
                        likedAt = o.optLong("likedAt", System.currentTimeMillis())
                    )
                )
            }
        }
    }

    private fun parsePlaylists(arr: JSONArray?): List<PlaylistEntity> {
        if (arr == null) return emptyList()
        return buildList {
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                val id = o.optString("id").trim()
                if (id.isEmpty()) continue
                val now = System.currentTimeMillis()
                add(
                    PlaylistEntity(
                        id = id,
                        name = o.optString("name", "Playlist"),
                        description = o.optString("description", ""),
                        artworkUrl = o.optString("artworkUrl").takeIf { it.isNotBlank() && it != "null" },
                        source = o.optString("source", "local"),
                        sourceUrl = o.optString("sourceUrl").takeIf { it.isNotBlank() && it != "null" },
                        createdAt = o.optLong("createdAt", now),
                        updatedAt = o.optLong("updatedAt", now)
                    )
                )
            }
        }
    }

    private fun parsePlaylistTracks(arr: JSONArray?): List<PlaylistTrackEntity> {
        if (arr == null) return emptyList()
        return buildList {
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                val pid = o.optString("playlistId").trim()
                val cid = o.optString("canonicalId").trim()
                if (pid.isEmpty() || cid.isEmpty()) continue
                add(
                    PlaylistTrackEntity(
                        playlistId = pid,
                        canonicalId = cid,
                        title = o.optString("title", "Untitled"),
                        artist = o.optString("artist", "Unknown Artist"),
                        album = o.optString("album", "Single"),
                        artworkUrl = o.optString("artworkUrl").takeIf { it.isNotBlank() && it != "null" },
                        durationMs = o.optLong("durationMs", 0L),
                        position = o.optInt("position", i),
                        addedAt = o.optLong("addedAt", System.currentTimeMillis())
                    )
                )
            }
        }
    }

    private fun parsePins(arr: JSONArray?): List<PinnedItemEntity> {
        if (arr == null) return emptyList()
        return buildList {
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                val pid = o.optString("pinId").trim()
                val iid = o.optString("itemId").trim()
                if (pid.isEmpty() || iid.isEmpty()) continue
                add(
                    PinnedItemEntity(
                        pinId = pid,
                        itemType = o.optString("itemType", "track"),
                        itemId = iid,
                        title = o.optString("title", "Pinned"),
                        subtitle = o.optString("subtitle", ""),
                        artworkUrl = o.optString("artworkUrl").takeIf { it.isNotBlank() && it != "null" },
                        collectionId = o.optString("collectionId").takeIf { it.isNotBlank() && it != "null" },
                        position = o.optInt("position", i),
                        pinnedAt = o.optLong("pinnedAt", System.currentTimeMillis())
                    )
                )
            }
        }
    }

    private fun parseHistory(arr: JSONArray?): List<PlayHistoryEntity> {
        if (arr == null) return emptyList()
        return buildList {
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                val cid = o.optString("canonicalId").trim()
                if (cid.isEmpty()) continue
                add(
                    PlayHistoryEntity(
                        canonicalId = cid,
                        title = o.optString("title", "Untitled"),
                        artist = o.optString("artist", "Unknown Artist"),
                        album = o.optString("album", "Single"),
                        artworkUrl = o.optString("artworkUrl").takeIf { it.isNotBlank() && it != "null" },
                        listenedMs = o.optLong("listenedMs", 0L),
                        completed = o.optBoolean("completed", false),
                        playedAt = o.optLong("playedAt", System.currentTimeMillis())
                    )
                )
            }
        }
    }

    private fun parseOffsets(arr: JSONArray?): List<LyricsOffsetEntity> {
        if (arr == null) return emptyList()
        return buildList {
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                val cid = o.optString("canonicalId").trim()
                if (cid.isEmpty()) continue
                add(
                    LyricsOffsetEntity(
                        canonicalId = cid,
                        offsetMs = o.optLong("offsetMs", 0L),
                        updatedAt = o.optLong("updatedAt", System.currentTimeMillis())
                    )
                )
            }
        }
    }
}
