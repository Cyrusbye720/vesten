import { useEffect, useState } from 'react';
import { Icon, SpotArt } from './GimpArt';
import { Modal } from './Modal';
import { useToast } from '../context/ToastContext';
import { downloadBlob } from '../lib/format';

type RecoveryKitDialogProps = {
  open: boolean;
  codes: string[];
  handle?: string;
  onDone: () => void;
};

export function RecoveryKitDialog({ open, codes, handle, onDone }: RecoveryKitDialogProps) {
  const { toast } = useToast();
  const [acknowledged, setAcknowledged] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open) {
      setAcknowledged(false);
      setCopied(false);
    }
  }, [open, codes]);

  const copyAll = async () => {
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      setCopied(true);
      toast('Recovery codes copied.', 'success');
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      toast('Clipboard is unavailable. Download the kit instead.', 'error');
    }
  };

  const downloadKit = () => {
    const lines = [
      'VESTEN RECOVERY KIT',
      handle ? `Account: @${handle}` : '',
      '',
      'Each code below can be used once to recover your encrypted account and messages.',
      'Store them offline, separately from your password. Anyone with a code can access your account.',
      '',
      ...codes.map((code, index) => `${String(index + 1).padStart(2, '0')}. ${code}`),
      '',
      'Vesten cannot recover your messages or keys for you. If you lose both your password and all recovery codes, your encrypted history is permanently inaccessible.',
    ].filter(Boolean);
    downloadBlob(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }), 'vesten-recovery-kit.txt');
  };

  return (
    <Modal
      open={open}
      onClose={() => undefined}
      title="Your recovery kit"
      subtitle="Ten single-use codes that restore your encrypted account if you forget your password."
      size="md"
      dismissible={false}
      footer={
        <button type="button" className="btn btn-primary" disabled={!acknowledged} onClick={onDone}>
          <Icon name="check" size={17} />
          I&apos;ve saved these codes
        </button>
      }
    >
      <div className="recovery-spot">
        <SpotArt name="recovery-kit" width={200} />
      </div>
      <div className="recovery-callout">
        <Icon name="key" size={20} />
        <p>
          These codes are shown once. Each code unlocks a copy of your private key backup that only your device can use.
          Vesten never sees them.
        </p>
      </div>
      <div className="recovery-code-grid" role="list" aria-label="Recovery codes">
        {codes.map((code, index) => (
          <div className="recovery-code" key={code} role="listitem">
            <span className="recovery-index">{String(index + 1).padStart(2, '0')}</span>
            <code>{code}</code>
          </div>
        ))}
      </div>
      <div className="recovery-actions">
        <button type="button" className="btn btn-soft" onClick={copyAll}>
          <Icon name={copied ? 'check' : 'copy'} size={16} />
          {copied ? 'Copied' : 'Copy all'}
        </button>
        <button type="button" className="btn btn-soft" onClick={downloadKit}>
          <Icon name="download" size={16} />
          Download kit
        </button>
      </div>
      <label className="check-row">
        <input
          type="checkbox"
          checked={acknowledged}
          onChange={(event) => setAcknowledged(event.target.checked)}
        />
        <span>
          <Icon name="shield-check" size={16} /> I stored these codes somewhere private and offline.
        </span>
      </label>
    </Modal>
  );
}
