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
 * Strict singleton wrapper around Media3 `SimpleCache` (default 1 GB, configurable 500MB–4GB).
 * Guarantees at most one `SimpleCache` instance ever opens `cacheDir/sonora_audio_cache`.
 */
@OptIn(UnstableApi::class)
object SonoraMediaCache {
    private const val TAG = "SonoraMediaCache"
    private const val CACHE_DIR_NAME = "sonora_audio_cache"
    private const val PREFS_NAME = "sonora_audio_prefs"
    private const val KEY_CACHE_CAP_MB = "audio_cache_cap_mb"
    const val DEFAULT_CACHE_CAP_MB = 1024L

    private val ALLOWED_CAPS_MB = setOf(500L, 1024L, 2048L, 4096L)

    @Volatile
    private var cacheInstance: SimpleCache? = null
    private var dbProvider: StandaloneDatabaseProvider? = null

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

    @Synchronized
    fun getCache(context: Context): SimpleCache {
        cacheInstance?.let { return it }
        val appCtx = context.applicationContext
        val cacheDir = File(appCtx.cacheDir, CACHE_DIR_NAME).apply { mkdirs() }
        val maxBytes = getCacheCapMb(appCtx) * 1024L * 1024L
        val evictor = LeastRecentlyUsedCacheEvictor(maxBytes)
        val provider = dbProvider ?: StandaloneDatabaseProvider(appCtx).also { dbProvider = it }
        return SimpleCache(cacheDir, evictor, provider).also {
            cacheInstance = it
            Log.i(TAG, "SimpleCache opened at ${cacheDir.absolutePath} (cap=${getCacheCapMb(appCtx)} MB)")
        }
    }

    fun buildCacheDataSourceFactory(
        context: Context,
        upstreamHttp: DataSource.Factory
    ): CacheDataSource.Factory {
        val cache = getCache(context)
        return CacheDataSource.Factory()
            .setCache(cache)
            .setUpstreamDataSourceFactory(upstreamHttp)
            .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)
    }

    fun getCacheUsageBytes(context: Context): Long {
        return try {
            cacheInstance?.cacheSpace ?: run {
                val dir = File(context.applicationContext.cacheDir, CACHE_DIR_NAME)
                if (!dir.exists()) 0L else dir.walkTopDown().filter { it.isFile }.sumOf { it.length() }
            }
        } catch (_: Throwable) {
            0L
        }
    }

    fun isCached(context: Context, cacheKey: String): Boolean {
        if (cacheKey.isBlank()) return false
        return try {
            val cache = getCache(context)
            cache.getCachedSpans(cacheKey).isNotEmpty()
        } catch (_: Throwable) {
            false
        }
    }

    @Synchronized
    fun evictTrack(context: Context, trackId: String) {
        if (trackId.isBlank()) return
        try {
            val cache = cacheInstance ?: return
            val prefix = "sonora:$trackId:"
            for (key in cache.keys.toList()) {
                if (key.startsWith(prefix)) {
                    try {
                        cache.removeResource(key)
                        Log.i(TAG, "Evicted cached stream key=$key")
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
        return try {
            val cache = cacheInstance
            if (cache != null) {
                val before = cache.cacheSpace
                for (key in cache.keys.toList()) {
                    try {
                        cache.removeResource(key)
                    } catch (err: Throwable) {
                        Log.w(TAG, "Failed removing cached resource $key: ${err.message}")
                    }
                }
                before
            } else {
                val dir = File(context.applicationContext.cacheDir, CACHE_DIR_NAME)
                val before = if (dir.exists()) dir.walkTopDown().filter { it.isFile }.sumOf { it.length() } else 0L
                if (dir.exists()) {
                    dir.deleteRecursively()
                }
                before
            }
        } catch (err: Throwable) {
            Log.e(TAG, "clearAudioCache failed", err)
            0L
        }
    }
}
