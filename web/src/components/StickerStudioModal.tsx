import { useEffect, useRef, useState } from 'react';
import { Icon } from './GimpArt';
import { Modal } from './Modal';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { uploadEncryptedMedia } from '../hooks/useMedia';
import { api, getErrorMessage } from '../lib/api';
import type { StickerItem } from '../types';

type StickerShape = 'rounded' | 'circle' | 'square';

type Props = {
  open: boolean;
  onClose: () => void;
  onCreated?: (sticker: StickerItem, previewBlob: Blob) => void;
};

export function StickerStudioModal({ open, onClose, onCreated }: Props) {
  const { keyring } = useAuth();
  const { toast } = useToast();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [sourceImg, setSourceImg] = useState<HTMLImageElement | null>(null);
  const [shape, setShape] = useState<StickerShape>('circle');
  const [cutout, setCutout] = useState(false);
  const [border, setBorder] = useState(true);
  const [borderColor, setBorderColor] = useState('#f6ece9');
  const [caption, setCaption] = useState('');
  const [textColor, setTextColor] = useState('#ffffff');
  const [label, setLabel] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const size = 512;
    canvas.width = size;
    canvas.height = size;
    ctx.clearRect(0, 0, size, size);

    if (!sourceImg) {
      ctx.fillStyle = 'rgba(216,154,142,0.12)';
      ctx.fillRect(0, 0, size, size);
      return;
    }

    const pad = border ? 26 : 12;
    const inner = size - pad * 2;
    const clipPath = () => {
      ctx.beginPath();
      if (shape === 'circle') {
        ctx.arc(size / 2, size / 2, inner / 2, 0, Math.PI * 2);
      } else if (shape === 'rounded') {
        ctx.roundRect(pad, pad, inner, inner, 72);
      } else {
        ctx.rect(pad, pad, inner, inner);
      }
      ctx.closePath();
    };

    if (border) {
      ctx.save();
      ctx.beginPath();
      if (shape === 'circle') {
        ctx.arc(size / 2, size / 2, size / 2 - 8, 0, Math.PI * 2);
      } else if (shape === 'rounded') {
        ctx.roundRect(8, 8, size - 16, size - 16, 86);
      } else {
        ctx.rect(8, 8, size - 16, size - 16);
      }
      ctx.fillStyle = borderColor;
      ctx.fill();
      ctx.restore();
    }

    const temp = document.createElement('canvas');
    temp.width = inner;
    temp.height = inner;
    const tctx = temp.getContext('2d');
    if (tctx) {
      const scale = Math.max(inner / sourceImg.width, inner / sourceImg.height);
      const dw = sourceImg.width * scale;
      const dh = sourceImg.height * scale;
      tctx.drawImage(sourceImg, (inner - dw) / 2, (inner - dh) / 2, dw, dh);
      if (cutout) {
        const imgData = tctx.getImageData(0, 0, inner, inner);
        const d = imgData.data;
        const corners = [
          0,
          (inner - 1) * 4,
          (inner * (inner - 1)) * 4,
          (inner * inner - 1) * 4,
        ];
        let br = 0;
        let bg = 0;
        let bb = 0;
        for (const i of corners) {
          br += d[i];
          bg += d[i + 1];
          bb += d[i + 2];
        }
        br /= 4;
        bg /= 4;
        bb /= 4;
        for (let i = 0; i < d.length; i += 4) {
          const dist = Math.hypot(d[i] - br, d[i + 1] - bg, d[i + 2] - bb);
          if (dist < 46) d[i + 3] = 0;
          else if (dist < 68) d[i + 3] = Math.round(((dist - 46) / 22) * d[i + 3]);
        }
        tctx.putImageData(imgData, 0, 0);
      }
      ctx.save();
      clipPath();
      ctx.clip();
      ctx.drawImage(temp, pad, pad);
      ctx.restore();
    }

    if (caption.trim()) {
      ctx.save();
      ctx.font = '800 54px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.lineWidth = 10;
      ctx.strokeStyle = 'rgba(18,14,15,0.88)';
      ctx.fillStyle = textColor;
      const line = caption.trim().slice(0, 24);
      ctx.strokeText(line, size / 2, size - 36);
      ctx.fillText(line, size / 2, size - 36);
      ctx.restore();
    }
  }, [open, sourceImg, shape, cutout, border, borderColor, caption, textColor]);

  const onPickFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => setSourceImg(img);
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  const saveSticker = async () => {
    if (!keyring || !sourceImg || !canvasRef.current) return;
    setSaving(true);
    try {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvasRef.current?.toBlob((b) => resolve(b), 'image/png'),
      );
      if (!blob) throw new Error('Could not export sticker.');
      const uploaded = await uploadEncryptedMedia(keyring.profileKey, blob);
      const created = await api<{ sticker: StickerItem }>('/stickers', {
        method: 'POST',
        body: {
          mediaId: uploaded.id,
          label: label.trim() || caption.trim().slice(0, 40) || 'Sticker',
          pack: 'Personal',
        },
      });
      toast('Sticker saved to your tray.', 'success');
      onCreated?.(created.sticker, blob);
      setSourceImg(null);
      setCaption('');
      setLabel('');
      onClose();
    } catch (error) {
      toast(getErrorMessage(error), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Sticker Studio" size="md">
      <div className="sticker-studio">
        <div className="sticker-canvas-wrap">
          <canvas ref={canvasRef} className="sticker-canvas" />
          {!sourceImg ? (
            <button type="button" className="btn btn-soft sticker-pick-overlay" onClick={() => inputRef.current?.click()}>
              <Icon name="image-plus" size={16} /> Pick photo
            </button>
          ) : null}
        </div>
        <input
          ref={inputRef}
          className="sr-only"
          type="file"
          accept="image/*"
          onChange={(e) => {
            onPickFile(e.currentTarget.files?.[0]);
            e.currentTarget.value = '';
          }}
        />
        <div className="sticker-controls">
          <div className="sticker-row">
            <button type="button" className="btn btn-soft btn-sm" onClick={() => inputRef.current?.click()}>
              <Icon name="image-plus" size={14} /> {sourceImg ? 'Change photo' : 'Choose photo'}
            </button>
            {(['circle', 'rounded', 'square'] as StickerShape[]).map((item) => (
              <button
                key={item}
                type="button"
                className={`chip-btn ${shape === item ? 'is-active' : ''}`}
                onClick={() => setShape(item)}
              >
                {item}
              </button>
            ))}
          </div>
          <div className="sticker-row">
            <label className="sticker-toggle">
              <input type="checkbox" checked={cutout} onChange={(e) => setCutout(e.target.checked)} />
              Background cutout
            </label>
            <label className="sticker-toggle">
              <input type="checkbox" checked={border} onChange={(e) => setBorder(e.target.checked)} />
              Outline
            </label>
            {border ? (
              <input
                type="color"
                aria-label="Sticker outline color"
                value={borderColor}
                onChange={(e) => setBorderColor(e.target.value)}
              />
            ) : null}
          </div>
          <input
            type="text"
            className="input"
            placeholder="Overlay caption (optional)"
            value={caption}
            maxLength={24}
            onChange={(e) => setCaption(e.target.value)}
          />
          <div className="sticker-row">
            <input
              type="text"
              className="input"
              placeholder="Sticker name"
              value={label}
              maxLength={40}
              onChange={(e) => setLabel(e.target.value)}
            />
            <input
              type="color"
              aria-label="Caption text color"
              value={textColor}
              onChange={(e) => setTextColor(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void saveSticker()}
            disabled={!sourceImg || saving}
          >
            <Icon name={saving ? 'loader' : 'check'} size={15} className={saving ? 'spin' : ''} />
            {saving ? 'Saving sticker...' : 'Save sticker'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
