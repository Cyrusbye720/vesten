package tech.vesten.app.ui

import java.text.DateFormat
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

fun nowIsoUtc(): String {
    val fmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
    fmt.timeZone = TimeZone.getTimeZone("UTC")
    return fmt.format(Date())
}

fun parseIsoMillis(iso: String?): Long? {
    if (iso.isNullOrBlank()) return null
    val trimmed = iso.trim()
    val normalized = when {
        trimmed.endsWith("Z", ignoreCase = true) -> trimmed.dropLast(1) + "Z"
        trimmed.matches(Regex(".*[+-]\\d{2}:\\d{2}$")) -> {
            val base = trimmed.dropLast(6)
            val tz = trimmed.takeLast(6).replace(":", "")
            return parseWithPatterns("$base$tz", listOf("yyyy-MM-dd'T'HH:mm:ss.SSSZ", "yyyy-MM-dd'T'HH:mm:ssZ"))
        }
        else -> "${trimmed}Z"
    }
    val fracAdjusted = normalized.replace(Regex("(\\.\\d{3})\\d+Z$"), "$1Z")
    val millisParsed = parseWithPatterns(
        fracAdjusted,
        listOf(
            "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
            "yyyy-MM-dd'T'HH:mm:ss.SS'Z'",
            "yyyy-MM-dd'T'HH:mm:ss.S'Z'",
            "yyyy-MM-dd'T'HH:mm:ss'Z'",
            "yyyy-MM-dd HH:mm:ss'Z'",
        ),
    )
    return millisParsed
}

private fun parseWithPatterns(value: String, patterns: List<String>): Long? {
    for (pattern in patterns) {
        val parsed = runCatching {
            val fmt = SimpleDateFormat(pattern, Locale.US)
            fmt.timeZone = TimeZone.getTimeZone("UTC")
            fmt.isLenient = true
            fmt.parse(value)?.time
        }.getOrNull()
        if (parsed != null) return parsed
    }
    return null
}

fun formatRelativeTime(iso: String?): String {
    val ms = parseIsoMillis(iso) ?: return ""
    val diffSec = ((System.currentTimeMillis() - ms) / 1000L).coerceAtLeast(0L)
    return when {
        diffSec < 60L -> "just now"
        diffSec < 3600L -> "${diffSec / 60L}m ago"
        diffSec < 86400L -> "${diffSec / 3600L}h ago"
        diffSec < 604800L -> "${diffSec / 86400L}d ago"
        else -> SimpleDateFormat("MMM d", Locale.getDefault()).format(Date(ms))
    }
}

fun formatShortTime(iso: String?): String {
    val ms = parseIsoMillis(iso) ?: return ""
    return DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(ms))
}

fun isSeenAtOrAfter(readAtIso: String?, messageCreatedAtIso: String?): Boolean {
    val readMs = parseIsoMillis(readAtIso) ?: return false
    val msgMs = parseIsoMillis(messageCreatedAtIso) ?: return false
    return readMs >= msgMs
}
