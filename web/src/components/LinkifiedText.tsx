import { Fragment, useMemo } from 'react';
import { Icon } from './GimpArt';

const URL_PATTERN = /(https?:\/\/[^\s<]+)/g;

function extractSafeLinks(text: string): { url: string; host: string }[] {
  const seen = new Set<string>();
  const links: { url: string; host: string }[] = [];
  for (const match of text.matchAll(URL_PATTERN)) {
    const trimmed = match[0].replace(/[.,!?;:)\]]+$/, '');
    if (seen.has(trimmed)) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
      seen.add(trimmed);
      links.push({ url: parsed.toString(), host: parsed.hostname.replace(/^www\./, '') });
    } catch {
      void 0;
    }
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
          let safeHref = '';
          try {
            const parsed = new URL(trimmed);
            if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
              safeHref = parsed.toString();
            }
          } catch {
            safeHref = '';
          }
          if (!safeHref) return <Fragment key={index}>{part}</Fragment>;
          return (
            <Fragment key={index}>
              <a href={safeHref} target="_blank" rel="noopener noreferrer nofollow" className="inline-link">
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
