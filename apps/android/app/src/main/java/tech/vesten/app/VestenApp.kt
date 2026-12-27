package tech.vesten.app

import android.app.Application
import android.os.Build
import java.io.File
import java.io.PrintWriter
import java.io.StringWriter
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class VestenApp : Application() {
    override fun onCreate() {
        super.onCreate()
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
            runCatching {
                val sw = StringWriter()
                PrintWriter(sw).use { throwable.printStackTrace(it) }
                val stamp = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(Date())
                val report = buildString {
                    appendLine("Vesten ${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})")
                    appendLine("Device: ${Build.MANUFACTURER} ${Build.MODEL} (SDK ${Build.VERSION.SDK_INT})")
                    appendLine("Time: $stamp")
                    appendLine("Thread: ${thread.name}")
                    append(sw.toString().take(12000))
                }
                File(filesDir, CRASH_FILE_NAME).writeText(report)
            }
            previous?.uncaughtException(thread, throwable)
        }
    }

    companion object {
        const val CRASH_FILE_NAME = "last_crash.txt"

        fun readLastCrash(context: android.content.Context): String? = runCatching {
            val f = File(context.filesDir, CRASH_FILE_NAME)
            if (f.exists() && f.length() > 0L) f.readText() else null
        }.getOrNull()

        fun clearLastCrash(context: android.content.Context) {
            runCatching { File(context.filesDir, CRASH_FILE_NAME).delete() }
        }
    }
}
