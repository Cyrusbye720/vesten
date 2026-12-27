package tech.vesten.app.data

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import tech.vesten.app.R

class VestenMessagingService : FirebaseMessagingService() {
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onNewToken(token: String) {
        if (token.isBlank()) return
        try {
            val store = VestenStore(applicationContext)
            store.fcmToken = token
            val authToken = store.token ?: return
            serviceScope.launch {
                runCatching {
                    val api = VestenApi("https://vesten.tech")
                    api.token = authToken
                    api.registerFcmToken(token)
                }
            }
        } catch (_: Throwable) {
        }
    }

    override fun onMessageReceived(message: RemoteMessage) {
        try {
            val convId = message.data["conversationId"]?.takeIf { it.isNotBlank() }
            val channel = message.data["channel"] ?: "activity"
            if (AppVisibility.inForeground && AppVisibility.wsConnected) {
                return
            }
            if (AppVisibility.inForeground && convId != null && AppVisibility.activeConversationId == convId) {
                return
            }
            val title = message.notification?.title
                ?: message.data["title"]
                ?: getString(R.string.app_name)
            val body = message.notification?.body
                ?: message.data["body"]
                ?: getString(if (channel == "messages") R.string.notif_new_message else R.string.notif_new_activity)
            if (channel == "messages") {
                if (convId != null) {
                    val authToken = runCatching { VestenStore(applicationContext).token }.getOrNull()
                    if (!authToken.isNullOrBlank()) {
                        serviceScope.launch {
                            runCatching {
                                val api = VestenApi("https://vesten.tech")
                                api.token = authToken
                                api.markDelivered(convId)
                            }
                        }
                    }
                }
                NotificationHelper.showMessage(applicationContext, convId, title, body)
            } else {
                val tag = message.data["tag"] ?: "activity"
                NotificationHelper.showActivity(applicationContext, tag.hashCode(), title, body)
            }
        } catch (_: Throwable) {
        }
    }
}
