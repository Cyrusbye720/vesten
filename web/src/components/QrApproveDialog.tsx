import { useState } from 'react';
import { Icon } from './GimpArt';
import { Modal } from './Modal';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, getErrorMessage } from '../lib/api';
import { createConversationKey, encryptJson, wrapKeyFor } from '../lib/crypto';

type LookupInfo = {
  requestId: string;
  pubBox: string;
  deviceLabel: string;
  expiresAt: string;
};

export function QrApproveDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { keyring } = useAuth();
  const { toast } = useToast();
  const [code, setCode] = useState('');
  const [lookup, setLookup] = useState<LookupInfo | null>(null);
  const [busy, setBusy] = useState(false);

  const findCode = async () => {
    const cleaned = code.replace(/\D/g, '').slice(0, 6);
    if (cleaned.length !== 6) {
      toast('Enter the 6-digit pairing code shown on desktop.', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await api<LookupInfo>(`/auth/qr/lookup?code=${encodeURIComponent(cleaned)}`);
      setLookup(res);
    } catch (error) {
      setLookup(null);
      toast(getErrorMessage(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const approve = async () => {
    if (!lookup || !keyring) return;
    setBusy(true);
    try {
      const tempKey = createConversationKey();
      const enc = encryptJson(tempKey, keyring);
      const sealedKeyring = JSON.stringify({
        k: wrapKeyFor(tempKey, lookup.pubBox),
        n: enc.nonce,
        c: enc.ciphertext,
      });
      await api('/auth/qr/approve', {
        method: 'POST',
        body: { requestId: lookup.requestId, sealedKeyring },
      });
      toast(`Linked ${lookup.deviceLabel}.`, 'success');
      setCode('');
      setLookup(null);
      onClose();
    } catch (error) {
      toast(getErrorMessage(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Link desktop device" size="sm">
      <div className="qr-approve-body">
        <p className="muted-copy">
          Open Vesten on your computer, choose Link with QR code, and enter the 6-digit code shown below the QR.
        </p>
        {!lookup ? (
          <div className="qr-code-row">
            <input
              type="text"
              inputMode="numeric"
              className="input qr-code-input"
              placeholder="123456"
              value={code}
              maxLength={6}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            />
            <button type="button" className="btn btn-primary" disabled={busy || code.length !== 6} onClick={() => void findCode()}>
              <Icon name={busy ? 'loader' : 'search'} size={15} className={busy ? 'spin' : ''} /> Find
            </button>
          </div>
        ) : (
          <div className="qr-confirm-card">
            <p>
              <strong>{lookup.deviceLabel}</strong> is asking to sign into your account.
            </p>
            <div className="qr-confirm-actions">
              <button type="button" className="btn btn-soft" onClick={() => setLookup(null)} disabled={busy}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void approve()} disabled={busy}>
                <Icon name={busy ? 'loader' : 'check'} size={15} className={busy ? 'spin' : ''} /> Approve
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
