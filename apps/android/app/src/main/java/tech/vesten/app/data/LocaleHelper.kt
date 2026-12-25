package tech.vesten.app.data

import android.app.Activity
import android.app.LocaleManager
import android.content.Context
import android.content.ContextWrapper
import android.content.res.Configuration
import android.os.Build
import android.os.LocaleList
import java.util.Locale

data class AppLanguageOption(val tag: String, val label: String)

object LocaleHelper {
    private const val PREFS_NAME = "vesten_locale"
    private const val KEY_LANG = "lang"

    val options = listOf(
        AppLanguageOption("", "System"),
        AppLanguageOption("en", "English"),
        AppLanguageOption("hi", "हिन्दी"),
        AppLanguageOption("es", "Español"),
        AppLanguageOption("fr", "Français"),
        AppLanguageOption("de", "Deutsch"),
        AppLanguageOption("ja", "日本語"),
        AppLanguageOption("pt", "Português"),
    )

    fun savedLanguage(context: Context): String =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).getString(KEY_LANG, "").orEmpty()

    fun wrapContext(base: Context): Context {
        val tag = savedLanguage(base)
        if (tag.isBlank()) return base
        val locale = Locale.forLanguageTag(tag)
        Locale.setDefault(locale)
        val config = Configuration(base.resources.configuration)
        config.setLocale(locale)
        config.setLayoutDirection(locale)
        return base.createConfigurationContext(config)
    }

    fun applyLanguage(context: Context, tag: String) {
        val clean = tag.trim()
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_LANG, clean)
            .apply()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val manager = context.getSystemService(LocaleManager::class.java)
            if (manager != null) {
                manager.applicationLocales = if (clean.isEmpty()) {
                    LocaleList.getEmptyLocaleList()
                } else {
                    LocaleList.forLanguageTags(clean)
                }
                return
            }
        }
        val locale = if (clean.isEmpty()) Locale.getDefault() else Locale.forLanguageTag(clean)
        Locale.setDefault(locale)
        context.findActivity()?.recreate()
    }

    private tailrec fun Context.findActivity(): Activity? = when (this) {
        is Activity -> this
        is ContextWrapper -> baseContext.findActivity()
        else -> null
    }
}
