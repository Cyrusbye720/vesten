import { Fragment } from 'react';

const URL_PATTERN = /(https?:\/\/[^\s<]+)/g;

export function LinkifiedText({ text, className }: { text: string; className?: string }) {
  const parts = text.split(URL_PATTERN);
  return (
    <span className={className}>
      {parts.map((part, index) => {
        if (index % 2 === 1) {
          const trimmed = part.replace(/[.,!?;:)\]]+$/, '');
          const trailing = part.slice(trimmed.length);
          return (
            <Fragment key={index}>
              <a href={trimmed} target="_blank" rel="noopener noreferrer nofollow" className="inline-link">
                {trimmed}
              </a>
              {trailing}
            </Fragment>
          );
        }
        return <Fragment key={index}>{part}</Fragment>;
      })}
    </span>
  );
}
