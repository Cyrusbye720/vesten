package tech.vesten.app.ui

import android.media.MediaPlayer
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import java.io.File
import kotlin.math.abs

@Composable
fun VoiceNoteBubble(
    audioFile: File,
    seed: String,
    durationSec: Int,
    tint: Color = MaterialTheme.colorScheme.primary,
) {
    var playing by remember { mutableStateOf(false) }
    var progress by remember { mutableFloatStateOf(0f) }
    val player = remember(audioFile.absolutePath) { MediaPlayer() }
    val bars = remember(seed) {
        var h = seed.hashCode()
        List(24) {
            h = h * 1664525 + 1013904223
            0.25f + (abs(h % 100) / 100f) * 0.75f
        }
    }

    DisposableEffect(audioFile.absolutePath) {
        runCatching {
            player.setDataSource(audioFile.absolutePath)
            player.prepare()
            player.setOnCompletionListener {
                playing = false
                progress = 0f
            }
        }
        onDispose {
            runCatching { player.release() }
        }
    }

    LaunchedEffect(playing) {
        while (playing) {
            val dur = player.duration.coerceAtLeast(1)
            progress = (player.currentPosition.toFloat() / dur.toFloat()).coerceIn(0f, 1f)
            delay(80)
        }
    }

    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier.width(220.dp).padding(vertical = 4.dp),
    ) {
        IconButton(
            onClick = {
                if (playing) {
                    runCatching { player.pause() }
                    playing = false
                } else {
                    runCatching { player.start() }
                    playing = true
                }
            },
            modifier = Modifier.size(34.dp).clip(CircleShape).background(tint.copy(alpha = 0.2f)),
        ) {
            Icon(
                if (playing) Icons.Default.Pause else Icons.Default.PlayArrow,
                contentDescription = if (playing) "Pause" else "Play",
                tint = tint,
                modifier = Modifier.size(18.dp),
            )
        }
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth().height(24.dp),
                horizontalArrangement = Arrangement.spacedBy(2.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                bars.forEachIndexed { idx, frac ->
                    val filled = (idx + 1).toFloat() / bars.size <= progress
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .height((22f * frac).dp)
                            .clip(RoundedCornerShape(4.dp))
                            .background(if (filled) tint else tint.copy(alpha = 0.35f))
                            .clickable {
                                val targetRatio = (idx + 1).toFloat() / bars.size
                                val dur = player.duration.coerceAtLeast(1)
                                runCatching { player.seekTo((dur * targetRatio).toInt()) }
                                progress = targetRatio
                            },
                    )
                }
            }
            Text(
                if (durationSec > 0) "${durationSec}s" else "Voice note",
                fontSize = 10.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}
