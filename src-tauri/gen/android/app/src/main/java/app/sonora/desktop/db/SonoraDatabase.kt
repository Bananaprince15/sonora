package app.sonora.desktop.db

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase
import kotlinx.coroutines.flow.Flow

@Entity(tableName = "liked_songs")
data class LikedSongEntity(
    @PrimaryKey val canonicalId: String,
    val title: String,
    val artist: String,
    val album: String,
    val artworkUrl: String?,
    val durationMs: Long,
    val collectionId: String?,
    val sourceType: String,
    val streamRef: String?,
    val likedAt: Long
)

@Entity(tableName = "pinned_items")
data class PinnedItemEntity(
    @PrimaryKey val pinId: String,
    val itemType: String,
    val itemId: String,
    val title: String,
    val subtitle: String,
    val artworkUrl: String?,
    val collectionId: String?,
    val position: Int,
    val pinnedAt: Long
)

@Entity(tableName = "lyrics_translations")
data class LyricsTranslationEntity(
    @PrimaryKey val cacheKey: String,
    val canonicalId: String,
    val targetLang: String,
    val translationsJson: String,
    val pronunciationsJson: String,
    val updatedAt: Long
)

@Entity(tableName = "cached_lyrics")
data class CachedLyricsEntity(
    @PrimaryKey val trackKey: String,
    val trackTitle: String,
    val artistName: String,
    val syncedLrc: String?,
    val plainLyrics: String?,
    val translatedLrc: String?,
    val isInstrumental: Boolean,
    val source: String,
    val cachedAtMs: Long
)

@Entity(tableName = "listening_events")
data class ListeningEventEntity(
    @PrimaryKey(autoGenerate = true) val id: Long = 0L,
    val trackId: String,
    val title: String,
    val artistName: String,
    val albumTitle: String,
    val artworkUrl: String?,
    val durationListenedMs: Long,
    val playedAtMs: Long
)

@Entity(tableName = "offline_downloads")
data class OfflineDownloadEntity(
    @PrimaryKey val trackId: String,
    val title: String,
    val artistName: String,
    val albumTitle: String,
    val durationMs: Long,
    val localAudioPath: String,
    val localArtworkPath: String?,
    val remoteArtworkUrl: String?,
    val mimeType: String?,
    val bitrateKbps: Int?,
    val fileSizeBytes: Long,
    val downloadedAtMs: Long
)

@Entity(tableName = "play_history")
data class PlayHistoryEntity(
    @PrimaryKey(autoGenerate = true) val id: Long = 0L,
    val canonicalId: String,
    val title: String,
    val artist: String,
    val album: String,
    val artworkUrl: String?,
    val listenedMs: Long,
    val completed: Boolean,
    val playedAt: Long
)

@Entity(tableName = "downloaded_tracks")
data class DownloadedTrackEntity(
    @PrimaryKey val canonicalId: String,
    val title: String,
    val artist: String,
    val album: String,
    val artworkUrl: String?,
    val durationMs: Long,
    val localFilePath: String,
    val codec: String?,
    val bitrate: Int?,
    val sampleRate: Int?,
    val fileSizeBytes: Long,
    val downloadedAt: Long
)

@Entity(tableName = "lyrics_offsets")
data class LyricsOffsetEntity(
    @PrimaryKey val canonicalId: String,
    val offsetMs: Long,
    val updatedAt: Long
)

data class TopTrackStat(
    val trackId: String,
    val title: String,
    val artistName: String,
    val albumTitle: String,
    val artworkUrl: String?,
    val playCount: Int,
    val totalListenedMs: Long
)

data class TopArtistStat(
    val artistName: String,
    val artworkUrl: String?,
    val playCount: Int,
    val totalListenedMs: Long
)

@Dao
interface LyricsDao {
    @Query("SELECT * FROM cached_lyrics WHERE trackKey = :key LIMIT 1")
    suspend fun getByKey(key: String): CachedLyricsEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entity: CachedLyricsEntity)

    @Query("SELECT COUNT(*) FROM cached_lyrics")
    suspend fun countAll(): Int

    @Query("SELECT COALESCE(SUM(LENGTH(COALESCE(syncedLrc, '')) + LENGTH(COALESCE(plainLyrics, ''))), 0) FROM cached_lyrics")
    suspend fun totalBytes(): Long

    @Query("DELETE FROM cached_lyrics")
    suspend fun clearAll()
}

@Dao
interface LyricsTranslationDao {
    @Query("SELECT * FROM lyrics_translations WHERE cacheKey = :cacheKey LIMIT 1")
    suspend fun getByKey(cacheKey: String): LyricsTranslationEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entity: LyricsTranslationEntity)

    @Query("SELECT COALESCE(SUM(LENGTH(translationsJson) + LENGTH(pronunciationsJson)), 0) FROM lyrics_translations")
    suspend fun totalBytes(): Long

    @Query("DELETE FROM lyrics_translations")
    suspend fun clearAll()
}

@Dao
interface PinnedItemDao {
    @Query("SELECT * FROM pinned_items ORDER BY position ASC, pinnedAt ASC")
    suspend fun getAll(): List<PinnedItemEntity>

    @Query("SELECT * FROM pinned_items ORDER BY position ASC, pinnedAt ASC")
    fun observeAll(): Flow<List<PinnedItemEntity>>

    @Query("SELECT COUNT(*) FROM pinned_items")
    suspend fun countAll(): Int

    @Query("SELECT * FROM pinned_items WHERE pinId = :pinId LIMIT 1")
    suspend fun getById(pinId: String): PinnedItemEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entity: PinnedItemEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAll(entities: List<PinnedItemEntity>)

    @Query("DELETE FROM pinned_items WHERE pinId = :pinId")
    suspend fun deleteById(pinId: String)

    @Query("UPDATE pinned_items SET position = :position WHERE pinId = :pinId")
    suspend fun updatePosition(pinId: String, position: Int)
}

@Dao
interface ListeningStatsDao {
    @Insert
    suspend fun insertEvent(event: ListeningEventEntity)

    @Query("SELECT COUNT(*) FROM listening_events")
    suspend fun getTotalPlays(): Int

    @Query("SELECT COALESCE(SUM(durationListenedMs), 0) FROM listening_events")
    suspend fun getTotalListenedMs(): Long

    @Query(
        """
        SELECT trackId,
               MAX(title) AS title,
               MAX(artistName) AS artistName,
               MAX(albumTitle) AS albumTitle,
               MAX(artworkUrl) AS artworkUrl,
               COUNT(*) AS playCount,
               COALESCE(SUM(durationListenedMs), 0) AS totalListenedMs
        FROM listening_events
        GROUP BY trackId
        ORDER BY playCount DESC, totalListenedMs DESC
        LIMIT :limit
        """
    )
    suspend fun getTopTracks(limit: Int = 15): List<TopTrackStat>

    @Query(
        """
        SELECT artistName,
               MAX(artworkUrl) AS artworkUrl,
               COUNT(*) AS playCount,
               COALESCE(SUM(durationListenedMs), 0) AS totalListenedMs
        FROM listening_events
        GROUP BY artistName
        ORDER BY totalListenedMs DESC, playCount DESC
        LIMIT :limit
        """
    )
    suspend fun getTopArtists(limit: Int = 15): List<TopArtistStat>

    @Query("SELECT * FROM listening_events ORDER BY playedAtMs DESC LIMIT :limit")
    suspend fun getRecentEvents(limit: Int = 50): List<ListeningEventEntity>
}

@Dao
interface OfflineDownloadDao {
    @Query("SELECT * FROM offline_downloads ORDER BY downloadedAtMs DESC")
    suspend fun getAll(): List<OfflineDownloadEntity>

    @Query("SELECT * FROM offline_downloads ORDER BY downloadedAtMs DESC")
    fun observeAll(): Flow<List<OfflineDownloadEntity>>

    @Query("SELECT * FROM offline_downloads WHERE trackId = :trackId LIMIT 1")
    suspend fun getByTrackId(trackId: String): OfflineDownloadEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entity: OfflineDownloadEntity)

    @Query("DELETE FROM offline_downloads WHERE trackId = :trackId")
    suspend fun deleteByTrackId(trackId: String)

    @Query("DELETE FROM offline_downloads")
    suspend fun clearAll()

    @Query("SELECT COALESCE(SUM(fileSizeBytes), 0) FROM offline_downloads")
    suspend fun getTotalStorageBytes(): Long
}

@Dao
interface LikedSongDao {
    @Query("SELECT * FROM liked_songs ORDER BY likedAt DESC")
    suspend fun getAll(): List<LikedSongEntity>

    @Query("SELECT * FROM liked_songs ORDER BY likedAt DESC")
    fun observeAll(): Flow<List<LikedSongEntity>>

    @Query("SELECT EXISTS(SELECT 1 FROM liked_songs WHERE canonicalId = :canonicalId)")
    suspend fun isLiked(canonicalId: String): Boolean

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entity: LikedSongEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAll(entities: List<LikedSongEntity>)

    @Query("UPDATE liked_songs SET artworkUrl = :artworkUrl WHERE canonicalId = :canonicalId")
    suspend fun updateArtwork(canonicalId: String, artworkUrl: String)

    @Query("DELETE FROM liked_songs WHERE canonicalId = :canonicalId")
    suspend fun deleteById(canonicalId: String)

    @Query("SELECT COUNT(*) FROM liked_songs")
    suspend fun countAll(): Int
}

@Dao
interface PlayHistoryDao {
    @Insert
    suspend fun insert(entry: PlayHistoryEntity): Long

    @Query("UPDATE play_history SET listenedMs = :listenedMs, completed = :completed WHERE id = :id")
    suspend fun updateProgress(id: Long, listenedMs: Long, completed: Boolean)

    @Query("SELECT COUNT(*) FROM play_history WHERE playedAt >= :sinceMs")
    suspend fun countPlaysSince(sinceMs: Long): Int

    @Query("SELECT COALESCE(SUM(listenedMs), 0) FROM play_history WHERE playedAt >= :sinceMs")
    suspend fun sumListenedMsSince(sinceMs: Long): Long

    @Query(
        """
        SELECT canonicalId AS trackId,
               MAX(title) AS title,
               MAX(artist) AS artistName,
               MAX(album) AS albumTitle,
               MAX(artworkUrl) AS artworkUrl,
               COUNT(*) AS playCount,
               COALESCE(SUM(listenedMs), 0) AS totalListenedMs
        FROM play_history
        WHERE playedAt >= :sinceMs
        GROUP BY canonicalId
        ORDER BY playCount DESC, totalListenedMs DESC
        LIMIT :limit
        """
    )
    suspend fun getTopTracksSince(sinceMs: Long, limit: Int = 15): List<TopTrackStat>

    @Query(
        """
        SELECT artist AS artistName,
               MAX(artworkUrl) AS artworkUrl,
               COUNT(*) AS playCount,
               COALESCE(SUM(listenedMs), 0) AS totalListenedMs
        FROM play_history
        WHERE playedAt >= :sinceMs
        GROUP BY artist
        ORDER BY totalListenedMs DESC, playCount DESC
        LIMIT :limit
        """
    )
    suspend fun getTopArtistsSince(sinceMs: Long, limit: Int = 15): List<TopArtistStat>

    @Query("SELECT * FROM play_history WHERE playedAt >= :sinceMs ORDER BY playedAt DESC LIMIT :limit")
    suspend fun getRecentSince(sinceMs: Long, limit: Int = 50): List<PlayHistoryEntity>

    @Query("SELECT * FROM play_history ORDER BY playedAt DESC LIMIT 500")
    suspend fun getAllForBackup(): List<PlayHistoryEntity>

    @Query("SELECT * FROM play_history ORDER BY playedAt DESC LIMIT :limit")
    fun observeRecent(limit: Int = 100): Flow<List<PlayHistoryEntity>>

    @Query("SELECT playedAt FROM play_history ORDER BY playedAt DESC LIMIT 1000")
    suspend fun getAllPlayedAtDesc(): List<Long>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAll(entries: List<PlayHistoryEntity>)
}

@Dao
interface DownloadedTrackDao {
    @Query("SELECT * FROM downloaded_tracks ORDER BY downloadedAt DESC")
    suspend fun getAll(): List<DownloadedTrackEntity>

    @Query("SELECT * FROM downloaded_tracks ORDER BY downloadedAt DESC")
    fun observeAll(): Flow<List<DownloadedTrackEntity>>

    @Query("SELECT * FROM downloaded_tracks WHERE canonicalId = :canonicalId LIMIT 1")
    suspend fun getById(canonicalId: String): DownloadedTrackEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entity: DownloadedTrackEntity)

    @Query("DELETE FROM downloaded_tracks WHERE canonicalId = :canonicalId")
    suspend fun deleteById(canonicalId: String)

    @Query("DELETE FROM downloaded_tracks")
    suspend fun clearAll()

    @Query("SELECT COALESCE(SUM(fileSizeBytes), 0) FROM downloaded_tracks")
    suspend fun getTotalStorageBytes(): Long
}

@Dao
interface LyricsOffsetDao {
    @Query("SELECT offsetMs FROM lyrics_offsets WHERE canonicalId = :canonicalId LIMIT 1")
    suspend fun getOffsetMs(canonicalId: String): Long?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entity: LyricsOffsetEntity)

    @Query("DELETE FROM lyrics_offsets WHERE canonicalId = :canonicalId")
    suspend fun deleteById(canonicalId: String)

    @Query("SELECT * FROM lyrics_offsets")
    suspend fun getAll(): List<LyricsOffsetEntity>
}


@Entity(tableName = "playlists")
data class PlaylistEntity(
    @PrimaryKey val id: String,
    val name: String,
    val description: String,
    val artworkUrl: String?,
    val source: String,
    val sourceUrl: String?,
    val createdAt: Long,
    val updatedAt: Long
)

@Entity(
    tableName = "playlist_tracks",
    primaryKeys = ["playlistId", "canonicalId"]
)
data class PlaylistTrackEntity(
    val playlistId: String,
    val canonicalId: String,
    val title: String,
    val artist: String,
    val album: String,
    val artworkUrl: String?,
    val durationMs: Long,
    val position: Int,
    val addedAt: Long
)

data class PlaylistTrackCountRow(
    val playlistId: String,
    val trackCount: Int,
    val totalDurationMs: Long
)

@Dao
interface PlaylistDao {
    @Query("SELECT * FROM playlists ORDER BY updatedAt DESC")
    suspend fun getAllPlaylists(): List<PlaylistEntity>

    @Query("SELECT * FROM playlists ORDER BY updatedAt DESC")
    fun observeAllPlaylists(): Flow<List<PlaylistEntity>>

    @Query("SELECT * FROM playlists WHERE id = :id LIMIT 1")
    suspend fun getPlaylistById(id: String): PlaylistEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertPlaylist(entity: PlaylistEntity)

    @Query("UPDATE playlists SET name = :name, description = :description, updatedAt = :updatedAt WHERE id = :id")
    suspend fun updatePlaylistMeta(id: String, name: String, description: String, updatedAt: Long)

    @Query("UPDATE playlists SET artworkUrl = :artworkUrl, updatedAt = :updatedAt WHERE id = :id")
    suspend fun updatePlaylistArtwork(id: String, artworkUrl: String, updatedAt: Long)

    @Query("DELETE FROM playlists WHERE id = :id")
    suspend fun deletePlaylistById(id: String)

    @Query("SELECT * FROM playlist_tracks WHERE playlistId = :playlistId ORDER BY position ASC")
    suspend fun getTracksForPlaylist(playlistId: String): List<PlaylistTrackEntity>

    @Query("SELECT * FROM playlist_tracks WHERE playlistId = :playlistId ORDER BY position ASC")
    fun observeTracksForPlaylist(playlistId: String): Flow<List<PlaylistTrackEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertTracks(tracks: List<PlaylistTrackEntity>)

    @Query("UPDATE playlist_tracks SET artworkUrl = :artworkUrl WHERE playlistId = :playlistId AND canonicalId = :canonicalId")
    suspend fun updateTrackArtwork(playlistId: String, canonicalId: String, artworkUrl: String)

    @Query("DELETE FROM playlist_tracks WHERE playlistId = :playlistId")
    suspend fun deleteTracksForPlaylist(playlistId: String)

    @Query("DELETE FROM playlist_tracks WHERE playlistId = :playlistId AND canonicalId = :canonicalId")
    suspend fun deleteTrackFromPlaylist(playlistId: String, canonicalId: String)

    @Query("SELECT playlistId, COUNT(*) AS trackCount, COALESCE(SUM(durationMs), 0) AS totalDurationMs FROM playlist_tracks GROUP BY playlistId")
    suspend fun getTrackCounts(): List<PlaylistTrackCountRow>

    @Query("SELECT playlistId, COUNT(*) AS trackCount, COALESCE(SUM(durationMs), 0) AS totalDurationMs FROM playlist_tracks GROUP BY playlistId")
    fun observeTrackCounts(): Flow<List<PlaylistTrackCountRow>>
}

@Entity(tableName = "track_source_overrides")
data class TrackSourceOverrideEntity(
    @PrimaryKey val canonicalId: String,
    val overrideVideoId: String?,
    val sourceType: String,
    val streamUrl: String?,
    val title: String,
    val channel: String,
    val updatedAt: Long
)

@Dao
interface TrackSourceOverrideDao {
    @Query("SELECT * FROM track_source_overrides WHERE canonicalId = :canonicalId LIMIT 1")
    suspend fun getByCanonicalId(canonicalId: String): TrackSourceOverrideEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entity: TrackSourceOverrideEntity)

    @Query("DELETE FROM track_source_overrides WHERE canonicalId = :canonicalId")
    suspend fun deleteByCanonicalId(canonicalId: String)

    @Query("SELECT * FROM track_source_overrides ORDER BY updatedAt DESC")
    suspend fun getAll(): List<TrackSourceOverrideEntity>
}

@Entity(tableName = "followed_artists")
data class FollowedArtistEntity(
    @PrimaryKey val artistId: String,
    val name: String,
    val artworkUrl: String?,
    val followedAt: Long,
    val latestReleaseId: String?
)

@Dao
interface FollowedArtistDao {
    @Query("SELECT * FROM followed_artists ORDER BY followedAt DESC")
    fun observeAll(): Flow<List<FollowedArtistEntity>>

    @Query("SELECT * FROM followed_artists ORDER BY followedAt DESC")
    suspend fun getAll(): List<FollowedArtistEntity>

    @Query("SELECT EXISTS(SELECT 1 FROM followed_artists WHERE artistId = :artistId)")
    fun observeIsFollowed(artistId: String): Flow<Boolean>

    @Query("SELECT * FROM followed_artists WHERE artistId = :artistId LIMIT 1")
    suspend fun getById(artistId: String): FollowedArtistEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entity: FollowedArtistEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAll(entities: List<FollowedArtistEntity>)

    @Query("UPDATE followed_artists SET latestReleaseId = :latestReleaseId WHERE artistId = :artistId")
    suspend fun updateLatestRelease(artistId: String, latestReleaseId: String)

    @Query("DELETE FROM followed_artists WHERE artistId = :artistId")
    suspend fun deleteById(artistId: String)
}

@Entity(tableName = "artist_new_releases")
data class ArtistNewReleaseEntity(
    @PrimaryKey val releaseId: String,
    val artistId: String,
    val artistName: String,
    val title: String,
    val artworkUrl: String?,
    val releaseDate: String,
    val releaseType: String,
    val collectionId: String,
    val discoveredAt: Long
)

@Dao
interface ArtistNewReleaseDao {
    @Query("SELECT * FROM artist_new_releases ORDER BY releaseDate DESC, discoveredAt DESC LIMIT :limit")
    fun observeRecent(limit: Int = 20): Flow<List<ArtistNewReleaseEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAll(entities: List<ArtistNewReleaseEntity>)

    @Query("DELETE FROM artist_new_releases WHERE artistId = :artistId")
    suspend fun deleteByArtist(artistId: String)

    @Query("DELETE FROM artist_new_releases WHERE discoveredAt < :cutoffMs")
    suspend fun pruneOlderThan(cutoffMs: Long)
}

@Database(
    entities = [
        CachedLyricsEntity::class,
        ListeningEventEntity::class,
        OfflineDownloadEntity::class,
        LikedSongEntity::class,
        PinnedItemEntity::class,
        LyricsTranslationEntity::class,
        PlayHistoryEntity::class,
        DownloadedTrackEntity::class,
        LyricsOffsetEntity::class,
        PlaylistEntity::class,
        PlaylistTrackEntity::class,
        TrackSourceOverrideEntity::class,
        FollowedArtistEntity::class,
        ArtistNewReleaseEntity::class
    ],
    version = 8,
    exportSchema = false
)
abstract class SonoraDatabase : RoomDatabase() {
    abstract fun lyricsDao(): LyricsDao
    abstract fun lyricsTranslationDao(): LyricsTranslationDao
    abstract fun pinnedItemDao(): PinnedItemDao
    abstract fun listeningStatsDao(): ListeningStatsDao
    abstract fun offlineDownloadDao(): OfflineDownloadDao
    abstract fun likedSongDao(): LikedSongDao
    abstract fun playHistoryDao(): PlayHistoryDao
    abstract fun downloadedTrackDao(): DownloadedTrackDao
    abstract fun lyricsOffsetDao(): LyricsOffsetDao
    abstract fun playlistDao(): PlaylistDao
    abstract fun trackSourceOverrideDao(): TrackSourceOverrideDao
    abstract fun followedArtistDao(): FollowedArtistDao
    abstract fun artistNewReleaseDao(): ArtistNewReleaseDao

    companion object {
        @Volatile
        private var INSTANCE: SonoraDatabase? = null

        val MIGRATION_1_2 = object : Migration(1, 2) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS liked_songs (
                        canonicalId TEXT NOT NULL PRIMARY KEY,
                        title TEXT NOT NULL,
                        artist TEXT NOT NULL,
                        album TEXT NOT NULL,
                        artworkUrl TEXT,
                        durationMs INTEGER NOT NULL,
                        collectionId TEXT,
                        sourceType TEXT NOT NULL,
                        streamRef TEXT,
                        likedAt INTEGER NOT NULL
                    )
                    """.trimIndent()
                )
            }
        }

        val MIGRATION_2_3 = object : Migration(2, 3) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS pinned_items (
                        pinId TEXT NOT NULL PRIMARY KEY,
                        itemType TEXT NOT NULL,
                        itemId TEXT NOT NULL,
                        title TEXT NOT NULL,
                        subtitle TEXT NOT NULL,
                        artworkUrl TEXT,
                        collectionId TEXT,
                        position INTEGER NOT NULL,
                        pinnedAt INTEGER NOT NULL
                    )
                    """.trimIndent()
                )
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS lyrics_translations (
                        cacheKey TEXT NOT NULL PRIMARY KEY,
                        canonicalId TEXT NOT NULL,
                        targetLang TEXT NOT NULL,
                        translationsJson TEXT NOT NULL,
                        pronunciationsJson TEXT NOT NULL,
                        updatedAt INTEGER NOT NULL
                    )
                    """.trimIndent()
                )
            }
        }

        val MIGRATION_3_4 = object : Migration(3, 4) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS play_history (
                        id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
                        canonicalId TEXT NOT NULL,
                        title TEXT NOT NULL,
                        artist TEXT NOT NULL,
                        album TEXT NOT NULL,
                        artworkUrl TEXT,
                        listenedMs INTEGER NOT NULL,
                        completed INTEGER NOT NULL,
                        playedAt INTEGER NOT NULL
                    )
                    """.trimIndent()
                )
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS downloaded_tracks (
                        canonicalId TEXT NOT NULL PRIMARY KEY,
                        title TEXT NOT NULL,
                        artist TEXT NOT NULL,
                        album TEXT NOT NULL,
                        artworkUrl TEXT,
                        durationMs INTEGER NOT NULL,
                        localFilePath TEXT NOT NULL,
                        codec TEXT,
                        bitrate INTEGER,
                        sampleRate INTEGER,
                        fileSizeBytes INTEGER NOT NULL,
                        downloadedAt INTEGER NOT NULL
                    )
                    """.trimIndent()
                )
                // Non-destructive backfill from legacy v3 tables so zero user data is lost
                db.execSQL(
                    """
                    INSERT INTO play_history (canonicalId, title, artist, album, artworkUrl, listenedMs, completed, playedAt)
                    SELECT trackId, title, artistName, albumTitle, artworkUrl, durationListenedMs, 0, playedAtMs
                    FROM listening_events
                    """.trimIndent()
                )
                db.execSQL(
                    """
                    INSERT OR IGNORE INTO downloaded_tracks (canonicalId, title, artist, album, artworkUrl, durationMs, localFilePath, codec, bitrate, sampleRate, fileSizeBytes, downloadedAt)
                    SELECT trackId, title, artistName, albumTitle, COALESCE(localArtworkPath, remoteArtworkUrl), durationMs, localAudioPath, mimeType, bitrateKbps, NULL, fileSizeBytes, downloadedAtMs
                    FROM offline_downloads
                    """.trimIndent()
                )
            }
        }

        val MIGRATION_4_5 = object : Migration(4, 5) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS lyrics_offsets (
                        canonicalId TEXT NOT NULL PRIMARY KEY,
                        offsetMs INTEGER NOT NULL,
                        updatedAt INTEGER NOT NULL
                    )
                    """.trimIndent()
                )
            }
        }

        val MIGRATION_5_6 = object : Migration(5, 6) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS playlists (
                        id TEXT NOT NULL PRIMARY KEY,
                        name TEXT NOT NULL,
                        description TEXT NOT NULL,
                        artworkUrl TEXT,
                        source TEXT NOT NULL,
                        sourceUrl TEXT,
                        createdAt INTEGER NOT NULL,
                        updatedAt INTEGER NOT NULL
                    )
                    """.trimIndent()
                )
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS playlist_tracks (
                        playlistId TEXT NOT NULL,
                        canonicalId TEXT NOT NULL,
                        title TEXT NOT NULL,
                        artist TEXT NOT NULL,
                        album TEXT NOT NULL,
                        artworkUrl TEXT,
                        durationMs INTEGER NOT NULL,
                        position INTEGER NOT NULL,
                        addedAt INTEGER NOT NULL,
                        PRIMARY KEY(playlistId, canonicalId)
                    )
                    """.trimIndent()
                )
            }
        }

        val MIGRATION_6_7 = object : Migration(6, 7) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS track_source_overrides (
                        canonicalId TEXT NOT NULL PRIMARY KEY,
                        overrideVideoId TEXT,
                        sourceType TEXT NOT NULL,
                        streamUrl TEXT,
                        title TEXT NOT NULL,
                        channel TEXT NOT NULL,
                        updatedAt INTEGER NOT NULL
                    )
                    """.trimIndent()
                )
            }
        }

        val MIGRATION_7_8 = object : Migration(7, 8) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS followed_artists (
                        artistId TEXT NOT NULL PRIMARY KEY,
                        name TEXT NOT NULL,
                        artworkUrl TEXT,
                        followedAt INTEGER NOT NULL,
                        latestReleaseId TEXT
                    )
                    """.trimIndent()
                )
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS artist_new_releases (
                        releaseId TEXT NOT NULL PRIMARY KEY,
                        artistId TEXT NOT NULL,
                        artistName TEXT NOT NULL,
                        title TEXT NOT NULL,
                        artworkUrl TEXT,
                        releaseDate TEXT NOT NULL,
                        releaseType TEXT NOT NULL,
                        collectionId TEXT NOT NULL,
                        discoveredAt INTEGER NOT NULL
                    )
                    """.trimIndent()
                )
            }
        }

        fun getInstance(context: Context): SonoraDatabase {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: Room.databaseBuilder(
                    context.applicationContext,
                    SonoraDatabase::class.java,
                    "sonora_local.db"
                )
                    .addMigrations(
                        MIGRATION_1_2,
                        MIGRATION_2_3,
                        MIGRATION_3_4,
                        MIGRATION_4_5,
                        MIGRATION_5_6,
                        MIGRATION_6_7,
                        MIGRATION_7_8
                    )
                    .setJournalMode(RoomDatabase.JournalMode.WRITE_AHEAD_LOGGING)
                    .build()
                    .also { INSTANCE = it }
            }
        }
    }
}
