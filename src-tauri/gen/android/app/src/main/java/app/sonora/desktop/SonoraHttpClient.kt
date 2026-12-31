package app.sonora.desktop

import okhttp3.OkHttpClient
import java.util.concurrent.TimeUnit

/**
 * Single process-wide OkHttpClient sharing one ConnectionPool and Dispatcher
 * across YouTube extraction, remote API fallback, LRCLIB lyrics, translation,
 * OpenSubsonic, offline downloads, artwork resolution, and palette/widget loading.
 */
object SonoraHttpClient {
    val shared: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(25, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            .followRedirects(true)
            .followSslRedirects(true)
            .retryOnConnectionFailure(true)
            .build()
    }

    /**
     * Returns a lightweight derived client sharing the exact same ConnectionPool
     * and Dispatcher as [shared] with per-caller timeout bounds.
     */
    fun withTimeouts(
        connectSec: Long = 15,
        readSec: Long = 25,
        writeSec: Long = 15,
        callSec: Long? = null
    ): OkHttpClient {
        val builder = shared.newBuilder()
            .connectTimeout(connectSec, TimeUnit.SECONDS)
            .readTimeout(readSec, TimeUnit.SECONDS)
            .writeTimeout(writeSec, TimeUnit.SECONDS)
        if (callSec != null && callSec > 0L) {
            builder.callTimeout(callSec, TimeUnit.SECONDS)
        }
        return builder.build()
    }
}
