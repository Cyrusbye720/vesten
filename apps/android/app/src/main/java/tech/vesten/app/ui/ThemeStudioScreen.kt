package tech.vesten.app.ui

import android.graphics.Color as AndroidColor
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.PI
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import tech.vesten.app.R
import tech.vesten.app.ui.theme.MessageStylePrefs
import tech.vesten.app.ui.theme.VestenThemePresets
import tech.vesten.app.ui.theme.VestenThemeSpec
import tech.vesten.app.ui.theme.normalizeHexColor
import tech.vesten.app.ui.theme.parseHexColor
import tech.vesten.app.ui.theme.toVestenColors
import java.util.UUID

private val bgSwatchesDark = listOf("#0F1115", "#0E1412", "#141118", "#101318", "#121212")
private val bgSwatchesLight = listOf("#F5F4F0", "#F7F7F5", "#F0F2F5", "#F4EFEA", "#FFFFFF")
private val surfaceSwatchesDark = listOf("#161920", "#151E1B", "#1D1823", "#181C24", "#1A1A1A")
private val surfaceSwatchesLight = listOf("#FFFFFF", "#FCFBF8", "#F7F8FA", "#FAF6F2", "#F1F3F5")
private val elevatedSwatchesDark = listOf("#1E222B", "#1D2824", "#26202E", "#222731", "#242424")
private val elevatedSwatchesLight = listOf("#ECEAE4", "#E9ECEF", "#E6E9EF", "#EDE5DC", "#E8EAED")
private val borderSwatchesDark = listOf("#282D38", "#293832", "#342C3F", "#303642", "#333333")
private val borderSwatchesLight = listOf("#D8D4CA", "#CFD4DC", "#D5D9E0", "#D9CFC3", "#D0D4D9")
private val inkSwatchesDark = listOf("#EEF0F4", "#EDF2F0", "#F0EDF4", "#E6E8EC", "#FFFFFF")
private val inkSwatchesLight = listOf("#17191F", "#1B2220", "#221D27", "#1F2430", "#111111")
private val mutedSwatchesDark = listOf("#9199A8", "#8DA39B", "#9D93AA", "#9AA0A6", "#A3A8B3")
private val mutedSwatchesLight = listOf("#5C6370", "#55635D", "#665E6E", "#636B78", "#5F6368")
private val accentSwatches = listOf("#D89A8E", "#B86F66", "#C08497", "#4FA88B", "#5C7CFA", "#2F9E66", "#868E96")

private val themeJson = Json { ignoreUnknownKeys = true; encodeDefaults = true; prettyPrint = true }

private fun colorToHex(color: Color): String {
    val rgb = color.toArgb() and 0xFFFFFF
    return String.format("#%06X", rgb)
}

@Composable
fun ColorWheelPicker(
    selectedHex: String,
    onColorSelected: (String) -> Unit,
) {
    val initialColor = remember(selectedHex) { parseHexColor(selectedHex, Color(0xFFD89A8E)) }
    val hsv = remember(initialColor) {
        FloatArray(3).also { AndroidColor.colorToHSV(initialColor.toArgb(), it) }
    }
    var hue by remember(selectedHex) { mutableFloatStateOf(hsv[0]) }
    var sat by remember(selectedHex) { mutableFloatStateOf(hsv[1]) }
    var brightness by remember(selectedHex) { mutableFloatStateOf(hsv[2].coerceAtLeast(0.15f)) }

    val picked = Color(AndroidColor.HSVToColor(floatArrayOf(hue, sat, brightness)))

    Column(
        modifier = Modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Box(
            modifier = Modifier
                .size(196.dp)
                .pointerInput(brightness) {
                    detectTapGestures { offset ->
                        val cx = size.width / 2f
                        val cy = size.height / 2f
                        val radius = minOf(cx, cy)
                        val dx = offset.x - cx
                        val dy = offset.y - cy
                        val dist = hypot(dx, dy)
                        if (dist <= radius) {
                            val nextHue = ((atan2(dy, dx) * 180.0 / PI) + 360.0).toFloat() % 360f
                            val nextSat = (dist / radius).coerceIn(0f, 1f)
                            hue = nextHue
                            sat = nextSat
                            onColorSelected(colorToHex(Color(AndroidColor.HSVToColor(floatArrayOf(nextHue, nextSat, brightness)))))
                        }
                    }
                }
                .pointerInput(brightness) {
                    detectDragGestures { change, _ ->
                        val cx = size.width / 2f
                        val cy = size.height / 2f
                        val radius = minOf(cx, cy)
                        val dx = change.position.x - cx
                        val dy = change.position.y - cy
                        val dist = hypot(dx, dy)
                        val nextHue = ((atan2(dy, dx) * 180.0 / PI) + 360.0).toFloat() % 360f
                        val nextSat = (dist / radius).coerceIn(0f, 1f)
                        hue = nextHue
                        sat = nextSat
                        onColorSelected(colorToHex(Color(AndroidColor.HSVToColor(floatArrayOf(nextHue, nextSat, brightness)))))
                    }
                },
        ) {
            Canvas(modifier = Modifier.fillMaxSize()) {
                val radius = size.minDimension / 2f
                val center = Offset(size.width / 2f, size.height / 2f)
                val sweepColors = listOf(
                    Color.Red,
                    Color.Yellow,
                    Color.Green,
                    Color.Cyan,
                    Color.Blue,
                    Color.Magenta,
                    Color.Red,
                )
                drawCircle(brush = Brush.sweepGradient(sweepColors, center = center), radius = radius, center = center)
                drawCircle(
                    brush = Brush.radialGradient(listOf(Color.White, Color.Transparent), center = center, radius = radius),
                    radius = radius,
                    center = center,
                )
                if (brightness < 0.99f) {
                    drawCircle(color = Color.Black.copy(alpha = 1f - brightness), radius = radius, center = center)
                }
                drawCircle(color = Color.White.copy(alpha = 0.35f), radius = radius, center = center, style = Stroke(width = 2.dp.toPx()))
                val rad = (hue * PI / 180.0)
                val sx = center.x + (cos(rad) * sat * radius).toFloat()
                val sy = center.y + (sin(rad) * sat * radius).toFloat()
                drawCircle(color = picked, radius = 9.dp.toPx(), center = Offset(sx, sy))
                drawCircle(color = Color.White, radius = 9.dp.toPx(), center = Offset(sx, sy), style = Stroke(width = 2.5.dp.toPx()))
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Box(
                modifier = Modifier
                    .size(28.dp)
                    .clip(CircleShape)
                    .background(picked)
                    .border(1.5.dp, MaterialTheme.colorScheme.outline, CircleShape),
            )
            Text(colorToHex(picked), fontFamily = FontFamily.Monospace, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            Slider(
                value = brightness,
                onValueChange = { v ->
                    brightness = v
                    onColorSelected(colorToHex(Color(AndroidColor.HSVToColor(floatArrayOf(hue, sat, v)))))
                },
                valueRange = 0.08f..1f,
                modifier = Modifier.weight(1f),
            )
        }
    }
}

@Composable
fun ThemeStudioScreen(
    state: UiState,
    onBack: () -> Unit,
    onSelectTheme: (String) -> Unit,
    onSaveCustomTheme: (VestenThemeSpec) -> Unit,
    onDeleteCustomTheme: (String) -> Unit,
    onUpdateBubbleStyle: (MessageStylePrefs) -> Unit = {},
) {
    val clipboard = LocalClipboardManager.current
    var editorTarget by remember { mutableStateOf<VestenThemeSpec?>(null) }
    var importOpen by remember { mutableStateOf(false) }
    var importText by remember { mutableStateOf("") }
    var importError by remember { mutableStateOf<String?>(null) }
    var statusNotice by remember { mutableStateOf<String?>(null) }
    val copiedLabel = stringResource(R.string.theme_copied)
    val importedLabel = stringResource(R.string.theme_imported)
    val importFailedLabel = stringResource(R.string.theme_import_invalid)

    editorTarget?.let { initial ->
        ThemeEditorDialog(
            initial = initial,
            onDismiss = { editorTarget = null },
            onSave = { saved ->
                onSaveCustomTheme(saved)
                editorTarget = null
            },
        )
    }

    if (importOpen) {
        AlertDialog(
            onDismissRequest = { importOpen = false; importError = null },
            title = { Text(stringResource(R.string.theme_import_json)) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = importText,
                        onValueChange = { importText = it; importError = null },
                        placeholder = { Text("{\"name\":\"My theme\",\"isDark\":true,...}") },
                        modifier = Modifier.fillMaxWidth().height(160.dp),
                        shape = RoundedCornerShape(12.dp),
                    )
                    importError?.let {
                        Text(it, color = MaterialTheme.colorScheme.error, fontSize = 12.sp)
                    }
                }
            },
            dismissButton = {
                TextButton(onClick = { importOpen = false; importError = null }) {
                    Text(stringResource(R.string.action_cancel))
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        val parsed = runCatching { themeJson.decodeFromString<VestenThemeSpec>(importText.trim()) }.getOrNull()
                        if (parsed == null || parsed.name.isBlank()) {
                            importError = importFailedLabel
                        } else {
                            val fallbackInk = if (parsed.isDark) "#EEF0F4" else "#17191F"
                            val normalized = parsed.copy(
                                id = if (parsed.id.isBlank() || VestenThemePresets.builtIn.any { it.id == parsed.id } || parsed.id == VestenThemePresets.SYSTEM_ID) {
                                    "custom-${UUID.randomUUID().toString().take(8)}"
                                } else parsed.id,
                                name = parsed.name.trim().take(28),
                                bg = normalizeHexColor(parsed.bg, if (parsed.isDark) "#0F1115" else "#F5F4F0"),
                                surface = normalizeHexColor(parsed.surface, if (parsed.isDark) "#161920" else "#FFFFFF"),
                                elevated = normalizeHexColor(parsed.elevated, if (parsed.isDark) "#1E222B" else "#ECEAE4"),
                                border = normalizeHexColor(parsed.border, if (parsed.isDark) "#282D38" else "#D8D4CA"),
                                ink = normalizeHexColor(parsed.ink, fallbackInk),
                                inkMuted = normalizeHexColor(parsed.inkMuted, if (parsed.isDark) "#9199A8" else "#5C6370"),
                                accent = normalizeHexColor(parsed.accent, "#5C7CFA"),
                            )
                            onSaveCustomTheme(normalized)
                            statusNotice = importedLabel
                            importText = ""
                            importOpen = false
                        }
                    },
                ) { Text(stringResource(R.string.theme_import_apply)) }
            },
        )
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .statusBarsPadding()
            .navigationBarsPadding()
            .imePadding(),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 6.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onBack) {
                Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = stringResource(R.string.action_back))
            }
            Text(stringResource(R.string.theme_studio_title), fontSize = 20.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            IconButton(
                onClick = {
                    val base = VestenThemePresets.resolve(state.activeThemeId, state.customThemes, true)
                    editorTarget = base.copy(
                        id = "custom-${UUID.randomUUID().toString().take(8)}",
                        name = "${base.name} Copy",
                    )
                },
            ) {
                Icon(Icons.Outlined.Add, contentDescription = stringResource(R.string.theme_new))
            }
        }
        HorizontalDivider(color = MaterialTheme.colorScheme.outline.copy(alpha = 0.5f))

        LazyColumn(
            contentPadding = PaddingValues(14.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            statusNotice?.let { note ->
                item {
                    Surface(
                        color = MaterialTheme.colorScheme.primaryContainer,
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text(note, modifier = Modifier.padding(12.dp), fontSize = 13.sp, color = MaterialTheme.colorScheme.onPrimaryContainer)
                    }
                }
            }
            item {
                var wheelTarget by remember { mutableStateOf("accent") }
                val activeSpec = VestenThemePresets.resolve(state.activeThemeId, state.customThemes, true)
                val targetHex = when (wheelTarget) {
                    "bg" -> activeSpec.bg
                    "surface" -> activeSpec.surface
                    "bubbleOut" -> state.bubbleStyle.outgoingHex ?: activeSpec.accent
                    "bubbleIn" -> state.bubbleStyle.incomingHex ?: activeSpec.elevated
                    else -> activeSpec.accent
                }
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = MaterialTheme.colorScheme.surface,
                    modifier = Modifier.fillMaxWidth().border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(14.dp)),
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("Color Wheel", fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            items(
                                listOf(
                                    "accent" to "Accent",
                                    "bg" to "Background",
                                    "surface" to "Surface",
                                    "bubbleOut" to "My bubble",
                                    "bubbleIn" to "Their bubble",
                                ),
                            ) { (key, label) ->
                                FilterChip(
                                    selected = wheelTarget == key,
                                    onClick = { wheelTarget = key },
                                    label = { Text(label, fontSize = 11.sp) },
                                )
                            }
                        }
                        ColorWheelPicker(
                            selectedHex = targetHex,
                            onColorSelected = { hex ->
                                when (wheelTarget) {
                                    "bubbleOut" -> onUpdateBubbleStyle(state.bubbleStyle.copy(outgoingHex = hex))
                                    "bubbleIn" -> onUpdateBubbleStyle(state.bubbleStyle.copy(incomingHex = hex))
                                    else -> {
                                        val isCustom = state.customThemes.any { it.id == activeSpec.id }
                                        val base = if (isCustom) activeSpec else activeSpec.copy(id = "custom-live", name = "Custom")
                                        val updated = when (wheelTarget) {
                                            "bg" -> base.copy(bg = hex)
                                            "surface" -> base.copy(surface = hex)
                                            else -> base.copy(accent = hex)
                                        }
                                        onSaveCustomTheme(updated)
                                    }
                                }
                            },
                        )
                    }
                }
            }
            item {
                val style = state.bubbleStyle
                val accent = MaterialTheme.colorScheme.primary
                val otherBg = style.incomingHex?.let { parseHexColor(it, MaterialTheme.colorScheme.surfaceVariant) } ?: MaterialTheme.colorScheme.surfaceVariant
                val mineBg = style.outgoingHex?.let { parseHexColor(it, accent) } ?: accent
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = MaterialTheme.colorScheme.surface,
                    modifier = Modifier.fillMaxWidth().border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(14.dp)),
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Text("Message customization", fontWeight = FontWeight.SemiBold, fontSize = 15.sp, modifier = Modifier.weight(1f))
                            TextButton(onClick = { onUpdateBubbleStyle(MessageStylePrefs()) }) { Text("Reset", fontSize = 12.sp) }
                        }
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                            Surface(color = otherBg, shape = RoundedCornerShape(style.radiusDp.dp)) {
                                Text(
                                    "Loving the new Rose Gold look",
                                    fontSize = style.fontSizeSp.sp,
                                    color = MaterialTheme.colorScheme.onSurface,
                                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                                )
                            }
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                                Surface(color = mineBg, shape = RoundedCornerShape(style.radiusDp.dp)) {
                                    Text(
                                        "Pick any color from the wheel",
                                        fontSize = style.fontSizeSp.sp,
                                        color = Color.White,
                                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                                    )
                                }
                            }
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text("Corners", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.width(64.dp))
                            listOf(8 to "Sharp", 16 to "Rounded", 22 to "Pill").forEach { (r, label) ->
                                FilterChip(
                                    selected = style.radiusDp == r,
                                    onClick = { onUpdateBubbleStyle(style.copy(radiusDp = r)) },
                                    label = { Text(label, fontSize = 11.sp) },
                                )
                            }
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text("Text size", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.width(64.dp))
                            listOf(13 to "Small", 15 to "Default", 17 to "Large").forEach { (sz, label) ->
                                FilterChip(
                                    selected = style.fontSizeSp == sz,
                                    onClick = { onUpdateBubbleStyle(style.copy(fontSizeSp = sz)) },
                                    label = { Text(label, fontSize = 11.sp) },
                                )
                            }
                        }
                    }
                }
            }
            item {
                Text(stringResource(R.string.theme_presets), fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            item {
                val systemSelected = state.activeThemeId == VestenThemePresets.SYSTEM_ID
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = MaterialTheme.colorScheme.surface,
                    modifier = Modifier
                        .fillMaxWidth()
                        .border(
                            width = if (systemSelected) 2.dp else 1.dp,
                            color = if (systemSelected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline,
                            shape = RoundedCornerShape(14.dp),
                        )
                        .clickable { onSelectTheme(VestenThemePresets.SYSTEM_ID) },
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(stringResource(R.string.settings_language_system), fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                            Text(stringResource(R.string.theme_system_desc), fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        if (systemSelected) {
                            Icon(Icons.Rounded.Check, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                        }
                    }
                }
            }
            items(VestenThemePresets.builtIn, key = { it.id }) { preset ->
                ThemePresetCard(
                    spec = preset,
                    selected = state.activeThemeId == preset.id,
                    isCustom = false,
                    onSelect = { onSelectTheme(preset.id) },
                    onDuplicate = {
                        editorTarget = preset.copy(
                            id = "custom-${UUID.randomUUID().toString().take(8)}",
                            name = "${preset.name} Copy",
                        )
                    },
                    onExport = {
                        clipboard.setText(AnnotatedString(themeJson.encodeToString(preset)))
                        statusNotice = copiedLabel
                    },
                    onEdit = {},
                    onDelete = {},
                )
            }
            item {
                Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        stringResource(R.string.theme_custom_section),
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 14.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.weight(1f),
                    )
                    TextButton(onClick = { importOpen = true }) {
                        Text(stringResource(R.string.theme_import_json))
                    }
                }
            }
            if (state.customThemes.isEmpty()) {
                item {
                    Text(
                        stringResource(R.string.theme_custom_empty),
                        fontSize = 13.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            } else {
                items(state.customThemes, key = { it.id }) { custom ->
                    ThemePresetCard(
                        spec = custom,
                        selected = state.activeThemeId == custom.id,
                        isCustom = true,
                        onSelect = { onSelectTheme(custom.id) },
                        onDuplicate = {
                            editorTarget = custom.copy(
                                id = "custom-${UUID.randomUUID().toString().take(8)}",
                                name = "${custom.name} Copy",
                            )
                        },
                        onExport = {
                            clipboard.setText(AnnotatedString(themeJson.encodeToString(custom)))
                            statusNotice = copiedLabel
                        },
                        onEdit = { editorTarget = custom },
                        onDelete = { onDeleteCustomTheme(custom.id) },
                    )
                }
            }
            item {
                OutlinedButton(
                    onClick = {
                        val base = VestenThemePresets.RoseGold
                        editorTarget = base.copy(
                            id = "custom-${UUID.randomUUID().toString().take(8)}",
                            name = "Custom",
                        )
                    },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp),
                ) {
                    Icon(Icons.Outlined.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(stringResource(R.string.theme_new))
                }
            }
        }
    }
}

@Composable
private fun ThemePresetCard(
    spec: VestenThemeSpec,
    selected: Boolean,
    isCustom: Boolean,
    onSelect: () -> Unit,
    onDuplicate: () -> Unit,
    onExport: () -> Unit,
    onEdit: () -> Unit,
    onDelete: () -> Unit,
) {
    val vc = spec.toVestenColors()
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = vc.surface,
        modifier = Modifier
            .fillMaxWidth()
            .border(
                width = if (selected) 2.dp else 1.dp,
                color = if (selected) vc.accent else vc.border,
                shape = RoundedCornerShape(14.dp),
            )
            .clickable(onClick = onSelect),
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(spec.name, color = vc.ink, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                    Text(
                        if (spec.isDark) stringResource(R.string.theme_dark) else stringResource(R.string.theme_light),
                        color = vc.inkMuted,
                        fontSize = 11.sp,
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    listOf(vc.bg, vc.elevated, vc.border, vc.ink, vc.accent).forEach { c ->
                        Box(
                            modifier = Modifier
                                .size(18.dp)
                                .clip(CircleShape)
                                .background(c)
                                .border(0.8.dp, vc.border, CircleShape),
                        )
                    }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                OutlinedButton(onClick = onDuplicate, shape = RoundedCornerShape(10.dp), contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)) {
                    Text(stringResource(R.string.theme_duplicate), fontSize = 12.sp, color = vc.ink)
                }
                OutlinedButton(onClick = onExport, shape = RoundedCornerShape(10.dp), contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)) {
                    Icon(Icons.Outlined.ContentCopy, contentDescription = null, modifier = Modifier.size(14.dp), tint = vc.ink)
                    Spacer(Modifier.width(4.dp))
                    Text(stringResource(R.string.theme_export_json), fontSize = 12.sp, color = vc.ink)
                }
                if (isCustom) {
                    IconButton(onClick = onEdit, modifier = Modifier.size(34.dp)) {
                        Icon(Icons.Outlined.Edit, contentDescription = stringResource(R.string.action_edit), tint = vc.ink, modifier = Modifier.size(16.dp))
                    }
                    IconButton(onClick = onDelete, modifier = Modifier.size(34.dp)) {
                        Icon(Icons.Outlined.DeleteOutline, contentDescription = stringResource(R.string.action_delete), tint = MaterialTheme.colorScheme.error, modifier = Modifier.size(16.dp))
                    }
                }
            }
        }
    }
}

@Composable
private fun ThemeEditorDialog(
    initial: VestenThemeSpec,
    onDismiss: () -> Unit,
    onSave: (VestenThemeSpec) -> Unit,
) {
    var name by remember { mutableStateOf(initial.name) }
    var isDark by remember { mutableStateOf(initial.isDark) }
    var bg by remember { mutableStateOf(initial.bg) }
    var surface by remember { mutableStateOf(initial.surface) }
    var elevated by remember { mutableStateOf(initial.elevated) }
    var border by remember { mutableStateOf(initial.border) }
    var ink by remember { mutableStateOf(initial.ink) }
    var inkMuted by remember { mutableStateOf(initial.inkMuted) }
    var accent by remember { mutableStateOf(initial.accent) }

    val previewSpec = VestenThemeSpec(
        id = initial.id,
        name = name.ifBlank { "Custom" },
        isDark = isDark,
        bg = normalizeHexColor(bg, initial.bg),
        surface = normalizeHexColor(surface, initial.surface),
        elevated = normalizeHexColor(elevated, initial.elevated),
        border = normalizeHexColor(border, initial.border),
        ink = normalizeHexColor(ink, initial.ink),
        inkMuted = normalizeHexColor(inkMuted, initial.inkMuted),
        accent = normalizeHexColor(accent, initial.accent),
    )
    val pv = previewSpec.toVestenColors()

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.theme_edit_title)) },
        text = {
            LazyColumn(
                modifier = Modifier.fillMaxWidth().height(420.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                item {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(pv.bg)
                            .border(1.dp, pv.border, RoundedCornerShape(12.dp))
                            .padding(12.dp),
                    ) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(pv.surface)
                                .border(1.dp, pv.border, RoundedCornerShape(10.dp))
                                .padding(10.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Text(previewSpec.name, color = pv.ink, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                            Text(stringResource(R.string.theme_preview_caption), color = pv.inkMuted, fontSize = 11.sp)
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(pv.accent)
                                    .padding(horizontal = 10.dp, vertical = 4.dp),
                            ) {
                                Text(stringResource(R.string.theme_preview_button), color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                            }
                        }
                    }
                }
                item {
                    OutlinedTextField(
                        value = name,
                        onValueChange = { name = it.take(28) },
                        label = { Text(stringResource(R.string.theme_name_label)) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                item {
                    Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Text(stringResource(R.string.theme_dark), modifier = Modifier.weight(1f), fontSize = 13.sp)
                        Switch(checked = isDark, onCheckedChange = { isDark = it })
                    }
                }
                item {
                    HexColorEditor(stringResource(R.string.theme_field_bg), bg, if (isDark) bgSwatchesDark else bgSwatchesLight) { bg = it }
                }
                item {
                    HexColorEditor(stringResource(R.string.theme_field_surface), surface, if (isDark) surfaceSwatchesDark else surfaceSwatchesLight) { surface = it }
                }
                item {
                    HexColorEditor(stringResource(R.string.theme_field_elevated), elevated, if (isDark) elevatedSwatchesDark else elevatedSwatchesLight) { elevated = it }
                }
                item {
                    HexColorEditor(stringResource(R.string.theme_field_border), border, if (isDark) borderSwatchesDark else borderSwatchesLight) { border = it }
                }
                item {
                    HexColorEditor(stringResource(R.string.theme_field_ink), ink, if (isDark) inkSwatchesDark else inkSwatchesLight) { ink = it }
                }
                item {
                    HexColorEditor(stringResource(R.string.theme_field_muted), inkMuted, if (isDark) mutedSwatchesDark else mutedSwatchesLight) { inkMuted = it }
                }
                item {
                    HexColorEditor(stringResource(R.string.theme_field_accent), accent, accentSwatches) { accent = it }
                }
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text(stringResource(R.string.action_cancel)) }
        },
        confirmButton = {
            Button(
                onClick = { onSave(previewSpec.copy(name = name.trim().ifBlank { "Custom" })) },
            ) { Text(stringResource(R.string.action_save)) }
        },
    )
}

@Composable
private fun HexColorEditor(
    label: String,
    value: String,
    swatches: List<String>,
    onChange: (String) -> Unit,
) {
    val swatchColor = parseHexColor(value, Color.Gray)
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Box(
                modifier = Modifier
                    .size(22.dp)
                    .clip(CircleShape)
                    .background(swatchColor)
                    .border(1.dp, MaterialTheme.colorScheme.outline, CircleShape),
            )
            Text(label, fontSize = 12.sp, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
            OutlinedTextField(
                value = value,
                onValueChange = { if (it.length <= 7) onChange(it) },
                singleLine = true,
                textStyle = MaterialTheme.typography.bodySmall.copy(fontFamily = FontFamily.Monospace),
                modifier = Modifier.width(108.dp),
            )
        }
        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            items(swatches) { hex ->
                val c = parseHexColor(hex, Color.Gray)
                Box(
                    modifier = Modifier
                        .size(24.dp)
                        .clip(CircleShape)
                        .background(c)
                        .border(
                            width = if (value.equals(hex, ignoreCase = true)) 2.dp else 1.dp,
                            color = if (value.equals(hex, ignoreCase = true)) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline,
                            shape = CircleShape,
                        )
                        .clickable { onChange(hex) },
                )
            }
        }
    }
}
