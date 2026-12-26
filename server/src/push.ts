import crypto from 'node:crypto';
import fs from 'node:fs';
import * as webpush from 'web-push';
import { CFG } from './config.js';
import { q } from './db.js';
import { hub } from './ws.js';

const webPushConfigured = Boolean(CFG.vapidPublicKey && CFG.vapidPrivateKey);

if (webPushConfigured) {
  webpush.setVapidDetails(CFG.vapidSubject, CFG.vapidPublicKey, CFG.vapidPrivateKey);
}

type FcmServiceAccount = {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
};

let cachedServiceAccount: FcmServiceAccount | null | undefined;
let cachedAccessToken: { token: string; expiresAt: number } | null = null;

function loadFcmServiceAccount(): FcmServiceAccount | null {
  if (cachedServiceAccount !== undefined) return cachedServiceAccount;
  if (!CFG.fcmServiceAccountPath) {
    cachedServiceAccount = null;
    return null;
  }
  try {
    const raw = fs.readFileSync(CFG.fcmServiceAccountPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<FcmServiceAccount>;
    if (!parsed.project_id || !parsed.client_email || !parsed.private_key) {
      cachedServiceAccount = null;
      return null;
    }
    cachedServiceAccount = {
      project_id: parsed.project_id,
      client_email: parsed.client_email,
      private_key: parsed.private_key,
      token_uri: parsed.token_uri || 'https://oauth2.googleapis.com/token',
    };
    return cachedServiceAccount;
  } catch (error) {
    console.error('FCM service account load failed:', error instanceof Error ? error.message : error);
    cachedServiceAccount = null;
    return null;
  }
}

function base64Url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

async function getFcmAccessToken(sa: FcmServiceAccount): Promise<string | null> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedAccessToken && cachedAccessToken.expiresAt > now + 300) {
    return cachedAccessToken.token;
  }
  const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64Url(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: tokenUri,
      iat: now,
      exp: now + 3600,
    }),
  );
  const signingInput = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  const signature = base64Url(signer.sign(sa.private_key));
  const jwt = `${signingInput}.${signature}`;
  const res = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`OAuth token exchange failed (${res.status}): ${errText.slice(0, 200)}`);
  }
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) return null;
  cachedAccessToken = {
    token: data.access_token,
    expiresAt: now + Number(data.expires_in || 3600),
  };
  return cachedAccessToken.token;
}

export type PushPayload = {
  title: string;
  body: string;
  url: string;
  tag: string;
  channel?: 'messages' | 'activity';
  conversationId?: string;
};

export async function sendPushToUser(userId: string, payload: PushPayload): Promise<void> {
  if (!webPushConfigured) return;
  try {
    const subs = await q<{ endpoint: string; p256dh: string; auth: string }>(
      'SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = $1',
      [userId],
    );
    await Promise.all(
      subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            JSON.stringify(payload),
            { TTL: 86400, urgency: 'high' },
          );
        } catch (error: any) {
          const status = Number(error?.statusCode || 0);
          if (status === 404 || status === 410) {
            await q('DELETE FROM push_subscriptions WHERE endpoint = $1', [sub.endpoint]);
          }
        }
      }),
    );
  } catch (error) {
    console.error('Push delivery failed:', error instanceof Error ? error.message : error);
  }
}

export async function sendFcmToUser(userId: string, payload: PushPayload): Promise<void> {
  const sa = loadFcmServiceAccount();
  if (!sa) return;
  try {
    const tokens = await q<{ token: string }>(
      'SELECT token FROM fcm_tokens WHERE user_id = $1',
      [userId],
    );
    if (tokens.length === 0) return;
    const accessToken = await getFcmAccessToken(sa);
    if (!accessToken) return;
    const channelId = payload.channel === 'messages' ? 'vesten_messages_v2' : 'vesten_activity_v2';
    const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`;
    await Promise.all(
      tokens.map(async ({ token }) => {
        const body = JSON.stringify({
          message: {
            token,
            notification: {
              title: payload.title,
              body: payload.body,
            },
            data: {
              url: payload.url,
              tag: payload.tag,
              channel: payload.channel || 'activity',
              conversationId: payload.conversationId || '',
            },
            android: {
              priority: 'HIGH',
              ttl: '86400s',
              direct_boot_ok: true,
              notification: {
                channel_id: channelId,
                tag: payload.tag,
                sound: 'default',
                default_vibrate_timings: true,
                default_light_settings: true,
                notification_priority: 'PRIORITY_MAX',
                color: '#D89A8E',
                visibility: 'PRIVATE',
              },
            },
          },
        });
        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            const res = await fetch(endpoint, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
              },
              body,
              signal: AbortSignal.timeout(5000),
            });
            if (res.ok) {
              if (payload.conversationId) {
                const updated = await q<{ id: string }>(
                  `UPDATE messages SET delivered_at = now()
                    WHERE conversation_id = $1 AND sender_id IS DISTINCT FROM $2 AND delivered_at IS NULL AND deleted_at IS NULL
                    RETURNING id`,
                  [payload.conversationId, userId],
                ).catch(() => []);
                if (updated.length > 0) {
                  const members = await q<{ user_id: string }>(
                    'SELECT user_id FROM conversation_members WHERE conversation_id = $1',
                    [payload.conversationId],
                  ).catch(() => []);
                  hub.sendToUsers(
                    members.map((m) => m.user_id),
                    {
                      type: 'conversation:delivered',
                      conversationId: payload.conversationId,
                      userId,
                      deliveredAt: new Date().toISOString(),
                    },
                  );
                }
              }
              break;
            }
            const text = await res.text().catch(() => '');
            if (res.status === 404 || text.includes('UNREGISTERED')) {
              await q('DELETE FROM fcm_tokens WHERE token = $1', [token]);
              break;
            }
            if (res.status < 500 && res.status !== 429) {
              console.error('FCM rejected:', res.status, text.slice(0, 160));
              break;
            }
          } catch (error) {
            if (attempt === 1) {
              console.error('FCM token send failed:', error instanceof Error ? error.message : error);
            }
          }
        }
      }),
    );
  } catch (error) {
    console.error('FCM delivery failed:', error instanceof Error ? error.message : error);
  }
}
