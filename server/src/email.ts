import crypto from 'node:crypto';
import nodemailer, { type Transporter } from 'nodemailer';
import { CFG, isEmailConfigured } from './config.js';
import { one } from './db.js';

function emailKey(): Buffer {
  return Buffer.from(crypto.hkdfSync('sha256', CFG.appSecret, 'hearth-email-salt', 'hearth-email-v1', 32));
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function hashEmail(email: string): string {
  return crypto.createHmac('sha256', emailKey()).update(normalizeEmail(email)).digest('hex');
}

export function encryptEmail(email: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', emailKey(), iv);
  const ct = Buffer.concat([cipher.update(normalizeEmail(email), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ct]).toString('base64');
}

export function decryptEmail(blob: string): string {
  const raw = Buffer.from(blob, 'base64');
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const ct = raw.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', emailKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
  return `${visible}${'•'.repeat(Math.max(2, Math.min(5, local.length - visible.length)))}@${domain}`;
}

export type EmailSendResult = { sent: boolean; reason?: 'not_configured' | 'failed' };

let smtpTransport: Transporter | null = null;

function getSmtpTransport(): Transporter {
  if (!smtpTransport) {
    smtpTransport = nodemailer.createTransport({
      host: CFG.smtpHost,
      port: CFG.smtpPort,
      secure: CFG.smtpSecure,
      auth: { user: CFG.smtpUser, pass: CFG.smtpPass },
    });
  }
  return smtpTransport;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export async function sendMail(to: string, subject: string, text: string, html?: string): Promise<EmailSendResult> {
  if (!isEmailConfigured()) return { sent: false, reason: 'not_configured' };
  try {
    if (CFG.emailProvider === 'resend') {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${CFG.resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: CFG.emailFrom,
          to: [to],
          subject,
          text,
          html: html || undefined,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) return { sent: false, reason: 'failed' };
      return { sent: true };
    }
    await getSmtpTransport().sendMail({
      from: CFG.emailFrom,
      to,
      subject,
      text,
      html: html || undefined,
    });
    return { sent: true };
  } catch (error) {
    console.error('Email send error:', error instanceof Error ? error.message : error);
    return { sent: false, reason: 'failed' };
  }
}

type MailBlock = {
  preheader: string;
  eyebrow: string;
  title: string;
  handle?: string;
  bodyHtml: string;
  noteHtml?: string;
};

function renderEmail(block: MailBlock): string {
  const origin = CFG.appOrigin.replace(/\/+$/, '');
  const logo = `${origin}/icons/icon-192.png`;
  const greeting = block.handle
    ? `<p style="margin:0 0 14px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:15px;line-height:1.6;color:#273248;">Hi <strong style="color:#0f182c;">@${escapeHtml(block.handle)}</strong>,</p>`
    : '';
  const note = block.noteHtml
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0 0;">
        <tr><td style="padding:12px 15px;background:#eff6ff;border-left:3px solid #2563eb;border-radius:0 10px 10px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:13px;line-height:1.55;color:#334155;">${block.noteHtml}</td></tr>
      </table>`
    : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<meta name="color-scheme" content="light dark" />
<title>${escapeHtml(block.title)}</title>
</head>
<body style="margin:0;padding:0;background:#eef1f6;color:#1d2536;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(block.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f6;padding:32px 16px;">
  <tr>
    <td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #cbd5e1;border-radius:20px;overflow:hidden;box-shadow:0 12px 32px rgba(15,23,42,0.08);">
        <tr>
          <td style="height:4px;background:linear-gradient(90deg,#1d4ed8,#2563eb,#38bdf8);font-size:0;line-height:0;">&nbsp;</td>
        </tr>
        <tr>
          <td style="background:#090d16;padding:24px 32px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
              <tr>
                <td width="44" valign="middle">
                  <img src="${logo}" width="38" height="38" alt="Vesten" style="display:block;border-radius:10px;border:1px solid rgba(96,165,250,0.35);background:#0f172a;" />
                </td>
                <td valign="middle" style="padding-left:12px;">
                  <span style="font-family:Georgia,'Times New Roman',serif;font-size:21px;font-weight:700;letter-spacing:-0.02em;color:#f1f5f9;">Vesten</span>
                </td>
                <td align="right" valign="middle">
                  <span style="display:inline-block;padding:4px 10px;border-radius:999px;background:rgba(37,99,235,0.22);border:1px solid rgba(96,165,250,0.45);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#93c5fd;">${escapeHtml(block.eyebrow)}</span>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td style="padding:32px 32px 28px;">
            <h1 style="margin:0 0 18px;font-family:Georgia,'Times New Roman',serif;font-size:26px;line-height:1.2;letter-spacing:-0.02em;color:#0f172a;">${escapeHtml(block.title)}</h1>
            ${greeting}
            ${block.bodyHtml}
            ${note}
          </td>
        </tr>
        <tr>
          <td style="padding:18px 32px 24px;background:#f8fafc;border-top:1px solid #e2e8f0;">
            <p style="margin:0 0 6px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:12px;line-height:1.55;color:#475569;">This is an automated security email from Vesten, please do not reply.</p>
            <p style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:12px;line-height:1.55;color:#64748b;">
              <a href="${origin}/legal/privacy" style="color:#1d4ed8;text-decoration:none;font-weight:600;">Privacy</a>
              &nbsp;&middot;&nbsp;
              <a href="${origin}/legal/security" style="color:#1d4ed8;text-decoration:none;font-weight:600;">Security</a>
              &nbsp;&middot;&nbsp;
              <a href="${origin}" style="color:#475569;text-decoration:none;">Open Vesten</a>
            </p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}

function ctaButton(href: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0;">
    <tr>
      <td align="center" style="border-radius:12px;background:#2563eb;">
        <a href="${escapeHtml(href)}" style="display:inline-block;padding:13px 26px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;letter-spacing:0.01em;">${escapeHtml(label)}</a>
      </td>
    </tr>
  </table>`;
}

function bodyParagraph(text: string): string {
  return `<p style="margin:0 0 14px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:15px;line-height:1.6;color:#273248;">${text}</p>`;
}

export async function sendVerificationEmail(to: string, handle: string, code: string, token: string): Promise<EmailSendResult> {
  const link = `${CFG.appOrigin}/verify-email?token=${encodeURIComponent(token)}`;
  const subject = `${code} is your Vesten verification code`;
  const text = `Hi @${handle},\n\nEnter this 6-digit code in Vesten to confirm your recovery email (expires in 10 minutes):\n\n${code}\n\nOr open this link:\n${link}\n\nIf you did not add this address, you can ignore this message.`;
  const html = renderEmail({
    preheader: `Your Vesten code is ${code}, valid for 10 minutes.`,
    eyebrow: 'Verify Email',
    title: 'Confirm your email address',
    handle,
    bodyHtml: [
      bodyParagraph('Enter this 6-digit code in Vesten to link this address for security alerts and optional recovery. It expires in <strong>10 minutes</strong>.'),
      `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:20px 0;">
        <tr><td style="padding:14px 24px;border-radius:14px;background:#f1f5f9;border:2px dashed #60a5fa;font-family:ui-monospace,'SFMono-Regular',Menlo,Consolas,monospace;font-size:30px;font-weight:700;letter-spacing:0.28em;color:#0f172a;">${escapeHtml(code)}</td></tr>
      </table>`,
      ctaButton(link, 'Confirm my email'),
    ].join(''),
    noteHtml: "Didn&apos;t add this address? No action is needed, nothing changes on Vesten unless you enter this code or click the button.",
  });
  return sendMail(to, subject, text, html);
}

export async function sendPasswordResetEmail(to: string, handle: string, token: string): Promise<EmailSendResult> {
  const link = `${CFG.appOrigin}/reset-password?token=${encodeURIComponent(token)}`;
  const subject = 'Reset your Vesten password';
  const text = `Hi @${handle},\n\nSomeone requested a password reset for your Vesten account.\n\nOpen this link within 15 minutes:\n${link}\n\nBecause Vesten is end-to-end encrypted, resetting without a recovery code starts a fresh key ring. Older messages stay locked unless you still have a saved recovery code.\n\nIf this wasn't you, ignore this email.`;
  const html = renderEmail({
    preheader: 'Reset link expires in 15 minutes.',
    eyebrow: 'Password Reset',
    title: 'Reset your password',
    handle,
    bodyHtml: [
      bodyParagraph('Someone requested a password reset for your account. This link stays active for <strong>15 minutes</strong>.'),
      ctaButton(link, 'Choose a new password'),
      bodyParagraph(`<span style="font-size:13px;color:#475569;">If the button doesn&apos;t work, paste this link into your browser:<br /><a href="${escapeHtml(link)}" style="color:#1d4ed8;word-break:break-all;">${escapeHtml(link)}</a></span>`),
    ].join(''),
    noteHtml: '<strong>End-to-end encryption note:</strong> resetting without a saved recovery code creates a fresh encryption key ring. Past encrypted messages cannot be decrypted unless you unlock them with a recovery code.',
  });
  return sendMail(to, subject, text, html);
}

export async function sendSecurityAlert(userId: string, title: string, detail: string): Promise<void> {
  if (!isEmailConfigured()) return;
  try {
    const row = await one<{ email_encrypted: string; handle: string }>(
      `SELECT e.email_encrypted, u.handle
         FROM emails e JOIN users u ON u.id = e.user_id
        WHERE e.user_id = $1 AND e.verified_at IS NOT NULL`,
      [userId],
    );
    if (!row) return;
    const to = decryptEmail(row.email_encrypted);
    const sessionsUrl = `${CFG.appOrigin}/you`;
    const text = `Hi @${row.handle},\n\n${title}\n\n${detail}\n\nIf this wasn't you, open Vesten immediately and review your active sessions:\n${sessionsUrl}`;
    const html = renderEmail({
      preheader: detail,
      eyebrow: 'Security Alert',
      title,
      handle: row.handle,
      bodyHtml: [
        bodyParagraph(escapeHtml(detail)),
        ctaButton(sessionsUrl, 'Review active sessions'),
      ].join(''),
      noteHtml: "If this wasn&apos;t you, sign in right away, revoke unknown devices under <strong>You → Security</strong>, and change your password.",
    });
    await sendMail(to, `Vesten security alert: ${title}`, text, html);
  } catch {
    void 0;
  }
}

export async function sendAddressRemovedEmail(to: string, handle: string): Promise<void> {
  if (!isEmailConfigured()) return;
  const sessionsUrl = `${CFG.appOrigin}/you`;
  const text = `Hi @${handle},\n\nThis email address was removed from your Vesten account. If you didn't do this, sign in right away and check your active sessions:\n${sessionsUrl}`;
  const html = renderEmail({
    preheader: 'Your email address was removed from Vesten.',
    eyebrow: 'Security Alert',
    title: 'Email address removed',
    handle,
    bodyHtml: [
      bodyParagraph('This address is no longer linked to your Vesten account. You will no longer receive security alerts or recovery links here.'),
      ctaButton(sessionsUrl, 'Open security settings'),
    ].join(''),
    noteHtml: "If you didn&apos;t remove this email, review your active sessions and change your password immediately.",
  });
  await sendMail(to, 'Vesten security alert: Email removed', text, html);
}

export async function sendWelcomePreviewEmail(to: string): Promise<EmailSendResult> {
  const origin = CFG.appOrigin.replace(/\/+$/, '');
  const text = `Vesten email delivery is live via ${CFG.emailFrom}.\n\nOpen Vesten: ${origin}`;
  const html = renderEmail({
    preheader: 'Vesten email delivery from vesten.tech is live.',
    eyebrow: 'Email Live',
    title: 'Your Vesten mail is lit',
    bodyHtml: [
      bodyParagraph(`Transactional emails are now sending cleanly from <strong>${escapeHtml(CFG.emailFrom)}</strong> via Resend.`),
      bodyParagraph('Verification codes, optional password resets, and security alerts will use this design automatically, and match your permanent domain the moment DNS routing flips live.'),
      ctaButton(origin, 'Open Vesten'),
    ].join(''),
    noteHtml: 'Tip: rotate your Resend key to a <strong>Sending-only</strong> key scoped specifically to <strong>vesten.tech</strong> whenever you have a minute.',
  });
  return sendMail(to, 'Vesten mail is live on vesten.tech', text, html);
}
