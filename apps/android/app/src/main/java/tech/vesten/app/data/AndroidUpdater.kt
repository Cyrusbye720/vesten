package tech.vesten.app.data

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import tech.vesten.app.BuildConfig
import java.io.File
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

sealed class UpdateOutcome {
    data object OpenedInstaller : UpdateOutcome()
    data object NeedsPermission : UpdateOutcome()
    data class Failed(val message: String) : UpdateOutcome()
}

data class UpdateProgress(
    val downloadedBytes: Long,
    val totalBytes: Long,
) {
    val fraction: Float?
        get() = if (totalBytes > 0L) (downloadedBytes.toFloat() / totalBytes.toFloat()).coerceIn(0f, 1f) else null

    val label: String
        get() {
            val dlMb = downloadedBytes / (1024f * 1024f)
            return if (totalBytes > 0L) {
                val totMb = totalBytes / (1024f * 1024f)
                val pct = ((downloadedBytes * 100L) / totalBytes).coerceIn(0L, 100L)
                "Downloading $pct% (${"%.1f".format(dlMb)} / ${"%.1f".format(totMb)} MB)"
            } else {
                "Downloading ${"%.1f".format(dlMb)} MB..."
            }
        }
}

object AndroidUpdater {
    private val inFlight = AtomicBoolean(false)
    private val http = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(90, TimeUnit.SECONDS)
        .followRedirects(true)
        .build()

    fun canInstall(context: Context): Boolean {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.O || context.packageManager.canRequestPackageInstalls()
    }

    suspend fun downloadAndInstallApk(
        context: Context,
        url: String,
        expectedSize: Long = 0L,
        assetName: String = "",
        sumsUrl: String? = null,
        onProgress: (UpdateProgress) -> Unit,
    ): UpdateOutcome = withContext(Dispatchers.IO) {
        if (!canInstall(context)) {
            val permIntent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${context.packageName}"),
            ).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(permIntent)
            return@withContext UpdateOutcome.NeedsPermission
        }
        if (!inFlight.compareAndSet(false, true)) {
            return@withContext UpdateOutcome.Failed("Update download is already in progress.")
        }
        val dir = File(context.cacheDir, "updates").apply { mkdirs() }
        val partFile = File(dir, "vesten-update.apk.part")
        val apkFile = File(dir, "vesten-update.apk")
        try {
            if (partFile.exists()) partFile.delete()
            val req = Request.Builder()
                .url(url)
                .header("User-Agent", "Vesten-Android/${BuildConfig.VERSION_NAME}")
                .build()
            var totalBytes = expectedSize
            http.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    return@withContext UpdateOutcome.Failed("Could not download update right now. Please try again.")
                }
                val body = resp.body ?: return@withContext UpdateOutcome.Failed("Update package was empty.")
                val headerLen = body.contentLength()
                if (headerLen > 0L) totalBytes = headerLen
                var readTotal = 0L
                var lastEmit = 0L
                onProgress(UpdateProgress(0L, totalBytes))
                body.byteStream().use { input ->
                    partFile.outputStream().use { out ->
                        val buffer = ByteArray(16384)
                        while (true) {
                            val n = input.read(buffer)
                            if (n < 0) break
                            out.write(buffer, 0, n)
                            readTotal += n
                            val now = System.currentTimeMillis()
                            if (now - lastEmit >= 120L || (totalBytes > 0L && readTotal >= totalBytes)) {
                                lastEmit = now
                                onProgress(UpdateProgress(readTotal, totalBytes))
                            }
                        }
                    }
                }
            }
            if (partFile.length() < 100_000L || (expectedSize > 0L && partFile.length() != expectedSize)) {
                partFile.delete()
                return@withContext UpdateOutcome.Failed("Downloaded update was incomplete. Please try again.")
            }
            val header = ByteArray(4)
            val readHeader = partFile.inputStream().use { it.read(header) }
            val validZip = readHeader == 4 &&
                header[0] == 0x50.toByte() &&
                header[1] == 0x4B.toByte() &&
                header[2] == 0x03.toByte() &&
                header[3] == 0x04.toByte()
            if (!validZip) {
                partFile.delete()
                return@withContext UpdateOutcome.Failed("Downloaded update file was invalid. Please try again.")
            }
            if (sumsUrl.isNullOrBlank()) {
                partFile.delete()
                return@withContext UpdateOutcome.Failed("Update verification is unavailable for this release. Please try again later.")
            }
            val sumsText = http.newCall(Request.Builder().url(sumsUrl).build()).execute().use { resp ->
                if (!resp.isSuccessful) null else resp.body?.string()
            }
            val expectedHash = sumsText?.lineSequence()?.firstNotNullOfOrNull { line ->
                val parts = line.trim().split(Regex("\\s+"))
                if (parts.size >= 2 && parts[1].trimStart('*') == assetName) parts[0] else null
            }
            if (expectedHash.isNullOrBlank()) {
                partFile.delete()
                return@withContext UpdateOutcome.Failed("Update verification is unavailable for this release. Please try again later.")
            }
            val digest = java.security.MessageDigest.getInstance("SHA-256")
            partFile.inputStream().use { input ->
                val buffer = ByteArray(16384)
                while (true) {
                    val read = input.read(buffer)
                    if (read < 0) break
                    digest.update(buffer, 0, read)
                }
            }
            val actualHash = digest.digest().joinToString("") { "%02x".format(it) }
            if (!actualHash.equals(expectedHash, ignoreCase = true)) {
                partFile.delete()
                return@withContext UpdateOutcome.Failed("Update checksum did not match. The download may be corrupted.")
            }
            if (apkFile.exists()) apkFile.delete()
            if (!partFile.renameTo(apkFile)) {
                partFile.copyTo(apkFile, overwrite = true)
                partFile.delete()
            }
            val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", apkFile)
            val installIntent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(installIntent)
            UpdateOutcome.OpenedInstaller
        } catch (_: Exception) {
            partFile.delete()
            UpdateOutcome.Failed("Could not download update. Check your connection and try again.")
        } finally {
            inFlight.set(false)
        }
    }
}
