import { useMemo, useState } from 'react';
import { Icon } from './GimpArt';
import { Modal } from './Modal';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { computeSafetyNumber } from '../lib/crypto';

export type SafetyFriend = {
  id: string;
  handle: string;
  displayName: string;
  pubBox: string;
  pubSign: string;
};

type SafetyNumberDialogProps = {
  open: boolean;
  friend: SafetyFriend | null;
  onClose: () => void;
};

export function SafetyNumberDialog({ open, friend, onClose }: SafetyNumberDialogProps) {
  const { keyring } = useAuth();
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);

  const groups = useMemo(() => {
    if (!keyring || !friend) return [];
    try {
      return computeSafetyNumber(keyring.boxPublicKey, keyring.signPublicKey, friend.pubBox, friend.pubSign);
    } catch {
      return [];
    }
  }, [keyring, friend]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(groups.join(' '));
      setCopied(true);
      toast('Safety number copied.', 'success');
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      toast('Clipboard is unavailable.', 'error');
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={friend ? `Safety number with ${friend.displayName}` : 'Safety number'}
      subtitle="Compare these digits in person or over a call you already trust."
      size="md"
      footer={
        <button type="button" className="btn btn-primary" onClick={onClose}>
          Done
        </button>
      }
    >
      <div className="safety-intro">
        <Icon name="shield-check" size={22} />
        <p>
          If these 60 digits match on both of your devices, no one has swapped encryption keys between you. Vesten
          encrypts messages end to end, but only comparing the safety number confirms the other side is truly{' '}
          {friend ? `@${friend.handle}` : 'your friend'}.
        </p>
      </div>
      {groups.length === 12 ? (
        <>
          <div className="safety-grid" aria-label="Safety number">
            {groups.map((group, index) => (
              <span key={`${group}-${index}`}>{group}</span>
            ))}
          </div>
          <button type="button" className="btn btn-soft" onClick={copy}>
            <Icon name={copied ? 'check' : 'copy'} size={16} />
            {copied ? 'Copied' : 'Copy safety number'}
          </button>
        </>
      ) : (
        <p className="form-error">Could not compute a safety number for this friend.</p>
      )}
    </Modal>
  );
}
