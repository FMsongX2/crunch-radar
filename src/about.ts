// Measured results shown on the "How accurate is it?" section. Source: app/eval/results/*.json
// (bun scripts/eval.ts <txtDir> dev|holdout, scripts/crunch-eval.ts, scripts/effort.ts).
// The held-out set was first run after v4 was frozen; v1 to v3 were run on it in the same step from their
// commits. v5 and v6 were made after that run, so their held-out numbers are post hoc. The v6 row reports
// eval/results/v6.1-*.json (title clean-up that merged duplicate homework rows in one development syllabus;
// held-out and week-level results are identical to v6). v7 was found on a held-out document while recording
// the demo, so its held-out number is post hoc.

export const METRICS = [
  { v: 'v1', change: 'Dates only: any line naming an item plus a parseable date', dev: '0.31', held: '0.53', near: '0.63' },
  { v: 'v2', change: 'Week context: "Week 5 … due Friday" resolves inside week 5; a date after "due" wins over row ranges; policy prose ignored', dev: '0.44', held: '0.52', near: '0.83' },
  { v: 'v3', change: 'Fixes from the dev failure review: grading tables ignored, "6:00 – 7:20 pm" no longer read as a date range, day-of-month cells, course weekday rules', dev: '0.65', held: '0.56', near: '0.84' },
  { v: 'v4', change: '"HW 3 posted" is not a deadline, "(covers HW 1-4)" ignored, a dated mention beats a week-guessed duplicate', dev: '0.70', held: '0.59', near: '0.83' },
  { v: 'v5*', change: 'Found while testing the chart on real courses: "1 hour and 20 minutes" and "now" were read as dates and piled exams into week 1. Relative phrases are now ignored', dev: '0.73', held: '0.61*', near: '0.83' },
  { v: 'v6*', change: 'An exam described as a two-day window counts once; "HW 3 and HW 4 due" keeps both; late-penalty percentages and repeated grade breakdowns no longer change weights; a bare "HW" row title takes its chapter number, which merges duplicate homework rows', dev: '0.78', held: '0.61*', near: '0.83' },
  { v: 'v7*', change: 'Found while recording the demo on a held-out syllabus: "Exam1" with the number attached was not recognised, and "Exam1 Prep" was read as the exam. Both fixed', dev: '0.78', held: '0.62*', near: '0.85' },
];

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

/** Week-level check: crunch weeks computed from extracted items vs. from the hand labels (same weight rules for all versions). */
export const CRUNCH_CHECK = {
  combos: 71,
  weeks: 1207,
  goldWeeks: 155,
  rows: [
    { v: 'v4', agreement: '90%', recall: '59%', precision: '61%' },
    { v: 'v5', agreement: '91%', recall: '75%', precision: '62%' },
    { v: 'v6', agreement: '96%', recall: '85%', precision: '83%' },
    { v: 'v7', agreement: '96%', recall: '85%', precision: '85%' },
  ],
};

/** Edit-count proxy on the held-out set (scripts/effort.ts, eval/results/effort.json). */
export const EFFORT = { byHand: 131, ready: 82, fix: 29, add: 20, del: 22, withTool: 71, saved: 46, v1WithTool: 111 };
