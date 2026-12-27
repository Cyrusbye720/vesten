package tech.vesten.app.data

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.RemoteInput
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import uniffi.vesten_core.vestenEncryptMessage
import uniffi.vesten_core.vestenNewId
import uniffi.vesten_core.vestenUnwrapKeyFor

class NotificationReplyReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != NotificationHelper.ACTION_REPLY) return
        val conversationId = intent.getStringExtra("conversationId") ?: return
        val replyText = RemoteInput.getResultsFromIntent(intent)
            ?.getCharSequence(NotificationHelper.KEY_TEXT_REPLY)
            ?.toString()
            ?.trim()
            .orEmpty()
        if (replyText.isEmpty()) return

        val pending = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                val store = VestenStore(context)
                val token = store.token ?: return@launch
                val ring = store.loadKeyRing() ?: return@launch
                val api = VestenApi()
                api.token = token
                val convs = api.conversations()
                val conv = convs.firstOrNull { it.id == conversationId } ?: return@launch
                val convKey = vestenUnwrapKeyFor(conv.wrappedKey, ring.boxPublicKey, ring.boxPrivateKey)
                val env = vestenEncryptMessage(convKey, replyText)
                api.sendMessage(conversationId, vestenNewId(), env.ciphertext, env.nonce, null)
                NotificationHelper.cancelConversation(context, conversationId)
            } catch (_: Throwable) {
            } finally {
                pending.finish()
            }
        }
    }
}
