// Measured results shown on the "How accurate is it?" section. Source: app/eval/results/*.json
// (bun scripts/eval.ts <txtDir> dev|holdout). Held-out numbers for every version were computed in one run
// after v4 was frozen. v4 was re-measured after the display-title cleanup (titles feed the matcher's
// tie-break); exact-date F1 was unchanged and within-3-days recall moved from 0.84 to 0.83.

export const METRICS = [
  { v: 'v1', change: 'Dates only: any line naming an item plus a parseable date', dev: '0.31', held: '0.53', near: '0.63' },
  { v: 'v2', change: 'Week context: "Week 5 … due Friday" resolves inside week 5; a date after "due" wins over row ranges; policy prose ignored', dev: '0.44', held: '0.52', near: '0.83' },
  { v: 'v3', change: 'Fixes from the dev failure review: grading tables ignored, "6:00 – 7:20 pm" no longer read as a date range, day-of-month cells, course weekday rules', dev: '0.65', held: '0.56', near: '0.84' },
  { v: 'v4', change: '"HW 3 posted" is not a deadline, "(covers HW 1-4)" ignored, a dated mention beats a week-guessed duplicate', dev: '0.70', held: '0.59', near: '0.83' },
  { v: 'v5*', change: 'Found while testing the chart on real courses: "1 hour and 20 minutes" and "now" were read as dates and piled exams into week 1. Relative phrases are now ignored', dev: '0.73', held: '0.61*', near: '0.83' },
];

/** Week-level check: crunch weeks computed from extracted items vs. from the hand labels. */
export const CRUNCH_CHECK = {
  combos: 71,
  weeks: 1207,
  goldWeeks: 164,
  rows: [
    { v: 'v4', agreement: '89%', recall: '72%', precision: '58%' },
    { v: 'v5', agreement: '92%', recall: '88%', precision: '66%' },
  ],
};

export const COMPARISON = {
  cols: ['Crunch Radar', 'Typical syllabus-to-calendar converter'],
  rows: [
    { label: 'Several courses on one load chart', cells: ['Yes, weighted by grade share', 'No; a merged calendar list at most'] },
    { label: 'Flags weeks where deadlines pile up', cells: ['Yes, with the items causing it', 'Not advertised'] },
    { label: 'Suggests when to start big items', cells: ['Yes, moved out of crunch weeks', 'Reminders before the due date'] },
    { label: 'Where your file goes', cells: ['Stays in the browser', 'Uploaded to a server for AI parsing'] },
    { label: 'Account needed', cells: ['No', 'Often, for export or more courses'] },
  ],
  note: 'Compared with the public landing pages of CourseLink, Classmaite, Calfeed, Doc2Calendar, Scholarly, UpAhead and Deadliner, read on 2026-12-06. We did not sign in to those products, so features behind a login may be missing from this table.',
};
