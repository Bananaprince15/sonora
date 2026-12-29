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

    @Query("SELECT EXISTS(SELECT 1 FROM liked_songs WHERE canonicalId = :canonicalId)")
    suspend fun isLiked(canonicalId: String): Boolean

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entity: LikedSongEntity)

    @Query("DELETE FROM liked_songs WHERE canonicalId = :canonicalId")
    suspend fun deleteById(canonicalId: String)

    @Query("SELECT COUNT(*) FROM liked_songs")
    suspend fun countAll(): Int
}

@Database(
    entities = [
        CachedLyricsEntity::class,
        ListeningEventEntity::class,
        OfflineDownloadEntity::class,
        LikedSongEntity::class
    ],
    version = 2,
    exportSchema = false
)
abstract class SonoraDatabase : RoomDatabase() {
    abstract fun lyricsDao(): LyricsDao
    abstract fun listeningStatsDao(): ListeningStatsDao
    abstract fun offlineDownloadDao(): OfflineDownloadDao
    abstract fun likedSongDao(): LikedSongDao

    companion object {
        @Volatile
        private var INSTANCE: SonoraDatabase? = null

        private val MIGRATION_1_2 = object : Migration(1, 2) {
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

        fun getInstance(context: Context): SonoraDatabase {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: Room.databaseBuilder(
                    context.applicationContext,
                    SonoraDatabase::class.java,
                    "sonora_local.db"
                )
                    .addMigrations(MIGRATION_1_2)
                    .fallbackToDestructiveMigration(true)
                    .build()
                    .also { INSTANCE = it }
            }
        }
    }
}
