import { useCallback, useEffect, useRef, useState } from 'react';

type VoiceClip = {
  blob: Blob;
  duration: number;
  mime: string;
};

const MIME_CANDIDATES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];

function pickMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const type of MIME_CANDIDATES) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return '';
}

export function useVoiceRecorder() {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);
  const resolveRef = useRef<((clip: VoiceClip | null) => void) | null>(null);

  const cleanup = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const stream = streamRef.current;
    streamRef.current = null;
    stream?.getTracks().forEach((track) => track.stop());
    recorderRef.current = null;
    chunksRef.current = [];
  }, []);

  const start = useCallback(async (): Promise<void> => {
    if (recorderRef.current) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      throw new Error('Voice notes are not supported in this browser.');
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (recorderRef.current) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    const mime = pickMimeType();
    let recorder: MediaRecorder;
    try {
      recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    } catch {
      stream.getTracks().forEach((track) => track.stop());
      throw new Error('Voice notes are not supported in this browser.');
    }
    chunksRef.current = [];
    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) chunksRef.current.push(event.data);
    };
    recorder.onerror = () => {
      if (recorderRef.current !== recorder) return;
      cleanup();
      setRecording(false);
      setSeconds(0);
      const resolve = resolveRef.current;
      resolveRef.current = null;
      resolve?.(null);
    };
    recorder.onstop = () => {
      if (recorderRef.current !== recorder) return;
      const duration = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || mime || 'audio/webm' });
      cleanup();
      setRecording(false);
      setSeconds(0);
      const resolve = resolveRef.current;
      resolveRef.current = null;
      resolve?.({ blob, duration, mime: blob.type || 'audio/webm' });
    };
    recorderRef.current = recorder;
    streamRef.current = stream;
    startedAtRef.current = Date.now();
    setSeconds(0);
    setRecording(true);
    recorder.start();
    timerRef.current = window.setInterval(() => setSeconds((value) => value + 1), 1000);
  }, [cleanup]);

  const stop = useCallback((): Promise<VoiceClip | null> => {
    const recorder = recorderRef.current;
    if (!recorder) return Promise.resolve(null);
    return new Promise<VoiceClip | null>((resolve) => {
      resolveRef.current = resolve;
      try {
        recorder.stop();
      } catch {
        resolveRef.current = null;
        cleanup();
        setRecording(false);
        setSeconds(0);
        resolve(null);
      }
    });
  }, [cleanup]);

  const cancel = useCallback(() => {
    const recorder = recorderRef.current;
    resolveRef.current = null;
    if (recorder) {
      recorder.onstop = null;
      recorder.onerror = null;
      recorder.ondataavailable = null;
      try {
        recorder.stop();
      } catch {
        void 0;
      }
    }
    cleanup();
    setRecording(false);
    setSeconds(0);
  }, [cleanup]);

  useEffect(
    () => () => {
      const resolve = resolveRef.current;
      resolveRef.current = null;
      resolve?.(null);
      const recorder = recorderRef.current;
      if (recorder) {
        recorder.onstop = null;
        recorder.onerror = null;
        recorder.ondataavailable = null;
        try {
          recorder.stop();
        } catch {
          void 0;
        }
      }
      cleanup();
    },
    [cleanup],
  );

  return { recording, seconds, start, stop, cancel };
}
