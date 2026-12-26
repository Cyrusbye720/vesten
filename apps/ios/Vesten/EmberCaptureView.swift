import AVFoundation
import PhotosUI
import SwiftUI
import UIKit

final class CameraSessionController: NSObject, ObservableObject, AVCapturePhotoCaptureDelegate {
    let session = AVCaptureSession()
    @Published var position: AVCaptureDevice.Position = .back
    @Published var flashMode: AVCaptureDevice.FlashMode = .off
    @Published var isAvailable = false
    @Published var permissionDenied = false

    private let photoOutput = AVCapturePhotoOutput()
    private let sessionQueue = DispatchQueue(label: "tech.vesten.camera")
    private var configured = false
    private var currentInput: AVCaptureDeviceInput?
    private var captureCompletion: ((Data?) -> Void)?

    func prepareAndStart() {
        let auth = AVCaptureDevice.authorizationStatus(for: .video)
        switch auth {
        case .authorized:
            permissionDenied = false
            configureAndRun()
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .video) { [weak self] granted in
                DispatchQueue.main.async {
                    guard let self else { return }
                    if granted {
                        self.permissionDenied = false
                        self.configureAndRun()
                    } else {
                        self.permissionDenied = true
                        self.isAvailable = false
                    }
                }
            }
        default:
            permissionDenied = true
            isAvailable = false
        }
    }

    func stop() {
        sessionQueue.async { [weak self] in
            guard let self else { return }
            if self.session.isRunning {
                self.session.stopRunning()
            }
        }
    }

    func flipCamera() {
        let next: AVCaptureDevice.Position = position == .back ? .front : .back
        sessionQueue.async { [weak self] in
            guard let self else { return }
            guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: next),
                  let input = try? AVCaptureDeviceInput(device: device) else {
                return
            }
            self.session.beginConfiguration()
            if let old = self.currentInput {
                self.session.removeInput(old)
            }
            if self.session.canAddInput(input) {
                self.session.addInput(input)
                self.currentInput = input
                DispatchQueue.main.async {
                    self.position = next
                }
            } else if let old = self.currentInput, self.session.canAddInput(old) {
                self.session.addInput(old)
            }
            self.session.commitConfiguration()
        }
    }

    func cycleFlash() {
        switch flashMode {
        case .off: flashMode = .on
        case .on: flashMode = .auto
        default: flashMode = .off
        }
    }

    func capturePhoto(completion: @escaping (Data?) -> Void) {
        captureCompletion = completion
        sessionQueue.async { [weak self] in
            guard let self, self.session.isRunning else {
                DispatchQueue.main.async { completion(nil) }
                return
            }
            let settings = AVCapturePhotoSettings()
            if self.photoOutput.supportedFlashModes.contains(self.flashMode) {
                settings.flashMode = self.flashMode
            }
            self.photoOutput.capturePhoto(with: settings, delegate: self)
        }
    }

    func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
        let rawData = error == nil ? photo.fileDataRepresentation() : nil
        let processed: Data?
        if let rawData, let image = UIImage(data: rawData) {
            processed = image.jpegData(compressionQuality: 0.84) ?? rawData
        } else {
            processed = rawData
        }
        let callback = captureCompletion
        captureCompletion = nil
        DispatchQueue.main.async {
            callback?(processed)
        }
    }

    private func configureAndRun() {
        sessionQueue.async { [weak self] in
            guard let self else { return }
            if !self.configured {
                let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: self.position)
                    ?? AVCaptureDevice.default(for: .video)
                guard let device, let input = try? AVCaptureDeviceInput(device: device) else {
                    DispatchQueue.main.async { self.isAvailable = false }
                    return
                }
                self.session.beginConfiguration()
                if self.session.canSetSessionPreset(.photo) {
                    self.session.sessionPreset = .photo
                }
                if self.session.canAddInput(input) {
                    self.session.addInput(input)
                    self.currentInput = input
                }
                if self.session.canAddOutput(self.photoOutput) {
                    self.session.addOutput(self.photoOutput)
                }
                self.session.commitConfiguration()
                self.configured = true
                let actualPos = device.position
                DispatchQueue.main.async {
                    self.position = actualPos == .front ? .front : .back
                    self.isAvailable = true
                }
            }
            if !self.session.isRunning {
                self.session.startRunning()
            }
        }
    }
}

final class CameraPreviewUIView: UIView {
    override class var layerClass: AnyClass {
        AVCaptureVideoPreviewLayer.self
    }

    var previewLayer: AVCaptureVideoPreviewLayer {
        layer as! AVCaptureVideoPreviewLayer
    }

    override init(frame: CGRect) {
        super.init(frame: frame)
        previewLayer.videoGravity = .resizeAspectFill
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
        previewLayer.videoGravity = .resizeAspectFill
    }
}

struct CameraViewfinder: UIViewRepresentable {
    let session: AVCaptureSession

    func makeUIView(context: Context) -> CameraPreviewUIView {
        let view = CameraPreviewUIView()
        view.previewLayer.session = session
        return view
    }

    func updateUIView(_ uiView: CameraPreviewUIView, context: Context) {
        if uiView.previewLayer.session !== session {
            uiView.previewLayer.session = session
        }
    }
}

struct InAppCameraSheet: View {
    @StateObject private var controller = CameraSessionController()
    @ObservedObject private var i18n = I18n.shared
    @Environment(\.dismiss) private var dismiss
    let onCapture: (Data) -> Void

    private var flashIcon: String {
        switch controller.flashMode {
        case .on: return "bolt.fill"
        case .auto: return "bolt.badge.a.fill"
        default: return "bolt.slash"
        }
    }

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if controller.isAvailable {
                CameraViewfinder(session: controller.session)
                    .ignoresSafeArea()
            } else {
                VStack(spacing: 12) {
                    Image(systemName: "camera.fill")
                        .font(.system(size: 44, weight: .light))
                        .foregroundStyle(.white.opacity(0.65))
                    Text(controller.permissionDenied ? i18n.string(for: "ember.permissionDenied") : i18n.string(for: "ember.noCameraBody"))
                        .font(.footnote)
                        .foregroundStyle(.white.opacity(0.8))
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 28)
                }
            }

            VStack {
                HStack {
                    Button { dismiss() } label: {
                        Image(systemName: "xmark")
                            .font(.body.weight(.semibold))
                            .foregroundStyle(.white)
                            .frame(width: 40, height: 40)
                            .background(Color.black.opacity(0.5), in: Circle())
                    }
                    Spacer()
                    if controller.isAvailable {
                        Button { controller.cycleFlash() } label: {
                            Image(systemName: flashIcon)
                                .font(.body.weight(.semibold))
                                .foregroundStyle(.white)
                                .frame(width: 40, height: 40)
                                .background(Color.black.opacity(0.5), in: Circle())
                        }
                        Button { controller.flipCamera() } label: {
                            Image(systemName: "arrow.triangle.2.circlepath.camera")
                                .font(.body.weight(.semibold))
                                .foregroundStyle(.white)
                                .frame(width: 40, height: 40)
                                .background(Color.black.opacity(0.5), in: Circle())
                        }
                    }
                }
                .padding(.horizontal, 18)
                .padding(.top, 14)

                Spacer()

                if controller.isAvailable {
                    Button {
                        controller.capturePhoto { data in
                            if let data {
                                onCapture(data)
                                dismiss()
                            }
                        }
                    } label: {
                        ZStack {
                            Circle().strokeBorder(Color.white, lineWidth: 4).frame(width: 78, height: 78)
                            Circle().fill(Color.white).frame(width: 64, height: 64)
                        }
                    }
                    .padding(.bottom, 30)
                }
            }
        }
        .onAppear { controller.prepareAndStart() }
        .onDisappear { controller.stop() }
    }
}

struct EmberCaptureView: View {
    @ObservedObject var vm: VestenViewModel
    @ObservedObject private var i18n = I18n.shared
    @ObservedObject private var themes = ThemeManager.shared
    @StateObject private var camera = CameraSessionController()
    @Environment(\.dismiss) private var dismiss

    @State private var capturedData: Data?
    @State private var pickedItem: PhotosPickerItem?
    @State private var caption = ""
    @State private var ttl = 24
    @State private var audience = "friends"
    @State private var selectedCrewId: String?
    @State private var sharing = false

    private var crews: [ConversationView] {
        vm.conversations.filter { $0.type == "crew" }
    }

    private var flashIcon: String {
        switch camera.flashMode {
        case .on: return "bolt.fill"
        case .auto: return "bolt.badge.a.fill"
        default: return "bolt.slash"
        }
    }

    var body: some View {
        let palette = themes.activePalette
        let accent = Color(vestenHex: palette.accent)
        let surface = Color(vestenHex: palette.surface)
        let elevated = Color(vestenHex: palette.elevated)
        let border = Color(vestenHex: palette.border)
        let ink = Color(vestenHex: palette.ink)
        let muted = Color(vestenHex: palette.inkMuted)

        ZStack {
            FrostAmbientBackground()
            VStack(spacing: 12) {
                HStack {
                    Button {
                        dismiss()
                    } label: {
                        Image(systemName: "xmark")
                            .font(.body.weight(.semibold))
                            .foregroundStyle(ink)
                            .frame(width: 38, height: 38)
                            .background(elevated.opacity(0.92), in: Circle())
                    }
                    Spacer()
                    Text(i18n.string(for: "ember.new"))
                        .font(.headline)
                        .foregroundStyle(ink)
                    Spacer()
                    if capturedData != nil {
                        Button {
                            capturedData = nil
                            pickedItem = nil
                            camera.prepareAndStart()
                        } label: {
                            Image(systemName: "arrow.counterclockwise")
                                .font(.body.weight(.semibold))
                                .foregroundStyle(ink)
                                .frame(width: 38, height: 38)
                                .background(elevated.opacity(0.92), in: Circle())
                        }
                    } else if camera.isAvailable {
                        HStack(spacing: 8) {
                            Button { camera.cycleFlash() } label: {
                                Image(systemName: flashIcon)
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(ink)
                                    .frame(width: 36, height: 36)
                                    .background(elevated.opacity(0.92), in: Circle())
                            }
                            Button { camera.flipCamera() } label: {
                                Image(systemName: "arrow.triangle.2.circlepath.camera")
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(ink)
                                    .frame(width: 36, height: 36)
                                    .background(elevated.opacity(0.92), in: Circle())
                            }
                        }
                    } else {
                        Color.clear.frame(width: 38, height: 38)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.top, 8)

                ZStack(alignment: .bottom) {
                    RoundedRectangle(cornerRadius: 22)
                        .fill(surface)
                        .overlay(
                            RoundedRectangle(cornerRadius: 22)
                                .strokeBorder(border, lineWidth: 1)
                        )

                    if let data = capturedData, let image = UIImage(data: data) {
                        Image(uiImage: image)
                            .resizable()
                            .scaledToFill()
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                            .clipped()
                            .clipShape(RoundedRectangle(cornerRadius: 22))
                    } else if camera.isAvailable {
                        CameraViewfinder(session: camera.session)
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                            .clipped()
                            .clipShape(RoundedRectangle(cornerRadius: 22))

                        Button {
                            camera.capturePhoto { data in
                                if let data {
                                    capturedData = vm.normalizedJpegData(data)
                                    camera.stop()
                                }
                            }
                        } label: {
                            ZStack {
                                Circle().strokeBorder(Color.white, lineWidth: 4).frame(width: 74, height: 74)
                                Circle().fill(Color.white).frame(width: 60, height: 60)
                            }
                        }
                        .padding(.bottom, 18)
                    } else {
                        VStack(spacing: 12) {
                            Image(systemName: camera.permissionDenied ? "video.slash" : "photo.on.rectangle.angled")
                                .font(.system(size: 44, weight: .light))
                                .foregroundStyle(accent)
                            Text(i18n.string(for: "ember.noCameraTitle"))
                                .font(.headline)
                                .foregroundStyle(ink)
                            Text(camera.permissionDenied ? i18n.string(for: "ember.permissionDenied") : i18n.string(for: "ember.noCameraBody"))
                                .font(.footnote)
                                .foregroundStyle(muted)
                                .multilineTextAlignment(.center)
                                .padding(.horizontal, 28)
                        }
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .padding(.horizontal, 16)

                VStack(spacing: 10) {
                    TextField(i18n.string(for: "common.caption"), text: $caption)
                        .foregroundStyle(ink)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 11)
                        .background(elevated, in: RoundedRectangle(cornerRadius: 12))

                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            ForEach([1, 6, 24, 72], id: \.self) { hours in
                                Button {
                                    ttl = hours
                                } label: {
                                    Text("\(hours)h")
                                        .font(.caption.weight(.semibold))
                                        .foregroundStyle(ttl == hours ? Color.white : muted)
                                        .padding(.horizontal, 12)
                                        .padding(.vertical, 7)
                                        .background(
                                            ttl == hours ? accent : elevated,
                                            in: Capsule()
                                        )
                                }
                            }
                            Divider().frame(height: 18).background(border)
                            Menu {
                                Button(i18n.string(for: "audience.friends")) { audience = "friends" }
                                Button(i18n.string(for: "audience.inner")) { audience = "inner" }
                                if !crews.isEmpty {
                                    ForEach(crews) { crew in
                                        Button("\(i18n.string(for: "audience.crew")): \(crew.title)") {
                                            audience = "crew"
                                            selectedCrewId = crew.id
                                        }
                                    }
                                }
                                Button(i18n.string(for: "audience.onlyMe")) { audience = "only_me" }
                            } label: {
                                HStack(spacing: 4) {
                                    Image(systemName: "person.2")
                                        .font(.caption2)
                                    Text(audienceLabel)
                                        .font(.caption.weight(.semibold))
                                }
                                .foregroundStyle(accent)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 7)
                                .background(elevated, in: Capsule())
                            }
                        }
                    }

                    HStack(spacing: 12) {
                        PhotosPicker(selection: $pickedItem, matching: .images) {
                            HStack(spacing: 6) {
                                Image(systemName: "photo.on.rectangle")
                                Text(i18n.string(for: "common.gallery"))
                                    .font(.subheadline.weight(.semibold))
                            }
                            .foregroundStyle(ink)
                            .padding(.horizontal, 14)
                            .padding(.vertical, 12)
                            .background(elevated, in: Capsule())
                        }
                        .onChange(of: pickedItem) { item in
                            Task {
                                if let data = try? await item?.loadTransferable(type: Data.self) {
                                    capturedData = vm.normalizedJpegData(data)
                                    camera.stop()
                                }
                            }
                        }

                        Spacer()

                        Button {
                            shareEmber()
                        } label: {
                            HStack(spacing: 6) {
                                if sharing {
                                    ProgressView().tint(.white)
                                } else {
                                    Text(i18n.string(for: "common.share"))
                                        .font(.subheadline.weight(.bold))
                                    Image(systemName: "arrow.up")
                                        .font(.subheadline.weight(.bold))
                                }
                            }
                            .foregroundStyle(canShare ? Color.white : muted)
                            .padding(.horizontal, 20)
                            .padding(.vertical, 12)
                            .background(canShare ? accent : elevated, in: Capsule())
                        }
                        .disabled(!canShare || sharing)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 16)
            }
        }
        .onAppear {
            if capturedData == nil {
                camera.prepareAndStart()
            }
        }
        .onDisappear {
            camera.stop()
        }
    }

    private var canShare: Bool {
        capturedData != nil || !caption.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private var audienceLabel: String {
        switch audience {
        case "inner": return i18n.string(for: "audience.inner")
        case "crew": return crews.first(where: { $0.id == selectedCrewId })?.title ?? i18n.string(for: "audience.crew")
        case "only_me": return i18n.string(for: "audience.onlyMe")
        default: return i18n.string(for: "audience.friends")
        }
    }

    private func shareEmber() {
        let body = caption
        let photos = capturedData.map { [$0] } ?? []
        let chosenCrew = audience == "crew" ? (selectedCrewId ?? crews.first?.id) : nil
        sharing = true
        Task {
            await vm.createPost(kind: "ember", text: body, audience: audience, crewId: chosenCrew, ttlHours: ttl, photos: photos)
            sharing = false
            dismiss()
        }
    }
}

struct EmberViewerSheet: View {
    @ObservedObject var vm: VestenViewModel
    let ember: MomentView
    var filterAuthorId: String? = nil
    @ObservedObject private var i18n = I18n.shared
    @Environment(\.dismiss) private var dismiss
    @State private var currentId: String
    @State private var progress: Double = 0
    @State private var replyText = ""
    @State private var profileTarget: UserTarget?
    @State private var showWarmers = false
    @State private var isHolding = false
    @FocusState private var replyFocused: Bool

    private let timer = Timer.publish(every: 0.05, on: .main, in: .common).autoconnect()
    private let storyDuration: Double = 6.0

    init(vm: VestenViewModel, ember: MomentView, filterAuthorId: String? = nil) {
        self.vm = vm
        self.ember = ember
        self.filterAuthorId = filterAuthorId
        _currentId = State(initialValue: ember.id)
    }

    private var stories: [MomentView] {
        let matched = vm.moments.filter {
            $0.kind == "ember" && (filterAuthorId == nil || $0.authorId == filterAuthorId)
        }
        return matched.isEmpty ? [ember] : matched
    }

    private var currentIndex: Int {
        if let idx = stories.firstIndex(where: { $0.id == currentId }) {
            return idx
        }
        return 0
    }

    private var liveEmber: MomentView {
        stories[min(currentIndex, max(stories.count - 1, 0))]
    }

    private var isPaused: Bool {
        isHolding || replyFocused || !replyText.isEmpty || profileTarget != nil || showWarmers
    }

    var body: some View {
        let active = liveEmber
        let isMine = active.authorId == vm.userId
        let primaryImage = active.attachments.first(where: { $0.kind == "image" })

        ZStack {
            Color.black.ignoresSafeArea()

            GeometryReader { geo in
                ZStack {
                    if let att = primaryImage, let data = vm.mediaCache[att.id], let img = UIImage(data: data) {
                        Image(uiImage: img)
                            .resizable()
                            .scaledToFit()
                            .frame(maxWidth: geo.size.width, maxHeight: geo.size.height)
                    } else {
                        LinearGradient(
                            colors: [
                                Color(red: 0.08, green: 0.09, blue: 0.13),
                                Color(red: 0.11, green: 0.14, blue: 0.20),
                                Color(red: 0.05, green: 0.07, blue: 0.09)
                            ],
                            startPoint: .top,
                            endPoint: .bottom
                        )
                        .ignoresSafeArea()

                        if !active.text.isEmpty {
                            Text(active.text)
                                .font(.title2.weight(.medium))
                                .foregroundStyle(.white)
                                .multilineTextAlignment(.center)
                                .padding(.horizontal, 32)
                        }
                    }

                    HStack(spacing: 0) {
                        Color.clear
                            .contentShape(Rectangle())
                            .frame(width: geo.size.width * 0.35)
                            .onTapGesture { stepBackward() }
                        Color.clear
                            .contentShape(Rectangle())
                            .frame(width: geo.size.width * 0.65)
                            .onTapGesture { stepForward() }
                    }
                    .onLongPressGesture(minimumDuration: 0.15, maximumDistance: 40, pressing: { pressing in
                        isHolding = pressing
                    }, perform: {})
                }
            }
            .ignoresSafeArea()

            VStack(spacing: 0) {
                LinearGradient(
                    colors: [Color.black.opacity(0.75), Color.clear],
                    startPoint: .top,
                    endPoint: .bottom
                )
                .frame(height: 150)
                Spacer()
                LinearGradient(
                    colors: [Color.clear, Color.black.opacity(0.86)],
                    startPoint: .top,
                    endPoint: .bottom
                )
                .frame(height: 200)
            }
            .ignoresSafeArea()
            .allowsHitTesting(false)

            VStack(spacing: 0) {
                VStack(spacing: 10) {
                    HStack(spacing: 4) {
                        ForEach(Array(stories.enumerated()), id: \.element.id) { idx, _ in
                            GeometryReader { barGeo in
                                let fraction: Double = idx < currentIndex ? 1 : (idx == currentIndex ? min(max(progress, 0), 1) : 0)
                                ZStack(alignment: .leading) {
                                    Capsule().fill(Color.white.opacity(0.30))
                                    Capsule().fill(Color.white).frame(width: barGeo.size.width * fraction)
                                }
                            }
                            .frame(height: 2.5)
                        }
                    }

                    HStack(spacing: 10) {
                        Button {
                            profileTarget = UserTarget(userId: active.authorId, handle: active.authorHandle)
                        } label: {
                            HStack(spacing: 10) {
                                AvatarView(name: active.authorHandle, size: 36, ringActive: false, avatarData: vm.avatarCache[active.authorId])
                                VStack(alignment: .leading, spacing: 1) {
                                    Text("@\(active.authorHandle)")
                                        .font(.subheadline.weight(.semibold))
                                        .foregroundStyle(.white)
                                    if let exp = DateFormatting.expiresLabel(active.expiresAt) {
                                        Text(exp)
                                            .font(.caption2)
                                            .foregroundStyle(.white.opacity(0.78))
                                    }
                                }
                            }
                        }
                        .buttonStyle(.plain)

                        Spacer()

                        if isMine {
                            Button(role: .destructive) {
                                let deleteId = active.id
                                let wasOnly = stories.count <= 1
                                Task {
                                    await vm.deleteMoment(id: deleteId)
                                    if wasOnly {
                                        dismiss()
                                    } else {
                                        stepForward()
                                    }
                                }
                            } label: {
                                Image(systemName: "trash")
                                    .foregroundStyle(.white)
                                    .frame(width: 36, height: 36)
                            }
                        }

                        Button { dismiss() } label: {
                            Image(systemName: "xmark")
                                .font(.body.weight(.semibold))
                                .foregroundStyle(.white)
                                .frame(width: 36, height: 36)
                        }
                    }
                }
                .padding(.horizontal, 14)
                .padding(.top, 8)

                Spacer()

                VStack(alignment: .leading, spacing: 10) {
                    if primaryImage != nil && !active.text.isEmpty {
                        Text(active.text)
                            .font(.subheadline)
                            .foregroundStyle(.white)
                            .padding(.horizontal, 4)
                    }

                    if !active.comments.isEmpty {
                        VStack(alignment: .leading, spacing: 4) {
                            ForEach(active.comments.suffix(2)) { cm in
                                HStack(alignment: .top, spacing: 6) {
                                    Button {
                                        profileTarget = UserTarget(userId: cm.authorId, handle: cm.authorHandle)
                                    } label: {
                                        Text("@\(cm.authorHandle)")
                                            .font(.caption.weight(.bold))
                                            .foregroundStyle(.white)
                                    }
                                    .buttonStyle(.plain)
                                    Text(cm.text)
                                        .font(.caption)
                                        .foregroundStyle(.white.opacity(0.9))
                                        .lineLimit(2)
                                    Spacer()
                                }
                            }
                        }
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                        .background(Color.black.opacity(0.45), in: RoundedRectangle(cornerRadius: 12))
                    }

                    HStack(spacing: 10) {
                        TextField(
                            "",
                            text: $replyText,
                            prompt: Text(i18n.string(for: "ember.replyPlaceholder")).foregroundColor(.white.opacity(0.65))
                        )
                        .focused($replyFocused)
                        .foregroundStyle(.white)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 11)
                        .background(Color.black.opacity(0.35), in: Capsule())
                        .overlay(Capsule().strokeBorder(Color.white.opacity(0.45), lineWidth: 1))

                        Button {
                            Task { await vm.toggleWarm(active) }
                        } label: {
                            Image(systemName: active.warmedByMe ? "heart.fill" : "heart")
                                .font(.title3)
                                .foregroundStyle(active.warmedByMe ? FrostTheme.sapphireSoft : .white)
                                .frame(width: 42, height: 42)
                                .background(Color.black.opacity(0.35), in: Circle())
                        }

                        if isMine && !active.warms.isEmpty {
                            Button {
                                showWarmers = true
                            } label: {
                                Text("\(active.warms.count)")
                                    .font(.caption.bold())
                                    .foregroundStyle(.white)
                            }
                        }

                        if !replyText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                            Button {
                                let body = replyText.trimmingCharacters(in: .whitespacesAndNewlines)
                                replyText = ""
                                replyFocused = false
                                Task { await vm.addComment(active, text: body) }
                            } label: {
                                Image(systemName: "paperplane.fill")
                                    .foregroundStyle(.white)
                                    .frame(width: 42, height: 42)
                                    .background(FrostTheme.sapphire, in: Circle())
                            }
                        }
                    }
                }
                .padding(.horizontal, 14)
                .padding(.bottom, 16)
            }
        }
        .onReceive(timer) { _ in
            guard !isPaused else { return }
            let next = progress + (0.05 / storyDuration)
            if next >= 1.0 {
                stepForward()
            } else {
                progress = next
            }
        }
        .sheet(item: $profileTarget) { target in
            UserProfileView(vm: vm, target: target, presentedAsSheet: true)
        }
        .sheet(isPresented: $showWarmers) {
            WarmersSheet(vm: vm, warmers: active.warms)
        }
    }

    private func stepForward() {
        progress = 0
        replyText = ""
        replyFocused = false
        if currentIndex + 1 < stories.count {
            currentId = stories[currentIndex + 1].id
        } else {
            dismiss()
        }
    }

    private func stepBackward() {
        progress = 0
        replyText = ""
        replyFocused = false
        if currentIndex > 0 {
            currentId = stories[currentIndex - 1].id
        }
    }
}

struct IdentifiableImageData: Identifiable {
    let id: String
    let data: Data
}

struct FullScreenImageViewer: View {
    let imageData: Data
    @Environment(\.dismiss) private var dismiss
    @State private var scale: CGFloat = 1.0
    @State private var lastScale: CGFloat = 1.0
    @State private var savedBanner = false

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if let img = UIImage(data: imageData) {
                Image(uiImage: img)
                    .resizable()
                    .scaledToFit()
                    .scaleEffect(scale)
                    .gesture(
                        MagnificationGesture()
                            .onChanged { value in
                                scale = min(max(lastScale * value, 1.0), 4.0)
                            }
                            .onEnded { _ in
                                lastScale = scale
                            }
                    )
                    .onTapGesture(count: 2) {
                        withAnimation(.easeInOut(duration: 0.2)) {
                            scale = scale > 1.2 ? 1.0 : 2.5
                            lastScale = scale
                        }
                    }
            }
            VStack {
                HStack(spacing: 10) {
                    Spacer()
                    Button {
                        if let img = UIImage(data: imageData) {
                            UIImageWriteToSavedPhotosAlbum(img, nil, nil, nil)
                            savedBanner = true
                        }
                    } label: {
                        Image(systemName: savedBanner ? "checkmark" : "square.and.arrow.down")
                            .font(.body.weight(.semibold))
                            .foregroundStyle(.white)
                            .frame(width: 40, height: 40)
                            .background(Color.black.opacity(0.55), in: Circle())
                    }
                    Button {
                        dismiss()
                    } label: {
                        Image(systemName: "xmark")
                            .font(.body.weight(.semibold))
                            .foregroundStyle(.white)
                            .frame(width: 40, height: 40)
                            .background(Color.black.opacity(0.55), in: Circle())
                    }
                }
                .padding(16)
                Spacer()
                if savedBanner {
                    Text("Saved to Photos")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 8)
                        .background(Color.black.opacity(0.72), in: Capsule())
                        .padding(.bottom, 28)
                }
            }
        }
    }
}
