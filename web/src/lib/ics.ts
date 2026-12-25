export type PlanIcsInput = {
  id: string;
  title: string;
  startsAt: string;
  location: string;
  notes: string;
  conversationTitle: string;
};

function icsDate(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function escapeIcs(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function foldLine(line: string): string {
  if (line.length <= 73) return line;
  const parts: string[] = [];
  let index = 0;
  while (index < line.length) {
    const size = index === 0 ? 73 : 72;
    parts.push(index === 0 ? line.slice(0, size) : ` ${line.slice(index, index + size)}`);
    index += size;
  }
  return parts.join('\r\n');
}

export function buildPlanIcs(input: PlanIcsInput): string {
  const start = new Date(input.startsAt);
  if (Number.isNaN(start.getTime())) throw new Error('This Plan has an invalid date.');
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  const description = [input.notes, '', `Planned in ${input.conversationTitle} on Vesten.`].join('\n').trim();
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Vesten//Plans//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${input.id}@hearth.demonz.org`,
    `DTSTAMP:${icsDate(new Date())}`,
    `DTSTART:${icsDate(start)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${escapeIcs(input.title || 'Plan on Vesten')}`,
    ...(input.location ? [`LOCATION:${escapeIcs(input.location)}`] : []),
    `DESCRIPTION:${escapeIcs(description)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}

export function planFileName(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${slug || 'plan'}.ics`;
}
