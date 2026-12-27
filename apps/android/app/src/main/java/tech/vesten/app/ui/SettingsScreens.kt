package tech.vesten.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import tech.vesten.app.R
import tech.vesten.app.VestenApp
import tech.vesten.app.data.LocaleHelper

@Composable
fun PinLockScreen(
    error: String?,
    onUnlock: (String) -> Unit,
    onUsePassword: () -> Unit,
) {
    var pin by remember { mutableStateOf("") }
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .statusBarsPadding()
            .navigationBarsPadding()
            .padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text("Enter your PIN", fontSize = 24.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(6.dp))
        Text("Your session stays signed in on this device.", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp)
        Spacer(Modifier.height(16.dp))
        OutlinedTextField(
            value = pin,
            onValueChange = { pin = it.filter(Char::isDigit).take(6) },
            label = { Text("4 to 6 digits") },
            visualTransformation = PasswordVisualTransformation(),
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
        )
        if (!error.isNullOrBlank()) {
            Spacer(Modifier.height(8.dp))
            Text(error, color = MaterialTheme.colorScheme.error, fontSize = 13.sp)
        }
        Spacer(Modifier.height(14.dp))
        Button(onClick = { onUnlock(pin); pin = "" }, modifier = Modifier.fillMaxWidth().height(48.dp)) {
            Text("Unlock")
        }
        TextButton(onClick = onUsePassword) {
            Text("Sign in with password instead")
        }
    }
}

@Composable
fun RecoverAccountScreen(
    state: UiState,
    onBack: () -> Unit,
    onStartRecovery: (String, String) -> Unit,
    onCompleteRecovery: (String, String) -> Unit,
    onRequestEmailReset: (String) -> Unit,
) {
    var mode by remember { mutableIntStateOf(0) }
    var handle by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var newPassword by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .statusBarsPadding()
            .navigationBarsPadding()
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = stringResource(R.string.action_back)) }
            Text(stringResource(R.string.recover_title), fontSize = 20.sp, fontWeight = FontWeight.Bold)
        }
        TabRow(selectedTabIndex = mode) {
            Tab(selected = mode == 0, onClick = { mode = 0 }, text = { Text(stringResource(R.string.recover_code_tab)) })
            Tab(selected = mode == 1, onClick = { mode = 1 }, text = { Text(stringResource(R.string.recover_email_tab)) })
        }
        if (state.error != null) {
            Text(state.error, color = MaterialTheme.colorScheme.error, fontSize = 13.sp)
        }
        if (mode == 0) {
            if (state.recoveryResetToken == null) {
                OutlinedTextField(value = handle, onValueChange = { handle = it }, label = { Text(stringResource(R.string.auth_handle)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = code, onValueChange = { code = it }, label = { Text(stringResource(R.string.recover_code_label)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Button(
                    onClick = { onStartRecovery(handle, code) },
                    enabled = !state.busy,
                    modifier = Modifier.fillMaxWidth().height(48.dp),
                ) { Text(stringResource(R.string.recover_verify_code)) }
            } else {
                Text(stringResource(R.string.recover_verified_prefix, state.recoveryHandle))
                OutlinedTextField(
                    value = newPassword,
                    onValueChange = { newPassword = it },
                    label = { Text(stringResource(R.string.recover_new_password)) },
                    visualTransformation = PasswordVisualTransformation(),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                Button(
                    onClick = { onCompleteRecovery(code, newPassword) },
                    enabled = !state.busy,
                    modifier = Modifier.fillMaxWidth().height(48.dp),
                ) { Text(stringResource(R.string.recover_reset_password)) }
            }
        } else {
            Text(stringResource(R.string.recover_email_hint), fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            OutlinedTextField(value = email, onValueChange = { email = it }, label = { Text(stringResource(R.string.recover_email_label)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
            Button(
                onClick = { onRequestEmailReset(email) },
                enabled = !state.busy,
                modifier = Modifier.fillMaxWidth().height(48.dp),
            ) { Text(stringResource(R.string.recover_send_reset)) }
        }
    }
}

@Composable
fun SafetyNumberDialog(handle: String, digits: List<String>, onDismiss: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.safety_title, handle)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(stringResource(R.string.safety_desc), fontSize = 13.sp)
                Text(
                    digits.chunked(4).joinToString("\n") { it.joinToString("  ") },
                    fontFamily = FontFamily.Monospace,
                    fontSize = 15.sp,
                    fontWeight = FontWeight.SemiBold,
                )
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.action_done)) } },
    )
}

@Composable
fun ArchivedMomentsScreen(
    state: UiState,
    onBack: () -> Unit,
    onUnarchive: (String) -> Unit,
    onDelete: (String) -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .statusBarsPadding()
            .navigationBarsPadding(),
    ) {
        Row(modifier = Modifier.fillMaxWidth().padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = stringResource(R.string.action_back)) }
            Text(stringResource(R.string.archived_title), fontSize = 20.sp, fontWeight = FontWeight.Bold)
        }
        HorizontalDivider()
        if (state.archivedMoments.isEmpty()) {
            Column(modifier = Modifier.fillMaxSize().padding(32.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Text(stringResource(R.string.archived_empty), color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        } else {
            LazyColumn(contentPadding = PaddingValues(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(state.archivedMoments, key = { it.id }) { m ->
                    Surface(shape = RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.surface) {
                        Column(modifier = Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(m.text.ifBlank { stringResource(R.string.user_profile_posts) }, fontSize = 14.sp)
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedButton(onClick = { onUnarchive(m.id) }) { Text(stringResource(R.string.action_restore)) }
                                TextButton(onClick = { onDelete(m.id) }) { Text(stringResource(R.string.action_delete), color = MaterialTheme.colorScheme.error) }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun AccountSettingsScreen(
    state: UiState,
    onBack: () -> Unit,
    onOpenThemeStudio: () -> Unit,
    onLoadData: () -> Unit,
    onChangeHandle: (String) -> Unit,
    onUpdateSettings: (Boolean?, Boolean?, Boolean?) -> Unit,
    onStepUp: (String) -> Unit,
    onChangePassword: (String) -> Unit,
    onRegenerateCodes: () -> Unit,
    onAddEmail: (String) -> Unit,
    onVerifyEmail: (String) -> Unit,
    onRemoveEmail: () -> Unit,
    onRevokeSession: (String) -> Unit,
    onRevokeOthers: () -> Unit,
    onUnblock: (String) -> Unit,
    onExportData: () -> Unit,
    onDeleteAccount: (String) -> Unit,
    onSetAppPin: (String) -> Unit,
    onDisableAppPin: () -> Unit,
    onSetRefreshRate: (Int) -> Unit = {},
) {
    LaunchedEffect(Unit) { onLoadData() }
    val ctx = LocalContext.current
    val clipboard = LocalClipboardManager.current
    var crashLog by remember { mutableStateOf(VestenApp.readLastCrash(ctx)) }
    var selectedLang by remember { mutableStateOf(LocaleHelper.savedLanguage(ctx)) }
    var handleDraft by remember(state.handle) { mutableStateOf(state.handle) }
    var pinDraft by remember { mutableStateOf("") }
    var stepUpPass by remember { mutableStateOf("") }
    var newPass by remember { mutableStateOf("") }
    var emailDraft by remember { mutableStateOf("") }
    var emailCode by remember { mutableStateOf("") }
    var confirmDelete by remember { mutableStateOf("") }
    LaunchedEffect(state.emailSentSeq) {
        if (state.emailSentSeq > 0) emailDraft = ""
    }
    LaunchedEffect(state.emailVerifiedSeq) {
        if (state.emailVerifiedSeq > 0) emailCode = ""
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .statusBarsPadding()
            .navigationBarsPadding(),
    ) {
        Row(modifier = Modifier.fillMaxWidth().padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = stringResource(R.string.action_back)) }
            Text(stringResource(R.string.settings_title), fontSize = 20.sp, fontWeight = FontWeight.Bold)
        }
        HorizontalDivider()
        LazyColumn(contentPadding = PaddingValues(14.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item {
                Surface(shape = RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.surface) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("App PIN lock", fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                        Text(
                            if (state.pinEnabled) "PIN lock is enabled on this device."
                            else "Add a local 4 to 6 digit PIN so reopening Vesten unlocks quickly.",
                            fontSize = 12.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                            OutlinedTextField(
                                value = pinDraft,
                                onValueChange = { pinDraft = it.filter(Char::isDigit).take(6) },
                                label = { Text("4 to 6 digits") },
                                visualTransformation = PasswordVisualTransformation(),
                                singleLine = true,
                                modifier = Modifier.weight(1f),
                            )
                            Button(onClick = { onSetAppPin(pinDraft); pinDraft = "" }) {
                                Text(if (state.pinEnabled) "Change" else "Enable")
                            }
                        }
                        if (state.pinEnabled) {
                            TextButton(onClick = onDisableAppPin) {
                                Text("Disable PIN", color = MaterialTheme.colorScheme.error)
                            }
                        }
                    }
                }
            }
            item {
                Surface(shape = RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.surface) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(stringResource(R.string.theme_studio_title), fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                        Text(stringResource(R.string.theme_studio_desc), fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        OutlinedButton(onClick = onOpenThemeStudio, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(10.dp)) {
                            Text(stringResource(R.string.theme_open_studio))
                        }
                    }
                }
            }
            item {
                Surface(shape = RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.surface) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(stringResource(R.string.settings_refresh_rate), fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                        Text(stringResource(R.string.settings_refresh_desc), fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            listOf(2 to "Fast (2s)", 4 to "Balanced (4s)", 10 to "Saver (10s)").forEach { (sec, label) ->
                                FilterChip(
                                    selected = state.refreshRateSec == sec,
                                    onClick = { onSetRefreshRate(sec) },
                                    label = { Text(label) },
                                )
                            }
                        }
                    }
                }
            }
            item {
                Surface(shape = RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.surface) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(stringResource(R.string.settings_language), fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                        Text(stringResource(R.string.settings_language_desc), fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            items(LocaleHelper.options, key = { it.tag }) { opt ->
                                val label = if (opt.tag.isEmpty()) stringResource(R.string.settings_language_system) else opt.label
                                FilterChip(
                                    selected = selectedLang == opt.tag,
                                    onClick = {
                                        selectedLang = opt.tag
                                        LocaleHelper.applyLanguage(ctx, opt.tag)
                                    },
                                    label = { Text(label) },
                                )
                            }
                        }
                    }
                }
            }
            item {
                Surface(shape = RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.surface) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text(stringResource(R.string.settings_privacy), fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                        Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Text(stringResource(R.string.settings_discoverable), modifier = Modifier.weight(1f), fontSize = 14.sp)
                            Switch(checked = state.settings.discoverable, onCheckedChange = { onUpdateSettings(it, null, null) })
                        }
                        Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Text(stringResource(R.string.settings_presence), modifier = Modifier.weight(1f), fontSize = 14.sp)
                            Switch(checked = state.settings.presenceVisible, onCheckedChange = { onUpdateSettings(null, it, null) })
                        }
                        Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Text(stringResource(R.string.settings_typing), modifier = Modifier.weight(1f), fontSize = 14.sp)
                            Switch(checked = state.settings.typingEnabled, onCheckedChange = { onUpdateSettings(null, null, it) })
                        }
                    }
                }
            }
            item {
                Surface(shape = RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.surface) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(stringResource(R.string.settings_handle), fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                        state.handleChangeAllowedAt?.let {
                            Text(stringResource(R.string.settings_handle_after, it), fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                            OutlinedTextField(value = handleDraft, onValueChange = { handleDraft = it }, singleLine = true, modifier = Modifier.weight(1f))
                            Button(onClick = { onChangeHandle(handleDraft) }) { Text(stringResource(R.string.action_save)) }
                        }
                    }
                }
            }
            item {
                Surface(shape = RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.surface) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(stringResource(R.string.settings_security), fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                        Text(
                            if (state.stepUpActive) stringResource(R.string.settings_security_confirmed)
                            else stringResource(R.string.settings_security_hint),
                            fontSize = 12.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                            OutlinedTextField(
                                value = stepUpPass,
                                onValueChange = { stepUpPass = it },
                                visualTransformation = PasswordVisualTransformation(),
                                placeholder = { Text(stringResource(R.string.settings_current_password)) },
                                singleLine = true,
                                modifier = Modifier.weight(1f),
                            )
                            Button(onClick = { onStepUp(stepUpPass); stepUpPass = "" }) { Text(stringResource(R.string.settings_unlock)) }
                        }
                    }
                }
            }
            item {
                Surface(shape = RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.surface) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(stringResource(R.string.settings_password_codes), fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                        OutlinedTextField(
                            value = newPass,
                            onValueChange = { newPass = it },
                            visualTransformation = PasswordVisualTransformation(),
                            label = { Text(stringResource(R.string.settings_new_password)) },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(onClick = { onChangePassword(newPass); newPass = "" }) { Text(stringResource(R.string.settings_change_password)) }
                            OutlinedButton(onClick = onRegenerateCodes) { Text(stringResource(R.string.settings_new_codes)) }
                        }
                    }
                }
            }
            item {
                Surface(shape = RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.surface) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(stringResource(R.string.settings_recovery_email), fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                        val es = state.emailStatus
                        if (es?.verifiedEmail != null) {
                            Text(stringResource(R.string.settings_verified_email, es.verifiedEmail), fontSize = 13.sp)
                            OutlinedButton(onClick = onRemoveEmail, enabled = !state.emailBusy) { Text(stringResource(R.string.settings_remove_email)) }
                        } else {
                            if (!state.stepUpActive) {
                                Text(
                                    "Confirm your password in Security above before sending a code.",
                                    fontSize = 12.sp,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            if (es?.pendingEmail != null) {
                                Text(stringResource(R.string.settings_pending_email, es.pendingEmail), fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                    OutlinedTextField(value = emailCode, onValueChange = { emailCode = it }, label = { Text(stringResource(R.string.settings_code_hint)) }, singleLine = true, modifier = Modifier.weight(1f))
                                    Button(onClick = { onVerifyEmail(emailCode) }, enabled = !state.emailBusy) {
                                        if (state.emailBusy) {
                                            CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
                                        } else {
                                            Text(stringResource(R.string.settings_verify))
                                        }
                                    }
                                }
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                OutlinedTextField(value = emailDraft, onValueChange = { emailDraft = it }, label = { Text(stringResource(R.string.settings_add_email)) }, singleLine = true, modifier = Modifier.weight(1f))
                                Button(onClick = { onAddEmail(emailDraft) }, enabled = !state.emailBusy) {
                                    if (state.emailBusy) {
                                        CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
                                    } else {
                                        Text(stringResource(R.string.action_send))
                                    }
                                }
                            }
                        }
                        state.emailError?.takeIf { it.isNotBlank() }?.let { err ->
                            Text(err, fontSize = 12.sp, color = MaterialTheme.colorScheme.error)
                        }
                        state.emailNotice?.takeIf { it.isNotBlank() }?.let { note ->
                            Text(note, fontSize = 12.sp, color = MaterialTheme.colorScheme.primary)
                        }
                    }
                }
            }
            item {
                Surface(shape = RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.surface) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Text(stringResource(R.string.settings_sessions, state.sessions.size), fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                            TextButton(onClick = onRevokeOthers) { Text(stringResource(R.string.settings_sign_out_others)) }
                        }
                        state.sessions.forEach { s ->
                            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(if (s.current) stringResource(R.string.settings_this_device) else s.userAgent.take(36), fontSize = 13.sp, fontWeight = FontWeight.Medium)
                                    val ipText = s.ip?.takeIf { it.isNotBlank() }
                                    if (ipText != null) {
                                        Text(ipText, fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    }
                                }
                                if (!s.current) TextButton(onClick = { onRevokeSession(s.id) }) { Text(stringResource(R.string.action_revoke)) }
                            }
                        }
                    }
                }
            }
            if (state.blocks.isNotEmpty()) {
                item {
                    Surface(shape = RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.surface) {
                        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(stringResource(R.string.settings_blocked), fontWeight = FontWeight.SemiBold)
                            state.blocks.forEach { b ->
                                Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                    Text("@${b.handle}", modifier = Modifier.weight(1f))
                                    OutlinedButton(onClick = { onUnblock(b.id) }) { Text(stringResource(R.string.action_unblock)) }
                                }
                            }
                        }
                    }
                }
            }
            item {
                Surface(shape = RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.surface) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(stringResource(R.string.settings_events), fontWeight = FontWeight.SemiBold)
                        state.securityEvents.take(10).forEach { ev ->
                            val ipText = ev.ip?.takeIf { it.isNotBlank() }
                            Text(if (ipText != null) "${ev.type} ($ipText)" else ev.type, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }
            item {
                Surface(shape = RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.surface) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text(stringResource(R.string.settings_data), fontWeight = FontWeight.SemiBold)
                        OutlinedButton(onClick = onExportData, modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.settings_export)) }
                        Spacer(Modifier.height(4.dp))
                        OutlinedTextField(value = confirmDelete, onValueChange = { confirmDelete = it }, label = { Text(stringResource(R.string.settings_delete_hint, state.handle)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                        Button(
                            onClick = { onDeleteAccount(confirmDelete) },
                            colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                            modifier = Modifier.fillMaxWidth(),
                        ) { Text(stringResource(R.string.settings_delete_account)) }
                    }
                }
            }
            if (!crashLog.isNullOrBlank()) {
                item {
                    Surface(shape = RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.surface) {
                        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("Diagnostics", fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                            Text("A previous crash report was saved on this device.", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedButton(onClick = { crashLog?.let { clipboard.setText(AnnotatedString(it)) } }) { Text("Copy crash log") }
                                TextButton(onClick = { VestenApp.clearLastCrash(ctx); crashLog = null }) { Text("Clear") }
                            }
                        }
                    }
                }
            }
        }
    }
}
