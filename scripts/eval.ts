// Evaluation runner: extracts graded items from labelled syllabi and reports
// precision, recall and date accuracy. Usage:
//   bun scripts/eval.ts <txtDir> <dev|holdout|all> [outFile]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { extractItems } from '../src/extract/items.ts';
import type { GradedItem } from '../src/model.ts';

interface LabelItem { due: string[]; kind: string; title: string }
interface Label { id: string; course: string; term_start: string; items: LabelItem[] }

const [txtDir, set, outFile] = process.argv.slice(2);
const split = JSON.parse(readFileSync('eval/split.json', 'utf8')) as Record<string, string[]>;
const ids = set === 'all' ? [...split.dev, ...split.holdout] : split[set];
if (!ids) throw new Error(`Unknown set "${set}": use dev, holdout or all`);

function words(s: string): Set<string> {
  return new Set(s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 1 && !['due', 'the', 'and', 'by', 'pm', 'am'].includes(w)));
}

/** Greedy one-to-one matching: same date (any accepted label date), then same kind or shared title word. */
function match(pred: GradedItem[], gold: LabelItem[]) {
  const used = new Set<number>();
  let tp = 0;
  let weekHit = 0;
  const missed: LabelItem[] = [];
  const goldUsed = new Set<number>();
  gold.forEach((g, gi) => {
    const gw = words(g.title);
    let best = -1;
    let bestScore = 0;
    pred.forEach((p, pi) => {
      if (used.has(pi) || !p.due || !g.due.includes(p.due)) return;
      const shared = [...words(p.title + ' ' + p.source)].filter((w) => gw.has(w)).length;
      const score = (p.kind === g.kind ? 2 : 0) + shared;
      if (score > bestScore) { bestScore = score; best = pi; }
    });
    if (best >= 0) { used.add(best); goldUsed.add(gi); tp++; }
  });
  // Week-level hits among the remaining gold items: a prediction of the same kind within 3 days.
  gold.forEach((g, gi) => {
    if (goldUsed.has(gi)) return;
    const near = pred.findIndex((p, pi) => !used.has(pi) && p.due && p.kind === g.kind &&
      g.due.some((d) => Math.abs(Date.parse(d) - Date.parse(p.due!)) <= 3 * 86400000));
    if (near >= 0) { used.add(near); weekHit++; } else missed.push(g);
  });
  const extra = pred.filter((_, pi) => !used.has(pi));
  return { tp, weekHit, missed, extra };
}

const rows: Record<string, unknown>[] = [];
let TP = 0, P = 0, G = 0, WK = 0;
for (const id of ids) {
  const label = JSON.parse(readFileSync(`eval/labels/${id}.json`, 'utf8')) as Label;
  const path = `${txtDir}/${id}.txt`;
  if (!existsSync(path)) throw new Error(`missing ${path}`);
  const text = readFileSync(path, 'utf8');
  const pred = extractItems(text, label.course, { start: label.term_start, weeks: 16 });
  const m = match(pred, label.items);
  TP += m.tp; P += pred.length; G += label.items.length; WK += m.weekHit;
  rows.push({ id, gold: label.items.length, pred: pred.length, exact: m.tp, within3days: m.weekHit,
    missed: m.missed.map((g) => `${g.due[0]} ${g.title}`),
    extra: m.extra.map((p) => `${p.due} ${p.kind} ${p.source.slice(0, 80)}`) });
}
const summary = {
  set, docs: ids.length, gold: G, predicted: P,
  recall_exact: +(TP / G).toFixed(3),
  precision_exact: +(TP / Math.max(P, 1)).toFixed(3),
  f1_exact: +((2 * TP) / Math.max(G + P, 1)).toFixed(3),
  recall_within3days: +((TP + WK) / G).toFixed(3),
};
console.log(JSON.stringify(summary));
for (const r of rows) console.log(`${r.id}: gold ${r.gold} pred ${r.pred} exact ${r.exact} near ${r.within3days}`);
if (outFile) writeFileSync(outFile, JSON.stringify({ summary, rows }, null, 1));
