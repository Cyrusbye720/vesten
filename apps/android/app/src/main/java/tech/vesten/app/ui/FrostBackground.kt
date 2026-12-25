package tech.vesten.app.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import tech.vesten.app.ui.theme.LocalVestenColors

@Composable
fun FrostAmbientBackground(
    modifier: Modifier = Modifier,
    content: @Composable () -> Unit,
) {
    val colors = LocalVestenColors.current
    val washTop = if (colors.isDark) {
        colors.elevated.copy(alpha = 0.42f)
    } else {
        Color.White.copy(alpha = 0.55f)
    }
    val washBottom = if (colors.isDark) {
        Color.Black.copy(alpha = 0.22f)
    } else {
        colors.elevated.copy(alpha = 0.48f)
    }

    Box(modifier = modifier.fillMaxSize()) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            drawRect(color = colors.bg)
            drawRect(
                brush = Brush.linearGradient(
                    colors = listOf(washTop, Color.Transparent, washBottom),
                    start = Offset.Zero,
                    end = Offset(size.width, size.height),
                ),
            )
        }
        content()
    }
}
