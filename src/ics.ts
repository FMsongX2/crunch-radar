import type { GradedItem } from './model';

function escapeText(s: string): string {
  return s
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/[\x00-\x08\x0B-\x1F\x7F]/g, '');
}

/** Fold a content line to 75 octets as required by RFC 5545 section 3.1. */
export function foldLine(line: string): string {
  const enc = new TextEncoder();
  const out: string[] = [];
  let cur = '';
  let curBytes = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    const limit = out.length === 0 ? 75 : 74; // continuation lines start with a space
    if (curBytes + b > limit) {
      out.push(cur);
      cur = '';
      curBytes = 0;
    }
    cur += ch;
    curBytes += b;
  }
  out.push(cur);
  return out.join('\r\n ');
}

function nextDay(iso: string): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export interface IcsEvent {
  uid: string;
  date: string;
  summary: string;
  description?: string;
}

export function eventsFromItems(items: GradedItem[], startBy: Map<string, string>): IcsEvent[] {
  const events: IcsEvent[] = [];
  for (const it of items) {
    if (!it.due) continue;
    const weight = `${it.weight}%${it.weightAssumed ? ' (assumed)' : ''}`;
    events.push({
      uid: `${it.id}-due@crunch-radar`,
      date: it.due,
      summary: `${it.course}: ${it.title} due`,
      description: `Weight ${weight}. Source line: ${it.source}`,
    });
    const s = startBy.get(it.id);
    if (s && s !== it.due) {
      events.push({
        uid: `${it.id}-start@crunch-radar`,
        date: s,
        summary: `Start: ${it.course} ${it.title}`,
        description: `Suggested start date for this item, moved earlier when it would fall in a crunch week. Due ${it.due}.`,
      });
    }
  }
  return events;
}

export function buildIcs(events: IcsEvent[], now: Date = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Crunch Radar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Crunch Radar',
  ];
  for (const e of events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${escapeText(e.uid)}`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${e.date.replace(/-/g, '')}`,
      `DTEND;VALUE=DATE:${nextDay(e.date).replace(/-/g, '')}`,
      `SUMMARY:${escapeText(e.summary)}`,
      'TRANSP:TRANSPARENT',
    );
    if (e.description) lines.push(`DESCRIPTION:${escapeText(e.description)}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}
