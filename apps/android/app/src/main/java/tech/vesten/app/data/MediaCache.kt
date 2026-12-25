package tech.vesten.app.data

import android.content.Context
import java.io.File

class MediaCache(context: Context) {
    private val dir = File(context.cacheDir, "media_tmp").apply { mkdirs() }
    private val ttlMs = 24L * 60L * 60L * 1000L
    private val maxBytes = 64L * 1024L * 1024L
    private val maxItemBytes = 12 * 1024 * 1024

    private fun safeFile(mediaId: String): File? {
        if (mediaId.isBlank() || mediaId.contains('/') || mediaId.contains('\\') || mediaId.contains("..")) return null
        return File(dir, mediaId)
    }

    fun get(mediaId: String): ByteArray? {
        val file = safeFile(mediaId) ?: return null
        if (!file.exists()) return null
        if (System.currentTimeMillis() - file.lastModified() > ttlMs) {
            file.delete()
            return null
        }
        return runCatching { file.readBytes() }.getOrNull()
    }

    fun put(mediaId: String, bytes: ByteArray) {
        if (bytes.isEmpty() || bytes.size > maxItemBytes) return
        val file = safeFile(mediaId) ?: return
        runCatching {
            if (!dir.exists()) dir.mkdirs()
            file.writeBytes(bytes)
            prune()
        }
    }

    fun clear() {
        runCatching { dir.listFiles()?.forEach { it.delete() } }
    }

    private fun prune() {
        val now = System.currentTimeMillis()
        val files = dir.listFiles()?.filter { it.isFile } ?: return
        val live = mutableListOf<File>()
        var total = 0L
        for (f in files) {
            if (now - f.lastModified() > ttlMs) {
                f.delete()
            } else {
                live.add(f)
                total += f.length()
            }
        }
        if (total <= maxBytes) return
        for (f in live.sortedBy { it.lastModified() }) {
            if (total <= maxBytes) break
            val len = f.length()
            if (f.delete()) total -= len
        }
    }
}
