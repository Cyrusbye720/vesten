package tech.vesten.app.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import tech.vesten.app.BuildConfig
import uniffi.vesten_core.RecoveryCodeEntry
import java.io.IOException
import java.net.SocketTimeoutException
import java.net.URLEncoder
import java.net.UnknownHostException
import java.util.concurrent.TimeUnit

class ApiException(val status: Int, override val message: String) : Exception(message)

class VestenApi(private val origin: String = "https://vesten.tech") {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
    private val jsonMedia = "application/json; charset=utf-8".toMediaType()
    private val octetMedia = "application/octet-stream".toMediaType()
    private val http = OkHttpClient.Builder()
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .pingInterval(15, TimeUnit.SECONDS)
        .build()
    private val mediaHttp = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(120, TimeUnit.SECONDS)
        .writeTimeout(120, TimeUnit.SECONDS)
        .build()

    @Volatile
    var token: String? = null

    @Volatile
    var onUnauthorized: (() -> Unit)? = null

    private fun buildUrl(path: String): String = "$origin/api$path"

    private suspend fun request(method: String, path: String, body: JsonObject? = null): String =
        withContext(Dispatchers.IO) {
            val builder = Request.Builder()
                .url(buildUrl(path))
                .header("X-Vesten-Client", "native")
                .header("Origin", "tauri://localhost")
                .header("User-Agent", "Vesten-Android/${BuildConfig.VERSION_NAME}")
            token?.let { builder.header("Authorization", "Bearer $it") }
            val reqBody = body?.toString()?.toRequestBody(jsonMedia)
            when (method) {
                "GET" -> builder.get()
                "POST" -> builder.post(reqBody ?: "{}".toRequestBody(jsonMedia))
                "PUT" -> builder.put(reqBody ?: "{}".toRequestBody(jsonMedia))
                "DELETE" -> if (reqBody != null) builder.delete(reqBody) else builder.delete()
            }
            val response = try {
                mediaHttp.newCall(builder.build()).execute()
            } catch (_: SocketTimeoutException) {
                throw ApiException(0, "The request timed out. Please try again.")
            } catch (_: UnknownHostException) {
                throw ApiException(0, "Could not reach Vesten. Check your internet connection and try again.")
            } catch (_: IOException) {
                throw ApiException(0, "Could not connect right now. Check your connection and try again.")
            }
            response.use { resp ->
                val text = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) {
                    if (resp.code == 401 && token != null && !path.startsWith("/auth/")) {
                        onUnauthorized?.invoke()
                    }
                    val rawMsg = runCatching {
                        val obj = json.parseToJsonElement(text).jsonObject
                        obj["error"]?.jsonObject?.get("message")?.jsonPrimitive?.contentOrNull
                    }.getOrNull()
                    throw ApiException(resp.code, sanitizeHttpMessage(resp.code, rawMsg))
                }
                text
            }
        }

    private fun sanitizeHttpMessage(code: Int, raw: String?): String {
        if (code >= 500) return "Something went wrong on our side. Please try again."
        val trimmed = raw?.trim().orEmpty()
        val lower = trimmed.lowercase()
        val unsafe = trimmed.isEmpty() ||
            trimmed.length > 180 ||
            trimmed.contains('\n') ||
            trimmed.contains('{') ||
            lower.contains("http://") ||
            lower.contains("https://") ||
            lower.contains("/api/") ||
            lower.contains("sqlstate") ||
            lower.contains("postgres")
        if (!unsafe) return trimmed
        return when (code) {
            400 -> "Please check your details and try again."
            401 -> "Please sign in again to continue."
            403 -> "You do not have permission to do that."
            404 -> "We could not find what you asked for."
            429 -> "Too many attempts. Please wait a moment and try again."
            else -> "The request could not be completed. Please try again."
        }
    }

    suspend fun handleAvailable(handle: String): HandleAvailabilityDto {
        val enc = URLEncoder.encode(handle, "UTF-8")
        return json.decodeFromString(request("GET", "/auth/handle-available?handle=$enc"))
    }

    suspend fun prelogin(handle: String): String {
        val enc = URLEncoder.encode(handle, "UTF-8")
        val obj = json.parseToJsonElement(request("GET", "/auth/prelogin?handle=$enc")).jsonObject
        return obj["salt"]!!.jsonPrimitive.content
    }

    suspend fun register(
        handle: String,
        authKey: String,
        kdfSalt: String,
        pubBox: String,
        pubSign: String,
        keyBackup: String,
        profileCt: String,
        profileNonce: String,
        selfWrappedKey: String,
        codes: List<RecoveryCodeEntry>,
    ): AuthResponseDto {
        val body = buildJsonObject {
            put("handle", handle)
            put("authKey", authKey)
            put("kdfSalt", kdfSalt)
            put("pubBox", pubBox)
            put("pubSign", pubSign)
            put("keyBackup", keyBackup)
            put("profile", buildJsonObject {
                put("ciphertext", profileCt)
                put("nonce", profileNonce)
            })
            put("selfWrappedKey", selfWrappedKey)
            put("recoveryCodes", buildJsonArray {
                codes.forEach { entry ->
                    add(buildJsonObject {
                        put("hash", entry.hash)
                        put("wrappedBackup", entry.wrappedBackup)
                    })
                }
            })
        }
        return json.decodeFromString(request("POST", "/auth/register", body))
    }

    suspend fun login(handle: String, authKey: String, previousIp: String? = null): AuthResponseDto =
        json.decodeFromString(
            request("POST", "/auth/login", buildJsonObject {
                put("handle", handle)
                put("authKey", authKey)
                val cleanPrev = previousIp?.trim()
                if (!cleanPrev.isNullOrEmpty()) put("previousIp", cleanPrev)
            }),
        )

    suspend fun logout() {
        runCatching { request("POST", "/auth/logout") }
    }

    suspend fun stepUp(authKey: String) {
        request("POST", "/auth/step-up", buildJsonObject { put("authKey", authKey) })
    }

    suspend fun changePassword(authKey: String, kdfSalt: String, keyBackup: String) {
        request("PUT", "/auth/password", buildJsonObject {
            put("authKey", authKey)
            put("kdfSalt", kdfSalt)
            put("keyBackup", keyBackup)
        })
    }

    suspend fun regenerateRecoveryCodes(codes: List<RecoveryCodeEntry>) {
        request("PUT", "/auth/recovery-codes", buildJsonObject {
            put("codes", buildJsonArray {
                codes.forEach { entry ->
                    add(buildJsonObject {
                        put("hash", entry.hash)
                        put("wrappedBackup", entry.wrappedBackup)
                    })
                }
            })
        })
    }

    suspend fun recoveryStart(handle: String, codeHash: String): RecoveryStartDto =
        json.decodeFromString(
            request("POST", "/auth/recovery/start", buildJsonObject {
                put("handle", handle)
                put("codeHash", codeHash)
            }),
        )

    suspend fun recoveryComplete(
        resetToken: String,
        authKey: String,
        kdfSalt: String,
        keyBackup: String,
        codes: List<RecoveryCodeEntry>,
    ): AuthResponseDto = json.decodeFromString(
        request("POST", "/auth/recovery/complete", buildJsonObject {
            put("resetToken", resetToken)
            put("authKey", authKey)
            put("kdfSalt", kdfSalt)
            put("keyBackup", keyBackup)
            put("recoveryCodes", buildJsonArray {
                codes.forEach { entry ->
                    add(buildJsonObject {
                        put("hash", entry.hash)
                        put("wrappedBackup", entry.wrappedBackup)
                    })
                }
            })
        }),
    )

    suspend fun sessions(): List<SessionItemDto> {
        val obj = json.parseToJsonElement(request("GET", "/auth/sessions")).jsonObject
        return json.decodeFromJsonElement(obj["sessions"]!!)
    }

    suspend fun revokeSession(sessionId: String) {
        request("DELETE", "/auth/sessions/$sessionId")
    }

    suspend fun revokeOtherSessions() {
        request("DELETE", "/auth/sessions")
    }

    suspend fun securityEvents(): List<SecurityEventDto> {
        val obj = json.parseToJsonElement(request("GET", "/auth/events")).jsonObject
        return json.decodeFromJsonElement(obj["events"]!!)
    }

    suspend fun emailStatus(): EmailStatusDto =
        json.decodeFromString(request("GET", "/email/me"))

    suspend fun addEmail(address: String) {
        request("POST", "/email/me", buildJsonObject { put("address", address) })
    }

    suspend fun verifyEmailCode(code: String) {
        request("POST", "/email/me/verify", buildJsonObject { put("code", code) })
    }

    suspend fun removeEmail() {
        request("DELETE", "/email/me")
    }

    suspend fun requestEmailReset(address: String) {
        request("POST", "/email/reset/request", buildJsonObject { put("address", address) })
    }

    suspend fun me(): MeUserDto {
        val obj = json.parseToJsonElement(request("GET", "/me")).jsonObject
        return json.decodeFromJsonElement(obj["user"]!!)
    }

    suspend fun updateProfile(ciphertext: String, nonce: String) {
        request("PUT", "/me/profile", buildJsonObject {
            put("ciphertext", ciphertext)
            put("nonce", nonce)
        })
    }

    suspend fun updateSettings(discoverable: Boolean?, presenceVisible: Boolean?, typingEnabled: Boolean?) {
        request("PUT", "/me/settings", buildJsonObject {
            discoverable?.let { put("discoverable", it) }
            presenceVisible?.let { put("presenceVisible", it) }
            typingEnabled?.let { put("typingEnabled", it) }
        })
    }

    suspend fun sendTyping(conversationId: String) {
        request("POST", "/conversations/$conversationId/typing", buildJsonObject {})
    }

    suspend fun changeHandle(handle: String): String {
        val obj = json.parseToJsonElement(request("PUT", "/me/handle", buildJsonObject { put("handle", handle) })).jsonObject
        return obj["handle"]!!.jsonPrimitive.content
    }

    suspend fun setAvatar(mediaId: String) {
        request("PUT", "/me/avatar", buildJsonObject { put("mediaId", mediaId) })
    }

    suspend fun removeAvatar() {
        request("DELETE", "/me/avatar")
    }

    suspend fun exportData(): String = request("GET", "/me/export")

    suspend fun deleteAccount(confirmHandle: String) {
        request("DELETE", "/me", buildJsonObject { put("confirmHandle", confirmHandle) })
    }

    suspend fun lookupUser(handle: String): LookupResponseDto {
        val enc = URLEncoder.encode(handle, "UTF-8")
        return json.decodeFromString(request("GET", "/users/lookup?handle=$enc"))
    }

    suspend fun friends(): FriendsResponseDto =
        json.decodeFromString(request("GET", "/friends"))

    suspend fun sendFriendRequest(handle: String, note: String = "") {
        request("POST", "/friends/requests", buildJsonObject {
            put("handle", handle)
            put("note", note)
        })
    }

    suspend fun acceptFriendRequest(requestId: String) {
        request("POST", "/friends/requests/$requestId/accept")
    }

    suspend fun declineFriendRequest(requestId: String) {
        request("POST", "/friends/requests/$requestId/decline")
    }

    suspend fun removeFriend(friendId: String) {
        request("DELETE", "/friends/$friendId")
    }

    suspend fun setInnerCircle(friendId: String, inner: Boolean) {
        request("PUT", "/friends/$friendId/inner", buildJsonObject { put("inner", inner) })
    }

    suspend fun shareProfileKey(friendId: String, wrappedKey: String) {
        request("PUT", "/friends/$friendId/profile-key", buildJsonObject {
            put("wrappedKey", wrappedKey)
        })
    }

    suspend fun blocks(): List<BlockedUserDto> {
        val obj = json.parseToJsonElement(request("GET", "/blocks")).jsonObject
        return json.decodeFromJsonElement(obj["blocks"]!!)
    }

    suspend fun blockUser(userId: String) {
        request("POST", "/blocks/$userId")
    }

    suspend fun unblockUser(userId: String) {
        request("DELETE", "/blocks/$userId")
    }

    suspend fun reportUser(targetUserId: String, reason: String, details: String = "") {
        val body = buildJsonObject {
            put("targetUserId", targetUserId)
            put("reason", reason)
            put("details", details)
        }
        request("POST", "/reports", body)
    }

    suspend fun conversations(): List<RawConversationDto> {
        val obj = json.parseToJsonElement(request("GET", "/conversations")).jsonObject
        return json.decodeFromJsonElement(obj["conversations"]!!)
    }

    suspend fun openDm(
        userId: String,
        wrappedSelf: String,
        wrappedOther: String,
        forceNew: Boolean = false,
    ): String {
        val obj = json.parseToJsonElement(
            request("POST", "/conversations/dm", buildJsonObject {
                put("userId", userId)
                put("wrappedSelf", wrappedSelf)
                put("wrappedOther", wrappedOther)
                if (forceNew) put("forceNew", true)
            }),
        ).jsonObject
        return obj["id"]!!.jsonPrimitive.content
    }

    suspend fun createCrew(metaCt: String, metaNonce: String, members: List<Pair<String, String>>): String {
        val obj = json.parseToJsonElement(
            request("POST", "/crews", buildJsonObject {
                put("metaCiphertext", metaCt)
                put("metaNonce", metaNonce)
                put("members", buildJsonArray {
                    members.forEach { (uid, wk) ->
                        add(buildJsonObject {
                            put("userId", uid)
                            put("wrappedKey", wk)
                        })
                    }
                })
            }),
        ).jsonObject
        return obj["id"]!!.jsonPrimitive.content
    }

    suspend fun updateCrewMeta(conversationId: String, metaCt: String, metaNonce: String) {
        request("PUT", "/crews/$conversationId/meta", buildJsonObject {
            put("metaCiphertext", metaCt)
            put("metaNonce", metaNonce)
        })
    }

    suspend fun addCrewMember(conversationId: String, userId: String, wrappedKey: String) {
        request("POST", "/crews/$conversationId/members", buildJsonObject {
            put("userId", userId)
            put("wrappedKey", wrappedKey)
        })
    }

    suspend fun leaveCrew(conversationId: String) {
        request("DELETE", "/crews/$conversationId/members/me")
    }

    suspend fun removeCrewMember(conversationId: String, userId: String) {
        request("DELETE", "/crews/$conversationId/members/$userId")
    }

    suspend fun transferCrewOwner(conversationId: String, userId: String) {
        request("PUT", "/crews/$conversationId/members/$userId/role")
    }

    suspend fun createCrewInvite(conversationId: String, wrappedKeyBlob: String, maxUses: Int = 10, expiresHours: Int = 168): CrewInviteCreatedDto =
        json.decodeFromString(
            request("POST", "/crews/$conversationId/invites", buildJsonObject {
                put("wrappedKeyBlob", wrappedKeyBlob)
                put("maxUses", maxUses)
                put("expiresHours", expiresHours)
            }),
        )

    suspend fun listCrewInvites(conversationId: String): List<CrewInviteItemDto> {
        val obj = json.parseToJsonElement(request("GET", "/crews/$conversationId/invites")).jsonObject
        return json.decodeFromJsonElement(obj["invites"]!!)
    }

    suspend fun revokeCrewInvite(conversationId: String, inviteId: String) {
        request("DELETE", "/crews/$conversationId/invites/$inviteId")
    }

    suspend fun previewInvite(token: String): CrewInvitePreviewDto {
        val enc = URLEncoder.encode(token, "UTF-8")
        val obj = json.parseToJsonElement(request("GET", "/invites/$enc")).jsonObject
        return json.decodeFromJsonElement(obj["invite"]!!)
    }

    suspend fun joinInvite(token: String, wrappedKey: String): String {
        val enc = URLEncoder.encode(token, "UTF-8")
        val obj = json.parseToJsonElement(request("POST", "/invites/$enc/join", buildJsonObject { put("wrappedKey", wrappedKey) })).jsonObject
        return obj["conversationId"]!!.jsonPrimitive.content
    }

    suspend fun messages(conversationId: String, limit: Int = 50, pageToken: String? = null): MessagesPageDto {
        val extra = pageToken?.let { "&pageToken=${URLEncoder.encode(it, "UTF-8")}" }.orEmpty()
        return json.decodeFromString(request("GET", "/conversations/$conversationId/messages?limit=$limit$extra"))
    }

    suspend fun sendMessage(
        conversationId: String,
        messageId: String,
        ciphertext: String,
        nonce: String,
        replyToId: String? = null,
    ): RawMessageDto {
        val obj = json.parseToJsonElement(
            request("POST", "/conversations/$conversationId/messages", buildJsonObject {
                put("id", messageId)
                put("ciphertext", ciphertext)
                put("nonce", nonce)
                if (replyToId != null) put("replyToId", replyToId)
            }),
        ).jsonObject
        return json.decodeFromJsonElement(obj["message"]!!)
    }

    suspend fun editMessage(messageId: String, ciphertext: String, nonce: String) {
        request("PUT", "/messages/$messageId", buildJsonObject {
            put("ciphertext", ciphertext)
            put("nonce", nonce)
        })
    }

    suspend fun deleteMessage(messageId: String) {
        request("DELETE", "/messages/$messageId")
    }

    suspend fun reactMessage(messageId: String, ciphertext: String, nonce: String) {
        request("PUT", "/messages/$messageId/reactions", buildJsonObject {
            put("ciphertext", ciphertext)
            put("nonce", nonce)
        })
    }

    suspend fun removeReaction(messageId: String) {
        request("DELETE", "/messages/$messageId/reactions")
    }

    suspend fun markRead(conversationId: String): String? {
        val text = request("PUT", "/conversations/$conversationId/read")
        return runCatching {
            val obj = json.parseToJsonElement(text).jsonObject
            obj["readAt"]?.jsonPrimitive?.contentOrNull
        }.getOrNull()
    }

    suspend fun markDelivered(conversationId: String): String? {
        val text = request("PUT", "/conversations/$conversationId/delivered")
        return runCatching {
            val obj = json.parseToJsonElement(text).jsonObject
            obj["deliveredAt"]?.jsonPrimitive?.contentOrNull
        }.getOrNull()
    }

    suspend fun moments(limit: Int = 30, archived: Boolean = false, pageToken: String? = null): MomentsPageDto {
        val arch = if (archived) "&archived=1" else ""
        val extra = pageToken?.let { "&pageToken=${URLEncoder.encode(it, "UTF-8")}" }.orEmpty()
        return json.decodeFromString(request("GET", "/moments?limit=$limit$arch$extra"))
    }

    suspend fun createMoment(
        id: String,
        kind: String,
        ciphertext: String,
        nonce: String,
        audience: String,
        crewId: String?,
        ttlHours: Int?,
        keys: List<Pair<String, String>>,
        mediaIds: List<String>,
    ) {
        val body = buildJsonObject {
            put("id", id)
            put("kind", kind)
            put("ciphertext", ciphertext)
            put("nonce", nonce)
            put("audience", audience)
            if (crewId != null) put("crewId", crewId)
            if (ttlHours != null) put("ttlHours", ttlHours)
            put("keys", buildJsonArray {
                keys.forEach { (uid, wk) ->
                    add(buildJsonObject {
                        put("userId", uid)
                        put("wrappedKey", wk)
                    })
                }
            })
            put("mediaIds", buildJsonArray { mediaIds.forEach { add(kotlinx.serialization.json.JsonPrimitive(it)) } })
        }
        request("POST", "/moments", body)
    }

    suspend fun editMoment(momentId: String, ciphertext: String, nonce: String) {
        request("PUT", "/moments/$momentId", buildJsonObject {
            put("ciphertext", ciphertext)
            put("nonce", nonce)
        })
    }

    suspend fun archiveMoment(momentId: String, archived: Boolean) {
        request("PUT", "/moments/$momentId/archive", buildJsonObject { put("archived", archived) })
    }

    suspend fun deleteMoment(momentId: String) {
        request("DELETE", "/moments/$momentId")
    }

    suspend fun addComment(momentId: String, commentId: String, ciphertext: String, nonce: String) {
        request("POST", "/moments/$momentId/comments", buildJsonObject {
            put("id", commentId)
            put("ciphertext", ciphertext)
            put("nonce", nonce)
        })
    }

    suspend fun deleteComment(momentId: String, commentId: String) {
        request("DELETE", "/moments/$momentId/comments/$commentId")
    }

    suspend fun warmMoment(momentId: String, ciphertext: String, nonce: String) {
        request("PUT", "/moments/$momentId/warm", buildJsonObject {
            put("ciphertext", ciphertext)
            put("nonce", nonce)
        })
    }

    suspend fun unwarmMoment(momentId: String) {
        request("DELETE", "/moments/$momentId/warm")
    }

    suspend fun plans(): List<RawPlanDto> {
        val obj = json.parseToJsonElement(request("GET", "/plans")).jsonObject
        return json.decodeFromJsonElement(obj["plans"]!!)
    }

    suspend fun createPlan(
        conversationId: String,
        planId: String,
        messageId: String,
        planCt: String,
        planNonce: String,
        messageCt: String,
        messageNonce: String,
    ) {
        request("POST", "/conversations/$conversationId/plans", buildJsonObject {
            put("planId", planId)
            put("messageId", messageId)
            put("planCiphertext", planCt)
            put("planNonce", planNonce)
            put("messageCiphertext", messageCt)
            put("messageNonce", messageNonce)
        })
    }

    suspend fun updatePlan(planId: String, ciphertext: String, nonce: String) {
        request("PUT", "/plans/$planId", buildJsonObject {
            put("ciphertext", ciphertext)
            put("nonce", nonce)
        })
    }

    suspend fun rsvpPlan(planId: String, ciphertext: String, nonce: String) {
        request("PUT", "/plans/$planId/rsvp", buildJsonObject {
            put("ciphertext", ciphertext)
            put("nonce", nonce)
        })
    }

    suspend fun uploadMedia(encryptedBytes: ByteArray, conversationId: String? = null): String =
        withContext(Dispatchers.IO) {
            val extra = conversationId?.let { "?conversationId=${URLEncoder.encode(it, "UTF-8")}" }.orEmpty()
            val builder = Request.Builder()
                .url(buildUrl("/media$extra"))
                .header("X-Vesten-Client", "native")
                .header("Origin", "tauri://localhost")
                .post(encryptedBytes.toRequestBody(octetMedia))
            token?.let { builder.header("Authorization", "Bearer $it") }
            val response = try {
                mediaHttp.newCall(builder.build()).execute()
            } catch (_: SocketTimeoutException) {
                throw ApiException(0, "Upload timed out. Please try again.")
            } catch (_: IOException) {
                throw ApiException(0, "Upload failed. Check your internet connection and try again.")
            }
            response.use { resp ->
                val text = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) {
                    throw ApiException(resp.code, sanitizeHttpMessage(resp.code, "Upload could not be completed. Please try again."))
                }
                val obj = json.parseToJsonElement(text).jsonObject
                obj["id"]!!.jsonPrimitive.content
            }
        }

    suspend fun downloadMedia(mediaId: String): ByteArray = withContext(Dispatchers.IO) {
        val builder = Request.Builder()
            .url(buildUrl("/media/$mediaId"))
            .header("X-Vesten-Client", "native")
            .get()
        token?.let { builder.header("Authorization", "Bearer $it") }
        val response = try {
            mediaHttp.newCall(builder.build()).execute()
        } catch (_: IOException) {
            throw ApiException(0, "Media could not be loaded. Check your connection.")
        }
        response.use { resp ->
            if (!resp.isSuccessful) throw ApiException(resp.code, "Media unavailable.")
            resp.body?.bytes() ?: ByteArray(0)
        }
    }

    suspend fun notifications(): Pair<List<NotificationItemDto>, Int> {
        val obj = json.parseToJsonElement(request("GET", "/notifications")).jsonObject
        val items: List<NotificationItemDto> = json.decodeFromJsonElement(obj["notifications"]!!)
        val unread = obj["unread"]?.jsonPrimitive?.intOrNull ?: 0
        return items to unread
    }

    suspend fun markNotificationsRead() {
        request("POST", "/notifications/read")
    }

    suspend fun updateConversationSettings(conversationId: String, disappearSeconds: Int) {
        request("PUT", "/conversations/$conversationId/settings", buildJsonObject {
            put("disappearSeconds", disappearSeconds)
        })
    }

    suspend fun pinMessage(conversationId: String, messageId: String?) {
        request("PUT", "/conversations/$conversationId/pin", buildJsonObject {
            if (messageId == null) put("messageId", kotlinx.serialization.json.JsonNull)
            else put("messageId", messageId)
        })
    }

    suspend fun updateConversationPrivacy(
        conversationId: String,
        readReceiptsEnabled: Boolean? = null,
        typingVisible: Boolean? = null,
        wallpaperMediaId: String? = null,
        clearWallpaper: Boolean = false,
    ) {
        request("PUT", "/conversations/$conversationId/privacy", buildJsonObject {
            readReceiptsEnabled?.let { put("readReceiptsEnabled", it) }
            typingVisible?.let { put("typingVisible", it) }
            if (clearWallpaper) put("wallpaperMediaId", kotlinx.serialization.json.JsonNull)
            else if (wallpaperMediaId != null) put("wallpaperMediaId", wallpaperMediaId)
        })
    }

    suspend fun sendMessageForwarded(
        conversationId: String,
        messageId: String,
        ciphertext: String,
        nonce: String,
    ): RawMessageDto {
        val obj = json.parseToJsonElement(
            request("POST", "/conversations/$conversationId/messages", buildJsonObject {
                put("id", messageId)
                put("ciphertext", ciphertext)
                put("nonce", nonce)
                put("forwarded", true)
            }),
        ).jsonObject
        return json.decodeFromJsonElement(obj["message"]!!)
    }

    suspend fun listStickers(): List<StickerItemDto> {
        val obj = json.parseToJsonElement(request("GET", "/stickers")).jsonObject
        return json.decodeFromJsonElement(obj["stickers"]!!)
    }

    suspend fun createSticker(mediaId: String, label: String, pack: String = "Personal"): StickerItemDto {
        val obj = json.parseToJsonElement(
            request("POST", "/stickers", buildJsonObject {
                put("mediaId", mediaId)
                put("label", label)
                put("pack", pack)
            }),
        ).jsonObject
        return json.decodeFromJsonElement(obj["sticker"]!!)
    }

    suspend fun deleteSticker(stickerId: String) {
        request("DELETE", "/stickers/$stickerId")
    }

    suspend fun lookupQr(code: String): QrLookupDto {
        val enc = URLEncoder.encode(code.trim(), "UTF-8")
        return json.decodeFromString(request("GET", "/auth/qr/lookup?code=$enc"))
    }

    suspend fun approveQr(requestId: String, sealedKeyring: String) {
        request("POST", "/auth/qr/approve", buildJsonObject {
            put("requestId", requestId)
            put("sealedKeyring", sealedKeyring)
        })
    }

    suspend fun registerFcmToken(fcmToken: String) {
        val body = buildJsonObject {
            put("token", fcmToken)
            put("platform", "android")
        }
        request("POST", "/push/fcm", body)
    }

    suspend fun unregisterFcmToken(fcmToken: String) {
        val body = buildJsonObject {
            put("token", fcmToken)
        }
        runCatching { request("DELETE", "/push/fcm", body) }
    }

    suspend fun latestUpdate(): UpdateInfoDto =
        json.decodeFromString(request("GET", "/updates/latest"))

    suspend fun wsTicket(): String {
        val obj = json.parseToJsonElement(request("POST", "/ws/ticket")).jsonObject
        return obj["ticket"]!!.jsonPrimitive.content
    }

    fun connectWebSocket(ticket: String, onEvent: (WsEvent) -> Unit, onClosed: () -> Unit): WebSocket {
        val wsOrigin = origin.replaceFirst("https://", "wss://").replaceFirst("http://", "ws://")
        val req = Request.Builder().url("$wsOrigin/ws?ticket=$ticket").build()
        return http.newWebSocket(req, object : WebSocketListener() {
            override fun onMessage(webSocket: WebSocket, text: String) {
                runCatching {
                    val obj = json.parseToJsonElement(text).jsonObject
                    val kind = obj["type"]?.jsonPrimitive?.contentOrNull ?: return
                    if (kind != "pong") {
                        onEvent(
                            WsEvent(
                                type = kind,
                                conversationId = obj["conversationId"]?.jsonPrimitive?.contentOrNull,
                                userId = obj["userId"]?.jsonPrimitive?.contentOrNull,
                                readAt = obj["readAt"]?.jsonPrimitive?.contentOrNull,
                                deliveredAt = obj["deliveredAt"]?.jsonPrimitive?.contentOrNull,
                                actorHandle = obj["actorHandle"]?.jsonPrimitive?.contentOrNull,
                                senderHandle = obj["senderHandle"]?.jsonPrimitive?.contentOrNull,
                                notifType = obj["notifType"]?.jsonPrimitive?.contentOrNull,
                                online = obj["online"]?.jsonPrimitive?.booleanOrNull,
                                lastSeenAt = obj["lastSeenAt"]?.jsonPrimitive?.contentOrNull,
                                message = obj["message"]?.let { el ->
                                    runCatching { json.decodeFromJsonElement<RawMessageDto>(el) }.getOrNull()
                                },
                            ),
                        )
                    }
                }
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                onClosed()
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                onClosed()
            }
        })
    }
}
