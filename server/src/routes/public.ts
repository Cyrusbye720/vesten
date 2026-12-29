import { Hono } from 'hono';
import { CFG } from '../config.js';
import type { AppEnv } from '../util.js';

const pub = new Hono<AppEnv>();

pub.get('/health', (c) => {
  return c.json({ ok: true, version: CFG.appVersion, time: new Date().toISOString() });
});

type UpdateAsset = {
  name: string;
  url: string;
  size: number;
};

type RawReleaseAsset = {
  name?: string;
  url?: string;
  browser_download_url?: string;
  size?: number;
};

type CachedRelease = {
  at: number;
  version: string;
  name: string;
  url: string;
  notes: string;
  publishedAt: string | null;
  repoPrivate: boolean;
  rawAssets: RawReleaseAsset[];
};

let releaseCache: CachedRelease | null = null;

export function resetReleaseCache(): void {
  releaseCache = null;
}

function normalizeTagVersion(raw: string): string {
  return String(raw || '').trim().replace(/^(?:native-)?v/i, '');
}

function mapReleaseAssets(rawAssets: RawReleaseAsset[], proxyPrivate = false): Record<string, UpdateAsset | null> {
  const find = (test: (name: string) => boolean): UpdateAsset | null => {
    const match = rawAssets.find((item) => typeof item?.name === 'string' && test(item.name.toLowerCase()));
    if (!match) return null;
    const name = String(match.name);
    const url = proxyPrivate
      ? `${CFG.appOrigin.replace(/\/+$/, '')}/api/updates/download/${encodeURIComponent(name)}`
      : String(match.browser_download_url || '');
    return {
      name,
      url,
      size: Number(match.size || 0),
    };
  };
  return {
    windows:
      find((name) => name.endsWith('-setup.exe') && !name.endsWith('.sig')) ||
      find((name) => (name.endsWith('.exe') || name.endsWith('.msi')) && !name.endsWith('.sig')),
    macos: find((name) => name.endsWith('.dmg')),
    macosZip: find((name) => name.includes('macos') && name.endsWith('.zip')),
    linuxDeb: find((name) => name.endsWith('.deb')),
    linuxRpm: find((name) => name.endsWith('.rpm')),
    sha256sums: find((name) => name === 'sha256sums.txt'),
    linuxTar: find((name) => name.includes('linux') && name.endsWith('.tar.gz')),
    linuxAppImage: find((name) => name.endsWith('.appimage') && !name.endsWith('.sig')),
    android: find((name) => name.endsWith('.apk')),
    ios: find((name) => name.endsWith('.ipa')),
    iosSim: find((name) => (name.includes('ios-swiftui-sim') || name.includes('ios-simulator')) && name.endsWith('.zip')),
  };
}

function githubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Vesten-App',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (CFG.githubToken) headers.Authorization = `Bearer ${CFG.githubToken}`;
  return headers;
}

async function fetchLatestRelease(): Promise<
  { ok: true; data: CachedRelease } | { ok: false; privateRepo: boolean; error: string }
> {
  const now = Date.now();
  if (releaseCache && now - releaseCache.at < 5 * 60_000) {
    return { ok: true, data: releaseCache };
  }
  try {
    const response = await fetch(`https://api.github.com/repos/${CFG.githubRepo}/releases/latest`, {
      headers: githubHeaders(),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      const privateRepo =
        !CFG.githubToken && (response.status === 404 || response.status === 401 || response.status === 403);
      return {
        ok: false,
        privateRepo,
        error: privateRepo
          ? 'Updates are temporarily unavailable while the repository is private.'
          : 'No published release found yet.',
      };
    }
    const release: any = await response.json();
    const repoPrivate = Boolean(release.private);
    const data: CachedRelease = {
      at: now,
      version: normalizeTagVersion(release.tag_name),
      name: String(release.name || release.tag_name || ''),
      url: String(release.html_url || `https://github.com/${CFG.githubRepo}/releases`),
      notes: String(release.body || '').slice(0, 2000),
      publishedAt: release.published_at || null,
      repoPrivate,
      rawAssets: Array.isArray(release.assets) ? release.assets : [],
    };
    releaseCache = data;
    return { ok: true, data };
  } catch {
    if (releaseCache) return { ok: true, data: releaseCache };
    return { ok: false, privateRepo: false, error: 'Could not reach GitHub Releases right now.' };
  }
}

pub.get('/updates/latest', async (c) => {
  const result = await fetchLatestRelease();
  if (!result.ok) {
    return c.json({
      version: null,
      error: result.error,
      privateRepo: result.privateRepo,
      repo: CFG.githubRepo,
    });
  }
  const { data } = result;
  return c.json({
    version: data.version,
    name: data.name,
    url: data.url,
    notes: data.notes,
    publishedAt: data.publishedAt,
    repo: CFG.githubRepo,
    assets: mapReleaseAssets(data.rawAssets, data.repoPrivate),
    privateRepo: false,
  });
});

pub.get('/updates/download/:name', async (c) => {
  const requested = decodeURIComponent(c.req.param('name') || '');
  const result = await fetchLatestRelease();
  if (!result.ok) return c.json({ error: { code: 'UNAVAILABLE', message: 'Updates are unavailable right now.' } }, 503);
  const asset = result.data.rawAssets.find((item) => item?.name === requested);
  if (!asset) return c.json({ error: { code: 'NOT_FOUND', message: 'Update package not found.' } }, 404);
  if (!result.data.repoPrivate && asset.browser_download_url) {
    return c.redirect(asset.browser_download_url, 302);
  }
  if (!CFG.githubToken || !asset.url) {
    if (!asset.browser_download_url) return c.json({ error: { code: 'NOT_FOUND', message: 'Update package not found.' } }, 404);
    return c.redirect(asset.browser_download_url, 302);
  }
  const upstream = await fetch(asset.url, {
    headers: {
      ...githubHeaders(),
      Accept: 'application/octet-stream',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(300_000),
  });
  if (!upstream.ok || !upstream.body) {
    return c.json({ error: { code: 'UPSTREAM_ERROR', message: 'Could not download update right now.' } }, 502);
  }
  const headers = new Headers();
  headers.set('Content-Type', 'application/octet-stream');
  headers.set('Content-Disposition', `attachment; filename="${requested.replace(/["\\\r\n]/g, '')}"`);
  const len = upstream.headers.get('content-length') || (asset.size ? String(asset.size) : '');
  if (len) headers.set('Content-Length', len);
  headers.set('Cache-Control', 'no-store');
  return new Response(upstream.body, { status: 200, headers });
});

export default pub;
