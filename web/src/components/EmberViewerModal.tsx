import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Avatar } from './Avatar';
import { Icon } from './GimpArt';
import { LinkifiedText } from './LinkifiedText';
import { MomentMediaView } from './MediaView';
import { useAuth } from '../context/AuthContext';
import { useProfileModal } from '../context/ProfileModalContext';
import { useToast } from '../context/ToastContext';
import { useDirectory } from '../hooks/queries';
import { api, getErrorMessage } from '../lib/api';
import { encryptJson, generateId } from '../lib/crypto';
import { formatCountdown, formatRelativeTime } from '../lib/format';
import { useI18n } from '../lib/i18n';
import type { MomentView } from '../types';

type EmberViewerModalProps = {
  embers: MomentView[];
  initialId: string | null;
  onClose: () => void;
};

export function EmberViewerModal({ embers, initialId, onClose }: EmberViewerModalProps) {
  const { keyring } = useAuth();
  const { openProfile } = useProfileModal();
  const { toast } = useToast();
  const { t } = useI18n();
  const directory = useDirectory();
  const queryClient = useQueryClient();

  const [index, setIndex] = useState(0);
  const [replyText, setReplyText] = useState('');
  const [replyBusy, setReplyBusy] = useState(false);
  const [warmBusy, setWarmBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const viewedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!initialId) return;
    const found = embers.findIndex((item) => item.id === initialId);
    setIndex(found >= 0 ? found : 0);
    setReplyText('');
  }, [initialId, embers]);

  useEffect(() => {
    if (!initialId) return;
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key === 'ArrowRight' && embers.length > 1) {
        setIndex((current) => (current + 1 < embers.length ? current + 1 : 0));
      }
      if (event.key === 'ArrowLeft' && embers.length > 1) {
        setIndex((current) => (current > 0 ? current - 1 : embers.length - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('keydown', onKey);
    };
  }, [initialId, embers.length, onClose]);

  useEffect(() => {
    const current = embers[Math.min(index, embers.length - 1)];
    if (!current || current.mine || !current.postKeyB64 || viewedRef.current.has(current.id)) return;
    viewedRef.current.add(current.id);
    void api(`/moments/${current.id}/view`, { method: 'POST' }).catch(() => {
      viewedRef.current.delete(current.id);
    });
  }, [index, embers]);

  if (!initialId || embers.length === 0) return null;
  const active = embers[Math.min(index, embers.length - 1)];
  if (!active) return null;

  const authorName = directory.displayNameFor(active.authorId, active.authorHandle);
  const av = directory.avatarFor(active.authorId, active.authorHandle);
  const remainingPct = active.expiresAt
    ? Math.max(
        0,
        Math.min(
          100,
          ((new Date(active.expiresAt).getTime() - now) /
            Math.max(1, new Date(active.expiresAt).getTime() - new Date(active.createdAt).getTime())) *
            100,
        ),
      )
    : 100;

  const toggleWarm = async () => {
    if (!active.postKeyB64 || warmBusy) return;
    setWarmBusy(true);
    try {
      if (active.warmedByMe) {
        await api(`/moments/${active.id}/warm`, { method: 'DELETE' });
      } else {
        const envelope = encryptJson(active.postKeyB64, { emoji: '♥' });
        await api(`/moments/${active.id}/warm`, {
          method: 'PUT',
          body: { ciphertext: envelope.ciphertext, nonce: envelope.nonce },
        });
      }
      await queryClient.invalidateQueries({ queryKey: ['moments'] });
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    } finally {
      setWarmBusy(false);
    }
  };

  const submitReply = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = replyText.trim();
    if (!trimmed || !active.postKeyB64 || replyBusy) return;
    setReplyBusy(true);
    try {
      const envelope = encryptJson(active.postKeyB64, { text: trimmed.slice(0, 1000) });
      await api(`/moments/${active.id}/comments`, {
        method: 'POST',
        body: { id: generateId(), ciphertext: envelope.ciphertext, nonce: envelope.nonce },
      });
      setReplyText('');
      toast(t('story.replySent'), 'success');
      await queryClient.invalidateQueries({ queryKey: ['moments'] });
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    } finally {
      setReplyBusy(false);
    }
  };

  return (
    <div
      className="story-viewer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`${authorName} ${t('home.ember')}`}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="story-viewer-shell">
        <div className="story-progress-row" aria-hidden="true">
          {embers.map((ember, idx) => (
            <span key={ember.id} className="story-progress-track">
              <span
                className="story-progress-fill"
                style={{
                  width: idx < index ? '100%' : idx === index ? `${remainingPct}%` : '0%',
                }}
              />
            </span>
          ))}
        </div>

        <header className="story-viewer-head">
          <button
            type="button"
            className="story-author-btn"
            onClick={() => {
              onClose();
              openProfile({ id: active.authorId, handle: active.authorHandle });
            }}
          >
            <Avatar
              name={authorName}
              seed={active.authorHandle}
              size="sm"
              mediaId={av.mediaId || active.authorAvatarMediaId || null}
              keyB64={av.keyB64}
            />
            <span className="story-author-meta">
              <strong>{authorName}</strong>
              <span>
                @{active.authorHandle} · {formatRelativeTime(active.createdAt, now)}
                {active.expiresAt ? ` · ${formatCountdown(active.expiresAt, now)}` : ''}
              </span>
            </span>
          </button>
          <button type="button" className="icon-btn story-close-btn" onClick={onClose} aria-label={t('common.close')}>
            <Icon name="x" size={20} />
          </button>
        </header>

        <div className="story-viewer-stage">
          {embers.length > 1 ? (
            <button
              type="button"
              className="story-nav-btn is-prev"
              onClick={() => setIndex((current) => (current > 0 ? current - 1 : embers.length - 1))}
              aria-label={t('story.previous')}
            >
              <Icon name="arrow-left" size={18} />
            </button>
          ) : null}

          <div className="story-viewer-content">
            {active.attachments.length > 0 && active.postKeyB64 ? (
              <div className="story-viewer-media">
                <MomentMediaView attachment={active.attachments[0]} keyB64={active.postKeyB64} />
              </div>
            ) : null}
            {active.text ? (
              <p className={`story-viewer-text ${active.attachments.length === 0 ? 'is-standalone' : ''}`}>
                <LinkifiedText text={active.text} />
              </p>
            ) : null}
          </div>

          {embers.length > 1 ? (
            <button
              type="button"
              className="story-nav-btn is-next"
              onClick={() => setIndex((current) => (current + 1 < embers.length ? current + 1 : 0))}
              aria-label={t('story.next')}
            >
              <Icon name="arrow-right" size={18} />
            </button>
          ) : null}
        </div>

        <footer className="story-viewer-foot">
          <button
            type="button"
            className={`btn btn-sm ${active.warmedByMe ? 'btn-primary' : 'btn-soft'}`}
            onClick={() => void toggleWarm()}
            disabled={warmBusy || !active.postKeyB64}
            aria-pressed={active.warmedByMe}
          >
            <Icon name={active.warmedByMe ? 'heart-filled' : 'heart'} size={15} />
            {active.warmedByMe ? t('home.warmed') : t('home.warm')}
          </button>
          {active.mine && active.seenBy.length > 0 ? (
            <span className="story-seen">
              <Icon name="eye" size={15} />
              Seen by {active.seenBy.slice(0, 3).map((viewer) => `@${viewer.handle}`).join(', ')}
              {active.seenBy.length > 3 ? ` and ${active.seenBy.length - 3} more` : ''}
            </span>
          ) : null}
          {active.postKeyB64 && keyring ? (
            <form className="story-reply-form" onSubmit={submitReply}>
              <input
                type="text"
                value={replyText}
                onChange={(event) => setReplyText(event.target.value)}
                placeholder={t('story.replyPlaceholder')}
                maxLength={1000}
                disabled={replyBusy}
              />
              <button type="submit" className="btn btn-primary btn-sm" disabled={replyBusy || !replyText.trim()}>
                <Icon name="send" size={14} />
              </button>
            </form>
          ) : null}
        </footer>
      </div>
    </div>
  );
}
