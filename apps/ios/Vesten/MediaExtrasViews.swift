import AVFoundation
import AVKit
import PhotosUI
import SwiftUI
import UIKit

struct VestenVideoPlayerSheet: View {
    let url: URL
    @Environment(\.dismiss) private var dismiss
    @State private var player: AVPlayer?

    var body: some View {
        ZStack(alignment: .topTrailing) {
            Color.black.ignoresSafeArea()
            if let player {
                VideoPlayer(player: player)
                    .ignoresSafeArea()
            }
            Button {
                player?.pause()
                dismiss()
            } label: {
                Image(systemName: "xmark")
                    .font(.headline)
                    .foregroundStyle(.white)
                    .frame(width: 36, height: 36)
                    .background(Color.black.opacity(0.55), in: Circle())
            }
            .padding(.top, 18)
            .padding(.trailing, 18)
        }
        .onAppear {
            let p = AVPlayer(url: url)
            player = p
            p.play()
        }
        .onDisappear {
            player?.pause()
        }
    }
}

struct VoiceNoteWaveformView: View {
    let audioURL: URL
    let seed: String
    let durationSec: Int
    var accent: Color = Color(vestenHex: "#D89A8E")

    @State private var player: AVAudioPlayer?
    @State private var isPlaying = false
    @State private var progress: Double = 0
    @State private var rate: Float = 1.0
    @State private var timer: Timer?

    private var bars: [CGFloat] {
        var h = seed.utf8.reduce(2166136261 as UInt64) { ($0 ^ UInt64($1)) &* 16777619 }
        return (0..<24).map { _ in
            h = h &* 1664525 &+ 1013904223
            return CGFloat(0.24 + Double(h % 100) / 130.0)
        }
    }

    var body: some View {
        HStack(spacing: 8) {
            Button {
                togglePlayback()
            } label: {
                Image(systemName: isPlaying ? "pause.fill" : "play.fill")
                    .font(.caption.weight(.bold))
                    .foregroundStyle(accent)
                    .frame(width: 32, height: 32)
                    .background(accent.opacity(0.18), in: Circle())
            }
            .buttonStyle(.plain)

            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 2) {
                    ForEach(Array(bars.enumerated()), id: \.offset) { idx, frac in
                        let filled = Double(idx + 1) / Double(bars.count) <= progress
                        RoundedRectangle(cornerRadius: 3)
                            .fill(filled ? accent : accent.opacity(0.32))
                            .frame(width: 3, height: max(5, 22 * frac))
                            .onTapGesture {
                                seek(to: Double(idx + 1) / Double(bars.count))
                            }
                    }
                }
                .frame(height: 24)
                HStack {
                    Text(durationSec > 0 ? "\(durationSec)s" : "Voice note")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                    Spacer()
                    Button("\(rate == 1 ? "1" : String(format: "%.1f", rate))x") {
                        rate = rate == 1 ? 1.5 : (rate == 1.5 ? 2 : 1)
                        player?.rate = rate
                    }
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(accent)
                }
            }
        }
        .frame(width: 210)
        .onDisappear {
            timer?.invalidate()
            player?.stop()
        }
    }

    private func togglePlayback() {
        if player == nil {
            player = try? AVAudioPlayer(contentsOf: audioURL)
            player?.enableRate = true
            player?.prepareToPlay()
        }
        guard let player else { return }
        if player.isPlaying {
            player.pause()
            isPlaying = false
            timer?.invalidate()
        } else {
            player.rate = rate
            player.play()
            isPlaying = true
            timer?.invalidate()
            timer = Timer.scheduledTimer(withTimeInterval: 0.08, repeats: true) { _ in
                guard let p = self.player else { return }
                let dur = max(0.01, p.duration)
                progress = min(1, p.currentTime / dur)
                if !p.isPlaying {
                    isPlaying = false
                    progress = 0
                    timer?.invalidate()
                }
            }
        }
    }

    private func seek(to ratio: Double) {
        if player == nil {
            player = try? AVAudioPlayer(contentsOf: audioURL)
            player?.enableRate = true
        }
        guard let player else { return }
        player.currentTime = player.duration * max(0, min(1, ratio))
        progress = max(0, min(1, ratio))
    }
}

struct StickerStudioSheet: View {
    let onSend: (Data, String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var item: PhotosPickerItem?
    @State private var sourceImage: UIImage?
    @State private var shape = "circle"
    @State private var border = true
    @State private var label = ""

    var body: some View {
        NavigationStack {
            VStack(spacing: 16) {
                ZStack {
                    RoundedRectangle(cornerRadius: 16)
                        .fill(Color.secondary.opacity(0.12))
                        .frame(width: 220, height: 220)
                    if let rendered = renderSticker() {
                        Image(uiImage: rendered)
                            .resizable()
                            .scaledToFit()
                            .frame(width: 196, height: 196)
                    } else {
                        PhotosPicker(selection: $item, matching: .images) {
                            Label("Pick photo", systemImage: "photo.on.rectangle")
                        }
                    }
                }
                Picker("Shape", selection: $shape) {
                    Text("Circle").tag("circle")
                    Text("Rounded").tag("rounded")
                    Text("Square").tag("square")
                }
                .pickerStyle(.segmented)
                Toggle("Outline border", isOn: $border)
                TextField("Sticker label", text: $label)
                    .textFieldStyle(.roundedBorder)
                Spacer()
            }
            .padding(20)
            .navigationTitle("Sticker Studio")
            .toolbar {
                ToolbarItem(placement: .topBarLeading) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Send") {
                        if let img = renderSticker(), let png = img.pngData() {
                            onSend(png, label.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "Sticker" : label)
                            dismiss()
                        }
                    }
                    .disabled(sourceImage == nil)
                }
            }
            .onChange(of: item) { next in
                guard let next else { return }
                Task {
                    if let data = try? await next.loadTransferable(type: Data.self),
                       let img = UIImage(data: data) {
                        sourceImage = img
                    }
                }
            }
        }
    }

    private func renderSticker() -> UIImage? {
        guard let sourceImage else { return nil }
        let size = CGSize(width: 512, height: 512)
        let pad: CGFloat = border ? 24 : 8
        let inner = CGRect(x: pad, y: pad, width: size.width - pad * 2, height: size.height - pad * 2)
        let renderer = UIGraphicsImageRenderer(size: size)
        return renderer.image { ctx in
            let outerRect = CGRect(x: 6, y: 6, width: size.width - 12, height: size.height - 12)
            if border {
                UIColor(red: 0.96, green: 0.92, blue: 0.91, alpha: 1).setFill()
                switch shape {
                case "circle": UIBezierPath(ovalIn: outerRect).fill()
                case "rounded": UIBezierPath(roundedRect: outerRect, cornerRadius: 80).fill()
                default: UIBezierPath(rect: outerRect).fill()
                }
            }
            let clip: UIBezierPath
            switch shape {
            case "circle": clip = UIBezierPath(ovalIn: inner)
            case "rounded": clip = UIBezierPath(roundedRect: inner, cornerRadius: 64)
            default: clip = UIBezierPath(rect: inner)
            }
            clip.addClip()
            sourceImage.draw(in: inner)
            _ = ctx
        }
    }
}

struct QrApproveSheet: View {
    let onApprove: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var code = ""

    var body: some View {
        NavigationStack {
            VStack(spacing: 16) {
                Text("Enter the 6-digit pairing code shown on Vesten Desktop.")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                TextField("123456", text: $code)
                    .keyboardType(.numberPad)
                    .font(.title2.monospacedDigit().weight(.bold))
                    .multilineTextAlignment(.center)
                    .textFieldStyle(.roundedBorder)
                    .onChange(of: code) { next in
                        code = String(next.filter(\.isNumber).prefix(6))
                    }
                Button("Link device") {
                    onApprove(code)
                    dismiss()
                }
                .buttonStyle(.borderedProminent)
                .disabled(code.count != 6)
                Spacer()
            }
            .padding(20)
            .navigationTitle("Link desktop device")
            .toolbar {
                ToolbarItem(placement: .topBarLeading) { Button("Cancel") { dismiss() } }
            }
        }
    }
}

@MainActor
final class VoiceNoteRecorder: ObservableObject {
    @Published var isRecording = false
    @Published var seconds = 0

    private var recorder: AVAudioRecorder?
    private var fileURL: URL?
    private var timerTask: Task<Void, Never>?

    func start(onError: @escaping (String) -> Void) {
        let session = AVAudioSession.sharedInstance()
        session.requestRecordPermission { [weak self] granted in
            Task { @MainActor in
                guard let self else { return }
                guard granted else {
                    onError("Allow microphone permission to record voice notes.")
                    return
                }
                self.beginRecording(session: session, onError: onError)
            }
        }
    }

    private func beginRecording(session: AVAudioSession, onError: (String) -> Void) {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("vesten_rec_\(UUID().uuidString).m4a")
        let settings: [String: Any] = [
            AVFormatIDKey: Int(kAudioFormatMPEG4AAC),
            AVSampleRateKey: 44100.0,
            AVNumberOfChannelsKey: 1,
            AVEncoderBitRateKey: 64000,
            AVEncoderAudioQualityKey: AVAudioQuality.medium.rawValue,
        ]
        do {
            try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker])
            try session.setActive(true)
            let rec = try AVAudioRecorder(url: url, settings: settings)
            rec.prepareToRecord()
            guard rec.record() else {
                onError("Could not start voice recording.")
                return
            }
            recorder = rec
            fileURL = url
            seconds = 0
            isRecording = true
            timerTask?.cancel()
            timerTask = Task { [weak self] in
                while !Task.isCancelled {
                    try? await Task.sleep(nanoseconds: 1_000_000_000)
                    if Task.isCancelled { break }
                    self?.seconds += 1
                }
            }
        } catch {
            try? FileManager.default.removeItem(at: url)
            onError("Could not access microphone right now.")
        }
    }

    func finish() -> Data? {
        timerTask?.cancel()
        timerTask = nil
        recorder?.stop()
        recorder = nil
        isRecording = false
        seconds = 0
        defer {
            if let u = fileURL {
                try? FileManager.default.removeItem(at: u)
            }
            fileURL = nil
            try? AVAudioSession.sharedInstance().setActive(false, options: [.notifyOthersOnDeactivation])
        }
        guard let url = fileURL else { return nil }
        return try? Data(contentsOf: url)
    }

    func cancel() {
        _ = finish()
    }
}
