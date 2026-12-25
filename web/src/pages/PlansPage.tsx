import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Avatar } from '../components/Avatar';
import { Icon, SpotArt, type IconName } from '../components/GimpArt';
import { Modal } from '../components/Modal';
import { useAuth } from '../context/AuthContext';
import { useProfileModal } from '../context/ProfileModalContext';
import { useToast } from '../context/ToastContext';
import { useDirectory, usePlansData } from '../hooks/queries';
import { api, getErrorMessage } from '../lib/api';
import { encryptJson } from '../lib/crypto';
import { downloadBlob, formatDateTime, formatRelativeTime } from '../lib/format';
import { buildPlanIcs, planFileName } from '../lib/ics';
import { useI18n } from '../lib/i18n';
import type { PlanData, PlanView, RsvpStatus } from '../types';

const RSVP_OPTIONS: { value: RsvpStatus; label: string; icon: IconName }[] = [
  { value: 'going', label: 'Going', icon: 'check' },
  { value: 'maybe', label: 'Maybe', icon: 'clock' },
  { value: 'cant', label: "Can't", icon: 'x' },
];

function localDateInput(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function localTimeInput(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function EditPlanDialog({
  plan,
  keyB64,
  open,
  onClose,
}: {
  plan: PlanView | null;
  keyB64: string;
  open: boolean;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('18:00');
  const [location, setLocation] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !plan?.data) return;
    const start = new Date(plan.data.startsAt);
    setTitle(plan.data.title);
    setDate(localDateInput(start));
    setTime(localTimeInput(start));
    setLocation(plan.data.location);
    setNotes(plan.data.notes);
    setBusy(false);
    setError(null);
  }, [open, plan]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!plan || busy) return;
    const trimmed = title.trim();
    if (!trimmed) {
      setError('Give the Plan a title.');
      return;
    }
    const start = new Date(`${date}T${time || '00:00'}:00`);
    if (Number.isNaN(start.getTime())) {
      setError('That date and time could not be understood.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const next: PlanData = {
        title: trimmed.slice(0, 80),
        startsAt: start.toISOString(),
        location: location.trim().slice(0, 120),
        notes: notes.trim().slice(0, 500),
      };
      const envelope = encryptJson(keyB64, next);
      await api(`/plans/${plan.id}`, {
        method: 'PUT',
        body: { ciphertext: envelope.ciphertext, nonce: envelope.nonce },
      });
      await queryClient.invalidateQueries({ queryKey: ['plans'] });
      toast('Plan updated for everyone in the chat.', 'success');
      onClose();
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Edit Plan"
      subtitle="Changes are encrypted and shared with everyone in the chat."
      size="md"
      dismissible={!busy}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" form="edit-plan-form" className="btn btn-primary" disabled={busy}>
            <Icon name={busy ? 'loader' : 'check'} size={16} className={busy ? 'spin' : ''} />
            {busy ? 'Saving…' : 'Save Plan'}
          </button>
        </>
      }
    >
      <form id="edit-plan-form" className="form-stack" onSubmit={submit} noValidate>
        {error ? (
          <div className="form-error-banner" role="alert">
            <Icon name="triangle-alert" size={16} />
            <span>{error}</span>
          </div>
        ) : null}
        <label className="field">
          <span className="field-label">What&apos;s the Plan?</span>
          <input
            type="text"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={80}
            disabled={busy}
            autoFocus
          />
        </label>
        <div className="field-row">
          <label className="field">
            <span className="field-label">Date</span>
            <input type="date" value={date} onChange={(event) => setDate(event.target.value)} disabled={busy} />
          </label>
          <label className="field">
            <span className="field-label">Time</span>
            <input type="time" value={time} onChange={(event) => setTime(event.target.value)} disabled={busy} />
          </label>
        </div>
        <label className="field">
          <span className="field-label">
            Place <span className="field-optional">optional</span>
          </span>
          <input
            type="text"
            value={location}
            onChange={(event) => setLocation(event.target.value)}
            placeholder="Where should everyone meet?"
            maxLength={120}
            disabled={busy}
          />
        </label>
        <label className="field">
          <span className="field-label">
            Notes <span className="field-optional">optional</span>
          </span>
          <textarea
            rows={3}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Anything to bring or know?"
            maxLength={500}
            disabled={busy}
          />
        </label>
      </form>
    </Modal>
  );
}

function PlanCard({
  plan,
  conversation,
  now,
}: {
  plan: PlanView;
  conversation: { id: string; keyB64: string; title: string } | undefined;
  now: number;
}) {
  const { user } = useAuth();
  const { openProfile } = useProfileModal();
  const { t } = useI18n();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const directory = useDirectory();
  const [rsvpBusy, setRsvpBusy] = useState<RsvpStatus | null>(null);
  const [editOpen, setEditOpen] = useState(false);

  const data = plan.data;
  if (!data || !conversation) return null;

  const start = new Date(data.startsAt);
  const isPast = start.getTime() < now;
  const myStatus = user ? plan.rsvpMap[user.id] : undefined;
  const going = Object.entries(plan.rsvpMap).filter(([, status]) => status === 'going');
  const maybe = Object.entries(plan.rsvpMap).filter(([, status]) => status === 'maybe');
  const cant = Object.entries(plan.rsvpMap).filter(([, status]) => status === 'cant');

  const setRsvp = async (status: RsvpStatus) => {
    if (!user || rsvpBusy) return;
    const next = myStatus === status ? null : status;
    setRsvpBusy(status);
    try {
      const envelope = encryptJson(conversation.keyB64, { status: next || 'cleared' });
      await api(`/plans/${plan.id}/rsvp`, {
        method: 'PUT',
        body: { ciphertext: envelope.ciphertext, nonce: envelope.nonce },
      });
      await queryClient.invalidateQueries({ queryKey: ['plans'] });
      toast(
        next === 'going'
          ? "You're going."
          : next === 'maybe'
            ? 'Marked as maybe.'
            : next === 'cant'
              ? "Marked as can't go."
              : 'RSVP cleared.',
        'success',
      );
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    } finally {
      setRsvpBusy(null);
    }
  };

  const addToCalendar = () => {
    try {
      const ics = buildPlanIcs({
        id: plan.id,
        title: data.title,
        startsAt: data.startsAt,
        location: data.location,
        notes: data.notes,
        conversationTitle: plan.conversationTitle,
      });
      downloadBlob(new Blob([ics], { type: 'text/calendar;charset=utf-8' }), planFileName(data.title));
      toast('Calendar file downloaded.', 'success');
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    }
  };

  const renderGroup = (list: [string, RsvpStatus][], key: string, icon: IconName, label: string) =>
    list.length > 0 ? (
      <div className={`rsvp-group rsvp-group-${key}`}>
        <span className="rsvp-group-label">
          <Icon name={icon} size={13} /> {label} ({list.length})
        </span>
        <ul className="rsvp-people">
          {list.map(([id]) => {
            const av = directory.avatarFor(id);
            const handle = directory.handleFor(id);
            return (
              <li key={id}>
                <button
                  type="button"
                  className="rsvp-person profile-text-trigger"
                  onClick={() => openProfile({ id, handle })}
                >
                  <Avatar
                    name={directory.displayNameFor(id)}
                    seed={handle}
                    size="xs"
                    mediaId={av.mediaId}
                    keyB64={av.keyB64}
                  />
                  {directory.displayNameFor(id)}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    ) : null;

  return (
    <article className={`plan-card ${isPast ? 'is-past' : ''}`}>
      <div className="plan-date-block" aria-hidden="true">
        <span className="plan-month">{start.toLocaleDateString(undefined, { month: 'short' })}</span>
        <span className="plan-day">{start.getDate()}</span>
        <span className="plan-weekday">{start.toLocaleDateString(undefined, { weekday: 'short' })}</span>
      </div>
      <div className="plan-main">
        <header className="plan-head">
          <div>
            <div className="plan-title-row">
              <h3 className="plan-title">{data.title}</h3>
              {isPast ? (
                <span className="plan-past-pill">Happened</span>
              ) : (
                <span className="plan-upcoming-pill">{formatRelativeTime(data.startsAt, now)}</span>
              )}
            </div>
            <p className="plan-when">
              <Icon name="calendar" size={14} /> {formatDateTime(data.startsAt)}
            </p>
            {data.location ? (
              <p className="plan-where">
                <Icon name="map-pin" size={14} /> {data.location}
              </p>
            ) : null}
          </div>
          <div className="plan-head-actions">
            <Link to={`/chats/${conversation.id}`} className="btn btn-ghost btn-sm">
              <Icon name="message-circle" size={15} /> {conversation.title}
            </Link>
            <button type="button" className="icon-btn icon-btn-sm" onClick={() => setEditOpen(true)} aria-label="Edit Plan">
              <Icon name="pencil" size={15} />
            </button>
          </div>
        </header>

        {data.notes ? <p className="plan-notes">{data.notes}</p> : null}

        <div className="plan-rsvp" role="group" aria-label="Your RSVP">
          {RSVP_OPTIONS.map((option) => {
            const active = myStatus === option.value;
            const busy = rsvpBusy === option.value;
            return (
              <button
                key={option.value}
                type="button"
                className={`rsvp-btn rsvp-${option.value} ${active ? 'is-active' : ''}`}
                onClick={() => void setRsvp(option.value)}
                disabled={Boolean(rsvpBusy) || isPast}
                aria-pressed={active}
                title={active ? 'Tap again to clear your RSVP' : undefined}
              >
                <Icon name={busy ? 'loader' : option.icon} size={15} className={busy ? 'spin' : ''} />
                {option.label}
              </button>
            );
          })}
          <button type="button" className="btn btn-soft btn-sm plan-cal-btn" onClick={addToCalendar}>
            <Icon name="download" size={15} /> {t('plans.addCalendar')}
          </button>
        </div>

        <div className="plan-attendees" aria-label="Who is coming">
          {going.length === 0 && maybe.length === 0 && cant.length === 0 ? (
            <p className="plan-attendees-empty">No RSVPs yet. Let your friends know if you can make it.</p>
          ) : (
            <>
              {renderGroup(going, 'going', 'check', 'Going')}
              {renderGroup(maybe, 'maybe', 'clock', 'Maybe')}
              {renderGroup(cant, 'cant', 'x', "Can't")}
            </>
          )}
        </div>
      </div>
      <EditPlanDialog plan={plan} keyB64={conversation.keyB64} open={editOpen} onClose={() => setEditOpen(false)} />
    </article>
  );
}

export function PlansPage() {
  const { t } = useI18n();
  const { plansQuery, conversationsQuery } = usePlansData();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const conversationMap = useMemo(
    () => new Map((conversationsQuery.data || []).map((conversation) => [conversation.id, conversation])),
    [conversationsQuery.data],
  );

  const visible = useMemo(
    () => (plansQuery.data || []).filter((plan) => Boolean(plan.data) && conversationMap.has(plan.conversationId)),
    [plansQuery.data, conversationMap],
  );

  const upcoming = useMemo(
    () =>
      visible
        .filter((plan) => new Date(plan.data!.startsAt).getTime() >= now)
        .sort((a, b) => new Date(a.data!.startsAt).getTime() - new Date(b.data!.startsAt).getTime()),
    [visible, now],
  );
  const past = useMemo(
    () =>
      visible
        .filter((plan) => new Date(plan.data!.startsAt).getTime() < now)
        .sort((a, b) => new Date(b.data!.startsAt).getTime() - new Date(a.data!.startsAt).getTime()),
    [visible, now],
  );

  const loading = plansQuery.isLoading || conversationsQuery.isLoading;
  const error = plansQuery.error || conversationsQuery.error;

  return (
    <div className="page plans-page">
      <section className="page-hero">
        <div>
          <p className="eyebrow">Time together</p>
          <h2 className="page-title">{t('plans.title')}</h2>
          <p className="page-subtitle">
            Everything your friends are planning, pinned from your chats. RSVP, edit, and add it to your calendar.
          </p>
        </div>
        <div className="hero-actions">
          <Link to="/chats" className="btn btn-primary">
            <Icon name="calendar-plus" size={17} /> {t('plans.makePlan')}
          </Link>
        </div>
      </section>

      {loading ? (
        <div className="panel-state" role="status">
          <Icon name="loader" size={20} className="spin" />
          <p>Gathering Plans from your chats…</p>
        </div>
      ) : error ? (
        <div className="panel-state panel-error" role="alert">
          <p>{getErrorMessage(error)}</p>
          <button
            type="button"
            className="btn btn-soft"
            onClick={() => {
              void plansQuery.refetch();
              void conversationsQuery.refetch();
            }}
          >
            Try again
          </button>
        </div>
      ) : visible.length === 0 ? (
        <div className="panel-state panel-empty">
          <SpotArt name="empty-plans" width={260} />
          <h3>No Plans yet</h3>
          <p>
            Open a chat with a friend or Crew and choose <strong>Plan</strong> to suggest a hangout. Everyone in the chat
            can RSVP and download a calendar invite.
          </p>
          <Link to="/chats" className="btn btn-primary">
            <Icon name="message-circle" size={16} /> Go to Chats
          </Link>
        </div>
      ) : (
        <div className="plans-sections">
          <section aria-label="Upcoming plans">
            <div className="section-head">
              <h3 className="section-title">
                <Icon name="calendar" size={17} /> {t('plans.upcoming')}
                <span className="section-count">{upcoming.length}</span>
              </h3>
            </div>
            {upcoming.length === 0 ? (
              <div className="plans-empty-inline">
                <p>Nothing on the calendar yet. Suggest a Plan in one of your chats.</p>
                <Link to="/chats" className="text-link">
                  Open Chats
                </Link>
              </div>
            ) : (
              <div className="plans-list">
                {upcoming.map((plan) => (
                  <PlanCard
                    key={plan.id}
                    plan={plan}
                    conversation={conversationMap.get(plan.conversationId)}
                    now={now}
                  />
                ))}
              </div>
            )}
          </section>

          {past.length > 0 ? (
            <section aria-label="Past plans">
              <div className="section-head">
                <h3 className="section-title">
                  <Icon name="users" size={17} /> {t('plans.earlier')}
                  <span className="section-count">{past.length}</span>
                </h3>
              </div>
              <div className="plans-list">
                {past.map((plan) => (
                  <PlanCard
                    key={plan.id}
                    plan={plan}
                    conversation={conversationMap.get(plan.conversationId)}
                    now={now}
                  />
                ))}
              </div>
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
