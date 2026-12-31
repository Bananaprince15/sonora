package app.sonora.desktop.data

import android.content.Context
import android.content.Intent
import androidx.core.content.FileProvider
import app.sonora.desktop.BuildConfig
import app.sonora.desktop.SonoraHttpClient
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Request
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

data class UpdateCheckResult(
    val ok: Boolean,
    val updateAvailable: Boolean = false,
    val latestVersion: String = BuildConfig.VERSION_NAME,
    val currentVersion: String = BuildConfig.VERSION_NAME,
    val notes: String = "",
    val apkDownloadUrl: String? = null,
    val error: String? = null
)

/**
 * In-app updater checking GitHub Releases, downloading the latest release APK
 * into cacheDir/updates/, and launching Android's package installer via FileProvider.
 */
object SonoraUpdater {
    private const val RELEASES_LATEST_URL =
        "https://api.github.com/repos/Bananaprince15/sonora/releases/latest"

    suspend fun checkForUpdates(): UpdateCheckResult = withContext(Dispatchers.IO) {
        try {
            val req = Request.Builder()
                .url(RELEASES_LATEST_URL)
                .header("Accept", "application/vnd.github+json")
                .header("User-Agent", "SONORA/${BuildConfig.VERSION_NAME} (Android)")
                .build()
            SonoraHttpClient.withTimeouts(connectSec = 10, readSec = 12, writeSec = 10)
                .newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) {
                        return@withContext UpdateCheckResult(
                            ok = false,
                            error = if (resp.code == 404) "No published GitHub Releases yet." else "GitHub returned HTTP ${resp.code}."
                        )
                    }
                    val obj = JSONObject(resp.body?.string().orEmpty())
                    val tag = obj.optString("tag_name", "").removePrefix("v").trim()
                    val notes = obj.optString("body", "").take(600)
                    val assets = obj.optJSONArray("assets")
                    var apkUrl: String? = null
                    if (assets != null) {
                        for (i in 0 until assets.length()) {
                            val a = assets.optJSONObject(i) ?: continue
                            val name = a.optString("name", "").lowercase()
                            if (name.endsWith(".apk") && (name.contains("release") || apkUrl == null)) {
                                apkUrl = a.optString("browser_download_url", "").takeIf { it.isNotBlank() }
                            }
                        }
                    }
                    val newer = isNewerVersion(tag, BuildConfig.VERSION_NAME)
                    UpdateCheckResult(
                        ok = true,
                        updateAvailable = newer && apkUrl != null,
                        latestVersion = tag.ifBlank { BuildConfig.VERSION_NAME },
                        currentVersion = BuildConfig.VERSION_NAME,
                        notes = notes,
                        apkDownloadUrl = apkUrl
                    )
                }
        } catch (err: Throwable) {
            UpdateCheckResult(ok = false, error = err.localizedMessage ?: "Unable to check for updates.")
        }
    }

    suspend fun downloadAndInstall(
        context: Context,
        downloadUrl: String,
        onProgress: (Float) -> Unit
    ): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            val appCtx = context.applicationContext
            val updatesDir = File(appCtx.cacheDir, "updates").apply { mkdirs() }
            val apkFile = File(updatesDir, "sonora-update.apk")

            val req = Request.Builder()
                .url(downloadUrl)
                .header("User-Agent", "SONORA/${BuildConfig.VERSION_NAME} (Android)")
                .build()

            SonoraHttpClient.withTimeouts(connectSec = 15, readSec = 60, writeSec = 30)
                .newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) {
                        return@withContext Result.failure(IllegalStateException("Download failed: HTTP ${resp.code}"))
                    }
                    val body = resp.body ?: return@withContext Result.failure(IllegalStateException("Empty APK body"))
                    val total = body.contentLength().coerceAtLeast(1L)
                    body.byteStream().use { input ->
                        FileOutputStream(apkFile).use { output ->
                            val buf = ByteArray(16 * 1024)
                            var written = 0L
                            while (true) {
                                val read = input.read(buf)
                                if (read <= 0) break
                                output.write(buf, 0, read)
                                written += read
                                onProgress((written.toFloat() / total.toFloat()).coerceIn(0f, 1f))
                            }
                            output.flush()
                        }
                    }
                }

            val uri = FileProvider.getUriForFile(
                appCtx,
                "${appCtx.packageName}.fileprovider",
                apkFile
            )
            val installIntent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            appCtx.startActivity(installIntent)
            Result.success(Unit)
        } catch (err: Throwable) {
            Result.failure(err)
        }
    }

    internal fun isNewerVersion(remote: String, current: String): Boolean {
        val rParts = remote.split(".").map { it.filter(Char::isDigit).toIntOrNull() ?: 0 }
        val cParts = current.split(".").map { it.filter(Char::isDigit).toIntOrNull() ?: 0 }
        val maxLen = maxOf(rParts.size, cParts.size)
        for (i in 0 until maxLen) {
            val r = rParts.getOrElse(i) { 0 }
            val c = cParts.getOrElse(i) { 0 }
            if (r > c) return true
            if (r < c) return false
        }
        return false
    }
}
