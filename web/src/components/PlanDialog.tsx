import { useEffect, useId, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Icon } from './GimpArt';
import { Modal } from './Modal';
import { useToast } from '../context/ToastContext';
import { api, getErrorMessage } from '../lib/api';
import { encryptJson, generateId } from '../lib/crypto';
import type { ChatPayload, ConversationView, PlanData, RawMessage } from '../types';

type MessagesCache = {
  messages: RawMessage[];
  nextPageToken: string | null;
};

type PlanDialogProps = {
  open: boolean;
  onClose: () => void;
  conversation: ConversationView;
};

function localDateInput(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function PlanDialog({ open, onClose, conversation }: PlanDialogProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const formId = useId();
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(() => localDateInput(new Date()));
  const [time, setTime] = useState('18:00');
  const [location, setLocation] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setTitle('');
      setDate(localDateInput(new Date()));
      setTime('18:00');
      setLocation('');
      setNotes('');
      setBusy(false);
      setError(null);
    }
  }, [open]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('Give the Plan a title.');
      return;
    }
    if (!date) {
      setError('Pick a date for the Plan.');
      return;
    }
    const start = new Date(`${date}T${time || '00:00'}:00`);
    if (Number.isNaN(start.getTime())) {
      setError('That date and time could not be understood.');
      return;
    }
    if (start.getTime() <= Date.now()) {
      setError('Pick a date and time in the future.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const planId = generateId();
      const messageId = generateId();
      const planData: PlanData = {
        title: trimmedTitle.slice(0, 80),
        startsAt: start.toISOString(),
        location: location.trim().slice(0, 120),
        notes: notes.trim().slice(0, 500),
      };
      const planEnvelope = encryptJson(conversation.keyB64, planData);
      const payload: ChatPayload = { kind: 'text', text: `Plan: ${planData.title}` };
      const messageEnvelope = encryptJson(conversation.keyB64, payload);
      const response = await api<{ planId: string; message: RawMessage }>(`/conversations/${conversation.id}/plans`, {
        method: 'POST',
        body: {
          planId,
          messageId,
          planCiphertext: planEnvelope.ciphertext,
          planNonce: planEnvelope.nonce,
          messageCiphertext: messageEnvelope.ciphertext,
          messageNonce: messageEnvelope.nonce,
        },
      });
      queryClient.setQueryData<MessagesCache>(['messages', conversation.id], (current) => {
        const message = response.message;
        if (!current) return { messages: [message], nextPageToken: null };
        if (current.messages.some((item) => item.id === message.id)) return current;
        return { ...current, messages: [...current.messages, message] };
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['plans'] }),
        queryClient.invalidateQueries({ queryKey: ['conversations'] }),
      ]);
      toast('Plan added to the chat.', 'success');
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
      title="Make a Plan"
      subtitle="Friends in this chat can RSVP and add it to their calendar."
      size="md"
      dismissible={!busy}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" form={formId} className="btn btn-primary" disabled={busy}>
            <Icon name={busy ? 'loader' : 'calendar-plus'} size={16} className={busy ? 'spin' : ''} />
            {busy ? 'Adding Plan…' : 'Add Plan'}
          </button>
        </>
      }
    >
      <form id={formId} className="form-stack" onSubmit={submit} noValidate>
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
            placeholder="Dinner at the noodle place"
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
