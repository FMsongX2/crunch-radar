# Crunch Radar

**Each instructor plans one course. Crunch Radar shows you all of them at once, before week 1.**

Drop in every syllabus for the term (PDF, DOCX or pasted text). Crunch Radar pulls out the graded deadlines, stacks the courses on one week-by-week load chart weighted by grade share, flags the weeks where deadlines pile up, suggests when to start the big items, and exports one `.ics` calendar file. Everything runs in the browser; files never leave the device.

Live app: https://crunch-radar.vercel.app · Demo video: https://youtu.be/jO82SYef0EE

![Load chart of a four-course sample semester with three crunch weeks flagged](docs/screenshot-heatmap.png)

Built for the [Silicon Valley Buildathon 2026](https://silicon-valley-buildathon.devpost.com/) (build period November 8 – December 15, 2026).

## Why

Each instructor sees only their own course, so nobody sees the week where three midterms and a project land together until the student is already in it. Research on student workload describes this as "assessment congestion", with several exams or continuous assessments landing in one week because departments schedule independently ([IJSMS 2025](https://www.ijsmsjournal.org/2025/volume-8%20issue-5/ijsms-v8i5p129.pdf), citing Perez-Jorge et al. 2025). Syllabus-to-calendar converters exist, but they turn one syllabus into a list of events. They do not show how the courses add up.

## How it works

1. **Text**: PDF.js reads the text layer in the browser and keeps table columns apart (`src/extract/text.ts`). DOCX files go through mammoth.
2. **Items**: a rule-based extractor (`src/extract/items.ts`) finds graded items and their dates. It understands week tables ("Week 5 | … | Quiz due Friday"), week rows with date ranges, a date after the word "due", day-of-month cells, and course rules such as "homework is due Fridays". Each item gets a confidence and keeps its source line.
3. **Weights**: grading statements ("Midterm 25%", "Essay 1 15%", "Quizzes 20%") are spread over the matching items (`src/extract/weights.ts`). Items with no stated weight get a default for their kind and are marked as assumed.
4. **Load**: weights due in each week are summed across courses (`src/load.ts`). A crunch week carries at least twice the average weekly load and at least 15 points.
5. **Start-by dates**: exams and projects worth 10% or more get a start date 1–3 weeks before the due date, moved back if the due date sits in a crunch week.
6. **Calendar**: RFC 5545 all-day events with line folding and escaping (`src/ics.ts`).

## How we tested it

- 14 real syllabi from different universities, every dated graded item labelled by hand (245 items). Labels: `eval/labels/`. Source URLs: `eval/sources.md`. The PDFs themselves are not redistributed.
- The split was fixed before any extraction rule was written (`eval/split.json`): a seeded shuffle of the first 12 documents gave 8 development and 4 held-out documents, and two more syllabi were added straight to the held-out set during planning (6 held-out). Only the development set was used for tuning. The held-out set was first run after v4 was frozen; v1 to v3 were run on it in the same step from their commits, for comparison only.
- Item level (exact due date must match):

| Version | Change | Dev F1 | Held-out F1 |
|---|---|---|---|
| v1 | chrono-node on each line | 0.31 | 0.53 |
| v2 | week context, "due" date priority, policy prose ignored | 0.44 | 0.52 |
| v3 | fixes from the dev failure review | 0.65 | 0.56 |
| v4 | posted-vs-due, coverage notes, dated mention beats guessed duplicate | 0.70 | 0.59 |
| v5* | ignore relative phrases ("1 hour and 20 minutes", "now") | 0.73 | 0.61* |
| v6* | one count per exam described as a multi-day window; several named items on one line; no weights from late-penalty text or repeated breakdowns; duplicate homework rows merged by chapter number | 0.78 | 0.61* |
| v7* | "Exam1" with the number attached; "Exam1 Prep" is not the exam (found on a held-out syllabus) | 0.78 | 0.62* |

\*v5 came from testing the chart on real course combinations after the held-out run, v6 from a code review and v7 from recording the demo on a held-out syllabus, so their held-out numbers are post hoc.

- Effort proxy (not a timed study): by hand, the 131 held-out items are 131 calendar entries. With v7, 82 are already right, 29 need a date fix, 20 must be added and 22 deleted: 71 edits (46% fewer; v1: 111 edits; v4, the last blind version: 83 edits). `eval/results/effort.json`, `scripts/effort.ts`.
- Week level: every 4-course schedule from the two real terms in the set (71 schedules, 1,207 weeks). Crunch weeks from extracted items vs. from the labels, with the same weight rules for every version (155 true crunch weeks): true crunch weeks found 59% (v4), 75% (v5), 85% (v6), 85% (v7); flagged weeks that are real 61%, 62%, 83%, 85%; weeks judged the same 90%, 91%, 96%, 96%. This check used held-out documents.
- Crunch rule sensitivity: a crunch week is at least 2× the term's average weekly load and at least 15 points (our assumption). On the hand-labelled fall term weeks 10 and 16 are flagged; halving the default weights adds week 4, and 1.5× leaves only week 16.
- Results: `eval/results/`. Re-run with `bun run eval:dev`, `bun run eval:holdout`, `bun run eval:crunch` and `bun scripts/effort.ts eval/results/v7-holdout.json` (v6 rows in the tables report `v6.1-*.json`) after downloading the PDFs listed in `eval/sources.md` to `eval/raw/sNN.pdf` and extracting text to `eval/txt/sNN.txt` with `scripts/pdf2txt.mjs`.
- Unit tests: `bun run test` (20 tests, including a round trip of the exported sample calendar through Mozilla's ical.js parser; ICS folding and escaping, week resolution, clock-time ranges, policy filtering, multi-day exam windows, several items on one line, weight spreading and de-duplication, late-penalty text, crunch thresholds, start-date shifting, the sample semester).

## Run locally

```bash
bun install
bun run dev      # local dev server
bun run test     # unit tests
bun run build    # static build in dist/
```

## Reused components

| Component | Use | License |
|---|---|---|
| [chrono-node](https://github.com/wanasit/chrono) 2.10 | natural-language date parsing | MIT |
| [PDF.js](https://github.com/mozilla/pdf.js) (pdfjs-dist 6.5) | PDF text extraction in the browser | Apache-2.0 |
| [mammoth](https://github.com/mwilliamson/mammoth.js) 1.13 | DOCX text extraction | BSD-2-Clause |
| [Vite](https://vitejs.dev) 8, [TypeScript](https://www.typescriptlang.org) 7, [Vitest](https://vitest.dev) 5 | build and tests | MIT / Apache-2.0 / MIT |
| [ical.js](https://github.com/kewisch/ical.js) 2.2 | test only: parses the exported calendar | MPL-2.0 |

The four syllabi in the sample semester are fictional and were written for this project. Development used AI coding assistants (Anthropic Claude via a coding agent) for code, test and documentation drafting; the extraction rules, labels and measurements were checked against the source documents.

## Limits

- Scanned PDFs without a text layer are not read; paste the text instead.
- Week-relative dates need the correct "Monday of week 1".
- Dates guessed from week context (red or amber rows) can be a day or two off; check them in the review table.
- Default weights are assumptions and are marked with `*`; edit them in the review table.

## License

MIT
