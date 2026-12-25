import { useEffect, useState } from 'react';
import { apiBlob, apiUpload } from '../lib/api';
import { decryptBlob, encryptBlob } from '../lib/crypto';
import { downloadBlob } from '../lib/format';
import { readCachedMedia, writeCachedMedia } from '../lib/mediaCache';

export async function uploadEncryptedMedia(
  keyB64: string,
  file: Blob,
  conversationId?: string,
): Promise<{ id: string; size: number }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const encrypted = encryptBlob(keyB64, bytes);
  const blob = new Blob([encrypted as unknown as BlobPart], { type: 'application/octet-stream' });
  const query = conversationId ? `?conversationId=${encodeURIComponent(conversationId)}` : '';
  return apiUpload<{ id: string; size: number }>(`/media${query}`, blob);
}

export async function fetchDecryptedMediaBlob(mediaId: string, keyB64: string, mime: string): Promise<Blob> {
  const cached = await readCachedMedia(mediaId);
  const encrypted = cached ?? (await apiBlob(`/media/${mediaId}`));
  if (!cached) void writeCachedMedia(mediaId, encrypted, 'application/octet-stream');
  const bytes = new Uint8Array(await encrypted.arrayBuffer());
  const decrypted = decryptBlob(keyB64, bytes);
  return new Blob([decrypted as unknown as BlobPart], { type: mime || 'application/octet-stream' });
}

export async function downloadEncryptedMedia(
  mediaId: string,
  keyB64: string,
  mime: string,
  name: string,
): Promise<void> {
  const blob = await fetchDecryptedMediaBlob(mediaId, keyB64, mime);
  downloadBlob(blob, name || 'file');
}

export function useDecryptedMedia(mediaId: string | null | undefined, keyB64: string | null | undefined, mime: string) {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!mediaId || !keyB64) {
      setUrl(null);
      return;
    }
    let active = true;
    let objectUrl: string | null = null;
    setLoading(true);
    setError(null);
    fetchDecryptedMediaBlob(mediaId, keyB64, mime)
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {
        if (active) setError('Could not decrypt this file.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [mediaId, keyB64, mime]);

  return { url, loading, error };
}
