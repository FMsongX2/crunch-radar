import './style.css';
import { extractItems } from './extract/items';
import { applyWeights } from './extract/weights';
import { docxToText, pdfToText, type PdfJsLike } from './extract/text';
import { computeLoad, startByDates, CRUNCH_FACTOR, CRUNCH_MIN, type LoadSummary } from './load';
import { buildIcs, eventsFromItems } from './ics';
import { DEFAULT_WEIGHT, type Course, type GradedItem, type ItemKind, type Term } from './model';
import { SAMPLE_SYLLABI, SAMPLE_TERM_START } from './samples';
import { METRICS, COMPARISON, CRUNCH_CHECK, EFFORT } from './about';

interface State {
  term: Term;
  courses: (Course & { text: string })[];
  selectedWeek: number | null;
  /** Course ids whose review table is expanded; kept across re-renders. */
  open: string[];
}

const STORE = 'crunch-radar-v1';
const KINDS: ItemKind[] = ['exam', 'project', 'assignment', 'quiz', 'other'];

const state: State = loadState();

function loadState(): State {
  const fresh: State = { term: { start: SAMPLE_TERM_START, weeks: 16 }, courses: [], selectedWeek: null, open: [] };
  try {
    const raw = localStorage.getItem(STORE);
    if (!raw) return fresh;
    const s = JSON.parse(raw) as Partial<State>;
    if (typeof s.term?.start !== 'string' || !Array.isArray(s.courses) || s.courses.some((c) => typeof c.text !== 'string' || !Array.isArray(c.items))) return fresh;
    return { ...fresh, ...s, open: Array.isArray(s.open) ? s.open : [] };
  } catch {
    // Corrupt or blocked storage: start fresh.
    return fresh;
  }
}

function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify(state));
  } catch {
    notice = 'Your browser blocked local storage, so this term will not be kept after you close the tab.';
  }
}

/** Week 1 always starts on a Monday; any other date snaps back to the Monday of its week. */
function mondayOf(iso: string): string {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function fmt(iso: string): string {
  return new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

const NOT_COURSE = /\b(room|hall|bldg|building|office|lab)\b/i;

/** First course code ("ECON 3743") in the opening lines that is not on a room or office line. */
function guessCourseName(text: string, fallback: string): string {
  for (const line of text.split('\n').slice(0, 25)) {
    if (NOT_COURSE.test(line)) continue;
    // "ECON 3743", "Math 1060", "BG 250-80": a 2-5 letter subject, then a 3-4 digit number.
    const m = line.match(/\b([A-Z][A-Za-z]{1,4})[\s-]?(\d{3,4}[A-Z]?)\b/);
    if (m && !/^(AM|PM|ET|PT|CT|MT|Fall|Spring|Summer|Winter|Room|Jan|Feb|Mar|Apr|May|June?|July?|Aug|Sept?|Oct|Nov|Dec)$/i.test(m[1]) && !/^(19|20)\d\d$/.test(m[2])) return `${m[1].toUpperCase()} ${m[2]}`;
  }
  return fallback.replace(/\.[a-z0-9]+$/i, '').slice(0, 30);
}

/** Share of a course's dated items that fall outside the weeks shown; high values mean a wrong term start. */
function outsideTerm(c: Course): number {
  const dated = c.items.filter((it) => it.due);
  if (dated.length === 0) return 0;
  const end = new Date(Date.parse(state.term.start + 'T12:00:00Z') + state.term.weeks * 7 * 86400000).toISOString().slice(0, 10);
  return dated.filter((it) => it.due! < state.term.start || it.due! >= end).length / dated.length;
}

/** Extract with the unique course id as the item-id prefix, then label items with the display name. */
function extractFor(id: string, name: string, text: string): GradedItem[] {
  return applyWeights(text, extractItems(text, id, state.term)).map((it) => ({ ...it, course: name }));
}

function addCourse(name: string, text: string) {
  const id = `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  state.courses.push({ id, name, text, items: extractFor(id, name, text), enabled: true });
}

/**
 * Re-extract after the term changes. Rows the user edited or added by hand (confidence 1) are kept as they are;
 * everything else is extracted again for the new term.
 */
function reextract(c: State['courses'][number]) {
  const manual = c.items.filter((it) => it.confidence === 1);
  const manualSources = new Set(manual.map((it) => it.source));
  c.items = [...manual, ...extractFor(c.id, c.name, c.text).filter((it) => !manualSources.has(it.source))];
}

async function readFile(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
    // Lazy chunk: pdf.js is ~1 MB and only needed when a PDF is dropped.
    const pdfjs = await import('pdfjs-dist');
    const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    return pdfToText(pdfjs as unknown as PdfJsLike, new Uint8Array(buf));
  }
  if (/\.docx$/i.test(file.name)) return docxToText(buf);
  if (!/\.(txt|md|text)$/i.test(file.name) && !file.type.startsWith('text/')) throw new Error('only PDF, DOCX and plain text files are supported');
  return new TextDecoder().decode(buf);
}

const MAX_FILE_MB = 20;

let notice = '';

async function handleFiles(files: FileList | File[]) {
  const list = [...files];
  notice = `Reading ${list.length} file${list.length > 1 ? 's' : ''} on this device…`;
  render();
  const problems: string[] = [];
  for (const f of list) {
    if (f.size > MAX_FILE_MB * 1024 * 1024) {
      problems.push(`${f.name}: larger than ${MAX_FILE_MB} MB, skipped.`);
      continue;
    }
    try {
      const text = await readFile(f);
      if (text.replace(/\s/g, '').length < 40) {
        problems.push(`${f.name}: no text layer found (scanned PDF?). Paste the schedule text instead.`);
        continue;
      }
      addCourse(guessCourseName(text, f.name), text);
    } catch (e) {
      problems.push(`${f.name}: could not be read (${(e as Error).message}). Try pasting the text.`);
    }
  }
  notice = problems.join(' ');
  save();
  render();
}

function loadSample() {
  state.term = { start: SAMPLE_TERM_START, weeks: 16 };
  state.courses = [];
  for (const s of SAMPLE_SYLLABI) addCourse(s.name.split(' ').slice(0, 2).join(' '), s.text);
  state.selectedWeek = null;
  state.open = [];
  notice = '';
  save();
  render();
}

function confClass(it: GradedItem): string {
  return it.confidence >= 0.85 ? 'hi' : it.confidence >= 0.7 ? 'mid' : 'lo';
}

function heat(v: number, max: number): string {
  if (v <= 0) return 'transparent';
  const a = Math.min(1, 0.15 + (0.85 * v) / Math.max(max, 1));
  return `rgba(234, 88, 12, ${a.toFixed(2)})`;
}

function renderHeatmap(L: LoadSummary): string {
  const enabled = state.courses.filter((c) => c.enabled);
  const cellMax = Math.max(1, ...L.weeks.flatMap((w) => [...w.byCourse.values()]));
  const totalMax = Math.max(1, ...L.weeks.map((w) => w.total));
  const head = L.weeks
    .map((w) => `<th scope="col" class="${w.crunch ? 'crunch' : ''}"><button class="wk" data-week="${w.week}" aria-pressed="${state.selectedWeek === w.week}">W${w.week}<small>${fmt(w.start)}</small></button></th>`)
    .join('');
  const rows = enabled
    .map((c) => `<tr><th scope="row">${esc(c.name)}</th>${L.weeks
      .map((w) => {
        const v = w.byCourse.get(c.id) ?? 0;
        return `<td class="${w.crunch ? 'crunch' : ''}" style="background:${heat(v, cellMax)}" title="${esc(c.name)} · week ${w.week}: ${v.toFixed(1)}% of course grade due">${v ? Math.round(v) : ''}</td>`;
      })
      .join('')}</tr>`)
    .join('');
  const total = `<tr class="total"><th scope="row">All courses</th>${L.weeks
    .map((w) => `<td class="${w.crunch ? 'crunch' : ''}" style="background:${heat(w.total, totalMax)}">${w.total ? Math.round(w.total) : ''}${w.crunch ? '<span class="flag">crunch</span>' : ''}</td>`)
    .join('')}</tr>`;
  return `<div class="heat-wrap"><table class="heat"><thead><tr><th></th>${head}</tr></thead><tbody>${rows}${total}</tbody></table></div>`;
}

function renderWeekDetail(L: LoadSummary, startBy: Map<string, string>): string {
  const w = L.weeks.find((x) => x.week === state.selectedWeek) ?? L.weeks.find((x) => x.crunch);
  if (!w) return '<p class="muted">No crunch week found with the current courses. Click any week to see what is due.</p>';
  const items = [...w.items].sort((a, b) => (a.due! < b.due! ? -1 : 1));
  const why = w.crunch
    ? `<strong>Week ${w.week} is a crunch week:</strong> ${Math.round(w.total)} weight points due, ${(w.total / Math.max(L.average, 0.1)).toFixed(1)}× your average week.`
    : `<strong>Week ${w.week}</strong>: ${Math.round(w.total)} weight points due.`;
  return `<div class="detail"><p>${why}</p><ul>${items
    .map((it) => {
      const s = startBy.get(it.id);
      return `<li><span class="date">${fmt(it.due!)}</span> <span class="cn">${esc(it.course)}</span> ${esc(it.title)} <span class="w">${it.weight}%${it.weightAssumed ? '<abbr title="Weight not stated in the syllabus; default for this kind. Edit it in the review table.">*</abbr>' : ''}</span>${s ? ` <span class="start">start by ${fmt(s)}</span>` : ''}</li>`;
    })
    .join('')}</ul></div>`;
}

function renderCourse(c: State['courses'][number]): string {
  const conf = { hi: 'high', mid: 'medium', lo: 'low' } as const;
  const rows = c.items
    .map((it, i) => `<tr class="${confClass(it)}">
      <td><details class="src"><summary><span class="dot" aria-hidden="true"></span><span class="sr-only">Confidence ${conf[confClass(it) as keyof typeof conf]}, show source line</span></summary><span class="srcline">${esc(it.source)}</span></details></td>
      <td><input aria-label="Title" data-c="${c.id}" data-i="${i}" data-f="title" value="${esc(it.title)}"></td>
      <td><select aria-label="Kind of ${esc(it.title)}" data-c="${c.id}" data-i="${i}" data-f="kind">${KINDS.map((k) => `<option ${k === it.kind ? 'selected' : ''}>${k}</option>`).join('')}</select></td>
      <td><input aria-label="Due date of ${esc(it.title)}" type="date" data-c="${c.id}" data-i="${i}" data-f="due" value="${it.due ?? ''}"></td>
      <td><input aria-label="Weight percent of ${esc(it.title)}" type="number" min="0" max="100" step="0.5" data-c="${c.id}" data-i="${i}" data-f="weight" value="${it.weight}">${it.weightAssumed ? '<abbr title="Assumed default weight">*</abbr>' : ''}</td>
      <td><button class="icon" aria-label="Remove ${esc(it.title)}" data-del="${c.id}" data-i="${i}">×</button></td></tr>`)
    .join('');
  const isOpen = c.items.length === 0 || state.open.includes(c.id);
  const outside = outsideTerm(c) >= 0.5;
  return `<div class="course">
    <div class="chead">
      <input type="checkbox" data-toggle="${c.id}" ${c.enabled ? 'checked' : ''} aria-label="Include ${esc(c.name)} in the load chart">
      <input class="cname" aria-label="Course name" data-rename="${c.id}" value="${esc(c.name)}">
      <span class="muted">${c.items.length} item${c.items.length === 1 ? '' : 's'} found${outside ? ' · <span class="warn">dates outside term</span>' : ''}</span>
      <button class="link" data-remove="${c.id}" aria-label="Remove course ${esc(c.name)}">remove course</button>
    </div>
    <details data-open="${c.id}" ${isOpen ? 'open' : ''}><summary>Review ${c.items.length} item${c.items.length === 1 ? '' : 's'}</summary>
    ${c.items.length === 0 ? '<p class="warn">No dated graded items found. Check the term start date, or add items by hand below.</p>' : ''}
    ${outside ? `<p class="warn">Most dates in this syllabus fall outside the term you set (week 1 = ${fmt(state.term.start)}, ${new Date(state.term.start + 'T12:00:00').getFullYear()}). Check "Monday of week 1" above.</p>` : ''}
    <table class="items"><thead><tr><th><span class="sr-only">Confidence and source</span></th><th>Item</th><th>Kind</th><th>Due</th><th>Weight %</th><th><span class="sr-only">Remove</span></th></tr></thead><tbody>${rows}</tbody></table>
    <button class="small" data-add="${c.id}">+ Add item</button>
    </details>
  </div>`;
}

function render() {
  const app = document.querySelector<HTMLDivElement>('#app')!;
  const focused = focusKey(document.activeElement);
  const L = computeLoad(state.courses, state.term);
  const startBy = startByDates(L, state.term);
  const allItems = state.courses.filter((c) => c.enabled).flatMap((c) => c.items);
  const crunch = L.weeks.filter((w) => w.crunch);
  const starts = allItems.filter((it) => startBy.has(it.id)).sort((a, b) => (startBy.get(a.id)! < startBy.get(b.id)! ? -1 : 1));
  const assumed = allItems.filter((it) => it.weightAssumed).length;

  app.innerHTML = `
  <header class="top">
    <div class="brand"><span class="logo" aria-hidden="true"></span>Crunch Radar</div>
    <span class="privacy">Runs in your browser. Files never leave your device.</span>
  </header>
  <section class="hero">
    <h1>Each instructor plans one course.<br><span>Crunch Radar shows you all of them at once, before week 1.</span></h1>
    <p>Drop in every syllabus for the term. Crunch Radar pulls out the graded deadlines, stacks the courses on one week-by-week chart, flags the weeks where everything lands at once, and tells you when to start the big items. Then it exports one calendar file.</p>
    <div class="cta"><button class="primary" id="sample">Try a sample semester</button><a href="#how">How accurate is it?</a></div>
  </section>

  <main>
    <section class="step" aria-labelledby="s1">
      <h2 id="s1"><span>1</span> Your term</h2>
      <div class="row">
        <label>Monday of week 1 <input type="date" id="term" value="${state.term.start}"></label>
        <label>Weeks shown <input type="number" id="weeks" min="4" max="20" value="${state.term.weeks}"></label>
        <p class="muted small">Needed to turn "Week 5, due Friday" into a real date.</p>
      </div>
    </section>

    <section class="step" aria-labelledby="s2">
      <h2 id="s2"><span>2</span> Add your syllabi</h2>
      <div class="drop" id="drop">
        <input type="file" id="files" class="sr-only" multiple accept=".pdf,.docx,.txt,.md,text/plain,application/pdf" aria-label="Choose syllabus files">
        <strong>Drop PDF, DOCX or text files here</strong> or <button type="button" class="pick" id="pick">choose files</button>. Add one per course.
      </div>
      <details class="paste"><summary>Or paste syllabus text</summary>
        <label>Course name <input id="pname" placeholder="e.g. BIO 101"></label>
        <label>Syllabus text <textarea id="ptext" rows="6" placeholder="Paste the schedule or the whole syllabus"></textarea></label>
        <button id="padd">Add course</button>
      </details>
      ${notice ? `<p class="notice">${esc(notice)}</p>` : ''}
      ${state.courses.length ? `<div class="courses">${state.courses.map(renderCourse).join('')}</div>
        <p class="muted small">Check each table before you trust the chart. Dot colour is extraction confidence (green high, amber medium, red low); open a dot to see the source line. <abbr>*</abbr> marks a weight the syllabus did not state (${assumed} item${assumed === 1 ? '' : 's'}); defaults are exam ${DEFAULT_WEIGHT.exam}%, project ${DEFAULT_WEIGHT.project}%, assignment ${DEFAULT_WEIGHT.assignment}%, quiz ${DEFAULT_WEIGHT.quiz}%.</p>` : ''}
    </section>

    ${state.courses.length ? `
    <section class="step" aria-labelledby="s3">
      <h2 id="s3"><span>3</span> Your semester at a glance</h2>
      <p class="summary">${crunch.length ? `<strong>${crunch.length} crunch week${crunch.length > 1 ? 's' : ''}:</strong> ${crunch.map((w) => `week ${w.week} (${fmt(w.start)})`).join(', ')}.` : 'No crunch weeks with these courses.'}
        <span class="muted">Numbers are the percent of each course grade due that week. A crunch week, by our rule, carries at least ${CRUNCH_FACTOR}× the average week (${L.average.toFixed(1)}) and at least ${CRUNCH_MIN} points. Untick a course to see how the term changes without it.</span></p>
      ${renderHeatmap(L)}
      ${renderWeekDetail(L, startBy)}
    </section>

    <section class="step" aria-labelledby="s4">
      <h2 id="s4"><span>4</span> Start early</h2>
      ${starts.length ? `<ol class="starts">${starts.map((it) => `<li><span class="date">${fmt(startBy.get(it.id)!)}</span> start <span class="cn">${esc(it.course)}</span> ${esc(it.title)} <span class="muted">(due ${fmt(it.due!)}, ${it.weight}%)</span></li>`).join('')}</ol>
        <p class="muted small">Exams and projects worth 10% or more get a start date 1 to 3 weeks before the due date. If the due date sits in a crunch week, the start moves back to a lighter week.</p>` : '<p class="muted">No exams or projects worth 10% or more yet.</p>'}
    </section>

    <section class="step" aria-labelledby="s5">
      <h2 id="s5"><span>5</span> Take it with you</h2>
      <button class="primary" id="ics">Download calendar (.ics)</button>
      <span class="muted small">${allItems.filter((i) => i.due).length} due dates and ${starts.length} start reminders as all-day events in standard iCalendar format (checked with Mozilla's ical.js parser), for Google Calendar, Apple Calendar or Outlook.</span>
    </section>` : ''}

    <section class="step about" id="how" aria-labelledby="s6">
      <h2 id="s6">How accurate is it?</h2>
      <p>We labelled every dated graded item in 14 real syllabi from different universities (245 items). Before running any extractor we set aside 6 of them as a held-out set; only the other 8 were used to find failures and tune. The held-out set was first run after v4 was frozen, and v1 to v3 were run on it in the same step for comparison.</p>
      <table class="metrics"><thead><tr><th>Version</th><th>What changed</th><th>Dev F1</th><th>Held-out F1</th><th>Held-out recall within 3 days</th></tr></thead>
      <tbody>${METRICS.map((m) => `<tr><td>${m.v}</td><td>${m.change}</td><td>${m.dev}</td><td>${m.held}</td><td>${m.near}</td></tr>`).join('')}</tbody></table>
      <p class="muted small">F1 counts an item as correct only when the exact due date matches. That is why every extracted item stays editable: the review table is part of the design, not an afterthought. *v5 and v6 were made after the held-out run, so their held-out numbers are not a blind test.</p>
      <p><strong>Typing saved:</strong> by hand, the ${EFFORT.byHand} held-out items are ${EFFORT.byHand} calendar entries. With Crunch Radar, ${EFFORT.ready} are already right, ${EFFORT.fix} need a date fix, ${EFFORT.add} must be added and ${EFFORT.del} deleted: ${EFFORT.withTool} edits, ${EFFORT.saved}% fewer (v1 needed ${EFFORT.v1WithTool}). <span class="muted small">(An edit count, not a timed study.)</span></p>
      <h3>Does it find the right crunch weeks?</h3>
      <p>Item-level misses matter less if the chart still points at the right weeks. We built every 4-course schedule from the two real terms in the set (${CRUNCH_CHECK.combos} schedules, ${CRUNCH_CHECK.weeks} weeks) and compared the crunch weeks from extracted items with the crunch weeks from the hand labels (${CRUNCH_CHECK.goldWeeks} true crunch weeks).</p>
      <table class="metrics"><thead><tr><th>Version</th><th>Weeks judged the same</th><th>True crunch weeks found</th><th>Flagged weeks that are real</th></tr></thead>
      <tbody>${CRUNCH_CHECK.rows.map((r) => `<tr><td>${r.v}</td><td>${r.agreement}</td><td>${r.recall}</td><td>${r.precision}</td></tr>`).join('')}</tbody></table>
      <p class="muted small">All three rows use the same weight rules. v6 merged a final exam that one syllabus describes three times ("Final Exam (12/17)", "a session between December 17 and December 18"), which removed a false finals-week crunch. *v5 and v6 were built after the held-out run.</p>
      <h3>How it differs from syllabus-to-calendar converters</h3>
      <table class="compare"><thead><tr><th></th>${COMPARISON.cols.map((c) => `<th>${c}</th>`).join('')}</tr></thead>
      <tbody>${COMPARISON.rows.map((r) => `<tr><th scope="row">${r.label}</th>${r.cells.map((x) => `<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table>
      <p class="muted small">${COMPARISON.note}</p>
    </section>
  </main>
  <footer><span>Crunch Radar · built for the Silicon Valley Buildathon 2026</span><a href="https://github.com/FMsongX2/crunch-radar">Source code</a></footer>`;

  bind();
  if (focused) document.querySelector<HTMLElement>(focused)?.focus();
}

function bind() {
  const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel);
  $('#sample')?.addEventListener('click', loadSample);
  $<HTMLInputElement>('#term')?.addEventListener('change', (e) => {
    const v = (e.target as HTMLInputElement).value;
    if (!v) return;
    state.term.start = mondayOf(v);
    if (state.term.start !== v) notice = `Week 1 now starts on Monday ${fmt(state.term.start)}.`;
    state.courses.forEach(reextract);
    save();
    render();
  });
  $<HTMLInputElement>('#weeks')?.addEventListener('change', (e) => {
    state.term.weeks = Math.min(20, Math.max(4, Number((e.target as HTMLInputElement).value) || 16));
    save();
    render();
  });
  const drop = $('#drop')!;
  const files = $<HTMLInputElement>('#files')!;
  $('#pick')?.addEventListener('click', () => files.click());
  files.addEventListener('change', () => {
    if (files.files?.length) void handleFiles(files.files);
  });
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    if (e.dataTransfer?.files.length) void handleFiles(e.dataTransfer.files);
  });
  $('#padd')?.addEventListener('click', () => {
    const text = $<HTMLTextAreaElement>('#ptext')!.value;
    if (text.trim().length < 20) { notice = 'Paste at least a few lines of the schedule.'; render(); return; }
    addCourse($<HTMLInputElement>('#pname')!.value.trim() || guessCourseName(text, 'Course'), text);
    notice = '';
    save();
    render();
  });
  $('#ics')?.addEventListener('click', () => {
    const L = computeLoad(state.courses, state.term);
    const items = state.courses.filter((c) => c.enabled).flatMap((c) => c.items);
    const blob = new Blob([buildIcs(eventsFromItems(items, startByDates(L, state.term)))], { type: 'text/calendar' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'crunch-radar.ics';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  document.querySelectorAll<HTMLButtonElement>('button.wk').forEach((b) => b.addEventListener('click', () => {
    const w = Number(b.dataset.week);
    state.selectedWeek = state.selectedWeek === w ? null : w;
    render();
  }));
  const course = (id?: string) => state.courses.find((c) => c.id === id);
  document.querySelectorAll<HTMLInputElement>('[data-toggle]').forEach((el) => el.addEventListener('change', () => {
    const c = course(el.dataset.toggle);
    if (c) c.enabled = el.checked;
    save();
    render();
  }));
  document.querySelectorAll<HTMLInputElement>('[data-rename]').forEach((el) => el.addEventListener('change', () => {
    const c = course(el.dataset.rename);
    if (!c) return;
    c.name = el.value.trim() || c.name;
    c.items.forEach((it) => (it.course = c.name));
    save();
    render();
  }));
  document.querySelectorAll<HTMLButtonElement>('[data-remove]').forEach((el) => el.addEventListener('click', () => {
    state.courses = state.courses.filter((c) => c.id !== el.dataset.remove);
    save();
    render();
  }));
  document.querySelectorAll<HTMLButtonElement>('[data-del]').forEach((el) => el.addEventListener('click', () => {
    course(el.dataset.del)?.items.splice(Number(el.dataset.i), 1);
    save();
    render();
  }));
  document.querySelectorAll<HTMLButtonElement>('[data-add]').forEach((el) => el.addEventListener('click', () => {
    const c = course(el.dataset.add);
    if (!c) return;
    c.items.push({ id: `${c.id}-m${Date.now()}`, course: c.name, title: 'New item', kind: 'assignment', due: state.term.start, weight: DEFAULT_WEIGHT.assignment, weightAssumed: false, confidence: 1, source: `added by hand ${Date.now()}` });
    save();
    render();
  }));
  document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-f]').forEach((el) => el.addEventListener('change', () => {
    const it = course(el.dataset.c)?.items[Number(el.dataset.i)];
    if (!it) return;
    notice = '';
    const f = el.dataset.f;
    if (f === 'title') it.title = el.value;
    if (f === 'kind') it.kind = el.value as ItemKind;
    if (f === 'due') it.due = el.value || null;
    if (f === 'weight') { it.weight = Number(el.value) || 0; it.weightAssumed = false; }
    it.confidence = 1;
    save();
    render();
  }));
  document.querySelectorAll<HTMLDetailsElement>('details[data-open]').forEach((el) => el.addEventListener('toggle', () => {
    const id = el.dataset.open!;
    state.open = el.open ? [...new Set([...state.open, id])] : state.open.filter((x) => x !== id);
    save();
  }));
}

/** Re-render keeps the keyboard position: the control that had focus gets it back after the DOM is rebuilt. */
function focusKey(el: Element | null): string | null {
  if (!(el instanceof HTMLElement)) return null;
  const d = el.dataset;
  if (d.f) return `[data-c="${d.c}"][data-i="${d.i}"][data-f="${d.f}"]`;
  for (const k of ['toggle', 'rename', 'add', 'week']) if (d[k]) return `[data-${k}="${d[k]}"]`;
  return el.id ? `#${el.id}` : null;
}

render();
