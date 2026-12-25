import { useEffect, useId, useState, type FormEvent } from 'react';
import { Icon } from './GimpArt';
import { Modal } from './Modal';

type PasswordPromptDialogProps = {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  busy?: boolean;
  error?: string | null;
  onConfirm: (password: string) => void;
  onClose: () => void;
};

export function PasswordPromptDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  busy = false,
  error,
  onConfirm,
  onClose,
}: PasswordPromptDialogProps) {
  const [password, setPassword] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const formId = useId();

  useEffect(() => {
    if (open) {
      setPassword('');
      setLocalError(null);
    }
  }, [open]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!password) {
      setLocalError('Enter your password to continue.');
      return;
    }
    setLocalError(null);
    onConfirm(password);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      dismissible={!busy}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" form={formId} className="btn btn-primary" disabled={busy || !password}>
            <Icon name={busy ? 'loader' : 'key'} size={16} className={busy ? 'spin' : ''} />
            {busy ? 'Checking…' : confirmLabel}
          </button>
        </>
      }
    >
      <form id={formId} className="form-stack" onSubmit={submit} noValidate>
        <p className="dialog-copy">{message}</p>
        {error || localError ? (
          <div className="form-error-banner" role="alert">
            <Icon name="triangle-alert" size={16} />
            <span>{localError || error}</span>
          </div>
        ) : null}
        <label className="field">
          <span className="field-label">Your password</span>
          <input
            type="password"
            autoComplete="current-password"
            autoFocus
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={busy}
            placeholder="Enter your password"
          />
        </label>
        <p className="field-hint">Your password is checked on this device and never sent to Vesten.</p>
      </form>
    </Modal>
  );
}
