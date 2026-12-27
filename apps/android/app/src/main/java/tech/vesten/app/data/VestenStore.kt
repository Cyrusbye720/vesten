package tech.vesten.app.data

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import tech.vesten.app.ui.theme.ChatThemeSpec
import tech.vesten.app.ui.theme.MessageStylePrefs
import tech.vesten.app.ui.theme.VestenThemePresets
import tech.vesten.app.ui.theme.VestenThemeSpec
import uniffi.vesten_core.KeyRing

class VestenStore(context: Context) {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
    private val prefs: SharedPreferences = openSecurePrefs(context.applicationContext)

    private fun openSecurePrefs(ctx: Context): SharedPreferences {
        fun buildEncrypted(): SharedPreferences = EncryptedSharedPreferences.create(
            ctx,
            "vesten_secure_store",
            MasterKey.Builder(ctx)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build(),
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
        return try {
            buildEncrypted()
        } catch (_: Throwable) {
            runCatching { ctx.deleteSharedPreferences("vesten_secure_store") }
            try {
                buildEncrypted()
            } catch (_: Throwable) {
                ctx.getSharedPreferences("vesten_fallback_store", Context.MODE_PRIVATE)
            }
        }
    }

    var token: String?
        get() = prefs.getString("token", null)
        set(value) {
            prefs.edit().apply {
                if (value == null) remove("token") else putString("token", value)
            }.apply()
        }

    var handle: String?
        get() = prefs.getString("handle", null)
        set(value) {
            prefs.edit().apply {
                if (value == null) remove("handle") else putString("handle", value)
            }.apply()
        }

    var userId: String?
        get() = prefs.getString("user_id", null)
        set(value) {
            prefs.edit().apply {
                if (value == null) remove("user_id") else putString("user_id", value)
            }.apply()
        }

    var notifPrompted: Boolean
        get() = prefs.getBoolean("notif_prompted", false)
        set(value) {
            prefs.edit().putBoolean("notif_prompted", value).apply()
        }

    var cachedUnreadCount: Int
        get() = prefs.getInt("cached_unread_count", 0)
        set(value) {
            prefs.edit().putInt("cached_unread_count", value.coerceAtLeast(0)).apply()
        }

    var refreshRateSec: Int
        get() = prefs.getInt("refresh_rate_sec", 2).coerceIn(2, 15)
        set(value) {
            prefs.edit().putInt("refresh_rate_sec", value.coerceIn(2, 15)).apply()
        }

    fun loadSavedAccounts(): List<SavedAccountDto> {
        val raw = prefs.getString("saved_accounts_json", null) ?: return emptyList()
        return runCatching { json.decodeFromString<List<SavedAccountDto>>(raw) }.getOrDefault(emptyList())
    }

    fun saveAccountSlot(userId: String, handle: String) {
        val current = loadSavedAccounts().filterNot { it.userId == userId || it.handle == handle }
        val next = (listOf(SavedAccountDto(userId, handle, System.currentTimeMillis())) + current).take(6)
        val encoded = runCatching { json.encodeToString(next) }.getOrDefault("[]")
        prefs.edit().putString("saved_accounts_json", encoded).apply()
    }

    fun removeAccountSlot(idOrHandle: String) {
        val next = loadSavedAccounts().filterNot { it.userId == idOrHandle || it.handle == idOrHandle }
        val encoded = runCatching { json.encodeToString(next) }.getOrDefault("[]")
        prefs.edit().putString("saved_accounts_json", encoded).apply()
    }

    var activeThemeId: String
        get() = prefs.getString("active_theme_id", VestenThemePresets.SYSTEM_ID) ?: VestenThemePresets.SYSTEM_ID
        set(value) {
            prefs.edit().putString("active_theme_id", value.ifBlank { VestenThemePresets.SYSTEM_ID }).apply()
        }

    fun loadCustomThemes(): List<VestenThemeSpec> {
        val raw = prefs.getString("custom_themes_json", null) ?: return emptyList()
        return runCatching { json.decodeFromString<List<VestenThemeSpec>>(raw) }.getOrDefault(emptyList())
    }

    fun loadMessageStyle(): MessageStylePrefs = MessageStylePrefs(
        outgoingHex = prefs.getString("bubble_out_hex", null)?.takeIf { it.isNotBlank() },
        incomingHex = prefs.getString("bubble_in_hex", null)?.takeIf { it.isNotBlank() },
        radiusDp = prefs.getInt("bubble_radius_dp", 16).coerceIn(6, 24),
        fontSizeSp = prefs.getInt("bubble_font_sp", 15).coerceIn(12, 20),
    )

    fun saveMessageStyle(style: MessageStylePrefs) {
        prefs.edit().apply {
            if (style.outgoingHex.isNullOrBlank()) remove("bubble_out_hex") else putString("bubble_out_hex", style.outgoingHex)
            if (style.incomingHex.isNullOrBlank()) remove("bubble_in_hex") else putString("bubble_in_hex", style.incomingHex)
            putInt("bubble_radius_dp", style.radiusDp.coerceIn(6, 24))
            putInt("bubble_font_sp", style.fontSizeSp.coerceIn(12, 20))
        }.apply()
    }

    fun loadChatThemes(): Map<String, ChatThemeSpec> {
        val raw = prefs.getString("chat_themes_json", null) ?: return emptyMap()
        return runCatching { json.decodeFromString<Map<String, ChatThemeSpec>>(raw) }.getOrDefault(emptyMap())
    }

    fun saveChatThemes(themes: Map<String, ChatThemeSpec>) {
        val encoded = runCatching { json.encodeToString(themes) }.getOrDefault("{}")
        prefs.edit().putString("chat_themes_json", encoded).apply()
    }

    fun saveCustomThemes(themes: List<VestenThemeSpec>) {
        val encoded = runCatching { json.encodeToString(themes) }.getOrDefault("[]")
        prefs.edit().putString("custom_themes_json", encoded).apply()
    }

    fun lastLoginIpFor(handle: String): String? {
        val key = "last_login_ip_${handle.trim().trimStart('@').lowercase()}"
        return prefs.getString(key, null)?.takeIf { it.isNotBlank() }
    }

    fun setLastLoginIpFor(handle: String, ip: String) {
        val cleanIp = ip.trim()
        if (cleanIp.isEmpty()) return
        val key = "last_login_ip_${handle.trim().trimStart('@').lowercase()}"
        prefs.edit().putString(key, cleanIp).apply()
    }

    fun saveKeyRing(ring: KeyRing) {
        val raw = "${ring.boxPublicKey}|${ring.boxPrivateKey}|${ring.signPublicKey}|${ring.signPrivateKey}|${ring.profileKey}"
        prefs.edit().putString("keyring", raw).apply()
    }

    fun loadKeyRing(): KeyRing? {
        val raw = prefs.getString("keyring", null) ?: return null
        val parts = raw.split("|")
        if (parts.size != 5) return null
        return KeyRing(parts[0], parts[1], parts[2], parts[3], parts[4])
    }

    var lastNotifiedUpdateVersion: String?
        get() = prefs.getString("last_notified_update_version", null)
        set(value) {
            prefs.edit().apply {
                if (value == null) remove("last_notified_update_version") else putString("last_notified_update_version", value)
            }.apply()
        }

    var fcmToken: String?
        get() = prefs.getString("fcm_token", null)
        set(value) {
            prefs.edit().apply {
                if (value == null) remove("fcm_token") else putString("fcm_token", value)
            }.apply()
        }

    var pinSalt: String?
        get() = prefs.getString("pin_salt", null)
        set(value) {
            prefs.edit().apply {
                if (value == null) remove("pin_salt") else putString("pin_salt", value)
            }.apply()
        }

    var pinVerifier: String?
        get() = prefs.getString("pin_verifier", null)
        set(value) {
            prefs.edit().apply {
                if (value == null) remove("pin_verifier") else putString("pin_verifier", value)
            }.apply()
        }

    var pinAttempts: Int
        get() = prefs.getInt("pin_attempts", 0)
        set(value) {
            prefs.edit().putInt("pin_attempts", value).apply()
        }

    fun hasPin(): Boolean = !pinSalt.isNullOrBlank() && !pinVerifier.isNullOrBlank()

    fun clearPin() {
        prefs.edit()
            .remove("pin_salt")
            .remove("pin_verifier")
            .putInt("pin_attempts", 0)
            .apply()
    }

    fun clearSession() {
        prefs.edit()
            .remove("token")
            .remove("user_id")
            .remove("handle")
            .remove("keyring")
            .apply()
    }
}
