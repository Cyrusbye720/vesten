package tech.vesten.app.data

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.RemoteInput
import androidx.core.content.ContextCompat
import tech.vesten.app.MainActivity
import tech.vesten.app.R

object NotificationHelper {
    const val CHANNEL_MESSAGES = "vesten_messages_v2"
    const val CHANNEL_ACTIVITY = "vesten_activity_v2"
    const val ACTION_REPLY = "tech.vesten.app.ACTION_REPLY"
    const val KEY_TEXT_REPLY = "key_text_reply"
    private const val BRAND_COLOR = 0xFFD89A8E.toInt()
    private val VIBRATION_PATTERN = longArrayOf(0, 220, 100, 220)
    private val activeActivityIds = mutableSetOf<Int>()

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            val audioAttrs = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
            val messagesChannel = NotificationChannel(
                CHANNEL_MESSAGES,
                context.getString(R.string.notif_channel_messages),
                NotificationManager.IMPORTANCE_HIGH,
            ).apply {
                description = context.getString(R.string.notif_channel_messages_desc)
                enableVibration(true)
                vibrationPattern = VIBRATION_PATTERN
                enableLights(true)
                lightColor = BRAND_COLOR
                setSound(soundUri, audioAttrs)
                lockscreenVisibility = Notification.VISIBILITY_PRIVATE
            }
            val activityChannel = NotificationChannel(
                CHANNEL_ACTIVITY,
                context.getString(R.string.notif_channel_activity),
                NotificationManager.IMPORTANCE_HIGH,
            ).apply {
                description = context.getString(R.string.notif_channel_activity_desc)
                enableVibration(true)
                vibrationPattern = VIBRATION_PATTERN
                enableLights(true)
                lightColor = BRAND_COLOR
                setSound(soundUri, audioAttrs)
                lockscreenVisibility = Notification.VISIBILITY_PRIVATE
            }
            manager.createNotificationChannel(messagesChannel)
            manager.createNotificationChannel(activityChannel)
        }
    }

    fun showMessage(context: Context, conversationId: String?, title: String, body: String) {
        val notifId = if (!conversationId.isNullOrBlank()) conversationId.hashCode() else 1001
        showInternal(
            context = context,
            channelId = CHANNEL_MESSAGES,
            id = notifId,
            title = title,
            body = body,
            category = NotificationCompat.CATEGORY_MESSAGE,
            priority = NotificationCompat.PRIORITY_MAX,
            conversationId = conversationId,
        )
    }

    fun showActivity(context: Context, id: Int, title: String, body: String) {
        synchronized(activeActivityIds) { activeActivityIds.add(id) }
        showInternal(
            context = context,
            channelId = CHANNEL_ACTIVITY,
            id = id,
            title = title,
            body = body,
            category = NotificationCompat.CATEGORY_SOCIAL,
            priority = NotificationCompat.PRIORITY_HIGH,
            conversationId = null,
        )
    }

    fun cancelConversation(context: Context, conversationId: String) {
        if (conversationId.isBlank()) return
        NotificationManagerCompat.from(context).cancel(conversationId.hashCode())
    }

    fun cancelAllActivity(context: Context) {
        val manager = NotificationManagerCompat.from(context)
        val ids = synchronized(activeActivityIds) {
            val copy = activeActivityIds.toList()
            activeActivityIds.clear()
            copy
        }
        ids.forEach { manager.cancel(it) }
    }

    fun showUpdate(context: Context, version: String) {
        showInternal(
            context = context,
            channelId = CHANNEL_ACTIVITY,
            id = 9001,
            title = "Vesten update available",
            body = "Vesten v$version is ready to install.",
            category = NotificationCompat.CATEGORY_RECOMMENDATION,
            priority = NotificationCompat.PRIORITY_DEFAULT,
            conversationId = null,
        )
    }

    private fun showInternal(
        context: Context,
        channelId: String,
        id: Int,
        title: String,
        body: String,
        category: String,
        priority: Int,
        conversationId: String?,
    ) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                android.Manifest.permission.POST_NOTIFICATIONS,
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) return
        }
        ensureChannels(context)
        val soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            if (!conversationId.isNullOrBlank()) putExtra("conversationId", conversationId)
        }
        val pi = PendingIntent.getActivity(
            context,
            id,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val builder = NotificationCompat.Builder(context, channelId)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(BRAND_COLOR)
            .setContentTitle(title)
            .setContentText(body)
            .setCategory(category)
            .setPriority(priority)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setSound(soundUri)
            .setVibrate(VIBRATION_PATTERN)
            .setOnlyAlertOnce(false)
            .setAutoCancel(true)
            .setContentIntent(pi)
        if (!conversationId.isNullOrBlank() && channelId == CHANNEL_MESSAGES) {
            val remoteInput = RemoteInput.Builder(KEY_TEXT_REPLY)
                .setLabel("Reply")
                .build()
            val replyIntent = Intent(context, NotificationReplyReceiver::class.java).apply {
                action = ACTION_REPLY
                putExtra("conversationId", conversationId)
            }
            val replyFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
            } else {
                PendingIntent.FLAG_UPDATE_CURRENT
            }
            val replyPendingIntent = PendingIntent.getBroadcast(
                context,
                id + 5000,
                replyIntent,
                replyFlags,
            )
            val replyAction = NotificationCompat.Action.Builder(
                R.drawable.ic_notification,
                "Reply",
                replyPendingIntent,
            )
                .addRemoteInput(remoteInput)
                .setAllowGeneratedReplies(true)
                .build()
            builder.addAction(replyAction)
        }
        NotificationManagerCompat.from(context).notify(id, builder.build())
    }
}
