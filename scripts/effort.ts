// Effort proxy: how many edits does a student make to get a correct calendar, by hand vs. with Crunch Radar?
// By hand, every labelled item is one entry to type. With Crunch Radar, exact items need nothing, items with
// a near-miss date (within 3 days) need one date edit, missed items need one entry, and extra rows need one
// delete. Counts come from the evaluation runner's matching. This is an edit count, not a timed user study.
//   bun scripts/effort.ts <resultsFile...>
import { readFileSync, writeFileSync } from 'node:fs';

interface Row { id: string; gold: number; pred: number; exact: number; within3days: number }

const out: Record<string, unknown>[] = [];
for (const file of process.argv.slice(2).filter((f) => f.endsWith('.json') && !f.startsWith('--'))) {
  const { summary, rows } = JSON.parse(readFileSync(file, 'utf8')) as { summary: { set: string }; rows: Row[] };
  let gold = 0, exact = 0, near = 0, missed = 0, extra = 0;
  for (const r of rows) {
    gold += r.gold;
    exact += r.exact;
    near += r.within3days;
    missed += r.gold - r.exact - r.within3days;
    extra += r.pred - r.exact - r.within3days;
  }
  const withTool = near + missed + extra;
  const row = { file, set: summary.set, docs: rows.length, by_hand_entries: gold, ready_as_is: exact, date_fixes: near, entries_to_add: missed, rows_to_delete: extra, edits_with_tool: withTool, edits_saved_pct: +((1 - withTool / gold) * 100).toFixed(1) };
  out.push(row);
  console.log(JSON.stringify(row));
}
const target = process.argv.find((a) => a.startsWith('--out='));
if (target) writeFileSync(target.slice(6), JSON.stringify(out, null, 1));
