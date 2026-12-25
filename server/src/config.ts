import crypto from 'node:crypto';
import path from 'node:path';

function env(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (value === undefined) throw new Error(`Missing environment variable: ${name}`);
  return value;
}

function originHostname(origin: string): string {
  try {
    return new URL(origin).hostname;
  } catch {
    return 'localhost';
  }
}

const appOrigin = env('APP_ORIGIN', 'http://localhost:5173');
const emailProviderRaw = env('EMAIL_PROVIDER', 'none').trim().toLowerCase();
const emailProvider: 'none' | 'resend' | 'smtp' =
  emailProviderRaw === 'resend' || emailProviderRaw === 'smtp' ? emailProviderRaw : 'none';

export const CFG = {
  port: Number(env('PORT', '8787')),
  host: env('HOST', '127.0.0.1'),
  nodeEnv: env('NODE_ENV', 'development'),
  databaseUrl: env('DATABASE_URL', 'postgres://hearth@127.0.0.1:5432/hearth'),
  appOrigin,
  webDir: path.resolve(env('WEB_DIR', '../web/dist')),
  dataDir: path.resolve(env('DATA_DIR', './data')),
  cookieSecure: env('COOKIE_SECURE', 'false') === 'true',
  appSecret: env('APP_SECRET', 'dev-secret-change-me'),
  githubRepo: env('GITHUB_REPO', 'Cyrusbye720/vesten'),
  githubToken: process.env.GITHUB_TOKEN || '',
  vapidPublicKey: env('VAPID_PUBLIC_KEY', ''),
  vapidPrivateKey: env('VAPID_PRIVATE_KEY', ''),
  vapidSubject: env('VAPID_SUBJECT', 'mailto:byecyrus@gmail.com'),
  fcmServiceAccountPath: env('FCM_SERVICE_ACCOUNT_PATH', ''),
  maxUploadBytes: Number(env('MAX_UPLOAD_MB', '25')) * 1024 * 1024,
  appVersion: env('APP_VERSION', '0.2.7'),
  emailProvider,
  emailFrom: env('EMAIL_FROM', ''),
  resendApiKey: env('RESEND_API_KEY', ''),
  smtpHost: env('SMTP_HOST', ''),
  smtpPort: Number(env('SMTP_PORT', '587')),
  smtpSecure: env('SMTP_SECURE', 'false') === 'true',
  smtpUser: env('SMTP_USER', ''),
  smtpPass: env('SMTP_PASS', ''),
  passkeysEnabled: env('PASSKEYS_ENABLED', 'true') !== 'false',
  rpId: env('RP_ID', originHostname(appOrigin)),
  rpName: env('RP_NAME', 'Vesten'),
};

export const COOKIE_NAME = CFG.cookieSecure ? '__Host-hearth_session' : 'hearth_session';
export const SESSION_DAYS = 30;
export const STEP_UP_MINUTES = 10;

export function isProduction(): boolean {
  return CFG.nodeEnv === 'production';
}

export function isEmailConfigured(): boolean {
  if (!CFG.emailFrom) return false;
  if (CFG.emailProvider === 'resend') return Boolean(CFG.resendApiKey);
  if (CFG.emailProvider === 'smtp') return Boolean(CFG.smtpHost && CFG.smtpUser && CFG.smtpPass);
  return false;
}

export function nativeOrigins(): string[] {
  return env('NATIVE_ORIGINS', 'tauri://localhost,http://tauri.localhost,https://tauri.localhost')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
}

export function allowedOrigins(): string[] {
  const list = [CFG.appOrigin, 'https://vesten.tech', 'https://vesten.me', ...nativeOrigins()];
  if (!isProduction()) {
    list.push(
      'http://localhost:5173',
      'http://127.0.0.1:5173',
      'http://localhost:8787',
      'http://127.0.0.1:8787',
      'http://localhost:1420',
      'http://127.0.0.1:1420',
    );
  }
  return [...new Set(list)];
}

export function randomId(): string {
  return crypto.randomUUID();
}

export function sha256Hex(value: string | Buffer): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}
