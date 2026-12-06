import { DEFAULT_WEIGHT, type GradedItem, type ItemKind } from '../model';

interface WeightRule { label: string; pattern: RegExp; percent: number }

/** Category words that a grading line can name, mapped to the items they cover. */
const CATEGORY: [RegExp, (it: GradedItem) => boolean][] = [
  [/\bfinal (exam|test)\b|\bfinal\b(?! (project|paper|presentation|report))/i, (it) => it.kind === 'exam' && /\bfinal\b/i.test(it.title)],
  [/\b(mid-?term|exam \d|exams?\b|tests?\b)/i, (it) => it.kind === 'exam' && !/\bfinal\b/i.test(it.title)],
  [/\bquiz/i, (it) => it.kind === 'quiz'],
  [/\b(final (project|paper|presentation)|portfolio)\b/i, (it) => it.kind === 'project' && /\b(final|portfolio)\b/i.test(it.title)],
  [/\b(projects?|papers?|essays?|reports?|presentations?|proposal)\b/i, (it) => it.kind === 'project'],
  [/\b(homework|hw|assignments?|problem sets?|labs?|discussions?|peer reviews?)\b/i, (it) => it.kind === 'assignment'],
];

/**
 * Reads "Category | 25%" or "Category 25%" statements from the syllabus. A statement whose label names
 * exactly one extracted item ("Essay 1 15%") goes to that item; the rest spread their category's
 * percentage over the items the category covers. Items no statement covers keep the default weight for
 * their kind and stay marked as assumed.
 */
export function applyWeights(text: string, items: GradedItem[]): GradedItem[] {
  const rules: WeightRule[] = [];
  for (const m of text.matchAll(/([A-Za-z][A-Za-z0-9 \-/]{2,40}?)\s*[|:]?\s*(\d{1,2}(?:\.\d)?)\s*%/g)) {
    const label = m[1].trim();
    const pct = Number(m[2]);
    const cat = CATEGORY.find(([re]) => re.test(label));
    if (cat && pct > 0 && pct <= 60) rules.push({ label: label.toLowerCase(), pattern: cat[0], percent: pct });
  }
  const out = items.map((it) => ({ ...it }));
  const claimed = new Set<number>();
  const named = rules.filter((r) => {
    const hits = out.map((it, i) => (it.title.toLowerCase().includes(r.label) && !claimed.has(i) ? i : -1)).filter((i) => i >= 0);
    if (hits.length !== 1) return false;
    out[hits[0]].weight = r.percent;
    out[hits[0]].weightAssumed = false;
    claimed.add(hits[0]);
    return true;
  });
  // Most specific categories first: CATEGORY order is specific → general.
  // Several lines for one category ("Exam 1 20%", "Exam 2 20%") add up before spreading.
  for (const [re, covers] of CATEGORY) {
    const total = rules.filter((r) => r.pattern === re && !named.includes(r)).reduce((sum, r) => sum + r.percent, 0);
    if (total === 0) continue;
    const idx = out.map((it, i) => (covers(it) && !claimed.has(i) ? i : -1)).filter((i) => i >= 0);
    for (const i of idx) {
      out[i].weight = +(total / idx.length).toFixed(1);
      out[i].weightAssumed = false;
      claimed.add(i);
    }
  }
  for (const it of out) if (it.weightAssumed) it.weight = DEFAULT_WEIGHT[it.kind as ItemKind];
  return out;
}
