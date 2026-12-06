// Week-level evaluation: does the crunch-week flag computed from extracted items match the flag computed
// from the hand labels? Courses are grouped into the two real terms in the evaluation set (fall 2025,
// spring 2026). Also checks how stable the gold crunch weeks are when the default weights change by ±50%.
//   bun scripts/crunch-eval.ts <txtDir> [outFile]
import { readFileSync, writeFileSync } from 'node:fs';
import { extractItems } from '../src/extract/items.ts';
import { applyWeights } from '../src/extract/weights.ts';
import { computeLoad } from '../src/load.ts';
import { DEFAULT_WEIGHT, type Course, type GradedItem, type ItemKind } from '../src/model.ts';

const [txtDir, outFile] = process.argv.slice(2);
const TERMS = [
  { name: 'Fall 2025', start: '2025-08-25', weeks: 17, ids: ['s02', 's03', 's04', 's05', 's06', 's07', 's14', 's15'] },
  { name: 'Spring 2026', start: '2026-01-12', weeks: 17, ids: ['s09', 's10', 's11', 's12'] },
];

interface Label { course: string; items: { due: string[]; kind: ItemKind; title: string }[] }

function goldItems(id: string): GradedItem[] {
  const L = JSON.parse(readFileSync(`eval/labels/${id}.json`, 'utf8')) as Label;
  return L.items.map((g, k) => ({ id: `${id}-g${k}`, course: id, title: g.title, kind: g.kind, due: g.due[0], weight: 0, weightAssumed: true, confidence: 1, source: g.title }));
}

function crunchWeeks(courses: Course[], start: string, weeks: number): number[] {
  return computeLoad(courses, { start, weeks }).weeks.filter((w) => w.crunch).map((w) => w.week);
}

const report: Record<string, unknown>[] = [];
let tp = 0, fp = 0, fn = 0, weeksTotal = 0, agree = 0;
const lines: string[] = [];

for (const t of TERMS) {
  const term = { start: t.start, weeks: t.weeks };
  const texts = Object.fromEntries(t.ids.map((id) => [id, readFileSync(`${txtDir}/${id}.txt`, 'utf8')]));
  const extracted: Course[] = t.ids.map((id) => ({ id, name: id, enabled: true, items: applyWeights(texts[id], extractItems(texts[id], id, term)) }));
  const gold: Course[] = t.ids.map((id) => ({ id, name: id, enabled: true, items: applyWeights(texts[id], goldItems(id)) }));
  // Every combination of 4 courses in the term (a typical full-time load).
  const combos: string[][] = [];
  const k = Math.min(4, t.ids.length);
  const rec = (from: number, acc: string[]) => {
    if (acc.length === k) { combos.push(acc); return; }
    for (let i = from; i < t.ids.length; i++) rec(i + 1, [...acc, t.ids[i]]);
  };
  rec(0, []);
  for (const combo of combos) {
    const pick = (cs: Course[]) => cs.filter((c) => combo.includes(c.id));
    const e = new Set(crunchWeeks(pick(extracted), t.start, t.weeks));
    const g = new Set(crunchWeeks(pick(gold), t.start, t.weeks));
    for (let w = 1; w <= t.weeks; w++) {
      weeksTotal++;
      if (e.has(w) === g.has(w)) agree++;
      if (e.has(w) && g.has(w)) tp++;
      else if (e.has(w)) fp++;
      else if (g.has(w)) fn++;
    }
    report.push({ term: t.name, courses: combo, gold: [...g], extracted: [...e] });
    lines.push(`${t.name} ${combo.join('+')}: gold ${[...g].join(',') || '-'} | extracted ${[...e].join(',') || '-'}`);
  }
}

// Sensitivity: scale the default (assumed) weights by 0.5 and 1.5 and see whether gold crunch weeks move.
function scaled(factor: number): Record<string, string> {
  const out: Record<string, string> = {};
  for (const t of TERMS) {
    const term = { start: t.start, weeks: t.weeks };
    void term;
    const gold: Course[] = t.ids.map((id) => {
      const text = readFileSync(`${txtDir}/${id}.txt`, 'utf8');
      const items = applyWeights(text, goldItems(id)).map((it) => (it.weightAssumed ? { ...it, weight: DEFAULT_WEIGHT[it.kind] * factor } : it));
      return { id, name: id, enabled: true, items };
    });
    out[t.name] = crunchWeeks(gold, t.start, t.weeks).join(',') || '-';
  }
  return out;
}

const summary = {
  combinations: report.length,
  weeks_compared: weeksTotal,
  week_agreement: +(agree / weeksTotal).toFixed(3),
  crunch_precision: +(tp / Math.max(tp + fp, 1)).toFixed(3),
  crunch_recall: +(tp / Math.max(tp + fn, 1)).toFixed(3),
  gold_crunch_weeks: tp + fn,
  sensitivity_all_courses: { 'defaults x0.5': scaled(0.5), 'defaults x1.0': scaled(1), 'defaults x1.5': scaled(1.5) },
};
console.log(JSON.stringify(summary, null, 1));
console.log(lines.slice(0, 6).join('\n'));
if (outFile) writeFileSync(outFile, JSON.stringify({ summary, report }, null, 1));
