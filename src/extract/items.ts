import * as chrono from 'chrono-node';
import { DEFAULT_WEIGHT, type GradedItem, type ItemKind, type Term } from '../model';

const KIND_PATTERNS: [ItemKind, RegExp][] = [
  // v7: a number glued to the word ("Exam1", "Quiz2") still names the item.
  ['exam', /\b(final exam|final cumulative exam|midterm|mid-term|exam|test)(?:\d{1,2})?\b/i],
  ['quiz', /\bquiz(zes|\d{1,2})?\b/i],
  ['project', /\b(project|paper|essay|presentation|proposal|report)\b/i],
  ['assignment', /\b(homework|hw\s?\d*|assignment|problem set|lab|discussion|pa\d+)\b/i],
];

/** Named item mentions such as "Quiz 3", "HW 2", "Assignment 4", "Exam II". */
const NAMED_ITEM = /\b(quiz|hw|homework|assignment|problem set|exam|midterm|test|lab|discussion|project|pa)\s?(\d{1,2}|[ivx]{1,4})\b/gi;

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const WEEKDAY_RE = /\b(sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)(?:day)?\b/i;
const WEEK_HEADER = /^\s*(?:week|wk)\.?\s*(\d{1,2})\b/i;
const TABLE_WEEK_ROW = /^\s*(\d{1,2})\s*\|/;
/** Policy prose that mentions items but never schedules one. */
export const POLICY = /\b(lowest|dropped|drop the|late|penalt|make-?up|extension|within \d+|if you|you will lose|will be graded|scores? will|grade will|accommodat|missed?)\b/i;

function classify(line: string): ItemKind | null {
  for (const [kind, re] of KIND_PATTERNS) if (re.test(line)) return kind;
  return null;
}

function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function addDays(isoDate: string, n: number): string {
  const d = new Date(isoDate + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return iso(d);
}

function mondayOf(isoDate: string): string {
  const d = new Date(isoDate + 'T12:00:00');
  return addDays(isoDate, -((d.getDay() + 6) % 7));
}

interface FoundDate { date: string; index: number; end: number; range: boolean }

/** Explicit calendar dates only (month and day both stated). Ranges like "Oct 13-19" or "8/25 to 8/29" are flagged. */
function explicitDates(line: string, ref: Date): FoundDate[] {
  const out: FoundDate[] = [];
  for (const r of chrono.parse(line, { instant: ref }, { forwardDate: true })) {
    // v5: drop relative and casual references ("1 hour and 20 minutes", "now", "a second time", "the day"),
    // which chrono resolves to the reference date and used to pile exams into week 1.
    if ([...r.tags()].some((t) => t.startsWith('result/relative') || t.startsWith('casualReference'))) continue;
    if (!r.start.isCertain('month') || !r.start.isCertain('day')) continue;
    // Reject numbers that are clearly not dates, e.g. "8 at 5" or chapter ranges "1-3".
    if (!/[a-z]{3}|\d{1,2}\/\d{1,2}|\d{1,2}-[a-z]{3}/i.test(r.text)) continue;
    const endDay = r.end && r.end.isCertain('day') ? iso(r.end.date()) : null;
    const start = iso(r.start.date());
    const range = (endDay !== null && endDay !== start) || /^\s*(to|-|–)\s*\d/.test(line.slice(r.index + r.text.length, r.index + r.text.length + 6));
    out.push({ date: start, index: r.index, end: r.index + r.text.length, range });
    if (range && endDay) out.push({ date: endDay, index: r.index, end: r.index + r.text.length, range: true });
  }
  return out;
}

interface WeekCtx { n: number; start: string }

/**
 * Display title for a single-item line: the table cell that names the item, without week labels,
 * date ranges or "due …" tails. Falls back to the whole line.
 */
function cleanTitle(line: string, named?: string): string {
  const cells = line.split('|').map((c) => c.trim()).filter(Boolean);
  const cell = cells.find((c) => classify(c) && !WEEK_HEADER.test(c)) ?? cells.find((c) => classify(c)) ?? line;
  let t = cell
    .replace(WEEK_HEADER, '')
    .replace(/^\s*[a-z]{3,9}\.? \d{1,2}\s*[-–]\s*/i, '') // leading "Mar 2 - "
    .replace(/\b(?:is\s+)?due\b.*$/i, '') // "... due Friday", "due by 9/1 11:59 pm"
    .replace(/\s*(?:on|:)\s*(?:(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?,?\s*)?(?:[a-z]{3,9}\.? \d{1,2}(?:st|nd|rd|th)?|\d{1,2}\/\d{1,2}).*$/i, '') // ": March 3", "on Thursday 3/4"
    .replace(/\s*(?:on|this)\s+(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?\b.*$/i, '')
    .replace(/[\s,:;·-]+$/, '')
    .trim();
  // A bare kind word ("HW") from a table row gets the row's leading number ("13 | … | HW due …" → "HW 13").
  const lead = line.match(/^\s*(\d{1,2})\s*\|/)?.[1];
  if (t.length < 4 && lead && classify(t)) t = `${t} ${lead}`;
  if (t.length < 3) t = named ?? cell;
  return t.slice(0, 80);
}

/** Course-wide weekday rules such as "weekly quizzes given in class on Thursdays" or "homework is due Fridays". */
function weekdayHints(text: string): Partial<Record<ItemKind, number>> {
  const hints: Partial<Record<ItemKind, number>> = {};
  const re = /\b(quiz(?:zes)?|homework|hw|assignments?|labs?|discussions?)\b[^.\n]{0,80}?\b(?:on|due|by)\s+(sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)(?:day)?s\b/gi;
  const flat = text.replace(/\n/g, ' ');
  for (const m of flat.matchAll(re)) {
    const k = classify(m[1]);
    const idx = WEEKDAYS.findIndex((w) => w.startsWith(m[2].toLowerCase().slice(0, 3)));
    if (k && hints[k] === undefined && idx >= 0) hints[k] = idx;
  }
  return hints;
}

function inWeek(week: WeekCtx, weekday: number): string {
  return addDays(week.start, weekday === 0 ? 6 : weekday - 1);
}

/**
 * v3: line-based extraction with week context.
 * - A "Week N" header (or a numbered row in a week table) sets the current week; its date range, when present, anchors it.
 * - Lines inside a week block inherit that week; weekday words ("due Friday", "Sunday by 11:59") resolve inside it.
 * - A date after the word "due" wins over a row's date range.
 * - Policy prose and grading tables are ignored; duplicates (same course, date, kind and item number) are merged.
 * - v3 (dev-set failure review): week context expires on prose, bare day cells and next-line dates resolve inside the week,
 *   time ranges ("6:00 pm - 7:20 pm") are no longer read as date ranges, and course weekday rules apply to week-only items.
 */
export function extractItems(text: string, course: string, term: Term): GradedItem[] {
  const ref = new Date(term.start + 'T12:00:00');
  const lines = text.split('\n');
  const items: GradedItem[] = [];
  let week: WeekCtx | null = null;
  let weekTable = false;
  const hints = weekdayHints(text);

  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (/^week\b.*\|/i.test(line) && !WEEK_HEADER.test(line)) weekTable = true;
    const header = line.match(WEEK_HEADER) ?? (weekTable ? line.match(TABLE_WEEK_ROW) : null);
    const dates = explicitDates(line, ref);
    if (header) {
      const n = Number(header[1]);
      // Anchor the week on a date range in this line or the next one, else on the term start.
      const anchor = dates.find((d) => d.range) ?? explicitDates(lines[i + 1] ?? '', ref).find((d) => d.range);
      week = { n, start: anchor ? mondayOf(anchor.date) : addDays(term.start, (n - 1) * 7) };
    } else if (dates.some((d) => d.range) && /^\s*[a-z]{3,9}\.? \d{1,2}\s*[-–]/i.test(line)) {
      // Rows that start with a bare range ("Oct 13-19 | ...") act as week headers too.
      week = { n: (week?.n ?? 0) + 1, start: mondayOf(dates[0].date) };
    }

    // Week context only carries over to schedule-like lines (table cells or short lines), not prose.
    const scheduleLike = line.includes('|') || line.length <= 60;
    if (!header && !scheduleLike && dates.length === 0) week = null;

    const kind = classify(line);
    if (!kind) return;
    if (POLICY.test(line) && !/\bdue\b/i.test(line)) return;
    // Preparation and coverage notes are not deliverables ("Review for Exam I", "Study for Midterm", "(covers HW 1-4)").
    if (/\b(review for|study for|prep(?:aration)? for|preparation|after the|covers)\b/i.test(line) && !/\bdue\b/i.test(line)) return;
    // Grading tables ("Quizzes | 25%", "Final Exam | 150") are not scheduled items.
    if (dates.length === 0 && /\d\s*%|\|\s*\d+\s*$|\bpoints?\b|\bpts\b/i.test(line)) return;

    // Choose the due date.
    let due: string | null = null;
    let confidence = 0.9;
    const dueAt = line.search(/\bdue\b/i);
    const afterDue = dueAt >= 0 ? dates.find((d) => d.index > dueAt && !d.range) ?? dates.find((d) => d.index > dueAt) : undefined;
    const single = dates.filter((d) => !d.range);
    if (afterDue) due = afterDue.date;
    else if (single.length > 0) due = single[single.length - 1].date;
    else if (week) {
      const w: WeekCtx = week;
      const wd = line.match(WEEKDAY_RE);
      // A bare day-of-month cell inside a week row ("Week 5 | 16 | Exam I", "30 | HW due").
      const cell = line.replace(WEEK_HEADER, '').match(/^\s*\|?\s*(\d{1,2})\s*\|/);
      const cellDay = cell ? [0, 1, 2, 3, 4, 5, 6].map((k) => addDays(w.start, k)).find((d) => Number(d.slice(8)) === Number(cell[1])) : undefined;
      const nextSingle = explicitDates(lines[i + 1] ?? '', ref).filter((d) => !d.range);
      if (cellDay) {
        due = cellDay;
        confidence = 0.8;
      } else if (wd) {
        due = inWeek(w, WEEKDAYS.findIndex((x) => x.startsWith(wd[1].toLowerCase().slice(0, 3))));
        confidence = 0.75;
      } else if (nextSingle.length === 1 && !WEEK_HEADER.test(lines[i + 1] ?? '')) {
        due = nextSingle[0].date;
        confidence = 0.7;
      } else {
        // Week-only mention: use the course's weekday rule for this kind, else Friday.
        due = inWeek(w, hints[kind] ?? 5);
        confidence = 0.5;
      }
    } else if (dates.length > 0) {
      due = dates[dates.length - 1].date;
      confidence = 0.6;
    }
    if (!due) return;

    // One item per named mention ("Assignment 3, Quiz 1"), otherwise one per line.
    // "HW 3 posted" announces an item; only its due mention counts. Ranges like "HW 1-4" are coverage notes.
    // v7: "Exam1 Prep" / "Review for Exam 2" name an exam that happens later, not on this row's date.
    const mentions = [...line.matchAll(NAMED_ITEM)];
    const isPrep = (m: RegExpMatchArray) =>
      /^\s*(prep|preparation|review)\b/i.test(line.slice(m.index! + m[0].length)) ||
      /\b(review for|study for|prep(?:are)? for)\s*$/i.test(line.slice(0, m.index!));
    const named = mentions
      .filter((m) => !/^\s*(posted|assigned|released|available)\b/i.test(line.slice(m.index! + m[0].length)) && !/^\s*[-–]\s*\d/.test(line.slice(m.index! + m[0].length)) && !isPrep(m))
      .map((m) => m[0]);
    if (mentions.length > 0 && named.length === 0) return;
    // With the prep mention removed, the row title is the remaining item ("HW4 Due by 9/22" → "HW4").
    const prepOnly = mentions.some(isPrep);
    const titles = named.length > 1 || (prepOnly && named.length === 1) ? named : [cleanTitle(line, named[0])];
    for (const title of titles) {
      const k = classify(title) ?? kind;
      items.push({
        id: `${course}-${i}-${items.length}`,
        course,
        title,
        kind: k,
        due,
        weight: DEFAULT_WEIGHT[k],
        weightAssumed: true,
        confidence,
        source: line,
      });
    }
  });

  // Merge duplicates: same date, kind and item number (or same title).
  // v4: an explicitly dated mention beats a week-inferred mention of the same item within a week,
  // and two mentions on the same date whose source rows start with the same number are one item.
  const itemNo = (it: GradedItem) =>
    `${it.title} ${it.source}`.match(/\b(?:chapter|ch\.?|quiz|hw|homework|assignment|exam|midterm|test|lab|discussion|project|pa|ra)\s?(\d{1,2}|[ivx]{1,4})\b/i)?.[1]?.toLowerCase()
    ?? (/\bfinal\b/i.test(it.title) ? 'final' : null);
  // Leading row number ("16 | Term Project Presentations"); two mentions on different rows with the same leading number are one row.
  const firstNo = (it: GradedItem) => it.source.match(/^\s*(\d{1,2})\b/)?.[1];
  const kept = items.filter((it) => {
    if (it.confidence >= 0.9) return true;
    const no = itemNo(it);
    return !items.some((o) => o !== it && o.confidence >= 0.9 && o.kind === it.kind && no !== null && itemNo(o) === no &&
      Math.abs(Date.parse(o.due!) - Date.parse(it.due!)) <= 7 * 86400000);
  });
  const sameRow = new Map<string, GradedItem>();
  const merged = kept.filter((it) => {
    const key = `${it.due}|${it.kind}|${firstNo(it)}`;
    if (firstNo(it) === undefined) return true;
    const prev = sameRow.get(key);
    // Several named items on one line ("HW 3 and HW 4 due Jan 22") are separate items.
    if (prev && prev.source !== it.source) return false;
    sameRow.set(key, it);
    return true;
  });
  const seen = new Map<string, GradedItem>();
  for (const it of merged) {
    const named = `${it.title} ${it.source}`.match(/\b(?:chapter|ch\.?|quiz|hw|homework|assignment|exam|midterm|test|lab|discussion|project|pa|ra)\s?(\d{1,2}|[ivx]{1,4})\b/i);
    const num = named?.[1]?.toLowerCase() ?? it.title.toLowerCase();
    // Several named items on one line keep their own number from the title, not the first number in the line.
    const ownNo = it.title.match(/\b(?:quiz|hw|homework|assignment|exam|midterm|test|lab|discussion|project|pa|ra)\s?(\d{1,2}|[ivx]{1,4})\b/i)?.[1]?.toLowerCase();
    const key = `${it.due}|${it.kind}|${ownNo ?? num}`;
    if (!seen.has(key)) seen.set(key, it);
  }
  // v6: one exam is often described several times ("Final Exam (12/17)", "a single session between
  // December 17 and December 18"). Keep one final exam per course, and one exam per item number within
  // three days, preferring the most confident mention.
  const kept2: GradedItem[] = [];
  for (const it of [...seen.values()].sort((a, b) => b.confidence - a.confidence)) {
    if (it.kind !== 'exam') { kept2.push(it); continue; }
    const isFinal = /\bfinal\b/i.test(`${it.title} ${it.source}`);
    const no = `${it.title} ${it.source}`.match(/\b(?:exam|midterm|test)\s?(\d{1,2}|[ivx]{1,4})\b/i)?.[1]?.toLowerCase() ?? null;
    const dup = kept2.some((o) => o.kind === 'exam' && (
      (isFinal && /\bfinal\b/i.test(`${o.title} ${o.source}`)) ||
      (!isFinal && no !== null && no === o.title.match(/\b(?:exam|midterm|test)\s?(\d{1,2}|[ivx]{1,4})\b/i)?.[1]?.toLowerCase() &&
        Math.abs(Date.parse(o.due!) - Date.parse(it.due!)) <= 3 * 86400000) ||
      // An unnamed "exam … session between Dec 17 and Dec 18" next to a named exam is the same sitting.
      (Math.abs(Date.parse(o.due!) - Date.parse(it.due!)) <= 86400000 &&
        (no === null || o.title.match(/\b(?:exam|midterm|test)\s?(\d{1,2}|[ivx]{1,4})\b/i) === null))));
    if (!dup) kept2.push(it);
  }
  return kept2.sort((a, b) => (a.due! < b.due! ? -1 : a.due! > b.due! ? 1 : 0));
}
