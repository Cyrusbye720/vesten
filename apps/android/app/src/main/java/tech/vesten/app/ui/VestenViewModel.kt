package tech.vesten.app.ui

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.core.content.FileProvider
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.WebSocket
import tech.vesten.app.R
import tech.vesten.app.BuildConfig
import tech.vesten.app.data.AndroidUpdater
import tech.vesten.app.data.AppVisibility
import tech.vesten.app.data.UpdateOutcome
import tech.vesten.app.data.UpdateProgress
import tech.vesten.app.data.BlockedUserDto
import tech.vesten.app.data.CachedOutboxItem
import tech.vesten.app.data.ChatCache
import tech.vesten.app.data.MediaCache
import tech.vesten.app.data.ConversationMemberView
import tech.vesten.app.data.ConversationView
import tech.vesten.app.data.CrewInviteItemDto
import tech.vesten.app.data.CrewInvitePreviewDto
import tech.vesten.app.data.EmailStatusDto
import tech.vesten.app.data.FriendRequestDto
import tech.vesten.app.data.FriendView
import tech.vesten.app.data.LookupUserDto
import tech.vesten.app.data.MessageView
import tech.vesten.app.data.MomentAttachmentView
import tech.vesten.app.data.MomentCommentView
import tech.vesten.app.data.MomentView
import tech.vesten.app.data.MomentWarmView
import tech.vesten.app.data.NotificationHelper
import tech.vesten.app.data.NotificationItemDto
import tech.vesten.app.data.PlanView
import tech.vesten.app.data.RawMessageDto
import tech.vesten.app.data.ReactionView
import tech.vesten.app.data.SavedAccountDto
import tech.vesten.app.data.SecurityEventDto
import tech.vesten.app.data.SessionItemDto
import tech.vesten.app.data.UpdateInfoDto
import tech.vesten.app.data.UserSettingsDto
import tech.vesten.app.data.VestenApi
import tech.vesten.app.data.VestenStore
import tech.vesten.app.data.VestenWidgetProvider
import tech.vesten.app.ui.theme.ChatThemeSpec
import tech.vesten.app.ui.theme.MessageStylePrefs
import tech.vesten.app.ui.theme.VestenThemePresets
import tech.vesten.app.ui.theme.VestenThemeSpec
import uniffi.vesten_core.CipherEnvelope
import uniffi.vesten_core.DecryptedCrewMeta
import uniffi.vesten_core.DecryptedMomentContent
import uniffi.vesten_core.DecryptedPlan
import uniffi.vesten_core.KeyRing
import uniffi.vesten_core.MomentAttachment
import uniffi.vesten_core.ProfileData
import uniffi.vesten_core.vestenBuildPlanIcs
import uniffi.vesten_core.vestenCreateKeyRing
import uniffi.vesten_core.vestenDecryptBlob
import uniffi.vesten_core.vestenDecryptComment
import uniffi.vesten_core.vestenDecryptCrewMeta
import uniffi.vesten_core.vestenDecryptMessage
import uniffi.vesten_core.vestenDecryptMoment
import uniffi.vesten_core.vestenDecryptPlan
import uniffi.vesten_core.vestenDecryptProfile
import uniffi.vesten_core.vestenDecryptReaction
import uniffi.vesten_core.vestenDecryptRsvp
import uniffi.vesten_core.vestenDecryptWarm
import uniffi.vesten_core.vestenDeriveMaster
import uniffi.vesten_core.vestenEncryptBlob
import uniffi.vesten_core.vestenEncryptComment
import uniffi.vesten_core.vestenEncryptCrewMeta
import uniffi.vesten_core.vestenEncryptMediaMessage
import uniffi.vesten_core.vestenEncryptMessage
import uniffi.vesten_core.vestenEncryptMoment
import uniffi.vesten_core.vestenEncryptPlan
import uniffi.vesten_core.vestenEncryptProfile
import uniffi.vesten_core.vestenEncryptReaction
import uniffi.vesten_core.vestenEncryptRsvp
import uniffi.vesten_core.vestenEncryptText
import uniffi.vesten_core.vestenEncryptWarm
import uniffi.vesten_core.vestenGenerateRecoveryKit
import uniffi.vesten_core.vestenHashRecoveryCode
import uniffi.vesten_core.vestenIsNewerVersion
import uniffi.vesten_core.vestenNewConversationKey
import uniffi.vesten_core.vestenNewId
import uniffi.vesten_core.vestenNewSalt
import uniffi.vesten_core.vestenRecoverKeyRing
import uniffi.vesten_core.vestenSafetyNumber
import uniffi.vesten_core.vestenUnwrapCrewInvite
import uniffi.vesten_core.vestenUnwrapKeyFor
import uniffi.vesten_core.vestenUnwrapKeyRing
import uniffi.vesten_core.vestenWrapCrewInvite
import uniffi.vesten_core.vestenWrapKeyFor
import uniffi.vesten_core.vestenWrapKeyRing
import java.io.ByteArrayOutputStream
import java.io.File

data class PendingAttachment(
    val name: String,
    val mime: String,
    val kind: String,
    val bytes: ByteArray,
)

data class UiState(
    val initialized: Boolean = false,
    val signedIn: Boolean = false,
    val busy: Boolean = false,
    val error: String? = null,
    val banner: String? = null,
    val userId: String = "",
    val handle: String = "",
    val handleChangeAllowedAt: String? = null,
    val avatarMediaId: String? = null,
    val myAvatarBytes: ByteArray? = null,
    val displayName: String = "",
    val bio: String = "",
    val status: String = "",
    val createdAt: String = "",
    val settings: UserSettingsDto = UserSettingsDto(),
    val stepUpActive: Boolean = false,
    val recoveryCodes: List<String> = emptyList(),
    val friends: List<FriendView> = emptyList(),
    val incoming: List<FriendRequestDto> = emptyList(),
    val outgoing: List<FriendRequestDto> = emptyList(),
    val lookupResult: LookupUserDto? = null,
    val lookupSearched: Boolean = false,
    val blocks: List<BlockedUserDto> = emptyList(),
    val conversations: List<ConversationView> = emptyList(),
    val activeConversationId: String? = null,
    val messages: List<MessageView> = emptyList(),
    val messagesNextToken: String? = null,
    val moments: List<MomentView> = emptyList(),
    val momentsNextToken: String? = null,
    val archivedMoments: List<MomentView> = emptyList(),
    val plans: List<PlanView> = emptyList(),
    val notifications: List<NotificationItemDto> = emptyList(),
    val sessions: List<SessionItemDto> = emptyList(),
    val securityEvents: List<SecurityEventDto> = emptyList(),
    val emailStatus: EmailStatusDto? = null,
    val emailBusy: Boolean = false,
    val emailError: String? = null,
    val emailNotice: String? = null,
    val emailSentSeq: Int = 0,
    val emailVerifiedSeq: Int = 0,
    val crewInvites: List<CrewInviteItemDto> = emptyList(),
    val latestInviteLink: String? = null,
    val invitePreview: CrewInvitePreviewDto? = null,
    val invitePreviewName: String = "",
    val invitePreviewSecret: String = "",
    val invitePreviewToken: String = "",
    val safetyNumbers: List<String> = emptyList(),
    val safetyPeerHandle: String = "",
    val mediaCache: Map<String, ByteArray> = emptyMap(),
    val avatarCache: Map<String, ByteArray> = emptyMap(),
    val unreadNotifications: Int = 0,
    val unreadChats: Int = 0,
    val savedAccounts: List<SavedAccountDto> = emptyList(),
    val connected: Boolean = false,
    val isSyncing: Boolean = false,
    val refreshRateSec: Int = 2,
    val handleAvailable: Boolean? = null,
    val handleReason: String? = null,
    val recoveryResetToken: String? = null,
    val recoveryWrappedBackup: String? = null,
    val recoveryHandle: String = "",
    val updateAvailable: UpdateInfoDto? = null,
    val updateProgress: UpdateProgress? = null,
    val updateDownloading: Boolean = false,
    val typingUsers: Map<String, Long> = emptyMap(),
    val activeThemeId: String = VestenThemePresets.SYSTEM_ID,
    val customThemes: List<VestenThemeSpec> = emptyList(),
    val bubbleStyle: MessageStylePrefs = MessageStylePrefs(),
    val chatThemes: Map<String, ChatThemeSpec> = emptyMap(),
    val pinEnabled: Boolean = false,
    val pinLocked: Boolean = false,
    val pinError: String? = null,
    val signedOutNotice: String? = null,
)

class VestenViewModel : ViewModel() {
    private val api = VestenApi("https://vesten.tech")
    private var store: VestenStore? = null
    private var chatCache: ChatCache? = null
    private var mediaCacheStore: MediaCache? = null
    private var appContext: Context? = null
    private var ring: KeyRing? = null
    private var ws: WebSocket? = null
    private var wsJob: Job? = null
    private var syncJob: Job? = null
    private var refreshInFlight = false
    private var refreshQueued = false
    private var flushingOutbox = false
    private val outbox = mutableListOf<CachedOutboxItem>()
    private var pendingInstallAfterPermission = false
    private val inFlightMediaLock = Any()
    private val inFlightMedia = mutableSetOf<String>()
    private val messagesLock = Any()
    private val messagesByConv = linkedMapOf<String, List<MessageView>>()
    private val _state = MutableStateFlow(UiState())
    val state: StateFlow<UiState> = _state.asStateFlow()

    private fun readMessages(conversationId: String): List<MessageView> =
        synchronized(messagesLock) { messagesByConv[conversationId].orEmpty() }

    private fun writeMessages(conversationId: String, messages: List<MessageView>) {
        synchronized(messagesLock) { messagesByConv[conversationId] = messages }
    }

    private fun snapshotMessages(): Map<String, List<MessageView>> =
        synchronized(messagesLock) { messagesByConv.toMap() }

    private fun clearMessages() {
        synchronized(messagesLock) { messagesByConv.clear() }
    }

    fun attach(context: Context) {
        if (appContext != null) return
        appContext = context.applicationContext
        val secureStore = VestenStore(context.applicationContext)
        val cache = ChatCache(context.applicationContext)
        store = secureStore
        chatCache = cache
        mediaCacheStore = MediaCache(context.applicationContext)
        api.onUnauthorized = {
            viewModelScope.launch {
                handleSessionRevoked()
            }
        }
        val themeId = secureStore.activeThemeId
        val customThemes = secureStore.loadCustomThemes()
        val bubbleStyle = secureStore.loadMessageStyle()
        val chatThemes = secureStore.loadChatThemes()
        val refreshRateSec = secureStore.refreshRateSec
        val savedToken = secureStore.token
        val savedRing = secureStore.loadKeyRing()
        if (savedToken != null && savedRing != null) {
            api.token = savedToken
            ring = savedRing
            val savedUid = secureStore.userId.orEmpty()
            val (cachedConvs, cachedMsgs, cachedMoments) = cache.loadAll(savedUid)
            val cachedProfile = cache.loadProfile(savedUid)
            val cachedFriends = cache.loadFriends(savedUid)
            synchronized(messagesLock) {
                synchronized(messagesLock) {
                    messagesByConv.clear()
                    messagesByConv.putAll(cachedMsgs)
                }
            }
            outbox.clear()
            outbox.addAll(cache.loadOutbox(savedUid))
            val hasPin = secureStore.hasPin()
            val savedHandle = secureStore.handle.orEmpty()
            _state.value = _state.value.copy(
                initialized = true,
                signedIn = true,
                userId = savedUid,
                handle = savedHandle,
                displayName = cachedProfile?.first?.ifBlank { savedHandle } ?: savedHandle,
                bio = cachedProfile?.second.orEmpty(),
                status = cachedProfile?.third.orEmpty(),
                friends = cachedFriends,
                conversations = cachedConvs,
                moments = cachedMoments,
                unreadChats = cachedConvs.sumOf { it.unread },
                activeThemeId = themeId,
                customThemes = customThemes,
                bubbleStyle = bubbleStyle,
                chatThemes = chatThemes,
                refreshRateSec = refreshRateSec,
                pinEnabled = hasPin,
                pinLocked = hasPin,
            )
            refreshAll()
            startRealtime()
            startSyncLoop()
            syncFcmToken()
        } else {
            _state.value = _state.value.copy(
                initialized = true,
                signedIn = false,
                activeThemeId = themeId,
                customThemes = customThemes,
                bubbleStyle = bubbleStyle,
                chatThemes = chatThemes,
                refreshRateSec = refreshRateSec,
                pinEnabled = secureStore.hasPin(),
                pinLocked = false,
            )
        }
        checkForUpdates()
    }

    fun shouldPromptNotifications(): Boolean {
        val s = store ?: return false
        if (s.notifPrompted) return false
        s.notifPrompted = true
        return true
    }

    fun clearError() { _state.value = _state.value.copy(error = null) }
    fun clearBanner() { _state.value = _state.value.copy(banner = null) }
    fun clearSignedOutNotice() { _state.value = _state.value.copy(signedOutNotice = null) }

    private fun handleSessionRevoked() {
        if (!_state.value.signedIn || api.token == null) return
        val uid = _state.value.userId
        val themeId = _state.value.activeThemeId
        val themes = _state.value.customThemes
        ws?.close(1000, "revoked")
        wsJob?.cancel()
        syncJob?.cancel()
        AppVisibility.wsConnected = false
        AppVisibility.activeConversationId = null
        api.token = null
        ring = null
        clearMessages()
        pendingMedia.clear()
        outbox.clear()
        chatCache?.clearUser(uid)
        mediaCacheStore?.clear()
        store?.clearSession()
        _state.value = UiState(
            initialized = true,
            signedIn = false,
            updateAvailable = _state.value.updateAvailable,
            activeThemeId = themeId,
            customThemes = themes,
            signedOutNotice = "Your session ended because your password was changed or this device was signed out. Sign in again to continue.",
        )
    }
    fun dismissRecoveryCodes() { _state.value = _state.value.copy(recoveryCodes = emptyList()) }
    fun clearSafetyNumbers() { _state.value = _state.value.copy(safetyNumbers = emptyList(), safetyPeerHandle = "") }
    fun clearLookup() { _state.value = _state.value.copy(lookupResult = null, lookupSearched = false) }
    fun clearInvitePreview() { _state.value = _state.value.copy(invitePreview = null, invitePreviewName = "", invitePreviewSecret = "", invitePreviewToken = "") }
    fun clearInviteLink() { _state.value = _state.value.copy(latestInviteLink = null) }
    fun clearActiveConversation(expectedId: String? = null) {
        _state.update { current ->
            if (expectedId == null || current.activeConversationId == expectedId) {
                AppVisibility.activeConversationId = null
                current.copy(activeConversationId = null)
            } else current
        }
    }

    fun setAppForeground(inForeground: Boolean) {
        AppVisibility.inForeground = inForeground
        if (inForeground) {
            onAppResumed()
            if (_state.value.signedIn) {
                _state.value.activeConversationId?.let { refreshActiveConversation(it) }
                refreshAll()
                startRealtime()
                startSyncLoop()
                syncFcmToken()
            }
        } else {
            syncJob?.cancel()
        }
    }

    fun setRefreshRate(seconds: Int) {
        val clamped = seconds.coerceIn(2, 15)
        store?.refreshRateSec = clamped
        _state.value = _state.value.copy(refreshRateSec = clamped)
        if (_state.value.signedIn && AppVisibility.inForeground) {
            startSyncLoop()
        }
    }

    private fun syncFcmToken() {
        val ctx = appContext ?: return
        if (!_state.value.signedIn) return
        val secureStore = store ?: return
        secureStore.fcmToken?.let { cached ->
            viewModelScope.launch(Dispatchers.IO) {
                runCatching { api.registerFcmToken(cached) }
            }
        }
        viewModelScope.launch(Dispatchers.IO) {
            try {
                if (FirebaseApp.getApps(ctx).isEmpty()) return@launch
                val tokenTask = FirebaseMessaging.getInstance().token
                tokenTask.addOnCompleteListener { task ->
                    try {
                        if (!task.isSuccessful) return@addOnCompleteListener
                        val fresh = task.result?.takeIf { it.isNotBlank() } ?: return@addOnCompleteListener
                        runCatching { secureStore.fcmToken = fresh }
                        if (_state.value.signedIn) {
                            viewModelScope.launch(Dispatchers.IO) {
                                runCatching { api.registerFcmToken(fresh) }
                            }
                        }
                    } catch (_: Throwable) {
                    }
                }
                tokenTask.addOnFailureListener { }
            } catch (_: Throwable) {
            }
        }
    }

    fun checkHandleAvailable(raw: String) {
        val clean = raw.trim().trimStart('@').lowercase()
        if (clean.length < 3) {
            _state.value = _state.value.copy(handleAvailable = null, handleReason = null)
            return
        }
        viewModelScope.launch {
            runCatching {
                val res = api.handleAvailable(clean)
                _state.value = _state.value.copy(handleAvailable = res.available, handleReason = res.reason)
            }
        }
    }

    fun selectTheme(themeId: String) {
        val clean = themeId.ifBlank { VestenThemePresets.SYSTEM_ID }
        store?.activeThemeId = clean
        _state.value = _state.value.copy(activeThemeId = clean)
    }

    fun saveCustomTheme(theme: VestenThemeSpec, activate: Boolean = true) {
        val existing = _state.value.customThemes.toMutableList()
        val idx = existing.indexOfFirst { it.id == theme.id }
        if (idx >= 0) existing[idx] = theme else existing.add(theme)
        store?.saveCustomThemes(existing)
        val nextActive = if (activate) theme.id else _state.value.activeThemeId
        if (activate) store?.activeThemeId = theme.id
        _state.value = _state.value.copy(customThemes = existing, activeThemeId = nextActive)
    }

    fun deleteCustomTheme(themeId: String) {
        val remaining = _state.value.customThemes.filterNot { it.id == themeId }
        store?.saveCustomThemes(remaining)
        val nextActive = if (_state.value.activeThemeId == themeId) VestenThemePresets.SYSTEM_ID else _state.value.activeThemeId
        if (nextActive != _state.value.activeThemeId) store?.activeThemeId = nextActive
        _state.value = _state.value.copy(customThemes = remaining, activeThemeId = nextActive)
    }

    fun updateBubbleStyle(style: MessageStylePrefs) {
        store?.saveMessageStyle(style)
        _state.value = _state.value.copy(bubbleStyle = style)
    }

    fun updateChatTheme(conversationId: String, spec: ChatThemeSpec?) {
        val next = _state.value.chatThemes.toMutableMap()
        if (spec == null) next.remove(conversationId) else next[conversationId] = spec
        store?.saveChatThemes(next)
        _state.value = _state.value.copy(chatThemes = next)
    }

    fun reportUser(targetUserId: String, reason: String, details: String) {
        viewModelScope.launch {
            runCatching { api.reportUser(targetUserId, reason, details) }
                .onSuccess { _state.value = _state.value.copy(banner = "Report submitted.") }
                .onFailure { _state.value = _state.value.copy(error = it.message ?: "Could not submit report.") }
        }
    }

    fun updateDisappearTimer(conversationId: String, seconds: Int) {
        viewModelScope.launch {
            runCatching { api.updateConversationSettings(conversationId, seconds) }
                .onSuccess {
                    _state.value = _state.value.copy(
                        conversations = _state.value.conversations.map {
                            if (it.id == conversationId) it.copy(disappearSeconds = seconds) else it
                        },
                        banner = if (seconds == 0) "Disappearing messages turned off." else "Disappearing timer updated.",
                    )
                }
                .onFailure { _state.value = _state.value.copy(error = it.message ?: "Could not update timer.") }
        }
    }

    fun updateChatPrivacy(
        conversationId: String,
        readReceiptsEnabled: Boolean? = null,
        typingVisible: Boolean? = null,
    ) {
        viewModelScope.launch {
            runCatching {
                api.updateConversationPrivacy(conversationId, readReceiptsEnabled, typingVisible)
            }.onSuccess {
                _state.value = _state.value.copy(
                    conversations = _state.value.conversations.map {
                        if (it.id == conversationId) {
                            it.copy(
                                myReadReceiptsEnabled = readReceiptsEnabled ?: it.myReadReceiptsEnabled,
                                myTypingVisible = typingVisible ?: it.myTypingVisible,
                            )
                        } else it
                    },
                )
            }
        }
    }

    fun pinMessage(conversationId: String, messageId: String?) {
        viewModelScope.launch {
            runCatching { api.pinMessage(conversationId, messageId) }
                .onSuccess {
                    _state.value = _state.value.copy(
                        conversations = _state.value.conversations.map {
                            if (it.id == conversationId) it.copy(pinnedMessageId = messageId) else it
                        },
                        banner = if (messageId != null) "Message pinned." else "Message unpinned.",
                    )
                }
        }
    }

    fun sendStickerMessage(conversationId: String, pngBytes: ByteArray, label: String) {
        val conv = _state.value.conversations.firstOrNull { it.id == conversationId } ?: return
        viewModelScope.launch {
            runCatching {
                val enc = vestenEncryptBlob(conv.keyB64, pngBytes)
                val mediaId = api.uploadMedia(enc, conversationId)
                val msgId = vestenNewId()
                val env = vestenEncryptMediaMessage(conv.keyB64, "", mediaId, label, "image/png", "sticker", pngBytes.size.toULong())
                api.sendMessage(conversationId, msgId, env.ciphertext, env.nonce, null)
                refreshActiveConversation(conversationId)
            }.onFailure {
                _state.value = _state.value.copy(error = it.message ?: "Could not send sticker.")
            }
        }
    }

    fun approveQrCode(code: String) {
        val currentRing = ring ?: return
        viewModelScope.launch {
            runCatching {
                val lookup = api.lookupQr(code)
                val tempKey = vestenNewConversationKey()
                val ringJson = "{\"boxPublicKey\":\"${currentRing.boxPublicKey}\",\"boxPrivateKey\":\"${currentRing.boxPrivateKey}\",\"signPublicKey\":\"${currentRing.signPublicKey}\",\"signPrivateKey\":\"${currentRing.signPrivateKey}\",\"profileKey\":\"${currentRing.profileKey}\"}"
                val enc = vestenEncryptText(tempKey, ringJson)
                val wrappedKey = vestenWrapKeyFor(tempKey, lookup.pubBox)
                val sealed = "{\"k\":\"$wrappedKey\",\"n\":\"${enc.nonce}\",\"c\":\"${enc.ciphertext}\"}"
                api.approveQr(lookup.requestId, sealed)
                lookup.deviceLabel
            }.onSuccess { label ->
                _state.value = _state.value.copy(banner = "Linked $label.")
            }.onFailure {
                _state.value = _state.value.copy(error = it.message ?: "Could not link device.")
            }
        }
    }

    fun signIn(handleInput: String, password: String) {
        val cleanHandle = handleInput.trim().trimStart('@').lowercase()
        if (cleanHandle.isEmpty() || password.isEmpty()) {
            _state.value = _state.value.copy(error = "Enter your handle and password.")
            return
        }
        viewModelScope.launch {
            _state.value = _state.value.copy(busy = true, error = null)
            runCatching {
                val salt = api.prelogin(cleanHandle)
                val derived = vestenDeriveMaster(password, salt)
                val previousIp = store?.lastLoginIpFor(cleanHandle)
                val auth = api.login(cleanHandle, derived.authKey, previousIp)
                auth.clientIp?.takeIf { it.isNotBlank() }?.let { ip ->
                    store?.setLastLoginIpFor(cleanHandle, ip)
                    store?.setLastLoginIpFor(auth.user.handle, ip)
                }
                val token = auth.token ?: error("Missing session token")
                val backup = auth.keyBackup ?: error("Missing key backup")
                val unlockedRing = vestenUnwrapKeyRing(backup, derived.wrapKey)
                persistSession(token, auth.user.id, auth.user.handle, unlockedRing)
                val (cachedConvs, cachedMsgs, cachedMoments) = chatCache?.loadAll(auth.user.id)
                    ?: Triple(emptyList(), emptyMap(), emptyList())
                synchronized(messagesLock) {
                    messagesByConv.clear()
                    messagesByConv.putAll(cachedMsgs)
                }
                _state.value = _state.value.copy(
                    signedIn = true,
                    busy = false,
                    userId = auth.user.id,
                    handle = auth.user.handle,
                    conversations = cachedConvs,
                    moments = cachedMoments,
                    unreadChats = cachedConvs.sumOf { it.unread },
                )
                refreshAll()
                startRealtime()
                startSyncLoop()
                syncFcmToken()
            }.onFailure { err ->
                _state.value = _state.value.copy(busy = false, error = err.message ?: "Sign in failed.")
            }
        }
    }

    fun register(handleInput: String, displayName: String, password: String) {
        val cleanHandle = handleInput.trim().trimStart('@').lowercase()
        if (cleanHandle.length < 3 || password.length < 10) {
            _state.value = _state.value.copy(error = "Pick a handle (3+ chars) and password (10+ chars).")
            return
        }
        viewModelScope.launch {
            _state.value = _state.value.copy(busy = true, error = null)
            runCatching {
                val salt = vestenNewSalt()
                val derived = vestenDeriveMaster(password, salt)
                val newRing = vestenCreateKeyRing()
                val keyBackup = vestenWrapKeyRing(newRing, derived.wrapKey)
                val profileEnv = vestenEncryptProfile(newRing.profileKey, ProfileData(displayName.ifBlank { cleanHandle }, "", ""))
                val selfWrapped = vestenWrapKeyFor(newRing.profileKey, newRing.boxPublicKey)
                val kit = vestenGenerateRecoveryKit(newRing)
                val auth = api.register(
                    cleanHandle, derived.authKey, salt, newRing.boxPublicKey, newRing.signPublicKey,
                    keyBackup, profileEnv.ciphertext, profileEnv.nonce, selfWrapped, kit.entries,
                )
                val token = auth.token ?: error("Missing session token")
                persistSession(token, auth.user.id, auth.user.handle, newRing)
                _state.value = _state.value.copy(
                    signedIn = true, busy = false, userId = auth.user.id, handle = auth.user.handle,
                    displayName = displayName.ifBlank { cleanHandle }, recoveryCodes = kit.codes,
                )
                refreshAll()
                startRealtime()
                syncFcmToken()
            }.onFailure { err ->
                _state.value = _state.value.copy(busy = false, error = err.message ?: "Sign up failed.")
            }
        }
    }

    fun startRecovery(handleInput: String, code: String) {
        val clean = handleInput.trim().trimStart('@').lowercase()
        viewModelScope.launch {
            _state.value = _state.value.copy(busy = true, error = null)
            runCatching {
                val hash = vestenHashRecoveryCode(code)
                val res = api.recoveryStart(clean, hash)
                _state.value = _state.value.copy(
                    busy = false, recoveryResetToken = res.resetToken,
                    recoveryWrappedBackup = res.wrappedBackup, recoveryHandle = clean,
                )
            }.onFailure { err ->
                _state.value = _state.value.copy(busy = false, error = err.message ?: "Invalid handle or recovery code.")
            }
        }
    }

    fun completeRecovery(code: String, newPassword: String) {
        val resetToken = _state.value.recoveryResetToken ?: return
        val wrapped = _state.value.recoveryWrappedBackup ?: return
        if (newPassword.length < 10) {
            _state.value = _state.value.copy(error = "Password must be at least 10 characters.")
            return
        }
        viewModelScope.launch {
            _state.value = _state.value.copy(busy = true, error = null)
            runCatching {
                val recoveredRing = vestenRecoverKeyRing(wrapped, code)
                val salt = vestenNewSalt()
                val derived = vestenDeriveMaster(newPassword, salt)
                val backup = vestenWrapKeyRing(recoveredRing, derived.wrapKey)
                val kit = vestenGenerateRecoveryKit(recoveredRing)
                val auth = api.recoveryComplete(resetToken, derived.authKey, salt, backup, kit.entries)
                val token = auth.token ?: error("Missing session token")
                persistSession(token, auth.user.id, auth.user.handle, recoveredRing)
                _state.value = _state.value.copy(
                    busy = false, signedIn = true, userId = auth.user.id, handle = auth.user.handle,
                    recoveryResetToken = null, recoveryWrappedBackup = null, recoveryCodes = kit.codes,
                )
                refreshAll()
                startRealtime()
                syncFcmToken()
            }.onFailure { err ->
                _state.value = _state.value.copy(busy = false, error = err.message ?: "Recovery failed.")
            }
        }
    }

    fun requestEmailReset(address: String) {
        viewModelScope.launch {
            _state.value = _state.value.copy(busy = true, error = null)
            runCatching {
                api.requestEmailReset(address.trim())
                _state.value = _state.value.copy(busy = false, banner = "If that verified email is linked, a reset link was sent.")
            }.onFailure { err ->
                _state.value = _state.value.copy(busy = false, error = err.message ?: "Could not request reset.")
            }
        }
    }

    fun signOut() {
        val uid = _state.value.userId
        val themeId = _state.value.activeThemeId
        val themes = _state.value.customThemes
        val fcm = store?.fcmToken
        viewModelScope.launch {
            if (!fcm.isNullOrBlank()) {
                api.unregisterFcmToken(fcm)
            }
            api.logout()
            ws?.close(1000, "logout")
            wsJob?.cancel()
            syncJob?.cancel()
            AppVisibility.wsConnected = false
            AppVisibility.activeConversationId = null
            api.token = null
            ring = null
            clearMessages()
            pendingMedia.clear()
            outbox.clear()
            chatCache?.clearUser(uid)
            chatCache?.clearAll()
            mediaCacheStore?.clear()
            store?.clearSession()
            _state.value = UiState(
                initialized = true,
                signedIn = false,
                updateAvailable = _state.value.updateAvailable,
                activeThemeId = themeId,
                customThemes = themes,
            )
        }
    }

    fun refreshAll() {
        val currentRing = ring ?: return
        if (refreshInFlight) {
            refreshQueued = true
            return
        }
        refreshInFlight = true
        _state.value = _state.value.copy(isSyncing = true)
        viewModelScope.launch {
            try {
                runCatching {
                    val result = withContext(Dispatchers.IO) {
                        val (me, friendsResp, rawConvs, momentsPage, rawPlans, notifsPair) = coroutineScope {
                            val meDef = async { api.me() }
                            val friendsDef = async { api.friends() }
                            val convsDef = async { api.conversations() }
                            val momentsDef = async { api.moments(30) }
                            val plansDef = async { api.plans() }
                            val notifsDef = async { api.notifications() }
                            SyncBundle(
                                me = meDef.await(),
                                friends = friendsDef.await(),
                                convs = convsDef.await(),
                                moments = momentsDef.await(),
                                plans = plansDef.await(),
                                notifs = notifsDef.await(),
                            )
                        }
                        val myProfile = me.profile?.let {
                            runCatching { vestenDecryptProfile(currentRing.profileKey, CipherEnvelope(it.ciphertext, it.nonce)) }.getOrNull()
                        }
                        val friendViews = friendsResp.friends.map { f ->
                            if (f.needsMyKey) {
                                runCatching {
                                    val wrapped = vestenWrapKeyFor(currentRing.profileKey, f.pubBox)
                                    api.shareProfileKey(f.id, wrapped)
                                }
                            }
                            var fKey: String? = null
                            val profile = if (f.wrappedKey != null && f.profile != null) {
                                runCatching {
                                    fKey = vestenUnwrapKeyFor(f.wrappedKey, currentRing.boxPublicKey, currentRing.boxPrivateKey)
                                    vestenDecryptProfile(fKey!!, CipherEnvelope(f.profile.ciphertext, f.profile.nonce))
                                }.getOrNull()
                            } else null
                            FriendView(
                                id = f.id, handle = f.handle,
                                displayName = profile?.displayName?.ifBlank { f.handle } ?: f.handle,
                                bio = profile?.bio.orEmpty(), status = profile?.status.orEmpty(),
                                pubBox = f.pubBox, pubSign = f.pubSign, online = f.online,
                                lastSeenAt = f.lastSeenAt,
                                innerCircle = f.innerCircle, avatarMediaId = f.avatarMediaId, profileKeyB64 = fKey,
                            )
                        }
                        val friendMap = friendViews.associateBy { it.id }
                        val convViews = rawConvs.mapNotNull { c ->
                            val key = runCatching { vestenUnwrapKeyFor(c.wrappedKey, currentRing.boxPublicKey, currentRing.boxPrivateKey) }.getOrNull()
                                ?: return@mapNotNull null
                            val other = c.members.firstOrNull { it.id != me.id }
                            val meta = if (c.type == "crew" && c.meta != null) {
                                runCatching { vestenDecryptCrewMeta(key, CipherEnvelope(c.meta.ciphertext, c.meta.nonce)) }.getOrNull()
                            } else null
                            val title = if (c.type == "crew") meta?.name?.ifBlank { "Crew" } ?: "Crew"
                            else other?.let { friendMap[it.id]?.displayName ?: "@${it.handle}" } ?: "Direct message"
                            val preview = c.lastMessage?.let { lm ->
                                if (lm.deleted) "Message removed"
                                else if (lm.ciphertext != null && lm.nonce != null) {
                                    runCatching {
                                        val p = vestenDecryptMessage(key, CipherEnvelope(lm.ciphertext, lm.nonce))
                                        if (p.kind == "media") "Shared ${p.mediaKind ?: "media"}" else p.text
                                    }.getOrDefault("Encrypted message")
                                } else ""
                            } ?: "Start a conversation"
                            val memberViews = c.members.map {
                                ConversationMemberView(
                                    id = it.id,
                                    handle = it.handle,
                                    role = it.role,
                                    online = it.online,
                                    lastSeenAt = it.lastSeenAt,
                                    lastReadAt = it.lastReadAt,
                                )
                            }
                            ConversationView(
                                id = c.id, type = c.type, role = c.role, keyB64 = key, title = title,
                                note = meta?.note.orEmpty(),
                                subtitle = if (c.type == "crew") "${c.members.size} members" else "@${other?.handle.orEmpty()}",
                                preview = preview, unread = c.unread, online = other?.online ?: false,
                                otherUserId = other?.id,
                                otherLastSeenAt = other?.lastSeenAt,
                                peerLastReadAt = computePeerLastReadAt(memberViews, me.id),
                                disappearSeconds = c.disappearSeconds,
                                pinnedMessageId = c.pinnedMessageId,
                                myReadReceiptsEnabled = c.myReadReceiptsEnabled,
                                myTypingVisible = c.myTypingVisible,
                                myWallpaperMediaId = c.myWallpaperMediaId,
                                members = memberViews,
                            )
                        }
                        val momentViews = decryptMoments(momentsPage.items, currentRing)
                        val convMap = convViews.associateBy { it.id }
                        val planViews = rawPlans.mapNotNull { p ->
                            val conv = convMap[p.conversationId] ?: return@mapNotNull null
                            val data = runCatching { vestenDecryptPlan(conv.keyB64, CipherEnvelope(p.ciphertext, p.nonce)) }.getOrNull()
                                ?: return@mapNotNull null
                            var myRsvp: String? = null
                            var going = 0
                            var maybe = 0
                            var cant = 0
                            p.rsvps.forEach { r ->
                                val s = runCatching { vestenDecryptRsvp(conv.keyB64, CipherEnvelope(r.ciphertext, r.nonce)) }.getOrNull()
                                when (s) {
                                    "going" -> going += 1
                                    "maybe" -> maybe += 1
                                    "cant" -> cant += 1
                                }
                                if (r.userId == me.id) myRsvp = s
                            }
                            PlanView(p.id, p.conversationId, conv.title, conv.keyB64, data.title, data.startsAt, data.location, data.notes, myRsvp, going, maybe, cant)
                        }
                        DecryptedRefresh(
                            me = me,
                            myProfile = myProfile,
                            friendsResp = friendsResp,
                            friendViews = friendViews,
                            convViews = convViews,
                            momentViews = momentViews,
                            momentsNextToken = momentsPage.nextPageToken,
                            planViews = planViews,
                            notifs = notifsPair.first,
                            unreadNotifs = notifsPair.second,
                        )
                    }
                    _state.update { current ->
                        current.copy(
                            userId = result.me.id, handle = result.me.handle,
                            handleChangeAllowedAt = result.me.handleChangeAllowedAt,
                            avatarMediaId = result.me.avatarMediaId,
                            displayName = result.myProfile?.displayName?.ifBlank { result.me.handle } ?: result.me.handle,
                            bio = result.myProfile?.bio.orEmpty(), status = result.myProfile?.status.orEmpty(),
                            createdAt = result.me.createdAt, settings = result.me.settings, stepUpActive = result.me.stepUp,
                            friends = result.friendViews, incoming = result.friendsResp.incoming, outgoing = result.friendsResp.outgoing,
                            conversations = result.convViews, moments = result.momentViews, momentsNextToken = result.momentsNextToken,
                            plans = result.planViews, notifications = result.notifs, unreadNotifications = result.unreadNotifs,
                            unreadChats = result.convViews.sumOf { it.unread },
                        )
                    }
                    val ctx = appContext
                    if (ctx != null) {
                        store?.cachedUnreadCount = result.convViews.sumOf { it.unread }
                        VestenWidgetProvider.updateAll(ctx)
                    }
                    persistChatCache(
                        userId = result.me.id,
                        conversations = result.convViews,
                        moments = result.momentViews,
                        displayName = result.myProfile?.displayName?.ifBlank { result.me.handle } ?: result.me.handle,
                        bio = result.myProfile?.bio.orEmpty(),
                        status = result.myProfile?.status.orEmpty(),
                        friends = result.friendViews,
                    )
                    flushOutbox()
                    result.me.avatarMediaId?.let { mid -> fetchMediaBlob(mid, currentRing.profileKey, isAvatar = true, ownerId = result.me.id) }
                    result.friendViews.forEach { f ->
                        if (f.avatarMediaId != null && f.profileKeyB64 != null) {
                            fetchMediaBlob(f.avatarMediaId, f.profileKeyB64, isAvatar = true, ownerId = f.id)
                        }
                    }
                    result.momentViews.forEach { m ->
                        m.attachments.forEach { att ->
                            if (att.kind == "image") fetchMediaBlob(att.id, m.postKeyB64, isAvatar = false, ownerId = att.id)
                        }
                    }
                }
            } finally {
                refreshInFlight = false
                _state.value = _state.value.copy(isSyncing = false)
                if (refreshQueued) {
                    refreshQueued = false
                    refreshAll()
                }
            }
        }
    }

    private fun decryptMoments(raw: List<tech.vesten.app.data.RawMomentDto>, currentRing: KeyRing): List<MomentView> =
        raw.mapNotNull { m ->
            val postKey = runCatching { vestenUnwrapKeyFor(m.wrappedKey, currentRing.boxPublicKey, currentRing.boxPrivateKey) }.getOrNull()
                ?: return@mapNotNull null
            val content = runCatching { vestenDecryptMoment(postKey, CipherEnvelope(m.ciphertext, m.nonce)) }.getOrNull()
                ?: return@mapNotNull null
            val comments = m.comments.mapNotNull { cm ->
                val text = runCatching { vestenDecryptComment(postKey, CipherEnvelope(cm.ciphertext, cm.nonce)) }.getOrNull()
                    ?: return@mapNotNull null
                MomentCommentView(cm.id, cm.authorId, cm.authorHandle, text)
            }
            val warms = m.warms.mapNotNull { w ->
                val emoji = runCatching { vestenDecryptWarm(postKey, CipherEnvelope(w.ciphertext, w.nonce)) }.getOrNull() ?: "♥"
                MomentWarmView(w.userId, w.handle, emoji)
            }
            val attachments = content.attachments.map { MomentAttachmentView(it.id, it.name, it.mime, it.kind, it.size.toLong()) }
            MomentView(
                id = m.id, authorId = m.authorId, authorHandle = m.authorHandle, kind = m.kind,
                crewId = m.crewId, audience = content.audience ?: "friends", text = content.text,
                createdAt = m.createdAt, editedAt = m.editedAt, archivedAt = m.archivedAt,
                expiresAt = m.expiresAt, postKeyB64 = postKey, warmedByMe = m.warmedByMe,
                attachments = attachments, warms = warms, comments = comments,
            )
        }

    fun loadMoreMoments() {
        val tok = _state.value.momentsNextToken ?: return
        val currentRing = ring ?: return
        viewModelScope.launch {
            runCatching {
                val page = api.moments(30, archived = false, pageToken = tok)
                val extra = decryptMoments(page.items, currentRing)
                val existingIds = _state.value.moments.map { it.id }.toSet()
                _state.value = _state.value.copy(
                    moments = _state.value.moments + extra.filterNot { it.id in existingIds },
                    momentsNextToken = page.nextPageToken,
                )
            }
        }
    }

    fun loadArchivedMoments() {
        val currentRing = ring ?: return
        viewModelScope.launch {
            runCatching {
                val page = api.moments(40, archived = true)
                _state.value = _state.value.copy(archivedMoments = decryptMoments(page.items, currentRing))
            }
        }
    }

    fun loadAccountSecurityData() {
        viewModelScope.launch {
            runCatching { api.sessions() }.onSuccess { _state.value = _state.value.copy(sessions = it) }
            runCatching { api.securityEvents() }.onSuccess { _state.value = _state.value.copy(securityEvents = it) }
            runCatching { api.emailStatus() }.onSuccess { _state.value = _state.value.copy(emailStatus = it) }
            runCatching { api.blocks() }.onSuccess { _state.value = _state.value.copy(blocks = it) }
        }
    }

    fun fetchMediaBlob(mediaId: String, keyB64: String, isAvatar: Boolean, ownerId: String) {
        if (isAvatar && _state.value.avatarCache.containsKey(ownerId)) return
        if (!isAvatar && _state.value.mediaCache.containsKey(mediaId)) return
        val flightKey = if (isAvatar) "av:$ownerId:$mediaId" else "m:$mediaId"
        val started = synchronized(inFlightMediaLock) { inFlightMedia.add(flightKey) }
        if (!started) return
        viewModelScope.launch {
            try {
                val plain = withContext(Dispatchers.IO) {
                    runCatching {
                        val cached = mediaCacheStore?.get(mediaId)
                        val enc = cached ?: api.downloadMedia(mediaId)
                        if (cached == null) mediaCacheStore?.put(mediaId, enc)
                        vestenDecryptBlob(keyB64, enc)
                    }.getOrNull()
                }
                if (plain != null && plain.isNotEmpty()) {
                    _state.update { current ->
                        if (isAvatar) {
                            current.copy(
                                avatarCache = current.avatarCache + (ownerId to plain),
                                myAvatarBytes = if (ownerId == current.userId) plain else current.myAvatarBytes,
                            )
                        } else {
                            current.copy(mediaCache = current.mediaCache + (mediaId to plain))
                        }
                    }
                }
            } finally {
                synchronized(inFlightMediaLock) { inFlightMedia.remove(flightKey) }
            }
        }
    }

    private fun computePeerLastReadAt(members: List<ConversationMemberView>, myId: String): String? {
        return members
            .asSequence()
            .filter { it.id != myId && !it.lastReadAt.isNullOrBlank() }
            .maxByOrNull { parseIsoMillis(it.lastReadAt) ?: 0L }
            ?.lastReadAt
    }

    private fun mergeMessages(existing: List<MessageView>, serverMessages: List<MessageView>): List<MessageView> {
        val byId = LinkedHashMap<String, MessageView>()
        existing.forEach { byId[it.id] = it }
        serverMessages.forEach { srv ->
            val old = byId[srv.id]
            val delivered = srv.deliveredAt ?: old?.deliveredAt
            byId[srv.id] = if (old != null && srv.kind == "media" && srv.mediaId == null) {
                old.copy(pending = false, failed = false, deliveredAt = delivered)
            } else {
                srv.copy(pending = false, failed = false, deliveredAt = delivered)
            }
        }
        return byId.values.sortedWith(
            compareBy<MessageView> { parseIsoMillis(it.createdAt) ?: Long.MAX_VALUE }.thenBy { it.id },
        )
    }

    private val pendingMedia = mutableMapOf<String, PendingAttachment>()

    fun showLocalError(message: String) {
        _state.update { it.copy(error = message) }
    }

    fun showLocalBanner(message: String) {
        _state.update { it.copy(banner = message) }
    }

    fun downloadAndSaveFile(conversationId: String, mediaId: String, fileName: String, mime: String?) {
        val ctx = appContext ?: return
        val conv = _state.value.conversations.firstOrNull { it.id == conversationId } ?: run {
            showLocalError("Could not open this encrypted chat right now.")
            return
        }
        val cleanName = fileName.substringAfterLast('/').substringAfterLast('\\')
            .ifBlank { "vesten-file" }
            .replace(Regex("[^a-zA-Z0-9._-]"), "_")
        val resolvedMime = mime?.takeIf { it.isNotBlank() } ?: "application/octet-stream"
        showLocalBanner("Downloading $cleanName...")
        viewModelScope.launch {
            val saved = withContext(Dispatchers.IO) {
                runCatching {
                    val bytes = _state.value.mediaCache[mediaId] ?: run {
                        val cached = mediaCacheStore?.get(mediaId)
                        val enc = cached ?: api.downloadMedia(mediaId)
                        if (cached == null) mediaCacheStore?.put(mediaId, enc)
                        val plain = vestenDecryptBlob(conv.keyB64, enc)
                        if (plain.size <= 4 * 1024 * 1024) {
                            _state.update { it.copy(mediaCache = it.mediaCache + (mediaId to plain)) }
                        }
                        plain
                    }
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        val values = ContentValues().apply {
                            put(MediaStore.Downloads.DISPLAY_NAME, cleanName)
                            put(MediaStore.Downloads.MIME_TYPE, resolvedMime)
                            put(MediaStore.Downloads.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/Vesten")
                            put(MediaStore.Downloads.IS_PENDING, 1)
                        }
                        val resolver = ctx.contentResolver
                        val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                            ?: return@runCatching false
                        resolver.openOutputStream(uri)?.use { it.write(bytes) } ?: return@runCatching false
                        values.clear()
                        values.put(MediaStore.Downloads.IS_PENDING, 0)
                        resolver.update(uri, values, null, null)
                        true
                    } else {
                        val dir = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "Vesten").apply { mkdirs() }
                        File(dir, cleanName).writeBytes(bytes)
                        true
                    }
                }.getOrDefault(false)
            }
            if (saved) {
                _state.update { it.copy(banner = "Saved $cleanName to Downloads/Vesten.") }
            } else {
                _state.update { it.copy(error = "Could not download $cleanName.") }
            }
        }
    }

    fun ensureMediaLoaded(conversationId: String, mediaId: String) {
        val conv = _state.value.conversations.firstOrNull { it.id == conversationId } ?: return
        fetchMediaBlob(mediaId, conv.keyB64, isAvatar = false, ownerId = mediaId)
    }

    private fun mediaPreviewLabel(kind: String?): String = when (kind) {
        "image" -> "Photo"
        "video" -> "Video"
        "voice", "audio" -> "Voice note"
        "sticker" -> "Sticker"
        else -> "Shared file"
    }

    fun saveVideoToGallery(bytes: ByteArray, fileName: String, mime: String) {
        val ctx = appContext ?: return
        val safeBase = fileName.substringBeforeLast('.').ifBlank { "vesten-video" }
            .replace(Regex("[^a-zA-Z0-9_-]"), "_")
        val ext = fileName.substringAfterLast('.', "mp4").lowercase()
            .takeIf { it in setOf("mp4", "mov", "webm", "mkv", "m4v", "3gp") } ?: "mp4"
        val resolvedMime = if (mime.startsWith("video/")) mime else "video/mp4"
        viewModelScope.launch {
            val saved = withContext(Dispatchers.IO) {
                runCatching {
                    val values = ContentValues().apply {
                        put(MediaStore.Video.Media.DISPLAY_NAME, "$safeBase.$ext")
                        put(MediaStore.Video.Media.MIME_TYPE, resolvedMime)
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                            put(MediaStore.Video.Media.RELATIVE_PATH, "${Environment.DIRECTORY_MOVIES}/Vesten")
                            put(MediaStore.Video.Media.IS_PENDING, 1)
                        }
                    }
                    val resolver = ctx.contentResolver
                    val uri = resolver.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, values)
                        ?: return@runCatching false
                    resolver.openOutputStream(uri)?.use { it.write(bytes) } ?: return@runCatching false
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        values.clear()
                        values.put(MediaStore.Video.Media.IS_PENDING, 0)
                        resolver.update(uri, values, null, null)
                    }
                    true
                }.getOrDefault(false)
            }
            if (saved) {
                _state.value = _state.value.copy(banner = "Saved video to gallery.")
            } else {
                _state.value = _state.value.copy(error = "Could not save video.")
            }
        }
    }

    private fun applyDeliveredReceipt(conversationId: String, recipientId: String, deliveredAt: String) {
        if (recipientId == _state.value.userId) return
        val deliveredMs = parseIsoMillis(deliveredAt) ?: return
        val current = readMessages(conversationId)
        if (current.isEmpty()) return
        var changed = false
        val updated = current.map { m ->
            if (!m.mine || m.deleted || !m.deliveredAt.isNullOrBlank()) m
            else {
                val createdMs = parseIsoMillis(m.createdAt)
                if (createdMs != null && createdMs <= deliveredMs) {
                    changed = true
                    m.copy(deliveredAt = deliveredAt)
                } else m
            }
        }
        if (changed) {
            storeThreadMessages(conversationId, updated)
        }
    }

    private fun updateConversationPreview(conversationId: String, preview: String) {
        _state.update { current ->
            val updated = current.conversations.map { c ->
                if (c.id == conversationId) c.copy(preview = preview) else c
            }
            current.copy(conversations = updated, unreadChats = updated.sumOf { it.unread })
        }
    }

    private fun applyReadReceipt(conversationId: String, readerId: String, readAt: String) {
        if (readerId == _state.value.userId) return
        _state.update { current ->
            val updated = current.conversations.map { conv ->
                if (conv.id != conversationId) conv
                else {
                    val members = conv.members.map { m ->
                        if (m.id == readerId) m.copy(lastReadAt = readAt) else m
                    }
                    val peerRead = computePeerLastReadAt(members, current.userId)
                    conv.copy(members = members, peerLastReadAt = peerRead)
                }
            }
            current.copy(conversations = updated)
        }
    }

    private fun persistChatCache(
        userId: String = _state.value.userId,
        conversations: List<ConversationView> = _state.value.conversations,
        moments: List<MomentView> = _state.value.moments,
        displayName: String = _state.value.displayName,
        bio: String = _state.value.bio,
        status: String = _state.value.status,
        friends: List<FriendView> = _state.value.friends,
    ) {
        if (userId.isBlank()) return
        val snapshot = snapshotMessages()
        val outboxSnapshot = outbox.toList()
        val cacheRef = chatCache ?: return
        viewModelScope.launch(Dispatchers.IO) {
            cacheRef.save(userId, conversations, snapshot, moments, outboxSnapshot, displayName, bio, status, friends)
        }
    }

    fun saveImageToGallery(bytes: ByteArray, fileName: String) {
        val ctx = appContext ?: return
        val safeBase = fileName.substringBeforeLast('.').ifBlank { "vesten-photo" }
            .replace(Regex("[^a-zA-Z0-9_-]"), "_")
        val ext = fileName.substringAfterLast('.', "jpg").lowercase()
            .takeIf { it in setOf("jpg", "jpeg", "png", "webp", "gif") } ?: "jpg"
        val mime = when (ext) {
            "png" -> "image/png"
            "webp" -> "image/webp"
            "gif" -> "image/gif"
            else -> "image/jpeg"
        }
        viewModelScope.launch {
            val saved = withContext(Dispatchers.IO) {
                runCatching {
                    val values = ContentValues().apply {
                        put(MediaStore.Images.Media.DISPLAY_NAME, "$safeBase.$ext")
                        put(MediaStore.Images.Media.MIME_TYPE, mime)
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                            put(MediaStore.Images.Media.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/Vesten")
                            put(MediaStore.Images.Media.IS_PENDING, 1)
                        }
                    }
                    val resolver = ctx.contentResolver
                    val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
                        ?: return@runCatching false
                    resolver.openOutputStream(uri)?.use { it.write(bytes) } ?: return@runCatching false
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        values.clear()
                        values.put(MediaStore.Images.Media.IS_PENDING, 0)
                        resolver.update(uri, values, null, null)
                    }
                    true
                }.getOrDefault(false)
            }
            if (saved) {
                _state.value = _state.value.copy(banner = "Saved to gallery.")
            } else {
                _state.value = _state.value.copy(error = "Could not save image.")
            }
        }
    }

    private fun compressImageIfNeeded(bytes: ByteArray, mime: String): Pair<ByteArray, String> =
        compressImageBytes(bytes, mime, maxDim = 1600, quality = 82)

    private fun flushOutbox() {
        if (flushingOutbox || outbox.isEmpty()) return
        val next = outbox.firstOrNull() ?: return
        val conv = _state.value.conversations.firstOrNull { it.id == next.conversationId } ?: return
        flushingOutbox = true
        viewModelScope.launch {
            try {
                val raw = withContext(Dispatchers.IO) {
                    val env = vestenEncryptMessage(conv.keyB64, next.text)
                    api.sendMessage(next.conversationId, next.id, env.ciphertext, env.nonce, next.replyToId)
                }
                outbox.removeAll { it.id == next.id }
                storeThreadMessages(
                    next.conversationId,
                    readMessages(next.conversationId).map {
                        if (it.id == next.id) {
                            it.copy(
                                createdAt = raw.createdAt.ifBlank { it.createdAt },
                                deliveredAt = raw.deliveredAt,
                                pending = false,
                                failed = false,
                            )
                        } else it
                    },
                )
                if (outbox.isNotEmpty()) {
                    flushingOutbox = false
                    flushOutbox()
                }
            } catch (_: Throwable) {
            } finally {
                flushingOutbox = false
            }
        }
    }

    private fun storeThreadMessages(conversationId: String, messages: List<MessageView>, updateActive: Boolean = true) {
        writeMessages(conversationId, messages)
        if (updateActive) {
            _state.update { current ->
                if (current.activeConversationId == conversationId) current.copy(messages = messages) else current
            }
        }
        persistChatCache()
    }

    private fun refreshActiveConversation(conversationId: String) {
        val conv = _state.value.conversations.firstOrNull { it.id == conversationId } ?: return
        viewModelScope.launch {
            runCatching {
                val (page, views) = withContext(Dispatchers.IO) {
                    val p = api.messages(conversationId, 50)
                    p to decodeMessages(p.messages, conv)
                }
                val merged = mergeMessages(readMessages(conversationId), views)
                writeMessages(conversationId, merged)
                _state.update { current ->
                    if (current.activeConversationId == conversationId) {
                        current.copy(
                            messages = merged,
                            messagesNextToken = page.nextPageToken ?: current.messagesNextToken,
                        )
                    } else current
                }
                persistChatCache()
                views.forEach { m ->
                    if (m.mediaId != null && (m.mediaKind == "image" || m.mediaKind == "voice" || m.mediaKind == "audio" || m.mediaKind == "sticker")) {
                        fetchMediaBlob(m.mediaId, conv.keyB64, false, m.mediaId)
                    }
                }
            }
        }
    }

    fun openConversation(conversationId: String) {
        appContext?.let { NotificationHelper.cancelConversation(it, conversationId) }
        val conv = _state.value.conversations.firstOrNull { it.id == conversationId } ?: return
        val cached = readMessages(conversationId)
        AppVisibility.activeConversationId = conversationId
        _state.update {
            it.copy(
                activeConversationId = conversationId,
                messages = cached,
                messagesNextToken = null,
                isSyncing = true,
            )
        }
        viewModelScope.launch {
            try {
                runCatching {
                    val (page, views) = withContext(Dispatchers.IO) {
                        val p = api.messages(conversationId, 50)
                        p to decodeMessages(p.messages, conv)
                    }
                    val merged = mergeMessages(readMessages(conversationId), views)
                    writeMessages(conversationId, merged)
                    _state.update { current ->
                        if (current.activeConversationId == conversationId) {
                            current.copy(messages = merged, messagesNextToken = page.nextPageToken)
                        } else current
                    }
                    views.forEach { m ->
                        if (m.mediaId != null && (m.mediaKind == "image" || m.mediaKind == "voice" || m.mediaKind == "audio" || m.mediaKind == "sticker")) {
                            fetchMediaBlob(m.mediaId, conv.keyB64, false, m.mediaId)
                        }
                    }
                    withContext(Dispatchers.IO) { api.markRead(conversationId) }
                    var latestConvs = emptyList<ConversationView>()
                    _state.update { current ->
                        val clearedConvs = current.conversations.map {
                            if (it.id == conversationId) it.copy(unread = 0) else it
                        }
                        latestConvs = clearedConvs
                        current.copy(conversations = clearedConvs, unreadChats = clearedConvs.sumOf { it.unread })
                    }
                    persistChatCache(conversations = latestConvs)
                }
            } finally {
                _state.update { it.copy(isSyncing = false) }
            }
        }
    }

    fun loadOlderMessages(conversationId: String) {
        val tok = _state.value.messagesNextToken ?: return
        val conv = _state.value.conversations.firstOrNull { it.id == conversationId } ?: return
        viewModelScope.launch {
            runCatching {
                val page = api.messages(conversationId, 50, pageToken = tok)
                val older = decodeMessages(page.messages, conv)
                val existing = readMessages(conversationId)
                val ids = existing.map { it.id }.toSet()
                val combined = older.filterNot { it.id in ids } + existing
                writeMessages(conversationId, combined)
                _state.update { current ->
                    if (current.activeConversationId == conversationId) {
                        current.copy(
                            messages = combined,
                            messagesNextToken = page.nextPageToken,
                        )
                    } else current
                }
                persistChatCache()
            }
        }
    }

    private fun decodeMessages(raw: List<RawMessageDto>, conv: ConversationView): List<MessageView> {
        val friendMap = _state.value.friends.associate { it.id to it.handle }
        return raw.map { m ->
            val p = if (!m.deleted && m.ciphertext != null && m.nonce != null) {
                runCatching { vestenDecryptMessage(conv.keyB64, CipherEnvelope(m.ciphertext, m.nonce)) }.getOrNull()
            } else null
            val reactions = m.reactions.mapNotNull { r ->
                val e = runCatching { vestenDecryptReaction(conv.keyB64, CipherEnvelope(r.ciphertext, r.nonce)) }.getOrNull() ?: return@mapNotNull null
                ReactionView(r.userId, e)
            }
            val sender = m.senderId?.let { if (it == _state.value.userId) _state.value.handle else friendMap[it] ?: "friend" } ?: "friend"
            MessageView(
                id = m.id, senderId = m.senderId, senderHandle = sender, replyToId = m.replyToId,
                mine = m.senderId == _state.value.userId, kind = p?.kind ?: "text",
                text = if (m.deleted) "Message removed" else p?.text ?: "Encrypted message",
                mediaId = p?.mediaId, mediaName = p?.mediaName, mediaMime = p?.mediaMime,
                mediaKind = p?.mediaKind, mediaSize = p?.mediaSize?.toLong(),
                createdAt = m.createdAt, deliveredAt = m.deliveredAt, editedAt = m.editedAt,
                deleted = m.deleted, reactions = reactions,
            )
        }
    }

    fun retryMessage(conversationId: String, message: MessageView) {
        val pendingAtt = pendingMedia.remove(message.id)
        if (pendingAtt != null) {
            storeThreadMessages(
                conversationId,
                readMessages(conversationId).filterNot { it.id == message.id },
            )
            sendMediaMessage(conversationId, pendingAtt, message.text, message.replyToId)
            return
        }
        if (message.kind != "text" || message.text.isBlank()) return
        storeThreadMessages(
            conversationId,
            readMessages(conversationId).filterNot { it.id == message.id },
        )
        sendMessage(conversationId, message.text, message.replyToId)
    }

    fun sendMessage(conversationId: String, text: String, replyToId: String? = null) {
        val body = text.trim()
        val conv = _state.value.conversations.firstOrNull { it.id == conversationId }
        if (conv == null) {
            _state.value = _state.value.copy(error = "Could not open this encrypted chat. Go back to Friends and tap Message again.")
            return
        }
        if (body.isEmpty()) return
        val messageId = vestenNewId()
        val optimistic = MessageView(
            id = messageId,
            senderId = _state.value.userId,
            senderHandle = _state.value.handle,
            replyToId = replyToId,
            mine = true,
            kind = "text",
            text = body,
            createdAt = nowIsoUtc(),
            deliveredAt = null,
            editedAt = null,
            deleted = false,
            pending = true,
            failed = false,
        )
        storeThreadMessages(conversationId, readMessages(conversationId) + optimistic)
        updateConversationPreview(conversationId, body)
        viewModelScope.launch {
            runCatching {
                val raw = withContext(Dispatchers.IO) {
                    val env = vestenEncryptMessage(conv.keyB64, body)
                    api.sendMessage(conversationId, messageId, env.ciphertext, env.nonce, replyToId)
                }
                val confirmed = optimistic.copy(
                    createdAt = raw.createdAt.ifBlank { optimistic.createdAt },
                    deliveredAt = raw.deliveredAt,
                    pending = false,
                    failed = false,
                )
                outbox.removeAll { it.id == messageId }
                storeThreadMessages(
                    conversationId,
                    readMessages(conversationId).map { if (it.id == messageId) confirmed else it },
                )
            }.onFailure { err ->
                if (outbox.none { it.id == messageId }) {
                    outbox.add(CachedOutboxItem(messageId, conversationId, body, replyToId, optimistic.createdAt))
                }
                storeThreadMessages(
                    conversationId,
                    readMessages(conversationId).map {
                        if (it.id == messageId) it.copy(pending = false, failed = true) else it
                    },
                )
                _state.value = _state.value.copy(error = err.message ?: "Queued offline. Will retry when online.")
            }
        }
    }

    fun sendMediaMessage(conversationId: String, att: PendingAttachment, caption: String = "", replyToId: String? = null) {
        val conv = _state.value.conversations.firstOrNull { it.id == conversationId }
        if (conv == null) {
            _state.value = _state.value.copy(error = "Could not open this encrypted chat. Go back to Friends and tap Message again.")
            return
        }
        if (att.bytes.size > 24 * 1024 * 1024) {
            _state.value = _state.value.copy(error = "Files must be 24 MB or smaller.")
            return
        }
        val messageId = vestenNewId()
        val tempMediaId = "local:$messageId"
        val optimistic = MessageView(
            id = messageId,
            senderId = _state.value.userId,
            senderHandle = _state.value.handle,
            replyToId = replyToId,
            mine = true,
            kind = "media",
            text = caption.trim(),
            mediaId = if (att.kind == "image" || att.kind == "voice" || att.kind == "audio" || att.kind == "video") tempMediaId else null,
            mediaName = att.name,
            mediaMime = att.mime,
            mediaKind = att.kind,
            mediaSize = att.bytes.size.toLong(),
            createdAt = nowIsoUtc(),
            editedAt = null,
            deleted = false,
            pending = true,
        )
        pendingMedia[messageId] = att
        if (att.kind == "image" || att.kind == "voice" || att.kind == "audio" || att.kind == "video") {
            _state.update { it.copy(mediaCache = it.mediaCache + (tempMediaId to att.bytes)) }
        }
        storeThreadMessages(conversationId, readMessages(conversationId) + optimistic)
        updateConversationPreview(conversationId, mediaPreviewLabel(att.kind))
        viewModelScope.launch {
            runCatching {
                val (uploadBytes, uploadMime, mediaId, raw) = withContext(Dispatchers.IO) {
                    val (b, m) = if (att.kind == "image") compressImageIfNeeded(att.bytes, att.mime) else att.bytes to att.mime
                    val enc = vestenEncryptBlob(conv.keyB64, b)
                    val mid = api.uploadMedia(enc, conversationId)
                    val env = vestenEncryptMediaMessage(conv.keyB64, caption, mid, att.name, m, att.kind, b.size.toULong())
                    val sent = api.sendMessage(conversationId, messageId, env.ciphertext, env.nonce, replyToId)
                    MediaSendOutcome(b, m, mid, sent)
                }
                pendingMedia.remove(messageId)
                if (att.kind == "image" || att.kind == "voice" || att.kind == "audio" || att.kind == "video") {
                    _state.update { it.copy(mediaCache = (it.mediaCache - tempMediaId) + (mediaId to uploadBytes)) }
                }
                val confirmed = optimistic.copy(
                    mediaId = mediaId,
                    mediaMime = uploadMime,
                    mediaSize = uploadBytes.size.toLong(),
                    createdAt = raw.createdAt.ifBlank { optimistic.createdAt },
                    deliveredAt = raw.deliveredAt,
                    pending = false,
                    failed = false,
                )
                storeThreadMessages(
                    conversationId,
                    readMessages(conversationId).map { if (it.id == messageId) confirmed else it },
                )
            }.onFailure { err ->
                storeThreadMessages(
                    conversationId,
                    readMessages(conversationId).map {
                        if (it.id == messageId) it.copy(pending = false, failed = true) else it
                    },
                )
                _state.value = _state.value.copy(
                    error = err.message ?: "Upload failed. Tap the message to retry.",
                )
            }
        }
    }

    fun editMessage(conversationId: String, messageId: String, newText: String) {
        val conv = _state.value.conversations.firstOrNull { it.id == conversationId } ?: return
        val clean = newText.trim()
        if (clean.isEmpty()) return
        val previous = readMessages(conversationId)
        storeThreadMessages(
            conversationId,
            previous.map { if (it.id == messageId) it.copy(text = clean, editedAt = nowIsoUtc()) else it },
        )
        viewModelScope.launch {
            runCatching {
                val env = vestenEncryptMessage(conv.keyB64, clean)
                api.editMessage(messageId, env.ciphertext, env.nonce)
                refreshActiveConversation(conversationId)
            }.onFailure { err ->
                storeThreadMessages(conversationId, previous)
                _state.value = _state.value.copy(error = err.message ?: "Could not edit message.")
            }
        }
    }

    fun deleteMessage(conversationId: String, messageId: String) {
        val previous = readMessages(conversationId)
        storeThreadMessages(
            conversationId,
            previous.map { if (it.id == messageId) it.copy(deleted = true, text = "Message removed", mediaId = null) else it },
        )
        viewModelScope.launch {
            runCatching {
                api.deleteMessage(messageId)
                refreshActiveConversation(conversationId)
            }.onFailure {
                storeThreadMessages(conversationId, previous)
            }
        }
    }

    fun toggleReaction(conversationId: String, message: MessageView, emoji: String) {
        val conv = _state.value.conversations.firstOrNull { it.id == conversationId } ?: return
        val myId = _state.value.userId
        val existing = message.reactions.firstOrNull { it.userId == myId && it.emoji == emoji }
        val optimisticReactions = if (existing != null) {
            message.reactions.filterNot { it.userId == myId }
        } else {
            message.reactions.filterNot { it.userId == myId } + ReactionView(myId, emoji)
        }
        storeThreadMessages(
            conversationId,
            readMessages(conversationId).map {
                if (it.id == message.id) it.copy(reactions = optimisticReactions) else it
            },
        )
        viewModelScope.launch {
            runCatching {
                if (existing != null) {
                    api.removeReaction(message.id)
                } else {
                    val env = vestenEncryptReaction(conv.keyB64, emoji)
                    api.reactMessage(message.id, env.ciphertext, env.nonce)
                }
                refreshActiveConversation(conversationId)
            }
        }
    }

    fun startDm(friend: FriendView, onOpened: (String) -> Unit) {
        val currentRing = ring ?: return
        viewModelScope.launch {
            runCatching {
                val existing = _state.value.conversations.firstOrNull { it.type == "dm" && it.otherUserId == friend.id }
                if (existing != null) { onOpened(existing.id); return@runCatching }
                val convKey = vestenNewConversationKey()
                val ws = vestenWrapKeyFor(convKey, currentRing.boxPublicKey)
                val wo = vestenWrapKeyFor(convKey, friend.pubBox)
                var id = withContext(Dispatchers.IO) { api.openDm(friend.id, ws, wo, forceNew = false) }
                val rawConvs = withContext(Dispatchers.IO) { api.conversations() }
                val matched = rawConvs.firstOrNull { it.id == id }
                val canDecrypt = matched != null && runCatching {
                    vestenUnwrapKeyFor(matched.wrappedKey, currentRing.boxPublicKey, currentRing.boxPrivateKey)
                }.isSuccess
                if (!canDecrypt) {
                    val freshKey = vestenNewConversationKey()
                    val freshWs = vestenWrapKeyFor(freshKey, currentRing.boxPublicKey)
                    val freshWo = vestenWrapKeyFor(freshKey, friend.pubBox)
                    id = withContext(Dispatchers.IO) { api.openDm(friend.id, freshWs, freshWo, forceNew = true) }
                    val placeholder = ConversationView(
                        id = id,
                        type = "dm",
                        role = "member",
                        keyB64 = freshKey,
                        title = friend.displayName.ifBlank { friend.handle },
                        note = "",
                        subtitle = "@${friend.handle}",
                        preview = "Start a conversation",
                        unread = 0,
                        online = friend.online,
                        otherUserId = friend.id,
                        otherLastSeenAt = friend.lastSeenAt,
                        members = emptyList(),
                    )
                    val updated = listOf(placeholder) + _state.value.conversations.filterNot { it.id == id }
                    _state.value = _state.value.copy(conversations = updated)
                } else {
                    val key = vestenUnwrapKeyFor(matched!!.wrappedKey, currentRing.boxPublicKey, currentRing.boxPrivateKey)
                    val placeholder = ConversationView(
                        id = id,
                        type = "dm",
                        role = matched.role,
                        keyB64 = key,
                        title = friend.displayName.ifBlank { friend.handle },
                        note = "",
                        subtitle = "@${friend.handle}",
                        preview = "Start a conversation",
                        unread = matched.unread,
                        online = friend.online,
                        otherUserId = friend.id,
                        otherLastSeenAt = friend.lastSeenAt,
                        members = matched.members.map {
                            ConversationMemberView(it.id, it.handle, it.role, it.online, it.lastSeenAt, it.lastReadAt)
                        },
                    )
                    val updated = listOf(placeholder) + _state.value.conversations.filterNot { it.id == id }
                    _state.value = _state.value.copy(conversations = updated)
                }
                refreshAll()
                onOpened(id)
            }.onFailure { err -> _state.value = _state.value.copy(error = err.message ?: "Could not open chat.") }
        }
    }

    fun createCrew(name: String, note: String, memberIds: List<String>, onCreated: (String) -> Unit) {
        val currentRing = ring ?: return
        val cleanName = name.trim().take(40)
        if (cleanName.isEmpty() || memberIds.isEmpty()) {
            _state.value = _state.value.copy(error = "Enter a Crew name and select at least one friend.")
            return
        }
        viewModelScope.launch {
            runCatching {
                val crewKey = vestenNewConversationKey()
                val meta = vestenEncryptCrewMeta(crewKey, DecryptedCrewMeta(cleanName, note.trim().take(160)))
                val selected = _state.value.friends.filter { it.id in memberIds }
                val members = buildList {
                    add(_state.value.userId to vestenWrapKeyFor(crewKey, currentRing.boxPublicKey))
                    selected.forEach { add(it.id to vestenWrapKeyFor(crewKey, it.pubBox)) }
                }
                val id = api.createCrew(meta.ciphertext, meta.nonce, members)
                refreshAll()
                _state.value = _state.value.copy(banner = "Crew created.")
                onCreated(id)
            }.onFailure { err -> _state.value = _state.value.copy(error = err.message ?: "Could not create Crew.") }
        }
    }

    fun updateCrewMeta(conv: ConversationView, name: String, note: String) {
        viewModelScope.launch {
            runCatching {
                val env = vestenEncryptCrewMeta(conv.keyB64, DecryptedCrewMeta(name.trim().take(40), note.trim().take(160)))
                api.updateCrewMeta(conv.id, env.ciphertext, env.nonce)
                _state.value = _state.value.copy(banner = "Crew updated.")
                refreshAll()
            }.onFailure { err -> _state.value = _state.value.copy(error = err.message ?: "Could not update Crew.") }
        }
    }

    fun addCrewMember(conv: ConversationView, friend: FriendView) {
        viewModelScope.launch {
            runCatching {
                val wrapped = vestenWrapKeyFor(conv.keyB64, friend.pubBox)
                api.addCrewMember(conv.id, friend.id, wrapped)
                _state.value = _state.value.copy(banner = "Added @${friend.handle}.")
                refreshAll()
            }.onFailure { err -> _state.value = _state.value.copy(error = err.message ?: "Could not add member.") }
        }
    }

    fun removeCrewMember(convId: String, userId: String) {
        viewModelScope.launch {
            runCatching { api.removeCrewMember(convId, userId); refreshAll() }
                .onFailure { _state.value = _state.value.copy(error = it.message ?: "Could not remove member.") }
        }
    }

    fun transferCrewOwner(convId: String, userId: String) {
        viewModelScope.launch {
            runCatching { api.transferCrewOwner(convId, userId); refreshAll() }
                .onFailure { _state.value = _state.value.copy(error = it.message ?: "Could not transfer ownership.") }
        }
    }

    fun leaveCrew(convId: String, onLeft: () -> Unit) {
        viewModelScope.launch {
            runCatching { api.leaveCrew(convId); refreshAll(); onLeft() }
                .onFailure { _state.value = _state.value.copy(error = it.message ?: "Could not leave Crew.") }
        }
    }

    fun loadCrewInvites(convId: String) {
        viewModelScope.launch {
            runCatching { api.listCrewInvites(convId) }.onSuccess { _state.value = _state.value.copy(crewInvites = it) }
        }
    }

    fun createCrewInvite(conv: ConversationView) {
        viewModelScope.launch {
            runCatching {
                val wrapped = vestenWrapCrewInvite(conv.keyB64)
                val created = api.createCrewInvite(conv.id, wrapped.wrappedKeyBlob, 10, 168)
                val link = "https://vesten.tech/join/${created.token}#${wrapped.linkSecret}"
                _state.value = _state.value.copy(latestInviteLink = link, banner = "Invite link created.")
                loadCrewInvites(conv.id)
            }.onFailure { _state.value = _state.value.copy(error = it.message ?: "Could not create invite.") }
        }
    }

    fun revokeCrewInvite(convId: String, inviteId: String) {
        viewModelScope.launch {
            runCatching { api.revokeCrewInvite(convId, inviteId); loadCrewInvites(convId) }
        }
    }

    fun previewCrewInvite(rawInput: String) {
        val trimmed = rawInput.trim()
        val afterJoin = if (trimmed.contains("/join/")) trimmed.substringAfter("/join/") else trimmed
        val token = afterJoin.substringBefore("#").trim()
        val secret = afterJoin.substringAfter("#", "").trim()
        if (token.isEmpty() || secret.isEmpty()) {
            _state.value = _state.value.copy(error = "Paste the full invite link including the # key part.")
            return
        }
        viewModelScope.launch {
            runCatching {
                val preview = api.previewInvite(token)
                val key = vestenUnwrapCrewInvite(preview.wrappedKeyBlob, secret)
                val name = preview.meta?.let {
                    runCatching { vestenDecryptCrewMeta(key, CipherEnvelope(it.ciphertext, it.nonce)).name }.getOrNull()
                } ?: "Crew"
                _state.value = _state.value.copy(
                    invitePreview = preview, invitePreviewName = name,
                    invitePreviewSecret = secret, invitePreviewToken = token,
                )
            }.onFailure { _state.value = _state.value.copy(error = it.message ?: "Invalid or expired invite.") }
        }
    }

    fun joinPreviewedInvite(onJoined: (String) -> Unit) {
        val preview = _state.value.invitePreview ?: return
        val secret = _state.value.invitePreviewSecret
        val token = _state.value.invitePreviewToken
        val currentRing = ring ?: return
        viewModelScope.launch {
            runCatching {
                val crewKey = vestenUnwrapCrewInvite(preview.wrappedKeyBlob, secret)
                val wrappedSelf = vestenWrapKeyFor(crewKey, currentRing.boxPublicKey)
                val cid = api.joinInvite(token, wrappedSelf)
                clearInvitePreview()
                refreshAll()
                onJoined(cid)
            }.onFailure { _state.value = _state.value.copy(error = it.message ?: "Could not join Crew.") }
        }
    }

    fun createPost(kind: String, text: String, audience: String, crewId: String?, ttlHours: Int?, attachments: List<PendingAttachment>) {
        val body = text.trim()
        val currentRing = ring ?: return
        if (body.isEmpty() && attachments.isEmpty()) return
        val snapshotFriends = _state.value.friends
        val snapshotConvs = _state.value.conversations
        val myUserId = _state.value.userId
        viewModelScope.launch {
            _state.update { it.copy(busy = true) }
            runCatching {
                val uploadedMedia = withContext(Dispatchers.IO) {
                    val id = vestenNewId()
                    val postKey = vestenNewConversationKey()
                    val uploaded = mutableListOf<MomentAttachment>()
                    val mediaIds = mutableListOf<String>()
                    val localPairs = mutableListOf<Pair<String, ByteArray>>()
                    attachments.take(4).forEach { att ->
                        val (compBytes, compMime) = if (att.kind == "image") {
                            compressImageBytes(att.bytes, att.mime, maxDim = 1440, quality = 82)
                        } else att.bytes to att.mime
                        val enc = vestenEncryptBlob(postKey, compBytes)
                        val mid = api.uploadMedia(enc, null)
                        mediaIds.add(mid)
                        localPairs.add(mid to compBytes)
                        uploaded.add(MomentAttachment(mid, att.name, compMime, compBytes.size.toULong(), att.kind))
                    }
                    val content = DecryptedMomentContent(body, uploaded, audience, crewId)
                    val env = vestenEncryptMoment(postKey, content)
                    val recipients = when (audience) {
                        "only_me" -> emptyList()
                        "inner" -> snapshotFriends.filter { it.innerCircle }
                        "crew" -> {
                            val crewMemberIds = snapshotConvs.firstOrNull { it.id == crewId }?.members?.map { it.id }?.toSet().orEmpty()
                            snapshotFriends.filter { it.id in crewMemberIds }
                        }
                        else -> snapshotFriends
                    }
                    val keys = buildList {
                        add(myUserId to vestenWrapKeyFor(postKey, currentRing.boxPublicKey))
                        recipients.forEach { f -> add(f.id to vestenWrapKeyFor(postKey, f.pubBox)) }
                    }
                    api.createMoment(id, kind, env.ciphertext, env.nonce, audience, crewId, ttlHours, keys, mediaIds)
                    localPairs
                }
                _state.update { current ->
                    val nextMedia = if (uploadedMedia.isEmpty()) current.mediaCache else current.mediaCache + uploadedMedia
                    current.copy(busy = false, mediaCache = nextMedia, banner = if (kind == "ember") "Ember shared." else "Moment posted.")
                }
                refreshAll()
            }.onFailure { err ->
                _state.update { it.copy(busy = false, error = err.message ?: "Could not post.") }
            }
        }
    }

    fun editMoment(moment: MomentView, newText: String) {
        viewModelScope.launch {
            runCatching {
                val atts = moment.attachments.map { MomentAttachment(it.id, it.name, it.mime, it.size.toULong(), it.kind) }
                val env = vestenEncryptMoment(moment.postKeyB64, DecryptedMomentContent(newText.trim(), atts, moment.audience, moment.crewId))
                api.editMoment(moment.id, env.ciphertext, env.nonce)
                refreshAll()
            }
        }
    }

    fun archiveMoment(momentId: String, archived: Boolean) {
        viewModelScope.launch {
            runCatching {
                api.archiveMoment(momentId, archived)
                refreshAll()
                loadArchivedMoments()
            }
        }
    }

    fun deleteMoment(momentId: String) {
        viewModelScope.launch {
            runCatching { api.deleteMoment(momentId); refreshAll(); loadArchivedMoments() }
        }
    }

    fun toggleWarm(moment: MomentView) {
        viewModelScope.launch {
            runCatching {
                if (moment.warmedByMe) api.unwarmMoment(moment.id)
                else {
                    val env = vestenEncryptWarm(moment.postKeyB64, "♥")
                    api.warmMoment(moment.id, env.ciphertext, env.nonce)
                }
                refreshAll()
            }
        }
    }

    fun addComment(moment: MomentView, text: String) {
        val body = text.trim()
        if (body.isEmpty()) return
        viewModelScope.launch {
            runCatching {
                val env = vestenEncryptComment(moment.postKeyB64, body)
                api.addComment(moment.id, vestenNewId(), env.ciphertext, env.nonce)
                refreshAll()
            }
        }
    }

    fun deleteComment(momentId: String, commentId: String) {
        viewModelScope.launch {
            runCatching { api.deleteComment(momentId, commentId); refreshAll() }
        }
    }

    fun createPlan(conv: ConversationView, title: String, startsAtIso: String, location: String, notes: String) {
        viewModelScope.launch {
            runCatching {
                val planData = DecryptedPlan(title.trim().take(80), startsAtIso, location.trim().take(120), notes.trim().take(500))
                val planEnv = vestenEncryptPlan(conv.keyB64, planData)
                val msgEnv = vestenEncryptMessage(conv.keyB64, "Plan: ${planData.title}")
                api.createPlan(conv.id, vestenNewId(), vestenNewId(), planEnv.ciphertext, planEnv.nonce, msgEnv.ciphertext, msgEnv.nonce)
                _state.value = _state.value.copy(banner = "Plan added.")
                refreshAll()
                openConversation(conv.id)
            }.onFailure { _state.value = _state.value.copy(error = it.message ?: "Could not create plan.") }
        }
    }

    fun updatePlan(plan: PlanView, title: String, startsAtIso: String, location: String, notes: String) {
        viewModelScope.launch {
            runCatching {
                val env = vestenEncryptPlan(plan.convKeyB64, DecryptedPlan(title.trim().take(80), startsAtIso, location.trim().take(120), notes.trim().take(500)))
                api.updatePlan(plan.id, env.ciphertext, env.nonce)
                refreshAll()
            }
        }
    }

    fun rsvpPlan(plan: PlanView, status: String) {
        viewModelScope.launch {
            runCatching {
                val env = vestenEncryptRsvp(plan.convKeyB64, status)
                api.rsvpPlan(plan.id, env.ciphertext, env.nonce)
                refreshAll()
            }
        }
    }

    fun exportPlanIcs(plan: PlanView) {
        val ctx = appContext ?: return
        runCatching {
            val ics = vestenBuildPlanIcs(plan.id, plan.title, plan.startsAt, plan.location, plan.notes, plan.conversationTitle)
            val dir = File(ctx.cacheDir, "updates").apply { mkdirs() }
            val file = File(dir, "plan-${plan.id.take(8)}.ics")
            file.writeText(ics)
            val uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.fileprovider", file)
            val share = Intent(Intent.ACTION_SEND).apply {
                type = "text/calendar"
                putExtra(Intent.EXTRA_STREAM, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            ctx.startActivity(Intent.createChooser(share, "Add to calendar").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }.onFailure { _state.value = _state.value.copy(error = it.message ?: "Could not export calendar file.") }
    }

    fun lookupUser(handleInput: String) {
        val clean = handleInput.trim().trimStart('@').lowercase()
        if (clean.isEmpty()) return
        viewModelScope.launch {
            runCatching {
                val res = api.lookupUser(clean)
                _state.value = _state.value.copy(lookupResult = res.user, lookupSearched = true)
            }
        }
    }

    fun sendFriendRequest(handleInput: String) {
        val clean = handleInput.trim().trimStart('@').lowercase()
        if (clean.isEmpty()) return
        viewModelScope.launch {
            runCatching {
                api.sendFriendRequest(clean)
                _state.value = _state.value.copy(banner = "Friend request sent to @$clean.")
                refreshAll()
            }.onFailure { err -> _state.value = _state.value.copy(error = err.message ?: "Could not send request.") }
        }
    }

    fun acceptRequest(requestId: String) { viewModelScope.launch { runCatching { api.acceptFriendRequest(requestId); refreshAll() } } }
    fun declineRequest(requestId: String) { viewModelScope.launch { runCatching { api.declineFriendRequest(requestId); refreshAll() } } }
    fun removeFriend(friendId: String) { viewModelScope.launch { runCatching { api.removeFriend(friendId); refreshAll() } } }
    fun setInnerCircle(friendId: String, inner: Boolean) { viewModelScope.launch { runCatching { api.setInnerCircle(friendId, inner); refreshAll() } } }
    fun blockUser(userId: String) { viewModelScope.launch { runCatching { api.blockUser(userId); refreshAll(); loadAccountSecurityData() } } }
    fun unblockUser(userId: String) { viewModelScope.launch { runCatching { api.unblockUser(userId); loadAccountSecurityData() } } }

    fun showSafetyNumber(friend: FriendView) {
        val currentRing = ring ?: return
        runCatching {
            val digits = vestenSafetyNumber(currentRing.boxPublicKey, currentRing.signPublicKey, friend.pubBox, friend.pubSign)
            _state.value = _state.value.copy(safetyNumbers = digits, safetyPeerHandle = friend.handle)
        }
    }

    fun saveProfile(displayName: String, bio: String, status: String) {
        val currentRing = ring ?: return
        viewModelScope.launch {
            runCatching {
                val env = vestenEncryptProfile(currentRing.profileKey, ProfileData(displayName, bio, status))
                api.updateProfile(env.ciphertext, env.nonce)
                _state.value = _state.value.copy(banner = "Profile updated.")
                refreshAll()
            }.onFailure { err -> _state.value = _state.value.copy(error = err.message ?: "Could not save profile.") }
        }
    }

    fun uploadAvatar(bytes: ByteArray) {
        val currentRing = ring ?: return
        val myUid = _state.value.userId
        viewModelScope.launch {
            runCatching {
                val finalBytes = withContext(Dispatchers.IO) {
                    val (comp, _) = compressImageBytes(bytes, "image/jpeg", maxDim = 512, quality = 85, skipUnderBytes = 100 * 1024)
                    val enc = vestenEncryptBlob(currentRing.profileKey, comp)
                    val mid = api.uploadMedia(enc, null)
                    api.setAvatar(mid)
                    comp
                }
                _state.update {
                    it.copy(
                        myAvatarBytes = finalBytes,
                        avatarCache = it.avatarCache + (myUid to finalBytes),
                        banner = "Avatar updated.",
                    )
                }
                refreshAll()
            }.onFailure { err ->
                _state.update { it.copy(error = err.message ?: "Avatar upload failed.") }
            }
        }
    }

    fun removeAvatar() {
        viewModelScope.launch {
            runCatching {
                api.removeAvatar()
                _state.update {
                    it.copy(
                        myAvatarBytes = null,
                        avatarCache = it.avatarCache - it.userId,
                        banner = "Avatar removed.",
                    )
                }
                refreshAll()
            }
        }
    }

    fun changeHandle(newHandle: String) {
        viewModelScope.launch {
            runCatching {
                val updated = api.changeHandle(newHandle.trim().trimStart('@').lowercase())
                store?.handle = updated
                _state.value = _state.value.copy(handle = updated, banner = "Handle changed to @$updated.")
                refreshAll()
            }.onFailure { _state.value = _state.value.copy(error = it.message ?: "Could not change handle.") }
        }
    }

    fun updateSettings(discoverable: Boolean? = null, presenceVisible: Boolean? = null, typingEnabled: Boolean? = null) {
        viewModelScope.launch {
            runCatching {
                api.updateSettings(discoverable, presenceVisible, typingEnabled)
                refreshAll()
            }
        }
    }

    private var lastTypingSentAt = 0L

    fun sendTyping(conversationId: String) {
        if (!_state.value.settings.typingEnabled) return
        val now = System.currentTimeMillis()
        if (now - lastTypingSentAt < 3000) return
        lastTypingSentAt = now
        viewModelScope.launch {
            runCatching { api.sendTyping(conversationId) }
        }
    }

    fun stepUp(password: String, onVerified: () -> Unit = {}) {
        viewModelScope.launch {
            runCatching {
                val salt = api.prelogin(_state.value.handle)
                val derived = vestenDeriveMaster(password, salt)
                api.stepUp(derived.authKey)
                _state.value = _state.value.copy(stepUpActive = true, banner = "Password verified.")
                onVerified()
            }.onFailure { _state.value = _state.value.copy(error = it.message ?: "Wrong password.") }
        }
    }

    fun changePassword(newPassword: String) {
        val currentRing = ring ?: return
        if (newPassword.length < 10) {
            _state.value = _state.value.copy(error = "Password must be at least 10 characters.")
            return
        }
        viewModelScope.launch {
            runCatching {
                val salt = vestenNewSalt()
                val derived = vestenDeriveMaster(newPassword, salt)
                val backup = vestenWrapKeyRing(currentRing, derived.wrapKey)
                api.changePassword(derived.authKey, salt, backup)
                _state.value = _state.value.copy(banner = "Password updated. Other sessions signed out.")
                loadAccountSecurityData()
            }.onFailure { _state.value = _state.value.copy(error = it.message ?: "Could not update password.") }
        }
    }

    fun regenerateRecoveryCodes() {
        val currentRing = ring ?: return
        viewModelScope.launch {
            runCatching {
                val kit = vestenGenerateRecoveryKit(currentRing)
                api.regenerateRecoveryCodes(kit.entries)
                _state.value = _state.value.copy(recoveryCodes = kit.codes)
            }.onFailure { _state.value = _state.value.copy(error = it.message ?: "Verify your password first.") }
        }
    }

    fun addEmail(address: String) {
        val clean = address.trim()
        if (!_state.value.stepUpActive) {
            _state.update {
                it.copy(
                    emailError = "Confirm your password in Security above before adding an email.",
                    emailNotice = null,
                )
            }
            return
        }
        if (clean.isEmpty() || !clean.contains('@') || !clean.contains('.')) {
            _state.update {
                it.copy(
                    emailError = "Enter a valid email address.",
                    emailNotice = null,
                )
            }
            return
        }
        if (_state.value.emailBusy) return
        _state.update { it.copy(emailBusy = true, emailError = null, emailNotice = null) }
        viewModelScope.launch {
            runCatching {
                api.addEmail(clean)
            }.onSuccess {
                _state.update {
                    it.copy(
                        emailBusy = false,
                        emailNotice = "Verification code sent. Check your inbox.",
                        emailSentSeq = it.emailSentSeq + 1,
                        banner = "Verification code sent.",
                    )
                }
                loadAccountSecurityData()
            }.onFailure { err ->
                _state.update {
                    it.copy(
                        emailBusy = false,
                        emailError = err.message ?: "Could not send code.",
                    )
                }
            }
        }
    }

    fun verifyEmailCode(code: String) {
        val clean = code.trim()
        if (clean.length != 6 || !clean.all(Char::isDigit)) {
            _state.update {
                it.copy(
                    emailError = "Enter the 6 digit code from your email.",
                    emailNotice = null,
                )
            }
            return
        }
        if (_state.value.emailBusy) return
        _state.update { it.copy(emailBusy = true, emailError = null, emailNotice = null) }
        viewModelScope.launch {
            runCatching {
                api.verifyEmailCode(clean)
            }.onSuccess {
                _state.update {
                    it.copy(
                        emailBusy = false,
                        emailNotice = "Email verified.",
                        emailVerifiedSeq = it.emailVerifiedSeq + 1,
                        banner = "Email verified.",
                    )
                }
                loadAccountSecurityData()
            }.onFailure { err ->
                _state.update {
                    it.copy(
                        emailBusy = false,
                        emailError = err.message ?: "Invalid code.",
                    )
                }
            }
        }
    }

    fun removeEmail() {
        if (!_state.value.stepUpActive) {
            _state.update {
                it.copy(
                    emailError = "Confirm your password in Security above before removing your email.",
                    emailNotice = null,
                )
            }
            return
        }
        if (_state.value.emailBusy) return
        _state.update { it.copy(emailBusy = true, emailError = null, emailNotice = null) }
        viewModelScope.launch {
            runCatching { api.removeEmail() }
                .onSuccess {
                    _state.update {
                        it.copy(
                            emailBusy = false,
                            emailNotice = "Email removed.",
                            banner = "Email removed.",
                        )
                    }
                    loadAccountSecurityData()
                }
                .onFailure { err ->
                    _state.update {
                        it.copy(
                            emailBusy = false,
                            emailError = err.message ?: "Verify your password first.",
                        )
                    }
                }
        }
    }

    fun revokeSession(sessionId: String) { viewModelScope.launch { runCatching { api.revokeSession(sessionId); loadAccountSecurityData() } } }
    fun revokeOtherSessions() { viewModelScope.launch { runCatching { api.revokeOtherSessions(); loadAccountSecurityData() } } }

    fun exportAccountData() {
        val ctx = appContext ?: return
        viewModelScope.launch {
            runCatching {
                val raw = api.exportData()
                val dir = File(ctx.cacheDir, "updates").apply { mkdirs() }
                val file = File(dir, "vesten-export-${_state.value.handle}.json")
                file.writeText(raw)
                val uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.fileprovider", file)
                val share = Intent(Intent.ACTION_SEND).apply {
                    type = "application/json"
                    putExtra(Intent.EXTRA_STREAM, uri)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                ctx.startActivity(Intent.createChooser(share, "Save encrypted export").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }.onFailure { _state.value = _state.value.copy(error = it.message ?: "Verify your password first.") }
        }
    }

    fun deleteAccount(confirmHandle: String) {
        viewModelScope.launch {
            runCatching {
                api.deleteAccount(confirmHandle.trim().trimStart('@').lowercase())
                signOut()
            }.onFailure { _state.value = _state.value.copy(error = it.message ?: "Could not delete account.") }
        }
    }

    fun markNotificationsRead() {
        appContext?.let { NotificationHelper.cancelAllActivity(it) }
        val nowIso = nowIsoUtc()
        _state.value = _state.value.copy(
            unreadNotifications = 0,
            notifications = _state.value.notifications.map { n ->
                if (n.readAt.isNullOrBlank()) n.copy(readAt = nowIso) else n
            },
        )
        viewModelScope.launch {
            runCatching { api.markNotificationsRead() }
        }
    }

    fun checkForUpdates() {
        viewModelScope.launch {
            runCatching {
                val latest = api.latestUpdate()
                val version = latest.version
                if (version != null && vestenIsNewerVersion(version, BuildConfig.VERSION_NAME)) {
                    _state.value = _state.value.copy(updateAvailable = latest)
                    val ctx = appContext
                    val s = store
                    if (ctx != null && s != null && s.lastNotifiedUpdateVersion != version) {
                        s.lastNotifiedUpdateVersion = version
                        NotificationHelper.showUpdate(ctx, version)
                    }
                }
            }
        }
    }

    fun setAppPin(pin: String) {
        val clean = pin.trim()
        if (clean.length !in 4..6 || !clean.all { it.isDigit() }) {
            _state.value = _state.value.copy(error = "Enter a 4 to 6 digit PIN.")
            return
        }
        viewModelScope.launch {
            runCatching {
                val salt = vestenNewSalt()
                val derived = vestenDeriveMaster(clean, salt)
                store?.apply {
                    pinSalt = salt
                    pinVerifier = derived.authKey
                    pinAttempts = 0
                }
                _state.value = _state.value.copy(pinEnabled = true, pinError = null, banner = "App PIN saved.")
            }.onFailure {
                _state.value = _state.value.copy(error = "Could not save PIN.")
            }
        }
    }

    fun disableAppPin() {
        store?.clearPin()
        _state.value = _state.value.copy(pinEnabled = false, pinLocked = false, pinError = null, banner = "App PIN removed.")
    }

    fun unlockWithPin(pin: String) {
        val s = store ?: return
        val salt = s.pinSalt
        val expected = s.pinVerifier
        if (salt.isNullOrBlank() || expected.isNullOrBlank()) {
            _state.value = _state.value.copy(pinLocked = false, pinError = null)
            return
        }
        viewModelScope.launch {
            val matched = runCatching { vestenDeriveMaster(pin.trim(), salt).authKey == expected }.getOrDefault(false)
            if (matched) {
                s.pinAttempts = 0
                _state.value = _state.value.copy(pinLocked = false, pinError = null)
            } else {
                val tries = s.pinAttempts + 1
                s.pinAttempts = tries
                if (tries >= 5) {
                    s.clearPin()
                    _state.value = _state.value.copy(pinEnabled = false, pinLocked = false, pinError = null)
                    signOut()
                } else {
                    _state.value = _state.value.copy(pinError = "Incorrect PIN. Try again (${5 - tries} left).")
                }
            }
        }
    }

    fun onAppResumed() {
        val ctx = appContext ?: return
        if (pendingInstallAfterPermission && AndroidUpdater.canInstall(ctx)) {
            pendingInstallAfterPermission = false
            installUpdate()
        }
    }

    fun installUpdate() {
        val ctx = appContext ?: return
        if (_state.value.updateDownloading) return
        val update = _state.value.updateAvailable ?: return
        val apkAsset = update.assets?.android
        val apkUrl = apkAsset?.url
        if (apkUrl.isNullOrBlank()) {
            val fallback = update.url ?: "https://vesten.tech"
            ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(fallback)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            return
        }
        viewModelScope.launch {
            _state.value = _state.value.copy(
                updateDownloading = true,
                updateProgress = UpdateProgress(0L, apkAsset.size),
            )
            when (
                val outcome = AndroidUpdater.downloadAndInstallApk(
                    ctx,
                    apkUrl,
                    apkAsset.size,
                    assetName = apkAsset.name,
                    sumsUrl = update.assets?.sha256sums?.url,
                ) { p ->
                    _state.value = _state.value.copy(updateProgress = p)
                }
            ) {
                is UpdateOutcome.OpenedInstaller -> {
                    pendingInstallAfterPermission = false
                    _state.value = _state.value.copy(updateDownloading = false, updateProgress = null, banner = "Installer opened.")
                }
                is UpdateOutcome.NeedsPermission -> {
                    pendingInstallAfterPermission = true
                    _state.value = _state.value.copy(
                        updateDownloading = false,
                        updateProgress = null,
                        banner = "Allow installs from Vesten, then return to finish updating.",
                    )
                }
                is UpdateOutcome.Failed -> {
                    pendingInstallAfterPermission = false
                    _state.value = _state.value.copy(updateDownloading = false, updateProgress = null, error = outcome.message)
                }
            }
        }
    }

    private fun persistSession(token: String, userId: String, handle: String, newRing: KeyRing) {
        api.token = token
        ring = newRing
        store?.apply {
            this.token = token
            this.userId = userId
            this.handle = handle
            saveKeyRing(newRing)
        }
    }

    private fun startSyncLoop() {
        syncJob?.cancel()
        syncJob = viewModelScope.launch {
            while (_state.value.signedIn && AppVisibility.inForeground) {
                val intervalMs = _state.value.refreshRateSec.coerceIn(2, 15) * 1000L
                val waitMs = if (_state.value.connected) maxOf(intervalMs * 3L, 8_000L) else intervalMs
                delay(waitMs)
                if (!_state.value.signedIn || !AppVisibility.inForeground) break
                val activeId = _state.value.activeConversationId
                if (activeId != null) {
                    refreshActiveConversation(activeId)
                }
                refreshAll()
            }
        }
    }

    private fun startRealtime() {
        wsJob?.cancel()
        wsJob = viewModelScope.launch {
            while (_state.value.signedIn) {
                if (!_state.value.connected) {
                    runCatching {
                        val ticket = api.wsTicket()
                        val socket = api.connectWebSocket(
                            ticket,
                            onEvent = { ev ->
                                val wasDisconnected = !_state.value.connected
                                _state.update { it.copy(connected = true) }
                                AppVisibility.wsConnected = true
                                if (wasDisconnected) {
                                    _state.value.activeConversationId?.let { refreshActiveConversation(it) }
                                }
                                val convId = ev.conversationId
                                if (ev.type == "conversation:read" && convId != null && ev.userId != null && ev.readAt != null) {
                                    applyReadReceipt(convId, ev.userId, ev.readAt)
                                } else if (ev.type == "conversation:delivered" && convId != null && ev.userId != null && ev.deliveredAt != null) {
                                    applyDeliveredReceipt(convId, ev.userId, ev.deliveredAt)
                                } else if (ev.type == "typing" && convId != null && ev.userId != null && ev.userId != _state.value.userId) {
                                    val cid = convId
                                    _state.update { it.copy(typingUsers = it.typingUsers + (cid to System.currentTimeMillis())) }
                                } else if (ev.type == "presence" && ev.userId != null && ev.online != null) {
                                    val uid = ev.userId
                                    val isOnline = ev.online
                                    val seenAt = ev.lastSeenAt
                                    _state.update { current ->
                                        current.copy(
                                            friends = current.friends.map { f ->
                                                if (f.id == uid) f.copy(online = isOnline, lastSeenAt = if (isOnline) f.lastSeenAt else (seenAt ?: f.lastSeenAt)) else f
                                            },
                                            conversations = current.conversations.map { c ->
                                                val updatedMembers = c.members.map { m ->
                                                    if (m.id == uid) m.copy(online = isOnline, lastSeenAt = if (isOnline) m.lastSeenAt else (seenAt ?: m.lastSeenAt)) else m
                                                }
                                                if (c.otherUserId == uid) c.copy(online = isOnline, otherLastSeenAt = if (isOnline) c.otherLastSeenAt else (seenAt ?: c.otherLastSeenAt), members = updatedMembers)
                                                else c.copy(members = updatedMembers)
                                            },
                                        )
                                    }
                                } else {
                                    when {
                                        ev.type == "message:new" -> {
                                            val fromSelf = ev.userId != null && ev.userId == _state.value.userId
                                            val viewingThisConv = AppVisibility.inForeground && convId != null && convId == _state.value.activeConversationId
                                            val targetConv = convId?.let { id -> _state.value.conversations.firstOrNull { it.id == id } }
                                            if (convId != null && ev.message != null && targetConv != null) {
                                                viewModelScope.launch {
                                                    val decoded = withContext(Dispatchers.IO) {
                                                        decodeMessages(listOf(ev.message), targetConv).firstOrNull()
                                                    }
                                                    if (decoded != null) {
                                                        val merged = mergeMessages(readMessages(convId), listOf(decoded))
                                                        writeMessages(convId, merged)
                                                        val preview = if (decoded.kind == "media") mediaPreviewLabel(decoded.mediaKind) else decoded.text
                                                        var latestConvs = emptyList<ConversationView>()
                                                        _state.update { current ->
                                                            val updatedConvs = current.conversations.map { c ->
                                                                if (c.id == convId) {
                                                                    c.copy(
                                                                        preview = preview,
                                                                        unread = if (!fromSelf && !viewingThisConv) c.unread + 1 else c.unread,
                                                                    )
                                                                } else c
                                                            }
                                                            latestConvs = updatedConvs
                                                            current.copy(
                                                                messages = if (current.activeConversationId == convId) merged else current.messages,
                                                                conversations = updatedConvs,
                                                                unreadChats = updatedConvs.sumOf { it.unread },
                                                            )
                                                        }
                                                        persistChatCache(conversations = latestConvs)
                                                        if (decoded.mediaId != null && (decoded.mediaKind == "image" || decoded.mediaKind == "voice" || decoded.mediaKind == "audio" || decoded.mediaKind == "sticker")) {
                                                            fetchMediaBlob(decoded.mediaId, targetConv.keyB64, false, decoded.mediaId)
                                                        }
                                                    } else if (convId == _state.value.activeConversationId) {
                                                        refreshActiveConversation(convId)
                                                    }
                                                    if (!fromSelf) {
                                                        withContext(Dispatchers.IO) {
                                                            runCatching { api.markDelivered(convId) }
                                                            if (viewingThisConv) runCatching { api.markRead(convId) }
                                                        }
                                                    }
                                                }
                                            } else if (convId != null) {
                                                if (convId == _state.value.activeConversationId) {
                                                    refreshActiveConversation(convId)
                                                } else {
                                                    refreshAll()
                                                }
                                                if (!fromSelf) {
                                                    viewModelScope.launch(Dispatchers.IO) {
                                                        runCatching { api.markDelivered(convId) }
                                                    }
                                                }
                                            }
                                            if (!fromSelf && !viewingThisConv) {
                                                appContext?.let { ctx ->
                                                    val convTitle = targetConv?.title
                                                    val sender = ev.senderHandle?.takeIf { it.isNotBlank() }
                                                    val title = when {
                                                        !sender.isNullOrBlank() -> "@$sender"
                                                        !convTitle.isNullOrBlank() -> convTitle
                                                        else -> ctx.getString(R.string.app_name)
                                                    }
                                                    val body = if (!convTitle.isNullOrBlank() && !sender.isNullOrBlank() && convTitle != "@$sender") {
                                                        "New message in $convTitle"
                                                    } else {
                                                        ctx.getString(R.string.notif_new_message)
                                                    }
                                                    NotificationHelper.showMessage(
                                                        context = ctx,
                                                        conversationId = convId,
                                                        title = title,
                                                        body = body,
                                                    )
                                                }
                                            }
                                        }
                                        ev.type.startsWith("message:") && convId != null && convId == _state.value.activeConversationId -> {
                                            refreshActiveConversation(convId)
                                        }
                                        ev.type == "notification" -> {
                                            _state.value = _state.value.copy(unreadNotifications = _state.value.unreadNotifications + 1)
                                            appContext?.let { ctx ->
                                                val who = ev.actorHandle?.takeIf { it.isNotBlank() }?.let { "@$it" } ?: "A friend"
                                                val body = when (ev.notifType) {
                                                    "friend_request" -> "$who sent you a friend request."
                                                    "friend_accept" -> "$who accepted your friend request."
                                                    "moment" -> "$who shared a Moment."
                                                    "ember" -> "$who shared an Ember."
                                                    "comment" -> "$who commented on your Moment."
                                                    "warm" -> "$who warmed your Moment."
                                                    "plan" -> "$who added a Plan."
                                                    else -> if (!ev.actorHandle.isNullOrBlank()) "$who interacted with you." else ctx.getString(R.string.notif_new_activity)
                                                }
                                                NotificationHelper.showActivity(ctx, (ev.notifType ?: "activity").hashCode(), ctx.getString(R.string.app_name), body)
                                            }
                                            refreshAll()
                                        }
                                        else -> refreshAll()
                                    }
                                }
                            },
                            onClosed = {
                                ws = null
                                AppVisibility.wsConnected = false
                                _state.update { it.copy(connected = false) }
                            },
                        )
                        ws = socket
                        AppVisibility.wsConnected = true
                        _state.update { it.copy(connected = true) }
                        _state.value.activeConversationId?.let { refreshActiveConversation(it) }
                        flushOutbox()
                    }
                }
                delay(2000)
            }
        }
    }

    override fun onCleared() {
        syncJob?.cancel()
        ws?.close(1000, "closed")
        super.onCleared()
    }
}

private data class MediaSendOutcome(
    val bytes: ByteArray,
    val mime: String,
    val mediaId: String,
    val raw: RawMessageDto,
)

private data class SyncBundle(
    val me: tech.vesten.app.data.MeUserDto,
    val friends: tech.vesten.app.data.FriendsResponseDto,
    val convs: List<tech.vesten.app.data.RawConversationDto>,
    val moments: tech.vesten.app.data.MomentsPageDto,
    val plans: List<tech.vesten.app.data.RawPlanDto>,
    val notifs: Pair<List<NotificationItemDto>, Int>,
)

private data class DecryptedRefresh(
    val me: tech.vesten.app.data.MeUserDto,
    val myProfile: ProfileData?,
    val friendsResp: tech.vesten.app.data.FriendsResponseDto,
    val friendViews: List<FriendView>,
    val convViews: List<ConversationView>,
    val momentViews: List<MomentView>,
    val momentsNextToken: String?,
    val planViews: List<PlanView>,
    val notifs: List<NotificationItemDto>,
    val unreadNotifs: Int,
)
