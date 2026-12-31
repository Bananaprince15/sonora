package app.sonora.desktop.data

import android.content.Context
import coil.Coil
import coil.ImageLoader
import coil.disk.DiskCache
import coil.memory.MemoryCache
import app.sonora.desktop.SonoraHttpClient
import java.io.File

/**
 * Configures a single app-wide Coil ImageLoader sharing Sonora's OkHttpClient
 * connection pool with 25% memory cache and 150 MB disk cache.
 */
object SonoraCoilSetup {
    @Volatile
    private var initialized = false

    fun init(context: Context) {
        if (initialized) return
        synchronized(this) {
            if (initialized) return
            val appCtx = context.applicationContext
            val imageLoader = ImageLoader.Builder(appCtx)
                .okHttpClient { SonoraHttpClient.shared }
                .memoryCache {
                    MemoryCache.Builder(appCtx)
                        .maxSizePercent(0.25)
                        .build()
                }
                .diskCache {
                    DiskCache.Builder()
                        .directory(File(appCtx.cacheDir, "coil_art_cache"))
                        .maxSizeBytes(150L * 1024L * 1024L)
                        .build()
                }
                .crossfade(180)
                .allowHardware(true)
                .respectCacheHeaders(false)
                .build()
            Coil.setImageLoader(imageLoader)
            initialized = true
        }
    }
}
