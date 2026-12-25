package tech.vesten.app.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import kotlinx.serialization.Serializable

@Serializable
data class VestenThemeSpec(
    val id: String,
    val name: String,
    val isDark: Boolean,
    val bg: String,
    val surface: String,
    val elevated: String,
    val border: String,
    val ink: String,
    val inkMuted: String,
    val accent: String,
)

@Immutable
data class VestenColors(
    val isDark: Boolean,
    val bg: Color,
    val surface: Color,
    val elevated: Color,
    val border: Color,
    val ink: Color,
    val inkMuted: Color,
    val accent: Color,
)

object VestenThemePresets {
    const val SYSTEM_ID = "system"

    val RoseGold = VestenThemeSpec(
        id = "rosegold",
        name = "Rose Gold",
        isDark = true,
        bg = "#120E0F",
        surface = "#1A1416",
        elevated = "#241B1E",
        border = "#36282C",
        ink = "#F4ECEB",
        inkMuted = "#A99699",
        accent = "#D89A8E",
    )

    val BlushChalk = VestenThemeSpec(
        id = "rosegold-light",
        name = "Blush Chalk",
        isDark = false,
        bg = "#FAF5F3",
        surface = "#FFFFFF",
        elevated = "#F2E9E6",
        border = "#E0D1CC",
        ink = "#23191B",
        inkMuted = "#735F62",
        accent = "#B86F66",
    )

    val Graphite = VestenThemeSpec(
        id = "graphite",
        name = "Graphite",
        isDark = true,
        bg = "#0F1115",
        surface = "#161920",
        elevated = "#1E222B",
        border = "#282D38",
        ink = "#EEF0F4",
        inkMuted = "#9199A8",
        accent = "#5C7CFA",
    )

    val Chalk = VestenThemeSpec(
        id = "chalk",
        name = "Chalk",
        isDark = false,
        bg = "#F5F4F0",
        surface = "#FFFFFF",
        elevated = "#ECEAE4",
        border = "#D8D4CA",
        ink = "#17191F",
        inkMuted = "#5C6370",
        accent = "#3B5BDB",
    )

    val Pine = VestenThemeSpec(
        id = "pine",
        name = "Pine",
        isDark = true,
        bg = "#0E1412",
        surface = "#151E1B",
        elevated = "#1D2824",
        border = "#293832",
        ink = "#EDF2F0",
        inkMuted = "#8DA39B",
        accent = "#4FA88B",
    )

    val Dusk = VestenThemeSpec(
        id = "dusk",
        name = "Dusk",
        isDark = true,
        bg = "#141118",
        surface = "#1D1823",
        elevated = "#26202E",
        border = "#342C3F",
        ink = "#F0EDF4",
        inkMuted = "#9D93AA",
        accent = "#C08497",
    )

    val builtIn = listOf(RoseGold, BlushChalk, Graphite, Chalk, Pine, Dusk)

    fun resolve(activeId: String, customThemes: List<VestenThemeSpec>, systemDark: Boolean): VestenThemeSpec {
        if (activeId == SYSTEM_ID) return if (systemDark) RoseGold else BlushChalk
        builtIn.firstOrNull { it.id == activeId }?.let { return it }
        customThemes.firstOrNull { it.id == activeId }?.let { return it }
        return if (systemDark) RoseGold else BlushChalk
    }
}

@Immutable
data class MessageStylePrefs(
    val outgoingHex: String? = null,
    val incomingHex: String? = null,
    val radiusDp: Int = 16,
    val fontSizeSp: Int = 15,
)

@Serializable
data class ChatThemeSpec(
    val outgoingHex: String? = null,
    val incomingHex: String? = null,
    val bgHex: String? = null,
    val radiusDp: Int? = null,
    val fontSizeSp: Int? = null,
)

val FrostVoid = Color(0xFF120E0F)
val FrostSurface = Color(0xFF1A1416)
val FrostSurfaceElevated = Color(0xFF241B1E)
val FrostLineDark = Color(0xFF36282C)
val FrostTextDark = Color(0xFFF4ECEB)
val FrostMutedDark = Color(0xFFA99699)

val FrostLightBg = Color(0xFFFAF5F3)
val FrostLightSurface = Color(0xFFFFFFFF)
val FrostLightElevated = Color(0xFFF2E9E6)
val FrostLineLight = Color(0xFFE0D1CC)
val FrostTextLight = Color(0xFF23191B)
val FrostMutedLight = Color(0xFF735F62)

val Sapphire = Color(0xFFD89A8E)
val SapphireSoft = Color(0xFFE6B8AE)
val Glacier = Color(0xFFB86F66)
val EmeraldLive = Color(0xFF2F9E66)
val RoseDanger = Color(0xFFD94A5A)

val LocalVestenColors = staticCompositionLocalOf {
    VestenThemePresets.RoseGold.toVestenColors()
}

fun parseHexColor(raw: String, fallback: Color): Color {
    val clean = raw.trim().removePrefix("#")
    val expanded = when (clean.length) {
        3 -> clean.map { "$it$it" }.joinToString("")
        6 -> clean
        else -> return fallback
    }
    val rgb = expanded.toLongOrNull(16) ?: return fallback
    return Color((0xFF000000L or rgb).toInt())
}

fun normalizeHexColor(raw: String, fallback: String): String {
    val clean = raw.trim().removePrefix("#").uppercase()
    return when {
        clean.length == 6 && clean.all { it in "0123456789ABCDEF" } -> "#$clean"
        clean.length == 3 && clean.all { it in "0123456789ABCDEF" } -> "#" + clean.map { "$it$it" }.joinToString("")
        else -> fallback
    }
}

fun VestenThemeSpec.toVestenColors(): VestenColors = VestenColors(
    isDark = isDark,
    bg = parseHexColor(bg, if (isDark) FrostVoid else FrostLightBg),
    surface = parseHexColor(surface, if (isDark) FrostSurface else FrostLightSurface),
    elevated = parseHexColor(elevated, if (isDark) FrostSurfaceElevated else FrostLightElevated),
    border = parseHexColor(border, if (isDark) FrostLineDark else FrostLineLight),
    ink = parseHexColor(ink, if (isDark) FrostTextDark else FrostTextLight),
    inkMuted = parseHexColor(inkMuted, if (isDark) FrostMutedDark else FrostMutedLight),
    accent = parseHexColor(accent, if (isDark) Sapphire else Color(0xFF3B5BDB)),
)

private fun relativeLuminance(color: Color): Float =
    0.2126f * color.red + 0.7152f * color.green + 0.0722f * color.blue

@Composable
fun VestenTheme(
    activeThemeId: String = VestenThemePresets.SYSTEM_ID,
    customThemes: List<VestenThemeSpec> = emptyList(),
    content: @Composable () -> Unit,
) {
    val systemDark = isSystemInDarkTheme()
    val spec = VestenThemePresets.resolve(activeThemeId, customThemes, systemDark)
    val vc = spec.toVestenColors()
    val onAccent = if (relativeLuminance(vc.accent) > 0.56f) Color(0xFF111318) else Color.White
    val accentContainer = vc.accent.copy(alpha = if (vc.isDark) 0.22f else 0.14f)
    val onAccentContainer = if (vc.isDark) vc.ink else vc.accent

    val colorScheme = if (vc.isDark) {
        darkColorScheme(
            primary = vc.accent,
            onPrimary = onAccent,
            primaryContainer = accentContainer,
            onPrimaryContainer = onAccentContainer,
            secondary = vc.accent,
            onSecondary = onAccent,
            secondaryContainer = vc.elevated,
            onSecondaryContainer = vc.ink,
            background = vc.bg,
            onBackground = vc.ink,
            surface = vc.surface,
            onSurface = vc.ink,
            surfaceVariant = vc.elevated,
            onSurfaceVariant = vc.inkMuted,
            outline = vc.border,
            outlineVariant = vc.border,
            error = RoseDanger,
            onError = Color.White,
        )
    } else {
        lightColorScheme(
            primary = vc.accent,
            onPrimary = onAccent,
            primaryContainer = accentContainer,
            onPrimaryContainer = onAccentContainer,
            secondary = vc.accent,
            onSecondary = onAccent,
            secondaryContainer = vc.elevated,
            onSecondaryContainer = vc.ink,
            background = vc.bg,
            onBackground = vc.ink,
            surface = vc.surface,
            onSurface = vc.ink,
            surfaceVariant = vc.elevated,
            onSurfaceVariant = vc.inkMuted,
            outline = vc.border,
            outlineVariant = vc.border,
            error = RoseDanger,
            onError = Color.White,
        )
    }

    CompositionLocalProvider(LocalVestenColors provides vc) {
        MaterialTheme(
            colorScheme = colorScheme,
            content = content,
        )
    }
}
