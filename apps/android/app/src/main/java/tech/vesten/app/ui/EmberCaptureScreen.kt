package tech.vesten.app.ui

import android.Manifest
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.outlined.CameraAlt
import androidx.compose.material.icons.outlined.Cameraswitch
import androidx.compose.material.icons.outlined.FlashAuto
import androidx.compose.material.icons.outlined.FlashOff
import androidx.compose.material.icons.outlined.FlashOn
import androidx.compose.material.icons.outlined.PhotoLibrary
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import tech.vesten.app.R
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream

@Composable
fun EmberCaptureScreen(
    state: UiState,
    onBack: () -> Unit,
    onShare: (String, String, String, String?, Int?, List<PendingAttachment>) -> Unit,
) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val lifecycleOwner = LocalLifecycleOwner.current
    val mainExecutor = remember(ctx) { ContextCompat.getMainExecutor(ctx) }
    val hasCamera = remember { ctx.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY) }

    var caption by rememberSaveable { mutableStateOf("") }
    var ttlHours by rememberSaveable { mutableIntStateOf(24) }
    var audience by rememberSaveable { mutableStateOf("friends") }
    var selectedCrewId by rememberSaveable { mutableStateOf<String?>(null) }
    var useFrontCamera by rememberSaveable { mutableStateOf(false) }
    var flashMode by rememberSaveable { mutableIntStateOf(ImageCapture.FLASH_MODE_OFF) }
    var capturedBytes by remember { mutableStateOf<ByteArray?>(null) }
    var capturedName by remember { mutableStateOf("ember.jpg") }
    var hasPermission by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED,
        )
    }
    var permissionRequested by rememberSaveable { mutableStateOf(false) }
    var cameraError by remember { mutableStateOf<String?>(null) }
    var capturing by remember { mutableStateOf(false) }
    var imageCapture by remember { mutableStateOf<ImageCapture?>(null) }
    val previewView = remember(ctx) {
        PreviewView(ctx).apply {
            scaleType = PreviewView.ScaleType.FILL_CENTER
            implementationMode = PreviewView.ImplementationMode.COMPATIBLE
        }
    }
    val crews = state.conversations.filter { it.type == "crew" }
    val accent = MaterialTheme.colorScheme.primary

    val permissionLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        hasPermission = granted
    }

    val galleryLauncher = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            scope.launch {
                val res = withContext(Dispatchers.IO) { readUriBytesLimited(ctx, uri, 24L * 1024L * 1024L) }
                if (res is UriReadResult.Ok) {
                    val (optimized, _) = withContext(Dispatchers.IO) {
                        compressImageBytes(res.bytes, "image/jpeg", maxDim = 1600, quality = 84)
                    }
                    capturedBytes = optimized
                    capturedName = "ember-gallery.jpg"
                } else if (res is UriReadResult.TooLarge) {
                    cameraError = "Images must be ${res.limitMb} MB or smaller."
                } else if (res is UriReadResult.Failed) {
                    cameraError = res.message
                }
            }
        }
    }

    LaunchedEffect(hasCamera) {
        if (hasCamera && !hasPermission && !permissionRequested) {
            permissionRequested = true
            permissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    val previewBitmap = rememberDecodedImage(capturedBytes, 1280)

    DisposableEffect(hasCamera, hasPermission, useFrontCamera, flashMode, previewBitmap == null) {
        var providerRef: ProcessCameraProvider? = null
        if (hasCamera && hasPermission && previewBitmap == null) {
            val future = ProcessCameraProvider.getInstance(ctx)
            future.addListener(
                {
                    runCatching {
                        val provider = future.get()
                        providerRef = provider
                        val preview = Preview.Builder().build().also {
                            it.surfaceProvider = previewView.surfaceProvider
                        }
                        val capture = ImageCapture.Builder()
                            .setCaptureMode(ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY)
                            .setFlashMode(flashMode)
                            .build()
                        val preferred = if (useFrontCamera) {
                            CameraSelector.DEFAULT_FRONT_CAMERA
                        } else {
                            CameraSelector.DEFAULT_BACK_CAMERA
                        }
                        val selector = if (provider.hasCamera(preferred)) {
                            preferred
                        } else if (provider.hasCamera(CameraSelector.DEFAULT_BACK_CAMERA)) {
                            CameraSelector.DEFAULT_BACK_CAMERA
                        } else {
                            CameraSelector.DEFAULT_FRONT_CAMERA
                        }
                        provider.unbindAll()
                        provider.bindToLifecycle(lifecycleOwner, selector, preview, capture)
                        imageCapture = capture
                        cameraError = null
                    }.onFailure {
                        cameraError = it.message
                    }
                },
                mainExecutor,
            )
        }
        onDispose {
            runCatching { providerRef?.unbindAll() }
            imageCapture = null
        }
    }

    LaunchedEffect(flashMode, imageCapture) {
        imageCapture?.flashMode = flashMode
    }

    val takePhoto: () -> Unit = {
        val capture = imageCapture
        if (capture != null && !capturing) {
            capturing = true
            capture.takePicture(
                mainExecutor,
                object : ImageCapture.OnImageCapturedCallback() {
                    override fun onCaptureSuccess(image: ImageProxy) {
                        val rotation = image.imageInfo.rotationDegrees
                        val rawBytes = imageProxyToJpeg(image)
                        image.close()
                        capturing = false
                        if (rawBytes != null && rawBytes.isNotEmpty()) {
                            capturedBytes = optimizePhotoBytes(rawBytes, rotationDegrees = rotation, mirrorHorizontal = useFrontCamera)
                            capturedName = "ember.jpg"
                        }
                    }

                    override fun onError(exception: ImageCaptureException) {
                        capturing = false
                        cameraError = exception.message
                    }
                },
            )
        }
    }

    val cycleFlash: () -> Unit = {
        flashMode = when (flashMode) {
            ImageCapture.FLASH_MODE_OFF -> ImageCapture.FLASH_MODE_ON
            ImageCapture.FLASH_MODE_ON -> ImageCapture.FLASH_MODE_AUTO
            else -> ImageCapture.FLASH_MODE_OFF
        }
    }

    val flashIcon = when (flashMode) {
        ImageCapture.FLASH_MODE_ON -> Icons.Outlined.FlashOn
        ImageCapture.FLASH_MODE_AUTO -> Icons.Outlined.FlashAuto
        else -> Icons.Outlined.FlashOff
    }

    val canShare = (caption.isNotBlank() || capturedBytes != null) && !state.busy

    Box(modifier = Modifier.fillMaxSize().background(Color(0xFF0A0B0E))) {
        when {
            previewBitmap != null -> {
                Image(
                    bitmap = previewBitmap,
                    contentDescription = null,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize(),
                )
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(
                            Brush.verticalGradient(
                                colors = listOf(Color(0x800A0B0E), Color.Transparent, Color(0xCC0A0B0E)),
                            ),
                        ),
                )
            }
            hasCamera && hasPermission && cameraError == null -> {
                AndroidView(
                    factory = { previewView },
                    modifier = Modifier.fillMaxSize(),
                )
            }
            else -> {
                FrostAmbientBackground {
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(horizontal = 28.dp),
                        verticalArrangement = Arrangement.Center,
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Surface(
                            shape = CircleShape,
                            color = MaterialTheme.colorScheme.surfaceVariant,
                            modifier = Modifier.size(84.dp),
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(
                                    Icons.Outlined.CameraAlt,
                                    contentDescription = null,
                                    tint = MaterialTheme.colorScheme.primary,
                                    modifier = Modifier.size(36.dp),
                                )
                            }
                        }
                        Spacer(Modifier.height(16.dp))
                        Text(
                            text = if (!hasCamera || cameraError != null) stringResource(R.string.ember_camera_unavailable)
                            else stringResource(R.string.ember_permission_title),
                            color = MaterialTheme.colorScheme.onBackground,
                            fontSize = 18.sp,
                            fontWeight = FontWeight.SemiBold,
                            textAlign = TextAlign.Center,
                        )
                        if (hasCamera && !hasPermission) {
                            Spacer(Modifier.height(8.dp))
                            Text(
                                text = stringResource(R.string.ember_permission_body),
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                fontSize = 13.sp,
                                textAlign = TextAlign.Center,
                            )
                            Spacer(Modifier.height(16.dp))
                            Button(
                                onClick = { permissionLauncher.launch(Manifest.permission.CAMERA) },
                                shape = RoundedCornerShape(12.dp),
                            ) {
                                Text(stringResource(R.string.ember_allow_camera))
                            }
                        }
                        Spacer(Modifier.height(96.dp))
                    }
                }
            }
        }

        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .imePadding(),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                IconButton(
                    onClick = onBack,
                    modifier = Modifier.size(40.dp).clip(CircleShape).background(Color(0x88111318)),
                ) {
                    Icon(Icons.Rounded.Close, contentDescription = stringResource(R.string.action_close), tint = Color.White)
                }
                Text(
                    text = stringResource(R.string.ember_title),
                    color = Color.White,
                    fontSize = 16.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.weight(1f),
                    textAlign = TextAlign.Center,
                )
                if (previewBitmap != null) {
                    IconButton(
                        onClick = { capturedBytes = null },
                        modifier = Modifier.size(40.dp).clip(CircleShape).background(Color(0x88111318)),
                    ) {
                        Icon(Icons.Rounded.Refresh, contentDescription = stringResource(R.string.action_retake), tint = Color.White)
                    }
                } else if (hasCamera && hasPermission) {
                    IconButton(
                        onClick = cycleFlash,
                        modifier = Modifier.size(40.dp).clip(CircleShape).background(Color(0x88111318)),
                    ) {
                        Icon(flashIcon, contentDescription = stringResource(R.string.ember_flash), tint = Color.White)
                    }
                } else {
                    Spacer(Modifier.size(40.dp))
                }
            }

            if (previewBitmap == null) {
                Surface(
                    color = Color(0x99111318),
                    shape = RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 16.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            OutlinedButton(
                                onClick = { galleryLauncher.launch("image/*") },
                                shape = RoundedCornerShape(12.dp),
                            ) {
                                Icon(Icons.Outlined.PhotoLibrary, contentDescription = null, tint = Color.White, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp))
                                Text(stringResource(R.string.action_gallery), color = Color.White)
                            }
                            if (hasCamera && hasPermission && cameraError == null) {
                                IconButton(
                                    onClick = takePhoto,
                                    enabled = !capturing,
                                    modifier = Modifier
                                        .size(72.dp)
                                        .clip(CircleShape)
                                        .border(3.dp, Color.White, CircleShape)
                                        .padding(6.dp)
                                        .clip(CircleShape)
                                        .background(Color.White.copy(alpha = if (capturing) 0.5f else 0.92f)),
                                ) {}
                                IconButton(
                                    onClick = { useFrontCamera = !useFrontCamera },
                                    modifier = Modifier.size(46.dp).clip(CircleShape).background(Color(0x66222630)),
                                ) {
                                    Icon(Icons.Outlined.Cameraswitch, contentDescription = stringResource(R.string.ember_flip_camera), tint = Color.White)
                                }
                            } else {
                                Spacer(Modifier.width(64.dp))
                            }
                        }
                    }
                }
            } else {
                Surface(
                    color = Color(0xD9111318),
                    shape = RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp, vertical = 14.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        OutlinedTextField(
                            value = caption,
                            onValueChange = { caption = it },
                            placeholder = { Text(stringResource(R.string.ember_caption_hint), color = Color(0xFF9EA6B5)) },
                            maxLines = 3,
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(14.dp),
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedBorderColor = accent,
                                unfocusedBorderColor = Color(0x559199A8),
                                focusedTextColor = Color.White,
                                unfocusedTextColor = Color.White,
                                focusedContainerColor = Color(0x551A1D24),
                                unfocusedContainerColor = Color(0x441A1D24),
                            ),
                        )
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Text(stringResource(R.string.ember_ttl_label), color = Color(0xFF9EA6B5), fontSize = 12.sp)
                            listOf(1, 6, 24, 72).forEach { h ->
                                FilterChip(
                                    selected = ttlHours == h,
                                    onClick = { ttlHours = h },
                                    label = { Text("${h}h", fontSize = 12.sp) },
                                    colors = FilterChipDefaults.filterChipColors(
                                        selectedContainerColor = accent,
                                        selectedLabelColor = Color.White,
                                        labelColor = Color(0xFFDDE2EC),
                                    ),
                                )
                            }
                        }
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            item {
                                FilterChip(
                                    selected = audience == "friends",
                                    onClick = { audience = "friends"; selectedCrewId = null },
                                    label = { Text(stringResource(R.string.ember_audience_friends), fontSize = 12.sp) },
                                    colors = FilterChipDefaults.filterChipColors(
                                        selectedContainerColor = accent.copy(alpha = 0.28f),
                                        selectedLabelColor = Color.White,
                                        labelColor = Color(0xFFDDE2EC),
                                    ),
                                )
                            }
                            item {
                                FilterChip(
                                    selected = audience == "inner",
                                    onClick = { audience = "inner"; selectedCrewId = null },
                                    label = { Text(stringResource(R.string.ember_audience_inner), fontSize = 12.sp) },
                                    colors = FilterChipDefaults.filterChipColors(
                                        selectedContainerColor = accent.copy(alpha = 0.28f),
                                        selectedLabelColor = Color.White,
                                        labelColor = Color(0xFFDDE2EC),
                                    ),
                                )
                            }
                            if (crews.isNotEmpty()) {
                                item {
                                    FilterChip(
                                        selected = audience == "crew",
                                        onClick = { audience = "crew"; selectedCrewId = crews.first().id },
                                        label = { Text(stringResource(R.string.ember_audience_crew), fontSize = 12.sp) },
                                        colors = FilterChipDefaults.filterChipColors(
                                            selectedContainerColor = accent.copy(alpha = 0.28f),
                                            selectedLabelColor = Color.White,
                                            labelColor = Color(0xFFDDE2EC),
                                        ),
                                    )
                                }
                            }
                            item {
                                FilterChip(
                                    selected = audience == "only_me",
                                    onClick = { audience = "only_me"; selectedCrewId = null },
                                    label = { Text(stringResource(R.string.ember_audience_only_me), fontSize = 12.sp) },
                                    colors = FilterChipDefaults.filterChipColors(
                                        selectedContainerColor = accent.copy(alpha = 0.28f),
                                        selectedLabelColor = Color.White,
                                        labelColor = Color(0xFFDDE2EC),
                                    ),
                                )
                            }
                        }
                        if (audience == "crew" && crews.isNotEmpty()) {
                            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                items(crews, key = { it.id }) { crew ->
                                    FilterChip(
                                        selected = selectedCrewId == crew.id,
                                        onClick = { selectedCrewId = crew.id },
                                        label = { Text(crew.title, fontSize = 12.sp) },
                                        colors = FilterChipDefaults.filterChipColors(
                                            selectedContainerColor = accent,
                                            selectedLabelColor = Color.White,
                                            labelColor = Color(0xFFDDE2EC),
                                        ),
                                    )
                                }
                            }
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            OutlinedButton(
                                onClick = { galleryLauncher.launch("image/*") },
                                shape = RoundedCornerShape(12.dp),
                            ) {
                                Icon(Icons.Outlined.PhotoLibrary, contentDescription = null, tint = Color.White, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp))
                                Text(stringResource(R.string.action_gallery), color = Color.White)
                            }
                            Spacer(Modifier.weight(1f))
                            Button(
                                onClick = {
                                    val atts = capturedBytes?.let {
                                        listOf(PendingAttachment(capturedName, "image/jpeg", "image", it))
                                    }.orEmpty()
                                    onShare("ember", caption, audience, selectedCrewId, ttlHours, atts)
                                },
                                enabled = canShare,
                                shape = RoundedCornerShape(12.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = accent),
                            ) {
                                Icon(Icons.AutoMirrored.Rounded.Send, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp))
                                Text(stringResource(R.string.ember_share_ember), fontWeight = FontWeight.SemiBold)
                            }
                        }
                    }
                }
            }
        }
    }
}

private fun imageProxyToJpeg(image: ImageProxy): ByteArray? = runCatching {
    val buffer = image.planes[0].buffer
    val bytes = ByteArray(buffer.remaining())
    buffer.get(bytes)
    bytes
}.getOrNull()

private fun optimizePhotoBytes(
    raw: ByteArray,
    maxDimension: Int = 1600,
    rotationDegrees: Int = 0,
    mirrorHorizontal: Boolean = false,
): ByteArray {
    return runCatching {
        val original = BitmapFactory.decodeByteArray(raw, 0, raw.size) ?: return raw
        val exifAngle = if (rotationDegrees != 0) {
            rotationDegrees.toFloat()
        } else {
            when (
                runCatching {
                    ExifInterface(ByteArrayInputStream(raw)).getAttributeInt(
                        ExifInterface.TAG_ORIENTATION,
                        ExifInterface.ORIENTATION_NORMAL,
                    )
                }.getOrDefault(ExifInterface.ORIENTATION_NORMAL)
            ) {
                ExifInterface.ORIENTATION_ROTATE_90 -> 90f
                ExifInterface.ORIENTATION_ROTATE_180 -> 180f
                ExifInterface.ORIENTATION_ROTATE_270 -> 270f
                else -> 0f
            }
        }
        val matrix = Matrix()
        if (exifAngle != 0f) matrix.postRotate(exifAngle)
        if (mirrorHorizontal) matrix.postScale(-1f, 1f)
        val maxSide = maxOf(original.width, original.height)
        if (maxSide > maxDimension) {
            val scale = maxDimension.toFloat() / maxSide.toFloat()
            matrix.postScale(scale, scale)
        }
        val transformed = Bitmap.createBitmap(original, 0, 0, original.width, original.height, matrix, true)
        val out = ByteArrayOutputStream()
        transformed.compress(Bitmap.CompressFormat.JPEG, 86, out)
        if (transformed !== original) original.recycle()
        transformed.recycle()
        out.toByteArray()
    }.getOrDefault(raw)
}
