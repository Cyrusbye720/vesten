package tech.vesten.app

import android.Manifest
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Send
import androidx.compose.material.icons.outlined.AddBox
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.PersonOutline
import androidx.compose.material.icons.outlined.Search
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import kotlinx.coroutines.launch
import tech.vesten.app.data.LocaleHelper
import tech.vesten.app.data.NotificationHelper
import tech.vesten.app.ui.AccountSettingsScreen
import tech.vesten.app.ui.ArchivedMomentsScreen
import tech.vesten.app.ui.AuthScreen
import tech.vesten.app.ui.ChatInfoScreen
import tech.vesten.app.ui.ChatThreadScreen
import tech.vesten.app.ui.ChatsInboxScreen
import tech.vesten.app.ui.CreateCrewDialog
import tech.vesten.app.ui.CreatePostScreen
import tech.vesten.app.ui.CrewInfoScreen
import tech.vesten.app.ui.EmberCaptureScreen
import tech.vesten.app.ui.FriendsScreen
import tech.vesten.app.ui.HomeFeedScreen
import tech.vesten.app.ui.JoinCrewDialog
import tech.vesten.app.ui.NotificationsScreen
import tech.vesten.app.ui.PinLockScreen
import tech.vesten.app.ui.PlansScreen
import tech.vesten.app.ui.ProfileScreen
import tech.vesten.app.ui.RecoverAccountScreen
import tech.vesten.app.ui.RecoveryCodesScreen
import tech.vesten.app.ui.SafetyNumberDialog
import tech.vesten.app.ui.ThemeStudioScreen
import tech.vesten.app.ui.UserProfileScreen
import tech.vesten.app.ui.VestenViewModel
import tech.vesten.app.ui.theme.VestenTheme

class MainActivity : ComponentActivity() {
    private val pendingConversationId = mutableStateOf<String?>(null)

    override fun attachBaseContext(newBase: Context) {
        super.attachBaseContext(LocaleHelper.wrapContext(newBase))
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        val cid = intent.getStringExtra("conversationId")
        if (!cid.isNullOrBlank()) {
            NotificationHelper.cancelConversation(this, cid)
            pendingConversationId.value = cid
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        NotificationHelper.ensureChannels(this)
        val initialConvId = intent?.getStringExtra("conversationId")
        if (!initialConvId.isNullOrBlank()) {
            NotificationHelper.cancelConversation(this, initialConvId)
            pendingConversationId.value = initialConvId
        }
        setContent {
            val vm: VestenViewModel = viewModel()
            val state by vm.state.collectAsState()
            val navConvId by pendingConversationId
            VestenTheme(
                activeThemeId = state.activeThemeId,
                customThemes = state.customThemes,
            ) {
                VestenRoot(
                    initialConversationId = navConvId,
                    onConsumedConversationId = { pendingConversationId.value = null },
                    vm = vm,
                )
            }
        }
    }
}

@Composable
private fun VestenRoot(
    initialConversationId: String? = null,
    onConsumedConversationId: () -> Unit = {},
    vm: VestenViewModel = viewModel(),
) {
    val context = LocalContext.current
    val state by vm.state.collectAsState()
    val snackbars = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    var showRecover by remember { mutableStateOf(false) }
    var showCreateCrew by remember { mutableStateOf(false) }
    var showJoinInvite by remember { mutableStateOf(false) }
    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { }

    LaunchedEffect(Unit) { vm.attach(context) }

    val lifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_RESUME -> vm.setAppForeground(true)
                Lifecycle.Event.ON_STOP -> vm.setAppForeground(false)
                else -> Unit
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    LaunchedEffect(state.signedIn) {
        if (state.signedIn && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && vm.shouldPromptNotifications()) {
            permissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    LaunchedEffect(state.error) {
        state.error?.let { snackbars.showSnackbar(it); vm.clearError() }
    }

    LaunchedEffect(state.banner) {
        state.banner?.let { snackbars.showSnackbar(it); vm.clearBanner() }
    }

    if (!state.initialized) {
        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
        return
    }

    state.signedOutNotice?.let { notice ->
        AlertDialog(
            onDismissRequest = vm::clearSignedOutNotice,
            title = { Text("You have been signed out") },
            text = { Text(notice) },
            confirmButton = {
                TextButton(onClick = vm::clearSignedOutNotice) {
                    Text("Sign in again")
                }
            },
        )
    }

    if (!state.signedIn) {
        if (showRecover) {
            RecoverAccountScreen(
                state = state,
                onBack = { showRecover = false },
                onStartRecovery = vm::startRecovery,
                onCompleteRecovery = vm::completeRecovery,
                onRequestEmailReset = vm::requestEmailReset,
            )
        } else {
            AuthScreen(
                state = state,
                onSignIn = vm::signIn,
                onRegister = vm::register,
                onCheckHandle = vm::checkHandleAvailable,
                onOpenRecover = { showRecover = true },
                onClearError = vm::clearError,
            )
        }
        return
    }

    if (state.pinLocked) {
        PinLockScreen(
            error = state.pinError,
            onUnlock = vm::unlockWithPin,
            onUsePassword = vm::signOut,
        )
        return
    }

    if (state.recoveryCodes.isNotEmpty()) {
        RecoveryCodesScreen(codes = state.recoveryCodes, onDone = vm::dismissRecoveryCodes)
        return
    }

    if (state.safetyNumbers.isNotEmpty()) {
        SafetyNumberDialog(handle = state.safetyPeerHandle, digits = state.safetyNumbers, onDismiss = vm::clearSafetyNumbers)
    }

    val nav = rememberNavController()
    val entry by nav.currentBackStackEntryAsState()
    val route = entry?.destination?.route ?: "home"
    val homePagerState = rememberPagerState(initialPage = 0, pageCount = { 2 })
    val onHomeChatsPage = route == "home" && homePagerState.currentPage == 1
    val showBottomBar = route in listOf("home", "chats", "friends", "create", "profile") && !onHomeChatsPage
    val openUser: (String) -> Unit = { uid ->
        if (uid == state.userId) {
            nav.navigate("profile") { launchSingleTop = true }
        } else {
            nav.navigate("user/$uid") { launchSingleTop = true }
        }
    }

    LaunchedEffect(state.conversations, initialConversationId) {
        if (!initialConversationId.isNullOrBlank() && state.conversations.any { it.id == initialConversationId }) {
            onConsumedConversationId()
            vm.openConversation(initialConversationId)
            nav.navigate("thread/$initialConversationId") { launchSingleTop = true }
        }
    }

    BackHandler(enabled = onHomeChatsPage) {
        scope.launch { homePagerState.animateScrollToPage(0) }
    }

    if (showCreateCrew) {
        CreateCrewDialog(
            friends = state.friends,
            onDismiss = { showCreateCrew = false },
            onCreate = { name, note, ids ->
                showCreateCrew = false
                vm.createCrew(name, note, ids) { cid ->
                    vm.openConversation(cid)
                    nav.navigate("thread/$cid")
                }
            },
        )
    }

    if (showJoinInvite) {
        JoinCrewDialog(
            state = state,
            onDismiss = { showJoinInvite = false; vm.clearInvitePreview() },
            onPreview = vm::previewCrewInvite,
            onJoin = {
                showJoinInvite = false
                vm.joinPreviewedInvite { cid ->
                    vm.openConversation(cid)
                    nav.navigate("thread/$cid")
                }
            },
        )
    }

    Scaffold(
        snackbarHost = { SnackbarHost(snackbars) },
        bottomBar = {
            if (showBottomBar) {
                NavigationBar(containerColor = MaterialTheme.colorScheme.surface) {
                    NavigationBarItem(
                        selected = route == "home",
                        onClick = {
                            nav.navigate("home") { launchSingleTop = true; popUpTo("home") }
                            scope.launch { homePagerState.animateScrollToPage(0) }
                        },
                        icon = { Icon(Icons.Outlined.Home, contentDescription = stringResource(R.string.nav_home)) },
                        label = { Text(stringResource(R.string.nav_home)) },
                    )
                    NavigationBarItem(
                        selected = route == "chats",
                        onClick = { nav.navigate("chats") { launchSingleTop = true; popUpTo("home") } },
                        icon = {
                            Box {
                                Icon(Icons.AutoMirrored.Outlined.Send, contentDescription = stringResource(R.string.chats_title))
                                if (state.unreadChats > 0) {
                                    Box(
                                        modifier = Modifier.align(Alignment.TopEnd).size(8.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primary),
                                    )
                                }
                            }
                        },
                        label = { Text(stringResource(R.string.chats_title)) },
                    )
                    NavigationBarItem(
                        selected = route == "create",
                        onClick = { nav.navigate("create") { launchSingleTop = true; popUpTo("home") } },
                        icon = { Icon(Icons.Outlined.AddBox, contentDescription = stringResource(R.string.nav_post)) },
                        label = { Text(stringResource(R.string.nav_post)) },
                    )
                    NavigationBarItem(
                        selected = route == "friends",
                        onClick = { nav.navigate("friends") { launchSingleTop = true; popUpTo("home") } },
                        icon = { Icon(Icons.Outlined.Search, contentDescription = stringResource(R.string.nav_friends)) },
                        label = { Text(stringResource(R.string.nav_friends)) },
                    )
                    NavigationBarItem(
                        selected = route == "profile",
                        onClick = { nav.navigate("profile") { launchSingleTop = true; popUpTo("home") } },
                        icon = { Icon(Icons.Outlined.PersonOutline, contentDescription = stringResource(R.string.nav_profile)) },
                        label = { Text(stringResource(R.string.nav_profile)) },
                    )
                }
            }
        },
    ) { padding ->
        NavHost(
            navController = nav,
            startDestination = "home",
            modifier = if (route in listOf("home", "chats", "friends", "create", "profile")) Modifier.padding(padding) else Modifier,
        ) {
            composable("home") {
                HorizontalPager(
                    state = homePagerState,
                    modifier = Modifier.fillMaxSize(),
                ) { page ->
                    if (page == 0) {
                        HomeFeedScreen(
                            state = state,
                            onOpenChats = { nav.navigate("plans") { launchSingleTop = true } },
                            onOpenNotifications = { nav.navigate("notifications") },
                            onOpenEmberCapture = { nav.navigate("ember-capture") },
                            onOpenCreate = { nav.navigate("create") },
                            onOpenUser = openUser,
                            onToggleWarm = vm::toggleWarm,
                            onAddComment = vm::addComment,
                            onDeleteComment = vm::deleteComment,
                            onEditMoment = vm::editMoment,
                            onArchiveMoment = { vm.archiveMoment(it, true) },
                            onDeleteMoment = vm::deleteMoment,
                            onLoadMore = vm::loadMoreMoments,
                            onInstallUpdate = vm::installUpdate,
                            onRefresh = vm::refreshAll,
                        )
                    } else {
                        ChatsInboxScreen(
                            state = state,
                            onBack = { scope.launch { homePagerState.animateScrollToPage(0) } },
                            onOpenConversation = { cid -> vm.openConversation(cid); nav.navigate("thread/$cid") },
                            onOpenCreateCrew = { showCreateCrew = true },
                            onOpenJoinInvite = { showJoinInvite = true },
                            onOpenUser = openUser,
                            onRefresh = vm::refreshAll,
                            applySystemBars = false,
                        )
                    }
                }
            }
            composable("ember-capture") {
                EmberCaptureScreen(
                    state = state,
                    onBack = { nav.popBackStack() },
                    onShare = { kind, caption, audience, crewId, ttl, atts ->
                        vm.createPost(kind, caption, audience, crewId, ttl, atts)
                        nav.navigate("home") { popUpTo("home") { inclusive = false } }
                    },
                )
            }
            composable("friends") {
                FriendsScreen(
                    state = state,
                    onLookup = vm::lookupUser,
                    onSendRequest = vm::sendFriendRequest,
                    onAccept = vm::acceptRequest,
                    onDecline = vm::declineRequest,
                    onToggleInner = vm::setInnerCircle,
                    onRemoveFriend = vm::removeFriend,
                    onBlock = vm::blockUser,
                    onSafetyNumber = vm::showSafetyNumber,
                    onStartDm = { friend ->
                        vm.startDm(friend) { cid ->
                            vm.openConversation(cid)
                            nav.navigate("thread/$cid")
                        }
                    },
                    onOpenUser = openUser,
                )
            }
            composable("create") {
                CreatePostScreen(state = state, onLocalError = vm::showLocalError) { kind, text, audience, crewId, ttl, atts ->
                    vm.createPost(kind, text, audience, crewId, ttl, atts)
                    nav.navigate("home") { popUpTo("home") { inclusive = false } }
                }
            }
            composable("plans") {
                PlansScreen(plans = state.plans, onRsvp = vm::rsvpPlan, onEditPlan = vm::updatePlan, onExportIcs = vm::exportPlanIcs)
            }
            composable("profile") {
                ProfileScreen(
                    state = state,
                    onSaveProfile = vm::saveProfile,
                    onUploadAvatar = vm::uploadAvatar,
                    onRemoveAvatar = vm::removeAvatar,
                    onOpenSettings = { nav.navigate("settings") },
                    onOpenArchived = { vm.loadArchivedMoments(); nav.navigate("archived") },
                    onCheckUpdates = vm::checkForUpdates,
                    onInstallUpdate = vm::installUpdate,
                    onSignOut = vm::signOut,
                    onLocalError = vm::showLocalError,
                )
            }
            composable("user/{userId}", arguments = listOf(navArgument("userId") { type = NavType.StringType })) { back ->
                val userId = back.arguments?.getString("userId").orEmpty()
                UserProfileScreen(
                    state = state,
                    userId = userId,
                    onBack = { nav.popBackStack() },
                    onStartDm = { friend ->
                        vm.startDm(friend) { cid ->
                            vm.openConversation(cid)
                            nav.navigate("thread/$cid")
                        }
                    },
                    onToggleInner = vm::setInnerCircle,
                    onSafetyNumber = vm::showSafetyNumber,
                    onRemoveFriend = vm::removeFriend,
                    onBlock = vm::blockUser,
                    onAddFriend = vm::sendFriendRequest,
                    onToggleWarm = vm::toggleWarm,
                    onAddComment = vm::addComment,
                    onDeleteMoment = vm::deleteMoment,
                )
            }
            composable("settings") {
                AccountSettingsScreen(
                    state = state,
                    onBack = { nav.popBackStack() },
                    onOpenThemeStudio = { nav.navigate("theme-studio") },
                    onLoadData = vm::loadAccountSecurityData,
                    onChangeHandle = vm::changeHandle,
                    onUpdateSettings = vm::updateSettings,
                    onStepUp = { vm.stepUp(it) },
                    onChangePassword = vm::changePassword,
                    onRegenerateCodes = vm::regenerateRecoveryCodes,
                    onAddEmail = vm::addEmail,
                    onVerifyEmail = vm::verifyEmailCode,
                    onRemoveEmail = vm::removeEmail,
                    onRevokeSession = vm::revokeSession,
                    onRevokeOthers = vm::revokeOtherSessions,
                    onUnblock = vm::unblockUser,
                    onExportData = vm::exportAccountData,
                    onDeleteAccount = vm::deleteAccount,
                    onSetAppPin = vm::setAppPin,
                    onDisableAppPin = vm::disableAppPin,
                    onSetRefreshRate = vm::setRefreshRate,
                )
            }
            composable("theme-studio") {
                ThemeStudioScreen(
                    state = state,
                    onBack = { nav.popBackStack() },
                    onSelectTheme = vm::selectTheme,
                    onSaveCustomTheme = vm::saveCustomTheme,
                    onDeleteCustomTheme = vm::deleteCustomTheme,
                    onUpdateBubbleStyle = vm::updateBubbleStyle,
                )
            }
            composable("archived") {
                ArchivedMomentsScreen(
                    state = state,
                    onBack = { nav.popBackStack() },
                    onUnarchive = { vm.archiveMoment(it, false) },
                    onDelete = vm::deleteMoment,
                )
            }
            composable("chats") {
                ChatsInboxScreen(
                    state = state,
                    onBack = { nav.popBackStack() },
                    onOpenConversation = { cid -> vm.openConversation(cid); nav.navigate("thread/$cid") },
                    onOpenCreateCrew = { showCreateCrew = true },
                    onOpenJoinInvite = { showJoinInvite = true },
                    onOpenUser = openUser,
                    onRefresh = vm::refreshAll,
                    applySystemBars = false,
                )
            }
            composable("thread/{cid}", arguments = listOf(navArgument("cid") { type = NavType.StringType })) { back ->
                val cid = back.arguments?.getString("cid").orEmpty()
                LaunchedEffect(cid) {
                    if (state.activeConversationId != cid) {
                        vm.openConversation(cid)
                    }
                }
                DisposableEffect(cid) {
                    onDispose {
                        vm.clearActiveConversation(cid)
                    }
                }
                ChatThreadScreen(
                    state = state,
                    conversationId = cid,
                    onBack = { nav.popBackStack() },
                    onSend = { text, replyTo -> vm.sendMessage(cid, text, replyTo) },
                    onTyping = { vm.sendTyping(cid) },
                    onSendSticker = { bytes, label -> vm.sendStickerMessage(cid, bytes, label) },
                    onSendMedia = { att, replyTo -> vm.sendMediaMessage(cid, att, "", replyTo) },
                    onEditMessage = { mid, txt -> vm.editMessage(cid, mid, txt) },
                    onDeleteMessage = { mid -> vm.deleteMessage(cid, mid) },
                    onToggleReaction = { msg, emoji -> vm.toggleReaction(cid, msg, emoji) },
                    onLoadOlder = { vm.loadOlderMessages(cid) },
                    onCreatePlan = { t, iso, loc, notes ->
                        state.conversations.firstOrNull { it.id == cid }?.let { vm.createPlan(it, t, iso, loc, notes) }
                    },
                    onOpenCrewInfo = { nav.navigate("crew/$cid") },
                    onOpenChatInfo = { nav.navigate("chat-info/$cid") },
                    onOpenUser = openUser,
                    onRetry = { msg -> vm.retryMessage(cid, msg) },
                    onSaveImage = vm::saveImageToGallery,
                    onSaveVideo = vm::saveVideoToGallery,
                    onDownloadFile = { mid, name, mime -> vm.downloadAndSaveFile(cid, mid, name, mime) },
                    onEnsureMedia = { mediaId -> vm.ensureMediaLoaded(cid, mediaId) },
                    onLocalError = vm::showLocalError,
                    onLocalBanner = vm::showLocalBanner,
                )
            }
            composable("chat-info/{cid}", arguments = listOf(navArgument("cid") { type = NavType.StringType })) { back ->
                val cid = back.arguments?.getString("cid").orEmpty()
                ChatInfoScreen(
                    state = state,
                    conversationId = cid,
                    onBack = { nav.popBackStack() },
                    onOpenUser = openUser,
                    onRemoveFriend = vm::removeFriend,
                    onBlock = vm::blockUser,
                    onReport = vm::reportUser,
                    onUpdateChatTheme = vm::updateChatTheme,
                    onUpdateDisappearTimer = vm::updateDisappearTimer,
                    onUpdateChatPrivacy = vm::updateChatPrivacy,
                )
            }
            composable("crew/{cid}", arguments = listOf(navArgument("cid") { type = NavType.StringType })) { back ->
                val cid = back.arguments?.getString("cid").orEmpty()
                val conv = state.conversations.firstOrNull { it.id == cid }
                if (conv != null) {
                    CrewInfoScreen(
                        state = state,
                        conversation = conv,
                        onBack = { nav.popBackStack() },
                        onLoadInvites = { vm.loadCrewInvites(cid) },
                        onUpdateMeta = { n, note -> vm.updateCrewMeta(conv, n, note) },
                        onAddMember = { vm.addCrewMember(conv, it) },
                        onRemoveMember = { vm.removeCrewMember(cid, it) },
                        onTransferOwner = { vm.transferCrewOwner(cid, it) },
                        onCreateInvite = { vm.createCrewInvite(conv) },
                        onRevokeInvite = { vm.revokeCrewInvite(cid, it) },
                        onLeave = {
                            vm.leaveCrew(cid) {
                                nav.popBackStack("home", false)
                            }
                        },
                        onOpenUser = openUser,
                    )
                }
            }
            composable("notifications") {
                LaunchedEffect(Unit) {
                    vm.markNotificationsRead()
                }
                NotificationsScreen(
                    state = state,
                    onBack = { nav.popBackStack() },
                    onMarkAllRead = vm::markNotificationsRead,
                    onOpenUser = openUser,
                )
            }
        }
    }
}
