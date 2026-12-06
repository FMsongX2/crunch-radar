import ICAL from 'ical.js';
import { describe, expect, it } from 'vitest';
import { buildIcs, eventsFromItems, foldLine } from '../src/ics';
import { extractItems } from '../src/extract/items';
import { applyWeights } from '../src/extract/weights';
import { computeLoad, startByDates } from '../src/load';
import type { Course, GradedItem, Term } from '../src/model';
import { SAMPLE_SYLLABI, SAMPLE_TERM_START } from '../src/samples';

const term: Term = { start: '2027-01-11', weeks: 16 };

function item(over: Partial<GradedItem>): GradedItem {
  return { id: 'x', course: 'C', title: 't', kind: 'assignment', due: '2027-01-15', weight: 5, weightAssumed: false, confidence: 1, source: '', ...over };
}

describe('ics', () => {
  it('folds long lines at 75 octets without splitting multi-byte characters', () => {
    const line = 'DESCRIPTION:' + 'é'.repeat(80);
    const parts = foldLine(line).split('\r\n');
    for (const p of parts) expect(new TextEncoder().encode(p).length).toBeLessThanOrEqual(75);
    expect(parts.map((p, i) => (i ? p.slice(1) : p)).join('')).toBe(line);
  });

  it('never writes a bare carriage return inside a content line', () => {
    const ics = buildIcs([{ uid: 'a@b', date: '2027-02-28', summary: 's', description: 'a\rb' }]);
    expect(ics.split('\r\n').some((l) => l.includes('\r'))).toBe(false);
    expect(ics).toContain('DESCRIPTION:a\\nb');
  });

  it('writes all-day events with an exclusive end date and escaped text', () => {
    const ics = buildIcs([{ uid: 'a@b', date: '2027-02-28', summary: 'Essay; draft, v2' }], new Date('2027-01-01T00:00:00Z'));
    expect(ics).toContain('DTSTART;VALUE=DATE:20270228');
    expect(ics).toContain('DTEND;VALUE=DATE:20270301');
    expect(ics).toContain('SUMMARY:Essay\\; draft\\, v2');
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });
});

describe('extractItems', () => {
  it('resolves a weekday inside a week row from the term start', () => {
    const got = extractItems('Week | Topic | Due\nWeek 3 | Trees | Assignment 2 due Friday', 'CS', term);
    expect(got.map((g) => g.due)).toEqual(['2027-01-29']);
  });

  it('prefers the date after "due" over the row date range', () => {
    const got = extractItems('Week 3 | 1/25 to 1/29 | Problem Set 1 due 1/27', 'EC', term);
    expect(got[0].due).toBe('2027-01-27');
  });

  it('does not treat a clock-time range as a date range', () => {
    const got = extractItems('Exam 1: Jan 29, 6:00 pm - 7:20 pm', 'M', term);
    expect(got[0].due).toBe('2027-01-29');
  });

  it('ignores grading tables, posted announcements and policy prose', () => {
    const text = 'Quizzes | 25%\nHW 3 posted | HW 2 due Feb 5\nLate homework will lose 10% per day after Feb 1';
    const got = extractItems(text, 'X', term);
    expect(got).toHaveLength(1);
  });

  it('keeps several named items on one line', () => {
    const got = extractItems('HW 3 and HW 4 due Jan 22', 'X', term);
    expect(got.map((g) => g.title).sort()).toEqual(['HW 3', 'HW 4']);
  });

  it('reads "Exam1" with the number attached and ignores "Exam1 Prep" rows', () => {
    const text = 'Week | Activities | Due Date\nWeek 5 | Exam1 Prep | HW4 Due by 2/12\nWeek 6 | Exam1 | Monday, February 15';
    const got = extractItems(text, 'X', term).map((g) => `${g.due} ${g.kind} ${g.title}`);
    expect(got).toEqual(['2027-02-12 assignment HW4', '2027-02-15 exam Exam1']);
  });

  it('counts an exam described as a two-day window once', () => {
    const text = 'Final Exam (Apr 27) | Final Exam\nOnline exam: a single session between 9AM April 27, 2027 and\n9AM April 28, 2027. Take the exam any time in this window.';
    const got = extractItems(text, 'X', term).filter((g) => g.kind === 'exam');
    expect(got).toHaveLength(1);
    expect(got[0].due).toBe('2027-04-27');
  });
});

describe('applyWeights', () => {
  it('assigns a named weight to its single item and spreads category weights', () => {
    const items = [item({ id: 'e1', title: 'Essay 1', kind: 'project' }), item({ id: 'e2', title: 'Essay 2', kind: 'project' }), item({ id: 'q1', title: 'Quiz 1', kind: 'quiz' }), item({ id: 'q2', title: 'Quiz 2', kind: 'quiz' })];
    const got = applyWeights('Essay 1 15%, Essay 2 25%, Quizzes 20%', items);
    expect(got.map((g) => g.weight)).toEqual([15, 25, 10, 10]);
    expect(got.every((g) => !g.weightAssumed)).toBe(true);
  });

  it('counts a repeated breakdown once', () => {
    const items = [item({ id: 'm1', title: 'Midterm 1', kind: 'exam' }), item({ id: 'm2', title: 'Midterm 2', kind: 'exam' })];
    const got = applyWeights('Exams 20%\nGrading\nExams 20%', items);
    expect(got.map((g) => g.weight)).toEqual([10, 10]);
  });

  it('does not give a final-exam weight to the final project', () => {
    const items = [item({ id: 'fp', title: 'Final project', kind: 'project' }), item({ id: 'fe', title: 'Final exam', kind: 'exam' })];
    const got = applyWeights('Final 30%\nFinal project 15%', items);
    expect(got.find((g) => g.id === 'fp')!.weight).toBe(15);
    expect(got.find((g) => g.id === 'fe')!.weight).toBe(30);
  });

  it('ignores late-penalty percentages', () => {
    const got = applyWeights('Homework submitted late loses 10% per day.', [item({ title: 'HW 1', weightAssumed: true })]);
    expect(got[0]).toMatchObject({ weight: 5, weightAssumed: true });
  });

  it('keeps defaults and the assumed flag when the syllabus states no weight', () => {
    const got = applyWeights('no grading section', [item({ kind: 'exam', weightAssumed: true })]);
    expect(got[0]).toMatchObject({ weight: 20, weightAssumed: true });
  });
});

describe('load', () => {
  const course = (name: string, items: GradedItem[], enabled = true): Course => ({ id: name, name, items, enabled });

  it('flags a week only when it reaches both the absolute floor and twice the average', () => {
    const c = course('A', [item({ due: '2027-01-15', weight: 4 }), item({ id: 'b', due: '2027-03-03', weight: 40 })]);
    const L = computeLoad([c], term);
    expect(L.weeks.filter((w) => w.crunch).map((w) => w.week)).toEqual([8]);
  });

  it('excludes disabled courses from the load', () => {
    const L = computeLoad([course('A', [item({ weight: 30 })], false)], term);
    expect(L.weeks.every((w) => w.total === 0)).toBe(true);
  });

  it('moves a start date out of a crunch week', () => {
    const big = item({ id: 'p', kind: 'project', due: '2027-03-05', weight: 30 });
    const others = [item({ id: 'x1', due: '2027-02-22', weight: 30 }), item({ id: 'x2', due: '2027-02-24', weight: 30 })];
    const L = computeLoad([course('A', [big, ...others])], term);
    const s = startByDates(L, term).get('p')!;
    const crunchStarts = L.weeks.filter((w) => w.crunch).map((w) => w.start);
    expect(crunchStarts.some((ws) => s >= ws && s < new Date(Date.parse(ws) + 7 * 86400000).toISOString().slice(0, 10))).toBe(false);
  });
});

describe('sample semester', () => {
  it('extracts every graded item from the four demo syllabi and finds a crunch week', () => {
    const t = { start: SAMPLE_TERM_START, weeks: 16 };
    const courses = SAMPLE_SYLLABI.map((s) => course(s.name, applyWeights(s.text, extractItems(s.text, s.name, t))));
    expect(courses.map((c) => c.items.length)).toEqual([9, 8, 7, 6]);
    expect(computeLoad(courses, t).weeks.some((w) => w.crunch)).toBe(true);
  });

  it('exports a calendar that Mozilla ical.js reads back event by event', () => {
    const t = { start: SAMPLE_TERM_START, weeks: 16 };
    const courses = SAMPLE_SYLLABI.map((s, k) => course(`c${k}`, applyWeights(s.text, extractItems(s.text, `c${k}`, t)).map((it) => ({ ...it, course: s.name }))));
    const L = computeLoad(courses, t);
    const starts = startByDates(L, t);
    const items = courses.flatMap((c) => c.items);
    const events = eventsFromItems(items, starts);
    const cal = new ICAL.Component(ICAL.parse(buildIcs(events)));
    const vevents = cal.getAllSubcomponents('vevent').map((v) => new ICAL.Event(v));
    expect(vevents).toHaveLength(items.length + starts.size);
    expect(new Set(vevents.map((e) => e.uid)).size).toBe(vevents.length);
    for (const e of vevents) {
      expect(e.startDate.isDate).toBe(true);
      expect(e.endDate.compare(e.startDate)).toBe(1);
    }
    const titles = vevents.map((e) => e.summary);
    expect(titles).toContain('ECON 101 Principles of Microeconomics: Final exam due');
  });
  function course(name: string, items: GradedItem[]): Course {
    return { id: name, name, items, enabled: true };
  }
});
