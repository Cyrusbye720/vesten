package tech.vesten.app.ui

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.video.FallbackStrategy
import androidx.camera.video.FileOutputOptions
import androidx.camera.video.Quality
import androidx.camera.video.QualitySelector
import androidx.camera.video.Recorder
import androidx.camera.video.Recording
import androidx.camera.video.VideoCapture
import androidx.camera.video.VideoRecordEvent
import androidx.camera.view.PreviewView
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Cameraswitch
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.delay
import tech.vesten.app.R
import java.io.ByteArrayOutputStream
import java.io.File

@Composable
fun ChatCameraDialog(
    onCaptured: (ByteArray) -> Unit,
    onVideoCaptured: (ByteArray, String, String) -> Unit = { _, _, _ -> },
    onDismiss: () -> Unit,
) {
    val ctx = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val mainExecutor = remember(ctx) { ContextCompat.getMainExecutor(ctx) }
    var useFront by remember { mutableStateOf(false) }
    var videoMode by remember { mutableStateOf(false) }
    var hasPermission by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED,
        )
    }
    var hasAudioPermission by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED,
        )
    }
    var requested by remember { mutableStateOf(false) }
    var capturing by remember { mutableStateOf(false) }
    var isRecording by remember { mutableStateOf(false) }
    var recordSeconds by remember { mutableIntStateOf(0) }
    var imageCapture by remember { mutableStateOf<ImageCapture?>(null) }
    var videoCapture by remember { mutableStateOf<VideoCapture<Recorder>?>(null) }
    var activeRecording by remember { mutableStateOf<Recording?>(null) }
    var activeVideoFile by remember { mutableStateOf<File?>(null) }

    val previewView = remember(ctx) {
        PreviewView(ctx).apply {
            scaleType = PreviewView.ScaleType.FILL_CENTER
            implementationMode = PreviewView.ImplementationMode.COMPATIBLE
        }
    }

    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { results ->
        hasPermission = results[Manifest.permission.CAMERA] == true || hasPermission
        hasAudioPermission = results[Manifest.permission.RECORD_AUDIO] == true || hasAudioPermission
    }

    LaunchedEffect(Unit) {
        if (!hasPermission && !requested) {
            requested = true
            launcher.launch(arrayOf(Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO))
        }
    }

    LaunchedEffect(isRecording) {
        if (isRecording) {
            recordSeconds = 0
            while (isRecording) {
                delay(1000)
                recordSeconds += 1
            }
        }
    }

    DisposableEffect(hasPermission, useFront, videoMode) {
        var providerRef: ProcessCameraProvider? = null
        if (hasPermission) {
            val future = ProcessCameraProvider.getInstance(ctx)
            future.addListener(
                {
                    runCatching {
                        val provider = future.get()
                        providerRef = provider
                        val preview = Preview.Builder().build().also {
                            it.setSurfaceProvider(previewView.surfaceProvider)
                        }
                        val selector = if (useFront) CameraSelector.DEFAULT_FRONT_CAMERA else CameraSelector.DEFAULT_BACK_CAMERA
                        provider.unbindAll()
                        if (videoMode) {
                            val qualitySelector = QualitySelector.from(
                                Quality.SD,
                                FallbackStrategy.lowerQualityOrHigherThan(Quality.SD),
                            )
                            val recorder = Recorder.Builder().setQualitySelector(qualitySelector).build()
                            val vCap = VideoCapture.withOutput(recorder)
                            provider.bindToLifecycle(lifecycleOwner, selector, preview, vCap)
                            videoCapture = vCap
                            imageCapture = null
                        } else {
                            val iCap = ImageCapture.Builder().build()
                            provider.bindToLifecycle(lifecycleOwner, selector, preview, iCap)
                            imageCapture = iCap
                            videoCapture = null
                        }
                    }
                },
                mainExecutor,
            )
        }
        onDispose {
            runCatching { activeRecording?.stop() }
            activeRecording = null
            runCatching { providerRef?.unbindAll() }
        }
    }

    fun startOrStopVideo() {
        val existing = activeRecording
        if (existing != null) {
            runCatching { existing.stop() }
            return
        }
        val cap = videoCapture ?: return
        val file = File(ctx.cacheDir, "vesten_cam_${System.currentTimeMillis()}.mp4")
        activeVideoFile = file
        val output = FileOutputOptions.Builder(file).build()
        var pending = cap.output.prepareRecording(ctx, output)
        val hasMic = ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        if (hasMic) {
            pending = pending.withAudioEnabled()
        }
        activeRecording = pending.start(mainExecutor) { event ->
            when (event) {
                is VideoRecordEvent.Start -> {
                    isRecording = true
                }
                is VideoRecordEvent.Finalize -> {
                    isRecording = false
                    activeRecording = null
                    val outFile = activeVideoFile
                    activeVideoFile = null
                    if (!event.hasError() && outFile != null && outFile.exists()) {
                        val bytes = runCatching { outFile.readBytes() }.getOrNull()
                        runCatching { outFile.delete() }
                        if (bytes != null && bytes.isNotEmpty()) {
                            onVideoCaptured(bytes, "video/mp4", "video_${System.currentTimeMillis()}.mp4")
                            onDismiss()
                        }
                    } else {
                        runCatching { outFile?.delete() }
                    }
                }
            }
        }
    }

    val timerLabel = "%02d:%02d".format(recordSeconds / 60, recordSeconds % 60)

    Dialog(
        onDismissRequest = {
            runCatching { activeRecording?.stop() }
            onDismiss()
        },
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
    ) {
        Box(modifier = Modifier.fillMaxSize().background(Color.Black)) {
            if (hasPermission) {
                AndroidView(factory = { previewView }, modifier = Modifier.fillMaxSize())
            } else {
                Column(
                    modifier = Modifier.align(Alignment.Center).padding(24.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Text(stringResource(R.string.ember_permission_body), color = Color.White, fontSize = 14.sp)
                    Button(onClick = { launcher.launch(arrayOf(Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO)) }) {
                        Text(stringResource(R.string.ember_allow_camera))
                    }
                }
            }

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .statusBarsPadding()
                    .padding(14.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                IconButton(
                    onClick = {
                        runCatching { activeRecording?.stop() }
                        onDismiss()
                    },
                    modifier = Modifier.size(42.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.5f)),
                ) {
                    Icon(Icons.Rounded.Close, contentDescription = stringResource(R.string.action_close), tint = Color.White)
                }
                if (isRecording) {
                    Row(
                        modifier = Modifier
                            .clip(RoundedCornerShape(16.dp))
                            .background(Color(0xFFD9304E))
                            .padding(horizontal = 12.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Box(modifier = Modifier.size(8.dp).clip(CircleShape).background(Color.White))
                        Text(timerLabel, color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
                if (hasPermission && !isRecording) {
                    IconButton(
                        onClick = { useFront = !useFront },
                        modifier = Modifier.size(42.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.5f)),
                    ) {
                        Icon(Icons.Outlined.Cameraswitch, contentDescription = stringResource(R.string.ember_flip_camera), tint = Color.White)
                    }
                } else {
                    Box(modifier = Modifier.size(42.dp))
                }
            }

            if (hasPermission) {
                Column(
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .navigationBarsPadding()
                        .padding(bottom = 26.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    if (!isRecording) {
                        Row(
                            modifier = Modifier
                                .clip(RoundedCornerShape(20.dp))
                                .background(Color.Black.copy(alpha = 0.45f))
                                .padding(horizontal = 6.dp, vertical = 4.dp),
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Text(
                                "Photo",
                                color = if (!videoMode) Color.White else Color.White.copy(alpha = 0.6f),
                                fontSize = 13.sp,
                                fontWeight = if (!videoMode) FontWeight.Bold else FontWeight.Normal,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(16.dp))
                                    .background(if (!videoMode) Color.White.copy(alpha = 0.22f) else Color.Transparent)
                                    .clickable { videoMode = false }
                                    .padding(horizontal = 14.dp, vertical = 6.dp),
                            )
                            Text(
                                "Video",
                                color = if (videoMode) Color.White else Color.White.copy(alpha = 0.6f),
                                fontSize = 13.sp,
                                fontWeight = if (videoMode) FontWeight.Bold else FontWeight.Normal,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(16.dp))
                                    .background(if (videoMode) Color(0xFFD9304E).copy(alpha = 0.85f) else Color.Transparent)
                                    .clickable { videoMode = true }
                                    .padding(horizontal = 14.dp, vertical = 6.dp),
                            )
                        }
                    }

                    Box(
                        modifier = Modifier
                            .size(76.dp)
                            .border(4.dp, Color.White, CircleShape)
                            .padding(6.dp)
                            .clip(if (videoMode && isRecording) RoundedCornerShape(12.dp) else CircleShape)
                            .background(
                                when {
                                    capturing -> Color.Gray
                                    videoMode -> Color(0xFFD9304E)
                                    else -> Color.White
                                },
                            )
                            .clickable(enabled = !capturing) {
                                if (videoMode) {
                                    startOrStopVideo()
                                } else {
                                    val cap = imageCapture ?: return@clickable
                                    capturing = true
                                    cap.takePicture(
                                        mainExecutor,
                                        object : ImageCapture.OnImageCapturedCallback() {
                                            override fun onCaptureSuccess(image: ImageProxy) {
                                                val bytes = runCatching {
                                                    val buffer = image.planes[0].buffer
                                                    val raw = ByteArray(buffer.remaining())
                                                    buffer.get(raw)
                                                    val out = ByteArrayOutputStream()
                                                    out.write(raw)
                                                    out.toByteArray()
                                                }.getOrNull()
                                                image.close()
                                                capturing = false
                                                if (bytes != null && bytes.isNotEmpty()) {
                                                    onCaptured(bytes)
                                                    onDismiss()
                                                }
                                            }

                                            override fun onError(exception: ImageCaptureException) {
                                                capturing = false
                                            }
                                        },
                                    )
                                }
                            },
                    )
                }
            }
        }
    }
}
