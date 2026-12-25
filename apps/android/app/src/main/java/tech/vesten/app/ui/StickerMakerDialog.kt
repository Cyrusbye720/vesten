package tech.vesten.app.ui

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.RectF
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import java.io.ByteArrayOutputStream
import kotlin.math.hypot

@Composable
fun StickerMakerDialog(
    onDismiss: () -> Unit,
    onCreate: (pngBytes: ByteArray, label: String) -> Unit,
) {
    val context = LocalContext.current
    var rawBitmap by remember { mutableStateOf<Bitmap?>(null) }
    var shape by remember { mutableStateOf("circle") }
    var border by remember { mutableStateOf(true) }
    var cutout by remember { mutableStateOf(false) }
    var label by remember { mutableStateOf("") }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri: Uri? ->
        if (uri != null) {
            runCatching {
                context.contentResolver.openInputStream(uri)?.use { stream ->
                    BitmapFactory.decodeStream(stream)
                }
            }.getOrNull()?.let { rawBitmap = it }
        }
    }

    val preview = remember(rawBitmap, shape, border, cutout) {
        rawBitmap?.let { renderStickerBitmap(it, shape, border, cutout) }
    }

    Dialog(onDismissRequest = onDismiss) {
        Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface) {
            Column(
                modifier = Modifier.fillMaxWidth().padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text("Sticker Studio", style = MaterialTheme.typography.titleMedium)
                Box(
                    modifier = Modifier
                        .size(200.dp)
                        .background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(14.dp)),
                    contentAlignment = Alignment.Center,
                ) {
                    if (preview != null) {
                        Image(bitmap = preview.asImageBitmap(), contentDescription = "Sticker preview", modifier = Modifier.size(180.dp))
                    } else {
                        OutlinedButton(onClick = {
                            picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                        }) {
                            Text("Pick photo")
                        }
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("circle", "rounded", "square").forEach { item ->
                        FilterChip(
                            selected = shape == item,
                            onClick = { shape = item },
                            label = { Text(item.replaceFirstChar { it.uppercase() }) },
                        )
                    }
                }
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked = cutout, onCheckedChange = { cutout = it })
                        Text("Cutout")
                    }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked = border, onCheckedChange = { border = it })
                        Text("Border")
                    }
                }
                OutlinedTextField(
                    value = label,
                    onValueChange = { label = it.take(40) },
                    label = { Text("Sticker label") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = onDismiss, modifier = Modifier.weight(1f)) { Text("Cancel") }
                    Button(
                        onClick = {
                            val bmp = preview ?: return@Button
                            val out = ByteArrayOutputStream()
                            bmp.compress(Bitmap.CompressFormat.PNG, 100, out)
                            onCreate(out.toByteArray(), label.trim().ifBlank { "Sticker" })
                        },
                        enabled = preview != null,
                        modifier = Modifier.weight(1f),
                    ) { Text("Send") }
                }
            }
        }
    }
}

private fun renderStickerBitmap(src: Bitmap, shape: String, border: Boolean, cutout: Boolean): Bitmap {
    val size = 512
    val pad = if (border) 24f else 8f
    val inner = (size - pad * 2f).toInt()
    val scaled = Bitmap.createScaledBitmap(src, inner, inner, true).copy(Bitmap.Config.ARGB_8888, true)
    if (cutout) {
        val c0 = scaled.getPixel(0, 0)
        val c1 = scaled.getPixel(inner - 1, 0)
        val c2 = scaled.getPixel(0, inner - 1)
        val c3 = scaled.getPixel(inner - 1, inner - 1)
        val br = (Color.red(c0) + Color.red(c1) + Color.red(c2) + Color.red(c3)) / 4.0
        val bg = (Color.green(c0) + Color.green(c1) + Color.green(c2) + Color.green(c3)) / 4.0
        val bb = (Color.blue(c0) + Color.blue(c1) + Color.blue(c2) + Color.blue(c3)) / 4.0
        val pixels = IntArray(inner * inner)
        scaled.getPixels(pixels, 0, inner, 0, 0, inner, inner)
        for (i in pixels.indices) {
            val p = pixels[i]
            val dist = hypot(Color.red(p) - br, hypot(Color.green(p) - bg, Color.blue(p) - bb))
            if (dist < 46.0) pixels[i] = Color.TRANSPARENT
        }
        scaled.setPixels(pixels, 0, inner, 0, 0, inner, inner)
    }

    val out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(out)
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    val outerRect = RectF(6f, 6f, size - 6f, size - 6f)
    val innerRect = RectF(pad, pad, size - pad, size - pad)

    if (border) {
        paint.color = Color.parseColor("#F6ECE9")
        when (shape) {
            "circle" -> canvas.drawOval(outerRect, paint)
            "rounded" -> canvas.drawRoundRect(outerRect, 80f, 80f, paint)
            else -> canvas.drawRect(outerRect, paint)
        }
    }

    val maskLayer = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    val maskCanvas = Canvas(maskLayer)
    val maskPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE }
    when (shape) {
        "circle" -> maskCanvas.drawOval(innerRect, maskPaint)
        "rounded" -> maskCanvas.drawRoundRect(innerRect, 66f, 66f, maskPaint)
        else -> maskCanvas.drawRect(innerRect, maskPaint)
    }
    maskPaint.xfermode = PorterDuffXfermode(PorterDuff.Mode.SRC_IN)
    maskCanvas.drawBitmap(scaled, pad, pad, maskPaint)
    canvas.drawBitmap(maskLayer, 0f, 0f, null)
    return out
}
