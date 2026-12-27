package tech.vesten.app.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import android.provider.OpenableColumns
import android.util.LruCache
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.util.Arrays

object VestenImageCache {
    private val maxCacheKb = (Runtime.getRuntime().maxMemory() / 1024L / 8L)
        .toInt()
        .coerceIn(4 * 1024, 24 * 1024)

    private val cache = object : LruCache<String, ImageBitmap>(maxCacheKb) {
        override fun sizeOf(key: String, value: ImageBitmap): Int {
            return ((value.width.toLong() * value.height.toLong() * 4L) / 1024L)
                .toInt()
                .coerceAtLeast(1)
        }
    }

    fun keyFor(bytes: ByteArray, maxDim: Int): String {
        val len = bytes.size
        val head = if (len >= 16) Arrays.hashCode(bytes.copyOfRange(0, 16)) else Arrays.hashCode(bytes)
        val tail = if (len >= 32) Arrays.hashCode(bytes.copyOfRange(len - 16, len)) else 0
        return "${len}_${maxDim}_${head}_${tail}"
    }

    fun get(key: String): ImageBitmap? = synchronized(cache) { cache.get(key) }

    fun put(key: String, bitmap: ImageBitmap) {
        synchronized(cache) { cache.put(key, bitmap) }
    }

    fun clear() {
        synchronized(cache) { cache.evictAll() }
    }
}

private fun calculateSampleSize(width: Int, height: Int, maxDim: Int): Int {
    var sample = 1
    var longest = maxOf(width, height)
    while (longest / sample > maxDim) {
        sample *= 2
    }
    return sample.coerceAtLeast(1)
}

fun decodeSampledImageBitmap(bytes: ByteArray, maxDim: Int): ImageBitmap? {
    if (bytes.isEmpty()) return null
    val key = VestenImageCache.keyFor(bytes, maxDim)
    VestenImageCache.get(key)?.let { return it }
    return try {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        val srcW = bounds.outWidth
        val srcH = bounds.outHeight
        if (srcW <= 0 || srcH <= 0) return null
        val sample = calculateSampleSize(srcW, srcH, maxDim)
        val decoded = try {
            BitmapFactory.decodeByteArray(
                bytes,
                0,
                bytes.size,
                BitmapFactory.Options().apply {
                    inSampleSize = sample
                    inPreferredConfig = Bitmap.Config.ARGB_8888
                },
            )
        } catch (_: OutOfMemoryError) {
            VestenImageCache.clear()
            BitmapFactory.decodeByteArray(
                bytes,
                0,
                bytes.size,
                BitmapFactory.Options().apply {
                    inSampleSize = (sample * 2).coerceAtLeast(2)
                    inPreferredConfig = Bitmap.Config.RGB_565
                },
            )
        } ?: return null
        val longest = maxOf(decoded.width, decoded.height)
        val finalBmp = if (longest > maxDim && longest > 0) {
            val ratio = maxDim.toFloat() / longest.toFloat()
            val scaled = Bitmap.createScaledBitmap(
                decoded,
                (decoded.width * ratio).toInt().coerceAtLeast(1),
                (decoded.height * ratio).toInt().coerceAtLeast(1),
                true,
            )
            if (scaled !== decoded) decoded.recycle()
            scaled
        } else {
            decoded
        }
        val imageBmp = finalBmp.asImageBitmap()
        VestenImageCache.put(key, imageBmp)
        imageBmp
    } catch (_: Throwable) {
        null
    }
}

@Composable
fun rememberDecodedImage(bytes: ByteArray?, maxDim: Int): ImageBitmap? {
    val key = remember(bytes, maxDim) {
        bytes?.takeIf { it.isNotEmpty() }?.let { VestenImageCache.keyFor(it, maxDim) }
    }
    var bitmap by remember(key) {
        mutableStateOf(key?.let { VestenImageCache.get(it) })
    }
    LaunchedEffect(key, bytes) {
        if (bytes == null || bytes.isEmpty() || key == null) {
            bitmap = null
            return@LaunchedEffect
        }
        VestenImageCache.get(key)?.let {
            bitmap = it
            return@LaunchedEffect
        }
        val decoded = withContext(Dispatchers.Default) {
            decodeSampledImageBitmap(bytes, maxDim)
        }
        bitmap = decoded
    }
    return bitmap
}

fun compressImageBytes(
    bytes: ByteArray,
    mime: String,
    maxDim: Int = 1440,
    quality: Int = 82,
    skipUnderBytes: Int = 240 * 1024,
): Pair<ByteArray, String> {
    if (mime.equals("image/gif", ignoreCase = true) || bytes.isEmpty()) {
        return bytes to mime
    }
    return try {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        val srcW = bounds.outWidth
        val srcH = bounds.outHeight
        if (srcW <= 0 || srcH <= 0) return bytes to mime
        if (bytes.size <= skipUnderBytes && maxOf(srcW, srcH) <= maxDim) {
            return bytes to mime
        }
        val sample = calculateSampleSize(srcW, srcH, maxDim)
        val decoded = try {
            BitmapFactory.decodeByteArray(
                bytes,
                0,
                bytes.size,
                BitmapFactory.Options().apply { inSampleSize = sample },
            )
        } catch (_: OutOfMemoryError) {
            VestenImageCache.clear()
            BitmapFactory.decodeByteArray(
                bytes,
                0,
                bytes.size,
                BitmapFactory.Options().apply {
                    inSampleSize = (sample * 2).coerceAtLeast(2)
                    inPreferredConfig = Bitmap.Config.RGB_565
                },
            )
        } ?: return bytes to mime
        val angle = runCatching {
            when (
                ExifInterface(ByteArrayInputStream(bytes)).getAttributeInt(
                    ExifInterface.TAG_ORIENTATION,
                    ExifInterface.ORIENTATION_NORMAL,
                )
            ) {
                ExifInterface.ORIENTATION_ROTATE_90 -> 90f
                ExifInterface.ORIENTATION_ROTATE_180 -> 180f
                ExifInterface.ORIENTATION_ROTATE_270 -> 270f
                else -> 0f
            }
        }.getOrDefault(0f)
        val longest = maxOf(decoded.width, decoded.height)
        val scale = if (longest > maxDim && longest > 0) maxDim.toFloat() / longest.toFloat() else 1f
        val transformed = if (angle != 0f || scale < 1f) {
            val matrix = Matrix().apply {
                if (scale < 1f) postScale(scale, scale)
                if (angle != 0f) postRotate(angle)
            }
            val result = Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, matrix, true)
            if (result !== decoded) decoded.recycle()
            result
        } else {
            decoded
        }
        val out = ByteArrayOutputStream()
        transformed.compress(Bitmap.CompressFormat.JPEG, quality.coerceIn(55, 92), out)
        transformed.recycle()
        val compressed = out.toByteArray()
        if (compressed.isNotEmpty() && compressed.size < bytes.size) {
            compressed to "image/jpeg"
        } else {
            bytes to mime
        }
    } catch (_: Throwable) {
        bytes to mime
    }
}

sealed class UriReadResult {
    data class Ok(val bytes: ByteArray) : UriReadResult()
    data class TooLarge(val limitMb: Int) : UriReadResult()
    data class Failed(val message: String) : UriReadResult()
}

fun readUriBytesLimited(
    context: Context,
    uri: Uri,
    maxBytes: Long = 24L * 1024L * 1024L,
): UriReadResult {
    val limitMb = (maxBytes / (1024L * 1024L)).toInt().coerceAtLeast(1)
    return try {
        val reportedSize = runCatching {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)?.use { cur ->
                if (cur.moveToFirst() && !cur.isNull(0)) cur.getLong(0) else -1L
            } ?: -1L
        }.getOrDefault(-1L)
        if (reportedSize > maxBytes) {
            return UriReadResult.TooLarge(limitMb)
        }
        val input = context.contentResolver.openInputStream(uri)
            ?: return UriReadResult.Failed("Could not open the selected file.")
        input.use { stream ->
            val out = ByteArrayOutputStream()
            val buf = ByteArray(16 * 1024)
            var total = 0L
            while (true) {
                val read = stream.read(buf)
                if (read <= 0) break
                total += read
                if (total > maxBytes) {
                    return UriReadResult.TooLarge(limitMb)
                }
                out.write(buf, 0, read)
            }
            val result = out.toByteArray()
            if (result.isEmpty()) {
                UriReadResult.Failed("Selected file is empty.")
            } else {
                UriReadResult.Ok(result)
            }
        }
    } catch (_: OutOfMemoryError) {
        VestenImageCache.clear()
        UriReadResult.Failed("Not enough memory to read that file.")
    } catch (_: SecurityException) {
        UriReadResult.Failed("Permission to read that file was denied.")
    } catch (_: Throwable) {
        UriReadResult.Failed("Could not read the selected file.")
    }
}
