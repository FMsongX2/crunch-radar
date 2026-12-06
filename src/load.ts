import type { Course, GradedItem, Term } from './model';

export interface WeekLoad {
  week: number; // 1-based
  start: string; // first day of the week (Monday when the term starts on a Monday), ISO date
  total: number; // sum of item weights (percent of a course grade) due this week, across enabled courses
  /** Weight due this week, keyed by course id. */
  byCourse: Map<string, number>;
  items: GradedItem[];
  crunch: boolean;
}

export interface LoadSummary {
  weeks: WeekLoad[];
  average: number;
  threshold: number;
}

/** A crunch week carries at least twice the average weekly load and at least this many weight points. */
export const CRUNCH_MIN = 15;
export const CRUNCH_FACTOR = 2;

const DAY = 86400000;

function addDays(iso: string, n: number): string {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function weekOf(term: Term, iso: string): number {
  return Math.floor((Date.parse(iso + 'T12:00:00Z') - Date.parse(term.start + 'T12:00:00Z')) / (7 * DAY)) + 1;
}

export function computeLoad(courses: Course[], term: Term): LoadSummary {
  const weeks: WeekLoad[] = Array.from({ length: term.weeks }, (_, i) => ({
    week: i + 1,
    start: addDays(term.start, i * 7),
    total: 0,
    byCourse: new Map<string, number>(),
    items: [],
    crunch: false,
  }));
  for (const c of courses) {
    if (!c.enabled) continue;
    for (const it of c.items) {
      if (!it.due) continue;
      const w = weekOf(term, it.due);
      if (w < 1 || w > term.weeks) continue;
      const wl = weeks[w - 1];
      wl.total += it.weight;
      wl.byCourse.set(c.id, (wl.byCourse.get(c.id) ?? 0) + it.weight);
      wl.items.push(it);
    }
  }
  const average = weeks.reduce((s, w) => s + w.total, 0) / Math.max(weeks.length, 1);
  const threshold = Math.max(CRUNCH_MIN, CRUNCH_FACTOR * average);
  for (const w of weeks) w.crunch = w.total >= threshold;
  return { weeks, average, threshold };
}

/** Lead time before the due date at which work should start, by kind and weight. */
function leadDays(it: GradedItem): number {
  if (it.kind === 'project') return it.weight >= 20 ? 21 : 14;
  if (it.kind === 'exam') return it.weight >= 20 ? 10 : 7;
  return 0;
}

/**
 * Start-by dates for large items (projects and exams worth 10% or more). The start date is the due date
 * minus a lead time; if that start date falls in a crunch week, it moves back one week at a time until it
 * leaves the crunch weeks (at most 4 weeks, and never before week 1) so preparation begins in a lighter week.
 */
export function startByDates(summary: LoadSummary, term: Term): Map<string, string> {
  const out = new Map<string, string>();
  const crunchWeeks = new Set(summary.weeks.filter((w) => w.crunch).map((w) => w.week));
  for (const w of summary.weeks) {
    for (const it of w.items) {
      const lead = leadDays(it);
      if (lead === 0 || it.weight < 10 || !it.due) continue;
      let start = addDays(it.due, -lead);
      for (let k = 0; k < 4 && crunchWeeks.has(weekOf(term, start)) && weekOf(term, start) > 1; k++) start = addDays(start, -7);
      out.set(it.id, start);
    }
  }
  return out;
}
