package app.sonora.desktop

import android.content.Context
import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import java.io.File

/**
 * Strict singleton wrapper around Media3 `SimpleCache` (default 2 GB, configurable 500MB–4GB).
 * Guarantees at most one `SimpleCache` instance ever opens `cacheDir/sonora_audio_cache`.
 * Includes codec-scoped cache keys, corrupt-index self-healing (falling back to direct HTTP
 * streaming if cache initialization fails twice), and safe key/track eviction.
 */
@OptIn(UnstableApi::class)
object SonoraMediaCache {
    private const val TAG = "SonoraMediaCache"
    private const val CACHE_DIR_NAME = "sonora_audio_cache"
    private const val LEGACY_CACHE_DIR_NAME = "exo_stream_cache"
    private const val PREFS_NAME = "sonora_audio_prefs"
    private const val KEY_CACHE_CAP_MB = "audio_cache_cap_mb"
    const val DEFAULT_CACHE_CAP_MB = 2048L

    private val ALLOWED_CAPS_MB = setOf(500L, 1024L, 2048L, 4096L)

    @Volatile
    private var cacheInstance: SimpleCache? = null
    private var dbProvider: StandaloneDatabaseProvider? = null

    /**
     * Codec-scoped cache key so OPUS WebM and AAC MP4/M4A streams for the same track
     * never share or corrupt the same `SimpleCache` span.
     */
    fun buildCacheKey(trackId: String, codecTag: String): String =
        "sonora_${trackId}_${codecTag}"

    fun getCacheCapMb(context: Context): Long {
        return try {
            val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val saved = prefs.getLong(KEY_CACHE_CAP_MB, DEFAULT_CACHE_CAP_MB)
            if (saved in ALLOWED_CAPS_MB) saved else DEFAULT_CACHE_CAP_MB
        } catch (_: Throwable) {
            DEFAULT_CACHE_CAP_MB
        }
    }

    fun setCacheCapMb(context: Context, capMb: Long): Long {
        val clean = if (capMb in ALLOWED_CAPS_MB) capMb else DEFAULT_CACHE_CAP_MB
        try {
            val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit().putLong(KEY_CACHE_CAP_MB, clean).apply()
        } catch (_: Throwable) {
        }
        return clean
    }

    private fun deleteStreamCacheDirs(appCtx: Context): Long {
        var bytes = 0L
        for (name in listOf(CACHE_DIR_NAME, LEGACY_CACHE_DIR_NAME)) {
            val dir = File(appCtx.cacheDir, name)
            if (dir.exists()) {
                bytes += runCatching {
                    dir.walkTopDown().filter { it.isFile }.sumOf { it.length() }
                }.getOrDefault(0L)
                runCatching { dir.deleteRecursively() }
            }
        }
        return bytes
    }

    @Synchronized
    fun getCacheOrNull(context: Context): SimpleCache? {
        cacheInstance?.let { return it }
        val appCtx = context.applicationContext
        val maxBytes = getCacheCapMb(appCtx) * 1024L * 1024L

        for (attempt in 0..1) {
            try {
                val cacheDir = File(appCtx.cacheDir, CACHE_DIR_NAME).apply { mkdirs() }
                val evictor = LeastRecentlyUsedCacheEvictor(maxBytes)
                val provider = dbProvider ?: StandaloneDatabaseProvider(appCtx).also { dbProvider = it }
                return SimpleCache(cacheDir, evictor, provider).also {
                    cacheInstance = it
                    Log.i(TAG, "SimpleCache opened at ${cacheDir.absolutePath} (cap=${getCacheCapMb(appCtx)} MB, attempt=$attempt)")
                }
            } catch (err: Throwable) {
                Log.e(TAG, "SimpleCache init failed (attempt=$attempt): ${err.javaClass.simpleName}: ${err.message}", err)
                PlaybackLogBuffer.log(
                    source = "SimpleCache",
                    errorCode = err.javaClass.simpleName,
                    message = "SimpleCache init failed (attempt=$attempt): ${err.message.orEmpty()}"
                )
                runCatching { cacheInstance?.release() }
                cacheInstance = null
                dbProvider = null
                if (attempt == 0) {
                    // Self-heal: wipe ONLY the temporary stream cache dirs (never Room DB or offline downloads)
                    val wiped = deleteStreamCacheDirs(appCtx)
                    Log.w(TAG, "Wiped corrupted stream cache dirs ($wiped bytes) before retry")
                    PlaybackLogBuffer.log(
                        source = "SimpleCache",
                        message = "Wiped corrupted stream cache ($wiped bytes); retrying init"
                    )
                }
            }
        }
        Log.e(TAG, "SimpleCache unavailable after self-heal; falling back to direct HTTP streaming")
        PlaybackLogBuffer.log(
            source = "SimpleCache",
            message = "SimpleCache disabled for session; falling back to direct streaming"
        )
        return null
    }

    @Synchronized
    fun getCache(context: Context): SimpleCache? = getCacheOrNull(context)

    fun buildSafeCacheDataSourceFactory(
        context: Context,
        upstreamHttp: DataSource.Factory
    ): DataSource.Factory {
        val cache = getCacheOrNull(context) ?: return upstreamHttp
        return CacheDataSource.Factory()
            .setCache(cache)
            .setUpstreamDataSourceFactory(upstreamHttp)
            .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)
    }

    fun buildCacheDataSourceFactory(
        context: Context,
        upstreamHttp: DataSource.Factory
    ): DataSource.Factory = buildSafeCacheDataSourceFactory(context, upstreamHttp)

    fun getCacheUsageBytes(context: Context): Long {
        return try {
            cacheInstance?.cacheSpace ?: run {
                val appCtx = context.applicationContext
                listOf(CACHE_DIR_NAME, LEGACY_CACHE_DIR_NAME).sumOf { name ->
                    val dir = File(appCtx.cacheDir, name)
                    if (!dir.exists()) 0L else dir.walkTopDown().filter { it.isFile }.sumOf { it.length() }
                }
            }
        } catch (_: Throwable) {
            0L
        }
    }

    fun isCached(context: Context, cacheKey: String): Boolean {
        if (cacheKey.isBlank()) return false
        return try {
            val cache = getCacheOrNull(context) ?: return false
            cache.getCachedSpans(cacheKey).isNotEmpty()
        } catch (_: Throwable) {
            false
        }
    }

    @Synchronized
    fun evictKey(context: Context, cacheKey: String) {
        if (cacheKey.isBlank()) return
        try {
            val cache = cacheInstance ?: return
            cache.removeResource(cacheKey)
            Log.i(TAG, "Evicted cache key=$cacheKey")
            PlaybackLogBuffer.log(
                source = "SimpleCache",
                message = "Evicted cache key=$cacheKey"
            )
        } catch (err: Throwable) {
            Log.w(TAG, "Failed evicting cache key=$cacheKey: ${err.message}")
            PlaybackLogBuffer.log(
                source = "SimpleCache",
                errorCode = err.javaClass.simpleName,
                message = "Failed evicting key=$cacheKey: ${err.message.orEmpty()}"
            )
        }
    }

    @Synchronized
    fun evictTrack(context: Context, trackId: String) {
        if (trackId.isBlank()) return
        try {
            val cache = cacheInstance ?: return
            val scopedPrefix = "sonora_${trackId}_"
            val legacyPrefix = "sonora:${trackId}:"
            for (key in cache.keys.toList()) {
                if (key.startsWith(scopedPrefix) || key.startsWith(legacyPrefix)) {
                    try {
                        cache.removeResource(key)
                        Log.i(TAG, "Evicted cached stream key=$key")
                        PlaybackLogBuffer.log(
                            source = "SimpleCache",
                            videoId = trackId,
                            message = "Evicted cached stream key=$key"
                        )
                    } catch (err: Throwable) {
                        Log.w(TAG, "Failed evicting cached resource $key: ${err.message}")
                    }
                }
            }
        } catch (err: Throwable) {
            Log.w(TAG, "evictTrack failed for $trackId: ${err.message}")
        }
    }

    @Synchronized
    fun clearAudioCache(context: Context): Long {
        val appCtx = context.applicationContext
        return try {
            val cache = cacheInstance
            var freed = 0L
            if (cache != null) {
                freed = cache.cacheSpace
                for (key in cache.keys.toList()) {
                    try {
                        cache.removeResource(key)
                    } catch (err: Throwable) {
                        Log.w(TAG, "Failed removing cached resource $key: ${err.message}")
                    }
                }
                // Also remove any orphaned legacy exo_stream_cache dir without touching Room/offline downloads
                val legacyDir = File(appCtx.cacheDir, LEGACY_CACHE_DIR_NAME)
                if (legacyDir.exists()) {
                    freed += runCatching {
                        legacyDir.walkTopDown().filter { it.isFile }.sumOf { it.length() }
                    }.getOrDefault(0L)
                    runCatching { legacyDir.deleteRecursively() }
                }
            } else {
                freed = deleteStreamCacheDirs(appCtx)
            }
            PlaybackLogBuffer.log(
                source = "SimpleCache",
                message = "Cleared stream cache ($freed bytes)"
            )
            freed
        } catch (err: Throwable) {
            Log.e(TAG, "clearAudioCache failed", err)
            PlaybackLogBuffer.log(
                source = "SimpleCache",
                errorCode = err.javaClass.simpleName,
                message = "clearAudioCache failed: ${err.message.orEmpty()}"
            )
            0L
        }
    }
}
