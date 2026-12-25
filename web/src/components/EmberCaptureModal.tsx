import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from './GimpArt';
import { Modal } from './Modal';
import { useI18n } from '../lib/i18n';
import { formatBytes } from '../lib/format';
import { MAX_UPLOAD_BYTES } from '../lib/chat';
import type { ConversationView, FriendView, MomentAudience } from '../types';

export type EmberTtlHours = 1 | 6 | 24 | 72;

const TTL_OPTIONS: { value: EmberTtlHours; label: string }[] = [
  { value: 1, label: '1h' },
  { value: 6, label: '6h' },
  { value: 24, label: '24h' },
  { value: 72, label: '72h' },
];

type EmberCaptureModalProps = {
  open: boolean;
  onClose: () => void;
  friends: FriendView[];
  crews: ConversationView[];
  busy: boolean;
  onPublish: (input: {
    text: string;
    file: File | null;
    ttl: EmberTtlHours;
    audience: MomentAudience;
    crewId?: string;
  }) => Promise<void>;
};

export function EmberCaptureModal({
  open,
  onClose,
  friends,
  crews,
  busy,
  onPublish,
}: EmberCaptureModalProps) {
  const { t } = useI18n();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [cameraState, setCameraState] = useState<'starting' | 'live' | 'fallback'>('starting');
  const [capturedFile, setCapturedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [ttl, setTtl] = useState<EmberTtlHours>(24);
  const [audience, setAudience] = useState<MomentAudience>('friends');
  const [crewId, setCrewId] = useState('');
  const [error, setError] = useState<string | null>(null);

  const stopStream = useCallback(() => {
    const active = streamRef.current;
    if (active) {
      for (const track of active.getTracks()) track.stop();
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const clearPreview = useCallback(() => {
    setPreviewUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return null;
    });
    setCapturedFile(null);
  }, []);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user') => {
      stopStream();
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setCameraState('fallback');
        return;
      }
      setCameraState('starting');
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: mode },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        setCameraState('live');
      } catch {
        setCameraState('fallback');
      }
    },
    [stopStream],
  );

  useEffect(() => {
    if (!open) {
      stopStream();
      clearPreview();
      setCaption('');
      setError(null);
      setTtl(24);
      setAudience('friends');
      setCrewId('');
      return;
    }
    if (!capturedFile) {
      void startCamera(facing);
    }
    return () => {
      stopStream();
    };
  }, [open, facing, capturedFile, startCamera, stopStream, clearPreview]);

  const applyFile = (file: File | null) => {
    if (!file) return;
    if (file.size === 0) {
      setError('That file is empty.');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setError(`Files can be at most ${formatBytes(MAX_UPLOAD_BYTES)}.`);
      return;
    }
    setError(null);
    stopStream();
    setPreviewUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return URL.createObjectURL(file);
    });
    setCapturedFile(file);
  };

  const captureFrame = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `ember-${Date.now()}.jpg`, { type: 'image/jpeg' });
        applyFile(file);
      },
      'image/jpeg',
      0.9,
    );
  };

  const handlePublish = async () => {
    if (busy) return;
    const trimmed = caption.trim();
    if (!trimmed && !capturedFile) {
      setError('Capture a photo, pick from your gallery, or write a short caption.');
      return;
    }
    if (audience === 'crew' && !crewId) {
      setError('Pick a Crew to share this Ember with.');
      return;
    }
    setError(null);
    try {
      await onPublish({
        text: trimmed,
        file: capturedFile,
        ttl,
        audience,
        crewId: audience === 'crew' ? crewId : undefined,
      });
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not share Ember.');
    }
  };

  const innerCount = friends.filter((friend) => friend.innerCircle).length;
  const isVideo = Boolean(capturedFile?.type.startsWith('video/'));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('home.addEmber')}
      subtitle="Fades automatically when its glow time ends."
      size="md"
      dismissible={!busy}
      footer={
        <>
          <button
            type="button"
            className="btn btn-soft"
            onClick={() => galleryInputRef.current?.click()}
            disabled={busy}
          >
            <Icon name="image-plus" size={16} /> {t('home.gallery')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void handlePublish()}
            disabled={busy || (!caption.trim() && !capturedFile)}
          >
            <Icon name={busy ? 'loader' : 'flame'} size={16} className={busy ? 'spin' : ''} />
            {busy ? 'Sharing...' : t('home.lightEmber')}
          </button>
        </>
      }
    >
      <div className="ember-capture-body">
        <div className="ember-viewfinder">
          {capturedFile && previewUrl ? (
            <>
              {isVideo ? (
                <video src={previewUrl} controls playsInline className="ember-preview-media" />
              ) : (
                <img src={previewUrl} alt="Ember preview" className="ember-preview-media" />
              )}
              <button
                type="button"
                className="btn btn-soft btn-sm ember-retake-btn"
                onClick={() => clearPreview()}
                disabled={busy}
              >
                <Icon name="refresh" size={14} /> {t('home.retake')}
              </button>
            </>
          ) : cameraState === 'live' ? (
            <>
              <video ref={videoRef} autoPlay playsInline muted className="ember-preview-media" />
              <div className="ember-camera-controls">
                <button
                  type="button"
                  className="btn btn-soft btn-sm"
                  onClick={() => setFacing((current) => (current === 'environment' ? 'user' : 'environment'))}
                >
                  <Icon name="refresh" size={14} /> {t('home.flipCamera')}
                </button>
                <button
                  type="button"
                  className="ember-shutter-btn"
                  onClick={captureFrame}
                  aria-label={t('home.takePhoto')}
                />
                <button
                  type="button"
                  className="btn btn-soft btn-sm"
                  onClick={() => galleryInputRef.current?.click()}
                >
                  <Icon name="image-plus" size={14} /> {t('home.gallery')}
                </button>
              </div>
            </>
          ) : (
            <div className="ember-camera-fallback">
              <Icon name="camera" size={28} />
              <p>
                {cameraState === 'starting'
                  ? 'Opening camera...'
                  : 'Camera preview is unavailable here. Snap a photo directly or pick one from your gallery.'}
              </p>
              <div className="ember-fallback-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => cameraInputRef.current?.click()}
                >
                  <Icon name="camera" size={15} /> {t('home.takePhoto')}
                </button>
                <button
                  type="button"
                  className="btn btn-soft btn-sm"
                  onClick={() => galleryInputRef.current?.click()}
                >
                  <Icon name="image-plus" size={15} /> {t('home.gallery')}
                </button>
              </div>
            </div>
          )}
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={(event) => {
              applyFile(event.target.files?.[0] || null);
              event.target.value = '';
            }}
          />
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*,video/*"
            className="sr-only"
            onChange={(event) => {
              applyFile(event.target.files?.[0] || null);
              event.target.value = '';
            }}
          />
        </div>

        <label className="field">
          <span className="field-label">Caption</span>
          <input
            type="text"
            value={caption}
            onChange={(event) => setCaption(event.target.value)}
            placeholder={t('home.captionPlaceholder')}
            maxLength={500}
            disabled={busy}
          />
        </label>

        <div className="ember-capture-options">
          <div className="ember-ttl-group" role="group" aria-label={t('home.glowTime')}>
            <span className="field-label">{t('home.glowTime')}</span>
            <div className="ember-ttl-chips">
              {TTL_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={`chip-toggle ${ttl === option.value ? 'is-selected' : ''}`}
                  onClick={() => setTtl(option.value)}
                  disabled={busy}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          <label className="composer-option">
            <span className="field-label">Audience</span>
            <select
              value={audience}
              onChange={(event) => setAudience(event.target.value as MomentAudience)}
              disabled={busy}
            >
              <option value="friends">All friends ({friends.length})</option>
              <option value="inner">Inner Circle ({innerCount})</option>
              {crews.length > 0 ? <option value="crew">A specific Crew</option> : null}
              <option value="only_me">Only me</option>
            </select>
          </label>
        </div>

        {audience === 'crew' ? (
          <label className="field">
            <span className="field-label">Crew</span>
            <select value={crewId} onChange={(event) => setCrewId(event.target.value)} disabled={busy}>
              <option value="">Choose a Crew...</option>
              {crews.map((crew) => (
                <option key={crew.id} value={crew.id}>
                  {crew.title} ({crew.members.length})
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {error ? (
          <div className="form-error-banner" role="alert">
            <Icon name="triangle-alert" size={16} />
            <span>{error}</span>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
