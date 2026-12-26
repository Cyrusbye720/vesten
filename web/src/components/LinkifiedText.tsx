import { Fragment, useMemo } from 'react';
import { Icon } from './GimpArt';

const URL_PATTERN = /((?:https?:\/\/|www\.)[^\s<]+)/gi;

function normalizeHttpUrl(raw: string): { url: string; host: string } | null {
  const trimmed = raw.replace(/[.,!?;:)\]]+$/, '');
  const candidate = /^www\./i.test(trimmed) ? `https://${trimmed}` : trimmed;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return { url: parsed.toString(), host: parsed.hostname.replace(/^www\./, '') };
  } catch {
    return null;
  }
}

function extractSafeLinks(text: string): { url: string; host: string }[] {
  const seen = new Set<string>();
  const links: { url: string; host: string }[] = [];
  for (const match of text.matchAll(URL_PATTERN)) {
    const normalized = normalizeHttpUrl(match[0]);
    if (!normalized || seen.has(normalized.url)) continue;
    seen.add(normalized.url);
    links.push(normalized);
  }
  return links.slice(0, 3);
}

export function LinkifiedText({ text, className }: { text: string; className?: string }) {
  const parts = text.split(URL_PATTERN);
  const previewLinks = useMemo(() => extractSafeLinks(text), [text]);
  return (
    <span className={className}>
      {parts.map((part, index) => {
        if (index % 2 === 1) {
          const trimmed = part.replace(/[.,!?;:)\]]+$/, '');
          const trailing = part.slice(trimmed.length);
          const normalized = normalizeHttpUrl(trimmed);
          if (!normalized) return <Fragment key={index}>{part}</Fragment>;
          return (
            <Fragment key={index}>
              <a href={normalized.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-link">
                {trimmed}
              </a>
              {trailing}
            </Fragment>
          );
        }
        return <Fragment key={index}>{part}</Fragment>;
      })}
      {previewLinks.length > 0 ? (
        <span className="link-preview-row">
          {previewLinks.map((link) => (
            <a
              key={link.url}
              href={link.url}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="link-preview-pill"
            >
              <Icon name="link" size={12} />
              <span>{link.host}</span>
            </a>
          ))}
        </span>
      ) : null}
    </span>
  );
}
