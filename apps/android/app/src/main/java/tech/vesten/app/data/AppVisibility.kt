package tech.vesten.app.data

object AppVisibility {
    @Volatile
    var inForeground: Boolean = false

    @Volatile
    var activeConversationId: String? = null

    @Volatile
    var wsConnected: Boolean = false
}
