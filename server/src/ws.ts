import crypto from 'node:crypto';
import type { WSContext } from 'hono/ws';
import { one, q } from './db.js';

type Client = {
  id: string;
  userId: string;
  sessionId: string;
  ws: WSContext;
  lastTypingAt: number;
  lastPingAt: number;
};

type Ticket = {
  userId: string;
  sessionId: string;
  expiresAt: number;
};

const clientsByUser = new Map<string, Map<string, Client>>();
const tickets = new Map<string, Ticket>();
const pingTouch = new Map<string, number>();

function touchSessionNow(sessionId: string): void {
  const now = Date.now();
  const prev = pingTouch.get(sessionId) || 0;
  if (now - prev < 25_000) return;
  pingTouch.set(sessionId, now);
  void q('UPDATE sessions SET last_seen_at = now() WHERE id = $1', [sessionId]).catch(() => undefined);
}

function purgeTickets(): void {
  const now = Date.now();
  for (const [key, ticket] of tickets) {
    if (ticket.expiresAt <= now) tickets.delete(key);
  }
}

export const hub = {
  createTicket(userId: string, sessionId: string): string {
    purgeTickets();
    const ticket = crypto.randomBytes(24).toString('base64url');
    tickets.set(ticket, { userId, sessionId, expiresAt: Date.now() + 30_000 });
    return ticket;
  },

  consumeTicket(ticket: string | undefined): Ticket | null {
    if (!ticket) return null;
    const found = tickets.get(ticket);
    if (!found) return null;
    tickets.delete(ticket);
    if (found.expiresAt <= Date.now()) return null;
    return found;
  },

  register(ws: WSContext, ticket: Ticket): Client {
    const client: Client = {
      id: crypto.randomUUID(),
      userId: ticket.userId,
      sessionId: ticket.sessionId,
      ws,
      lastTypingAt: 0,
      lastPingAt: Date.now(),
    };
    let userClients = clientsByUser.get(client.userId);
    const wasOffline = !userClients || userClients.size === 0;
    if (!userClients) {
      userClients = new Map();
      clientsByUser.set(client.userId, userClients);
    }
    userClients.set(client.id, client);
    pingTouch.set(ticket.sessionId, Date.now());
    void q('UPDATE sessions SET last_seen_at = now() WHERE id = $1', [ticket.sessionId]).catch(() => undefined);
    if (wasOffline) {
      void hub.broadcastPresence(client.userId);
    }
    return client;
  },

  unregister(client: Client): void {
    const userClients = clientsByUser.get(client.userId);
    if (!userClients) return;
    userClients.delete(client.id);
    pingTouch.delete(client.sessionId);
    const leftAt = new Date().toISOString();
    void q('UPDATE sessions SET last_seen_at = now() WHERE id = $1', [client.sessionId]).catch(() => undefined);
    if (userClients.size === 0) {
      clientsByUser.delete(client.userId);
      void hub.broadcastPresence(client.userId, leftAt);
    }
  },

  isOnline(userId: string): boolean {
    return (clientsByUser.get(userId)?.size || 0) > 0;
  },

  sendToUser(userId: string, payload: unknown): void {
    const userClients = clientsByUser.get(userId);
    if (!userClients) return;
    const text = JSON.stringify(payload);
    for (const client of userClients.values()) {
      try {
        client.ws.send(text);
      } catch {
        void 0;
      }
    }
  },

  sendToUsers(userIds: string[], payload: unknown, excludeUserId?: string): void {
    for (const userId of new Set(userIds)) {
      if (userId === excludeUserId) continue;
      hub.sendToUser(userId, payload);
    }
  },

  async handleClientMessage(client: Client, raw: unknown): Promise<void> {
    if (typeof raw !== 'string') return;
    let parsed: { type?: string; conversationId?: string };
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }
    if (parsed.type === 'ping') {
      client.lastPingAt = Date.now();
      touchSessionNow(client.sessionId);
      client.ws.send(JSON.stringify({ type: 'pong' }));
      return;
    }
    if (parsed.type === 'typing' && typeof parsed.conversationId === 'string') {
      const now = Date.now();
      if (now - client.lastTypingAt < 700) return;
      client.lastTypingAt = now;
      const member = await one<{ typing_enabled: boolean; typing_visible: boolean }>(
        `SELECT u.typing_enabled, cm.typing_visible FROM conversation_members cm JOIN users u ON u.id = cm.user_id
          WHERE cm.conversation_id = $1 AND cm.user_id = $2`,
        [parsed.conversationId, client.userId],
      );
      if (!member || !member.typing_enabled || member.typing_visible === false) return;
      const rows = await q<{ user_id: string }>(
        'SELECT user_id FROM conversation_members WHERE conversation_id = $1 AND user_id <> $2',
        [parsed.conversationId, client.userId],
      );
      hub.sendToUsers(rows.map((row) => row.user_id), {
        type: 'typing',
        conversationId: parsed.conversationId,
        userId: client.userId,
      });
    }
  },

  async broadcastPresence(userId: string, lastSeenOverride?: string): Promise<void> {
    try {
      const online = hub.isOnline(userId);
      const userRow = await one<{ presence_visible: boolean }>('SELECT presence_visible FROM users WHERE id = $1', [userId]);
      const visible = Boolean(userRow?.presence_visible);
      const friends = await q<{ friend_id: string }>('SELECT friend_id FROM friendships WHERE user_id = $1', [userId]);
      const lastSeenAt = visible && !online ? (lastSeenOverride || new Date().toISOString()) : null;
      hub.sendToUsers(friends.map((row) => row.friend_id), {
        type: 'presence',
        userId,
        online: visible && online,
        lastSeenAt,
      });
    } catch (error) {
      console.error('Presence broadcast failed:', error instanceof Error ? error.message : error);
    }
  },

  closeUser(userId: string): void {
    const userClients = clientsByUser.get(userId);
    if (!userClients) return;
    for (const client of [...userClients.values()]) {
      try {
        client.ws.close(4002, 'session-revoked');
      } catch {
        void 0;
      }
    }
  },

  closeSession(userId: string, sessionId: string): void {
    const userClients = clientsByUser.get(userId);
    if (!userClients) return;
    for (const client of [...userClients.values()]) {
      if (client.sessionId === sessionId) {
        try {
          client.ws.close(4002, 'session-revoked');
        } catch {
          void 0;
        }
      }
    }
  },

  onlineFriendIds(userId: string): string[] {
    return [...clientsByUser.keys()].filter((id) => id !== userId);
  },

  pruneStale(maxIdleMs = 60_000): void {
    const cutoff = Date.now() - maxIdleMs;
    for (const userClients of [...clientsByUser.values()]) {
      for (const client of [...userClients.values()]) {
        if (client.lastPingAt < cutoff) {
          try {
            client.ws.close(4003, 'idle-timeout');
          } catch {
            void 0;
          }
          hub.unregister(client);
        }
      }
    }
  },
};
