/* catapp: offline workout guide + tracker + cycle tracker.
   All data lives in localStorage on this phone. The plan (days, exercises,
   ladders, pictures) lives in plan.json: edit that, not this file, to change
   the workouts. See instructions.md. */
'use strict';

/* ---------------- tiny helpers ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
const diffDays = (a, b) => Math.round((parse(b) - parse(a)) / 86400000); // b - a
const today = () => ymd(new Date());
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const DOW = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const fmtDate = s => { const d = parse(s); return `${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()].slice(0,3)}`; };
const mmss = s => { s = Math.max(0, Math.ceil(s)); return s >= 60 ? `${Math.floor(s/60)}:${pad(s%60)}` : `${s}`; };
const uid = () => Math.random().toString(36).slice(2, 10);
const CAT_LINES = ['Mrrp! Let’s go 💪','You’re doing paw-some!','One more rep for me? 🐾','Stretchy cat approves.','Strong like a big cat 🐯','Purr-fect form today!','Nap after. Lift now.'];

/* ---------------- state ---------------- */
const KEY = 'catapp.v1';
const blank = () => ({ v: 1, queueIndex: 0, logs: [], progress: {}, draft: null,
  period: { days: {} }, settings: { fertility: false, catPhoto: null } });
/* Every value read from storage or a backup file goes through clean(), so a
   damaged or hand-edited backup can neither break the app nor inject markup. */
const isDay = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isKey = v => typeof v === 'string' && /^[\w:-]{1,60}$/.test(v);
const num = (v, d = null) => typeof v === 'number' && Number.isFinite(v) ? v : d;
const txt = (v, max = 200) => typeof v === 'string' ? v.slice(0, max) : undefined;
const obj = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
const arr = v => Array.isArray(v) ? v : [];
const PHOTO_RE = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/;
const cleanSets = v => arr(v).slice(0, 20).map(x => num(x));
function cleanEntry(v) {
  v = obj(v); const o = {};
  if (typeof v.done === 'boolean') o.done = v.done;
  if (num(v.rung) != null) o.rung = Math.max(0, Math.floor(v.rung));
  if (isKey(v.alt)) o.alt = v.alt; else if ('alt' in v) o.alt = null;
  if (num(v.level) != null) o.level = v.level;
  if (Array.isArray(v.holds)) o.holds = v.holds.slice(0, 20).map(Boolean); else if (num(v.holds) != null) o.holds = v.holds;
  if (typeof v.easy === 'boolean') o.easy = v.easy;
  if ('load' in v) o.load = num(v.load);
  if (Array.isArray(v.sets)) o.sets = cleanSets(v.sets);
  for (const k of ['rungName', 'unit']) if (txt(v[k], 80) !== undefined) o[k] = txt(v[k], 80);
  if (txt(v.type, 10)) o.type = txt(v.type, 10);
  return o;
}
function cleanEntries(v) { const o = {}; for (const [k, e] of Object.entries(obj(v))) if (isKey(k)) o[k] = cleanEntry(e); return o; }
function cleanLog(v) {
  v = obj(v); if (!isDay(v.date) || !isKey(v.session)) return null;
  const o = { id: isKey(v.id) ? v.id : uid(), date: v.date, session: v.session, startedAt: num(v.startedAt, 0), finishedAt: num(v.finishedAt, 0), entries: cleanEntries(v.entries) };
  if (v.session === 'alt') { o.activity = txt(v.activity, 40) || 'Other'; o.minutes = num(v.minutes); }
  return o;
}
function cleanDraft(v) {
  if (!v || typeof v !== 'object') return null;
  const o = cleanLog(v); if (!o || o.session === 'alt') return null;
  if (num(v.cursor) != null) o.cursor = Math.max(0, Math.floor(v.cursor));
  return o;
}
function cleanProg(v) {
  const o = {};
  for (const [k, p0] of Object.entries(obj(v))) {
    if (!isKey(k)) continue; const p = obj(p0), q = {};
    for (const f of ['rung', 'level', 'lastTarget']) if (num(p[f]) != null) q[f] = p[f];
    if ('load' in p) q.load = num(p.load);
    if ('lastLoad' in p) q.lastLoad = num(p.lastLoad);
    for (const f of ['alt', 'loadFor', 'lastKey']) if (isKey(p[f])) q[f] = p[f];
    if (Array.isArray(p.lastSets)) q.lastSets = cleanSets(p.lastSets);
    o[k] = q;
  }
  return o;
}
const FLOW_IDS = ['spotting', 'light', 'medium', 'heavy'];
function cleanDays(v) {
  const o = {};
  for (const [d, p0] of Object.entries(obj(v))) {
    if (!isDay(d)) continue; const p = obj(p0), q = {};
    if (FLOW_IDS.includes(p.flow)) q.flow = p.flow;
    for (const g of ['symptoms', 'mood']) { const a = arr(p[g]).filter(x => typeof x === 'string' && x.length <= 40).slice(0, 30); if (a.length) q[g] = a; }
    if (txt(p.note, 2000)) q.note = txt(p.note, 2000);
    if (Object.keys(q).length) o[d] = q;
  }
  return o;
}
function clean(raw) {
  const v = obj(raw), s = obj(v.settings), b = blank();
  b.queueIndex = Math.max(0, Math.floor(num(v.queueIndex, 0)));
  b.logs = arr(v.logs).map(cleanLog).filter(Boolean);
  b.progress = cleanProg(v.progress);
  b.draft = cleanDraft(v.draft);
  b.paused = cleanDraft(v.paused);
  b.period = { days: cleanDays(obj(v.period).days) };
  b.settings = { fertility: s.fertility === true, catPhoto: typeof s.catPhoto === 'string' && s.catPhoto.length < 2e6 && PHOTO_RE.test(s.catPhoto) ? s.catPhoto : null };
  const nm = txt(s.petName, 20); if (nm && nm.trim()) b.settings.petName = nm.trim();
  if (isDay(v.startDate)) b.startDate = v.startDate;
  return b;
}
let S = (() => { try { return clean(JSON.parse(localStorage.getItem(KEY))); } catch { return blank(); } })();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('Could not save. Storage full?'); } };
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

let P = null;          // plan.json
let tab = 'today';
let calMonth = today().slice(0, 7);
let openTasks = new Set();

/* ---------------- plan helpers ---------------- */
const EX = id => P.exercises[id];
const sTitle = l => l.session === 'alt' ? (l.activity || 'Other activity') : (P.sessions[l.session] || { title: 'Workout' }).title;
const isWorkout = l => l.session !== 'alt';
const catSrc = () => S.settings.catPhoto || 'img/cat.svg';
function rungOf(id, entry) {
  const e = EX(id);
  if (entry && entry.alt) return (e.alternatives || []).find(a => a.id === entry.alt) || e.rungs[0];
  return e.rungs[Math.min(entry ? entry.rung : 0, e.rungs.length - 1)];
}
function expectedSession() { const c = P.schedule.cycle; return c[S.queueIndex % c.length]; }
function lastLogOf(session) { for (let i = S.logs.length - 1; i >= 0; i--) if (S.logs[i].session === session) return S.logs[i]; return null; }
function logsOn(date) { return S.logs.filter(l => l.date === date); }
function todayStatus() {
  const t = today(), exp = expectedSession();
  const done = logsOn(t).filter(isWorkout);
  const last = lastLogOf(exp);
  const blocked = (P.schedule.noBackToBack || []).includes(exp) && last && diffDays(last.date, t) <= 1 && last.date !== t;
  return { exp, done, blocked };
}

/* ---------------- targets & progression ---------------- */
function prog(id) { return S.progress[id] || (S.progress[id] = {}); }
function startLoad(r) { return r && r.load ? (r.load.start ?? (r.load.optional ? 0 : null)) : null; }
function newEntry(id) {
  const e = EX(id), p = prog(id);
  if (e.kind === 'task') return { done: false };
  if (e.kind === 'hold') {
    const rung = Math.min(p.rung || 0, e.rungs.length - 1);
    const sides = e.perSide ? 2 : 1;
    return { rung, level: p.level || e.seconds, holds: Array(e.holds * sides).fill(false), easy: false };
  }
  const entry = { rung: Math.min(p.rung || 0, e.rungs.length - 1), alt: p.alt || null, sets: Array(e.sets).fill(null) };
  const r = rungOf(id, entry);
  entry.load = (p.load !== undefined && p.loadFor === rungKey(entry)) ? p.load : startLoad(r);
  return entry;
}
const rungKey = en => en.alt ? 'alt:' + en.alt : 'r' + en.rung;
function targetFor(id, entry) {
  const e = EX(id), r = rungOf(id, entry), p = prog(id);
  const same = p.lastSets && p.lastKey === rungKey(entry) && (p.lastLoad ?? null) === (entry.load ?? null);
  if ((r.type || e.type) === 'time') {
    const sc = r.seconds; if (!same || !p.lastTarget) return { seconds: sc.start };
    const hit = p.lastSets.every(x => x != null && x >= p.lastTarget);
    return { seconds: hit ? Math.min(p.lastTarget + sc.step, sc.max) : p.lastTarget };
  }
  const [lo, hi] = e.reps;
  if (!same) return { reps: lo };
  const got = p.lastSets.filter(x => x != null);
  if (!got.length) return { reps: lo };
  const allEq = got.length === e.sets && got.every(x => x === got[0]);
  return { reps: Math.min(hi, Math.max(lo, allEq ? got[0] + 1 : Math.max(...got))) };
}
function applyProgress(id, entry) {
  const e = EX(id), p = prog(id), msgs = [];
  if (e.kind === 'hold') {
    if (e.fixed) return msgs;
    p.rung = entry.rung; p.level = entry.level;
    if (entry.easy && entry.holds.some(Boolean)) {
      const lv = e.levels || [30, 45, 60], i = lv.indexOf(entry.level);
      if (i >= 0 && i < lv.length - 1) { p.level = lv[i + 1]; msgs.push(`${e.name}: hold ${p.level} s next time`); }
      else if (entry.rung < e.rungs.length - 1) { p.rung = entry.rung + 1; p.level = lv[0]; msgs.push(`${e.name}: up to “${e.rungs[p.rung].name}” 🎉`); }
    }
    return msgs;
  }
  const r = rungOf(id, entry), type = r.type || e.type, sets = entry.sets;
  const t = targetFor(id, entry);
  p.rung = entry.rung; p.alt = entry.alt; p.load = entry.load; p.loadFor = rungKey(entry);
  p.lastSets = sets.slice(); p.lastKey = rungKey(entry); p.lastLoad = entry.load ?? null; p.lastTarget = t.seconds;
  const full = sets.every(x => x != null);
  if (!full) return msgs;
  const top = type === 'time' ? r.seconds.max : e.reps[1];
  if (!sets.every(x => x >= top)) return msgs;
  const L = r.load, step = L && typeof L.step === 'number' ? L.step : 5;
  const nextRung = () => {
    if (entry.alt || entry.rung >= e.rungs.length - 1) return false;
    p.rung = entry.rung + 1; p.alt = null; p.load = startLoad(e.rungs[p.rung]); p.loadFor = 'r' + p.rung;
    msgs.push(`${e.name}: up to rung ${p.rung + 1}, “${e.rungs[p.rung].name}” 🎉`); return true;
  };
  if (type === 'time') { if (!nextRung()) msgs.push(`${e.name}: top rung, amazing!`); return msgs; }
  if (L && L.direction === 'down') {
    if (entry.load != null) { p.load = Math.max(0, entry.load - 5); msgs.push(`${e.name}: take off 5 lb of assistance (${p.load} lb). On the lightest setting? Move to rung ${entry.rung + 2}.`); }
    else msgs.push(`${e.name}: 3×${top}! Take off some assistance next time.`);
    return msgs;
  }
  if (L) {
    if (entry.load == null && !L.optional) { msgs.push(`${e.name}: 3×${top}! Enter your ${L.label.toLowerCase()} next time and add ${step} ${L.unit}.`); return msgs; }
    const cur = entry.load ?? 0;
    if (L.switchAt != null && cur >= L.switchAt) { if (nextRung()) return msgs; }
    p.load = cur + step; msgs.push(`${e.name}: add ${step} ${L.unit}, now ${p.load} ${L.unit} 🎉`); return msgs;
  }
  if (!nextRung()) msgs.push(`${e.name}: top of the ladder, keep it strong!`);
  return msgs;
}

/* ---------------- workout draft ---------------- */
function startWorkout(session) {
  const ses = P.sessions[session];
  const entries = {};
  ses.blocks.forEach(b => b.items.forEach(id => { entries[id] = newEntry(id); }));
  S.draft = { id: uid(), session, date: today(), startedAt: Date.now(), entries };
  save(); openTasks = new Set(); window.scrollTo(0, 0); render(); wake(true);
}
function nextInBlock(b, d) {
  if (b.style === 'superset' || b.style === 'circuit') {
    const rounds = Math.max(...b.items.map(id => EX(id).sets || 3));
    for (let r = 0; r < rounds; r++) for (const id of b.items) { const en = d.entries[id]; if (en.sets && en.sets[r] === null && r < en.sets.length) return { id, r }; }
    return null;
  }
  for (const id of b.items) {
    const en = d.entries[id], e = EX(id);
    if (e.kind === 'task' && !en.done) return { id };
    if (e.kind === 'hold') { const i = en.holds.indexOf(false); if (i >= 0) return { id, r: i }; }
  }
  return null;
}
function nextUp() { // continue in the block you last worked in, then the blocks after it, then any skipped earlier
  const d = S.draft; if (!d) return null;
  const bl = P.sessions[d.session].blocks, c = Math.min(d.cursor || 0, bl.length - 1);
  for (let k = 0; k < bl.length; k++) { const n = nextInBlock(bl[(c + k) % bl.length], d); if (n) return n; }
  return null;
}
function touch(id) { const d = S.draft; d.cursor = P.sessions[d.session].blocks.findIndex(b => b.items.includes(id)); }
function doneCount() {
  let tot = 0, got = 0; const d = S.draft;
  for (const id in d.entries) {
    const e = EX(id), en = d.entries[id];
    if (e.kind === 'task') { tot++; got += en.done ? 1 : 0; }
    else if (e.kind === 'hold') { tot += en.holds.length; got += en.holds.filter(Boolean).length; }
    else { tot += en.sets.length; got += en.sets.filter(x => x != null).length; }
  }
  return [got, tot];
}
function finishWorkout() {
  const d = S.draft; if (!d) return;
  const msgs = [];
  for (const id in d.entries) { const e = EX(id); if (e.kind !== 'task') msgs.push(...applyProgress(id, d.entries[id])); }
  const log = { id: d.id, date: d.date, session: d.session, startedAt: d.startedAt, finishedAt: Date.now(), entries: {} };
  for (const id in d.entries) {
    const e = EX(id), en = d.entries[id];
    if (e.kind === 'task') { if (en.done) log.entries[id] = { done: true }; continue; }
    const r = rungOf(id, en);
    if (e.kind === 'hold') { if (en.holds.some(Boolean)) log.entries[id] = { rung: en.rung, rungName: r.name, level: en.level, holds: en.holds.filter(Boolean).length, easy: en.easy }; continue; }
    if (en.sets.some(x => x != null)) log.entries[id] = { rung: en.rung, alt: en.alt, rungName: r.name, load: en.load, unit: r.load ? r.load.unit : null, type: r.type || e.type, sets: en.sets };
  }
  if (d.session === expectedSession()) S.queueIndex++;
  S.logs.push(log); S.draft = null; save(); wake(false); stopTimer();
  render(); celebrate(msgs, log);
}

/* ---------------- timer (rest / work) ---------------- */
let T = null, tickH = null, audio = null;
function beep(times = 2) {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    for (let i = 0; i < times; i++) {
      const o = audio.createOscillator(), g = audio.createGain(), t0 = audio.currentTime + i * 0.28;
      o.type = 'sine'; o.frequency.value = 880; g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.35, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22);
      o.connect(g).connect(audio.destination); o.start(t0); o.stop(t0 + 0.25);
    }
  } catch {}
  if (navigator.vibrate) navigator.vibrate([180, 80, 180]);
}
function unlockAudio() { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); } catch {} }
function startTimer(o) { unlockAudio(); T = Object.assign({ endAt: Date.now() + o.seconds * 1000, total: o.seconds }, o); clearInterval(tickH); tickH = setInterval(tickTimer, 250); tickTimer(); }
function stopTimer() { T = null; clearInterval(tickH); $('#timer').hidden = true; }
function tickTimer() {
  const el = $('#timer'); if (!T) { el.hidden = true; return; }
  const left = (T.endAt - Date.now()) / 1000;
  if (left <= 0) { const t = T; stopTimer(); beep(t.kind === 'work' ? 3 : 2); t.onDone && t.onDone(); return; }
  const C = 2 * Math.PI * 25, frac = Math.max(0, left / T.total);
  el.hidden = false; el.className = T.kind === 'work' ? 'go' : '';
  el.innerHTML = `<div class="ring"><svg width="58" height="58"><circle cx="29" cy="29" r="25" fill="none" stroke="rgba(255,255,255,.18)" stroke-width="5"/>
    <circle cx="29" cy="29" r="25" fill="none" stroke="${T.kind === 'work' ? '#fff' : '#F6B5C9'}" stroke-width="5" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - frac)}"/></svg><b>${mmss(left)}</b></div>
    <div class="tt"><div class="k">${T.kind === 'work' ? 'Go go go' : 'Rest'}</div><div class="n">${esc(T.label)}</div></div>
    ${T.kind === 'rest' ? '<button data-act="t-add">+15</button>' : ''}<button data-act="t-skip">${T.kind === 'work' ? 'Stop' : 'Skip'}</button>`;
}

/* ---------------- wake lock ---------------- */
let lock = null;
async function wake(on) { try { if (on && 'wakeLock' in navigator) lock = await navigator.wakeLock.request('screen'); else if (lock) { lock.release(); lock = null; } } catch {} }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { if (S.draft) wake(true); tickTimer(); } });

/* ---------------- media ---------------- */
function mediaHTML(m, big) {
  if (!m || !m.frames || !m.frames.length) return `<div class="media gap"><div><img class="gapcat" src="${esc(catSrc())}" alt=""><div class="small"><b>No picture yet</b></div><div class="tiny muted">${esc(m && m.note || 'Follow the description below.')}</div></div></div>`;
  return `<div class="media" data-frames="${m.frames.length}" data-act="media">
    ${m.frames.map((f, i) => `<img src="${esc(f)}" alt="" class="${i ? '' : 'on'}" loading="lazy" decoding="async">`).join('')}
    ${m.match === 'close' ? '<span class="badge close">Close match</span>' : ''}</div>`;
}
const mediaNote = m => m && m.match === 'close' && m.note ? `<div class="media-note">${esc(m.note)}</div>` : (m && m.match === 'exact' && m.note ? `<div class="cue">💡 ${esc(m.note)}</div>` : '');
setInterval(() => {
  $$('.media[data-frames]').forEach(el => {
    if (el.dataset.paused || +el.dataset.frames < 2) return;
    const imgs = $$('img', el), i = imgs.findIndex(x => x.classList.contains('on'));
    imgs[i].classList.remove('on'); imgs[(i + 1) % imgs.length].classList.add('on');
  });
}, 1300);

/* ---------------- the character (pet) ----------------
   Power is recomputed from the logs every time, so editing or deleting a log just works.
   Tuning numbers live in plan.json under "pet". */
const PET = () => P.pet || { name: 'Creature', start: 50, workout: 10, streakBonus: 2, streakBonusMax: 10, altActivity: 4, restDaysPerWeek: 3, skip: 6, skipEscalate: 4, skipMax: 20, stages: [{ min: 0, id: 'okay', label: 'Okay' }], altActivities: ['Other'] };
const petName = () => S.settings.petName || PET().name;
const monday = d => addDays(d, -((parse(d).getDay() + 6) % 7));
function petState(logs = S.logs) {
  const c = PET(), t = today();
  const first = logs.reduce((m, l) => l.date < m ? l.date : m, S.startDate || t);
  let power = c.start, streak = 0, best = 0, miss = 0, restLeft = 0, lastSkip = null;
  const byDay = {}; logs.forEach(l => (byDay[l.date] = byDay[l.date] || []).push(l));
  const clamp = v => Math.max(0, Math.min(100, v));
  for (let d = first; d <= t; d = addDays(d, 1)) {
    if (d === first || d === monday(d)) { // new week: rest allowance (partial first week gets a fair share)
      const left = 7 - diffDays(monday(d), d), sessions = 7 - c.restDaysPerWeek;
      restLeft = left - Math.ceil(sessions * left / 7);
    }
    const l = byDay[d] || [], full = l.filter(isWorkout).length, alt = l.some(x => !isWorkout(x));
    if (full) { for (let i = 0; i < Math.min(full, 2); i++) { streak++; power = clamp(power + c.workout + Math.min(c.streakBonusMax, c.streakBonus * (streak - 1))); } miss = 0; }
    else if (alt) { if (power < (c.altCap ?? 60)) power = Math.min(c.altCap ?? 60, power + c.altActivity); miss = 0; }
    else if (d < t) {
      if (restLeft > 0) restLeft--;
      else { miss++; streak = 0; lastSkip = d; power = clamp(power - Math.min(c.skipMax, c.skip + c.skipEscalate * (miss - 1))); }
    }
    best = Math.max(best, streak);
  }
  const stage = c.stages.find(s => power >= s.min) || c.stages[c.stages.length - 1];
  return { power: Math.round(power), streak, best, restLeft, stage, lastSkip };
}
function creatureSVG(stageId, size = 132) {
  const st = { mighty: { k: 1.06, fill: '#fff' }, strong: { k: 1.03, fill: '#fff' }, okay: { k: 1, fill: '#fff' }, weak: { k: .93, fill: '#F4EEF1', droop: 28 }, exhausted: { k: .88, fill: '#E4DDE2', squash: .84, droop: 62 } }[stageId] || { k: 1, fill: '#fff' };
  const sy = st.squash || 1, sad = !!st.droop, ink = '#4A3540', eye = '#2E2228';
  const band = (stageId === 'strong' || stageId === 'mighty') ? `<path d="M44 84 Q100 70 156 84 L154 96 Q100 82 46 96 Z" fill="#E8839F" stroke="${ink}" stroke-width="3" stroke-linejoin="round"/><path d="M152 88 l16 -8 -2 14 z M152 92 l14 8 -14 4 z" fill="#E8839F" stroke="${ink}" stroke-width="2.5" stroke-linejoin="round"/>` : '';
  const arms = stageId === 'mighty' ? `<g fill="#fff" stroke="${ink}" stroke-width="3.5"><path d="M42 152 Q14 152 12 128 Q12 112 26 116 Q30 128 40 132"/><path d="M158 152 Q186 152 188 128 Q188 112 174 116 Q170 128 160 132"/><circle cx="18" cy="116" r="8"/><circle cx="182" cy="116" r="8"/></g><g fill="#FFD66E" stroke="${ink}" stroke-width="1.6" stroke-linejoin="round"><path d="M24 60 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3z"/><path d="M176 52 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2z"/></g>` : '';
  // happy stages: one outline with pointy ears. Sad stages: ears drawn separately so they can droop.
  const body = sad
    ? `<g fill="${st.fill}" stroke="${ink}" stroke-width="4" stroke-linejoin="round"><path transform="rotate(${-st.droop} 66 64)" d="M50 74 L58 30 Q60 26 64 29 L90 56 Z"/><path transform="rotate(${st.droop} 134 64)" d="M150 74 L142 30 Q140 26 136 29 L110 56 Z"/>
       <path d="M52 66 Q100 46 148 66 Q170 90 168 124 Q164 176 100 178 Q36 176 32 124 Q30 90 52 66 Z"/></g>`
    : `<path d="M52 66 L58 30 Q60 26 64 29 L86 50 Q100 46 114 50 L136 29 Q140 26 142 30 L148 66 Q170 90 168 124 Q164 176 100 178 Q36 176 32 124 Q30 90 52 66 Z" fill="${st.fill}" stroke="${ink}" stroke-width="4" stroke-linejoin="round"/>`;
  const eyes = sad
    ? `<ellipse cx="76" cy="116" rx="6.5" ry="8" fill="${eye}"/><ellipse cx="124" cy="116" rx="6.5" ry="8" fill="${eye}"/><circle cx="78.5" cy="112.5" r="2.4" fill="#fff"/><circle cx="126.5" cy="112.5" r="2.4" fill="#fff"/>
       <path d="M62 101 L86 93 M138 101 L114 93" stroke="${eye}" stroke-width="3.2" stroke-linecap="round"/>`
    : `<ellipse cx="76" cy="114" rx="5.5" ry="7" fill="${eye}"/><ellipse cx="124" cy="114" rx="5.5" ry="7" fill="${eye}"/>`;
  const cheekOp = stageId === 'exhausted' ? .3 : stageId === 'weak' ? .6 : 1;
  const mouth = stageId === 'exhausted' ? `<path d="M88 144 Q92 136 96 140 Q100 134 104 140 Q108 136 112 144" fill="none" stroke="${eye}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`
    : stageId === 'weak' ? `<path d="M91 140 Q100 131 109 140" fill="none" stroke="${eye}" stroke-width="3" stroke-linecap="round"/>`
    : `<path d="M94 126 Q97 130 100 126 Q103 130 106 126" fill="none" stroke="${eye}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`;
  const tear = (x, y, cls) => `<path class="${cls}" d="M${x} ${y} Q${x + 6} ${y + 10} ${x} ${y + 14} Q${x - 6} ${y + 10} ${x} ${y} Z" fill="#9FD3F2" stroke="${ink}" stroke-width="2" stroke-linejoin="round"/>`;
  const tears = stageId === 'weak' ? tear(70, 126, 'tear')
    : stageId === 'exhausted' ? `<path d="M72 124 Q66 146 70 170 M128 124 Q134 146 130 170" fill="none" stroke="#9FD3F2" stroke-width="7" stroke-linecap="round" opacity=".9"/>${tear(70, 128, 'tear')}${tear(130, 128, 'tear late')}` : '';
  const puddle = stageId === 'exhausted' ? `<ellipse cx="100" cy="188" rx="74" ry="9" fill="#BFE3F7" stroke="${ink}" stroke-width="2" opacity=".85"/>` : '';
  const cloud = stageId === 'exhausted' ? `<g transform="translate(0 26)"><g class="rain"><path d="M64 26 Q64 10 82 12 Q90 0 106 6 Q122 0 128 16 Q142 16 140 30 Q102 36 64 26 Z" fill="#C9C2CC" stroke="${ink}" stroke-width="2.5" stroke-linejoin="round"/>
      <g stroke="#9FD3F2" stroke-width="3" stroke-linecap="round"><path class="drop" d="M78 38 l-3 8"/><path class="drop late" d="M100 38 l-3 8"/><path class="drop" d="M122 38 l-3 8"/></g></g></g>` : '';
  return `<svg viewBox="0 0 200 200" width="${size}" height="${size}" role="img" aria-label="${esc(petName())}, ${stageId}" class="creature ${stageId}">
    ${puddle || `<ellipse cx="100" cy="186" rx="${56 * st.k}" ry="6" fill="#F3BACB" opacity=".55"/>`}
    <g transform="translate(100 186) scale(${st.k} ${st.k * sy}) translate(-100 -186)">${arms}${body}
      ${band}${eyes}
      <ellipse cx="62" cy="132" rx="10" ry="5.5" fill="#FFB8CB" opacity="${cheekOp}"/><ellipse cx="138" cy="132" rx="10" ry="5.5" fill="#FFB8CB" opacity="${cheekOp}"/>
      ${mouth}${tears}</g>${cloud}</svg>`;
}
function catHTML(ps) { return S.settings.catPhoto ? `<img src="${esc(catSrc())}" alt="Cat">` : creatureSVG((ps || petState()).stage.id); }
function petCard(ps) {
  const c = PET(), msg = { mighty: 'is MIGHTY. Look at those arms.', strong: 'is feeling strong!', okay: 'is doing okay.', weak: 'is getting weak and sad. Feed it a workout?', exhausted: 'is exhausted and crying. It needs you!' }[ps.stage.id] || '';
  return `<div class="card"><div class="between"><div><h3>${esc(petName())} ${esc(msg)}</h3>
      <div class="small muted" style="margin-top:2px">${ps.streak ? `🔥 ${ps.streak} workout streak · ` : ''}${ps.restLeft} rest day${ps.restLeft === 1 ? '' : 's'} left this week</div></div><span class="pill">${esc(ps.stage.label)}</span></div>
    <div class="prog-bar" style="height:10px;margin-top:10px"><i style="width:${ps.power}%"></i></div>
    <div class="between" style="margin-top:10px"><span class="tiny muted">Power ${ps.power}/100</span><button class="btn ghost small" data-act="alt-open">+ Log other activity</button></div></div>`;
}
function altSheet() {
  const acts = PET().altActivities;
  openSheet(`<div class="grab"></div><h2>Other activity</h2><p class="sub">Not a plan workout, but it keeps ${esc(petName())} barely fed (and your streak alive).</p>
    <div class="field-l">What did you do?</div><div class="chips" id="alt-acts">${acts.map((a, i) => `<button class="chip ${i ? '' : 'on'}" data-act="alt-pick" data-v="${esc(a)}">${esc(a)}</button>`).join('')}</div>
    <div class="field-l">Minutes (optional)</div><div class="num-row" style="margin:4px 0"><button data-act="num" data-d="-5">−</button><div class="big-num" id="num" style="font-size:40px">30</div><button data-act="num" data-d="5">+</button></div>
    <div class="field-l">When</div><div class="chips">${[0, 1, 2].map(i => `<button class="chip ${i ? '' : 'on'}" data-act="alt-day" data-v="${addDays(today(), -i)}">${i === 0 ? 'Today' : i === 1 ? 'Yesterday' : fmtDate(addDays(today(), -2))}</button>`).join('')}</div>
    <button class="btn sage" style="margin-top:16px" data-act="alt-save">Save</button>`, { num: 30, act: acts[0], day: today() });
}

/* ---------------- creature talk ----------------
   Everything here is computed on the phone from the clock, the calendar and
   your own logs. No internet, no location. */
const MOON_REF = Date.UTC(2000, 0, 6, 18, 14), MOON_LEN = 29.530588853;
const moonPhase = (d = new Date()) => (((d - MOON_REF) / 86400000 / MOON_LEN) % 1 + 1) % 1; // 0 new, .5 full
function thanksgiving(y) { const d = new Date(y, 10, 1); return 1 + ((4 - d.getDay() + 7) % 7) + 21; }
const pickOne = a => a[Math.floor(Math.random() * a.length)];
function talkPools() {
  const now = new Date(), h = now.getHours(), m = now.getMonth(), dt = now.getDate(), dow = now.getDay(), t = today();
  const ps = petState(), st = todayStatus(), stage = ps.stage.id;
  const time = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const lastW = S.logs.filter(isWorkout).reduce((x, l) => l.date > x ? l.date : x, '');
  const since = lastW ? diffDays(lastW, t) : null;
  const together = S.startDate ? Math.max(0, diffDays(S.startDate, t)) : 0;
  const status = [], world = [], special = [];

  // how the creature feels
  if (stage === 'exhausted') status.push('I’m so tired… please don’t forget about me 😢', 'I can’t really feel my paws anymore…', 'It’s cold and rainy over here.', 'I’ll still be here. Waiting. Always.', 'Even a short walk would help me so much…', 'I dreamt we lifted together. It was nice. Then I woke up.', 'Is it something I did? 🥺', 'I keep the light on for you.');
  else if (stage === 'weak') status.push('I’m feeling a little wobbly…', 'My tummy is rumbly. A workout would help…', 'I saved you a spot on the mat.', 'I keep looking at the door, waiting for you.', 'Did you forget about me? 🥺', 'I tried a push-up alone. It didn’t go well.');
  else if (stage === 'okay') status.push('I’m doing okay! A workout would make me strong 🐾', 'Feed me reps, please 🍣', ...CAT_LINES);
  else if (stage === 'strong') status.push('I feel strong today! Thank you 💕', 'Look how fluffy I am when I’m healthy ✨', ...CAT_LINES);
  else status.push('Look at these ARMS 💪', 'I could lift a whole fish!', 'I’m the strongest creature in the world, because of you.', ...CAT_LINES);
  if (since != null && since >= 3 && (stage === 'weak' || stage === 'exhausted')) status.push(`It’s been ${since} days since we trained. I counted every one.`, `${since} days… I miss you.`);
  if (ps.streak >= 3) status.push(`${ps.streak} workouts in a row! I’m glowing ✨`);
  if (st.done.length) status.push('We did it today! I feel stronger already 💪', 'Best day ever. Nap time now 😴', 'Thank you for feeding me today 💕');
  else if (st.blocked) status.push('Rest day. Muscles grow while we nap 💤', 'Stretch with me? Slow and cozy.');
  const pd = S.period.days[t];
  if (pd && isPeriodFlow(pd.flow)) status.push('Period day. Be gentle with yourself, I’m right here 🌸', 'Heating pad and snacks? I’ll keep you company 🍫');

  // the real world
  if (h < 5) world.push(`Shh, it’s ${time}. Shouldn’t we be asleep? 🌙`, 'Midnight snack? I won’t tell.');
  else if (h < 9) world.push('Early bird! The world is still quiet ☀️', `It’s ${time}. Good morning, sleepy head.`);
  else if (h < 12) world.push('Morning! Did you drink some water yet? 💧', 'Breakfast was good, right? Protein! 🍳');
  else if (h < 14) world.push('Lunch time! Feed us both 🍙', `It’s ${time}. Halfway through the day!`);
  else if (h < 17) world.push('Afternoon slump? A few stretches help.', 'Is it nap o’clock yet? 😴');
  else if (h < 21) world.push('Evening! Perfect time to lift.', `It’s ${time}. What did you have for dinner?`);
  else world.push('Getting late. Wind down with a stretch? 🌙', 'Bedtime soon. Sleep is when we get strong.');
  if (dow === 1) world.push('Monday! Fresh week, fresh gains.');
  if (dow === 5) world.push('It’s Friday!! 🎉');
  if (dow === 0 || dow === 6) world.push('Weekend! Let’s do something fun.');
  if (m === 11 || m <= 1) world.push('Brr, it’s winter. Cozy socks on? 🧦', 'It gets dark so early. I’m extra sleepy.', 'I want to curl up under a blanket with you.');
  else if (m <= 4) world.push('Spring! Everything smells like flowers 🌷', 'The days are getting longer ☀️');
  else if (m <= 7) world.push('Summer sun! Stay hydrated ☀️', 'Too hot to be this fluffy 🥵');
  else world.push('Crunchy leaf season 🍂', 'Sweater weather! My favorite.');
  const mp = moonPhase(now), night = h >= 17 || h < 5;
  if (night && Math.abs(mp - .5) < .035) special.push('It’s a full moon tonight! Go look 🌕');
  else if (night && (mp < .035 || mp > .965)) special.push('New moon tonight. Perfect for stargazing ✨');
  else if (night) world.push(mp < .5 ? 'The moon is growing tonight 🌒' : 'The moon is shrinking tonight 🌘');

  // special days (fixed dates)
  const md = `${m + 1}-${dt}`;
  const days = { '1-1': 'Happy New Year! 🎆 Let’s get strong together this year.', '2-14': 'Happy Valentine’s Day! I love you 💕', '3-17': 'Happy St. Patrick’s Day! 🍀', '10-31': 'Happy Halloween! I’m dressed as a cat 🎃', '12-24': 'It’s Christmas Eve! ✨', '12-25': 'Merry Christmas! 🎄 You’re my favorite present.', '12-31': 'Last day of the year! We made it.' };
  if (days[md]) special.push(days[md]);
  if (m === 10 && dt === thanksgiving(now.getFullYear())) special.push('Happy Thanksgiving! I’m thankful for you 🦃');
  if (m === 11 && dt < 24) special.push(`Only ${25 - dt} sleeps till Christmas! 🎄`);
  if (together === 0) special.push(`Hi! I’m ${petName()}. I get strong when you work out 🐾`);
  else if (together % 100 === 0 || together === 30 || together % 365 === 0 || (together < 30 && together % 7 === 0)) special.push(`We’ve been together ${together} days! 💕`);
  return { status, world, special, sad: stage === 'weak' || stage === 'exhausted' };
}
let speech = { text: '', key: '' };
function creatureLine(fresh) {
  const p = talkPools(), key = petState().stage.id + (todayStatus().done.length ? '+' : '');
  if (!fresh && speech.text && speech.key === key) return speech.text;
  let pool = p.special.length && Math.random() < (p.sad ? .2 : .5) ? p.special : Math.random() < (p.sad ? .75 : .5) ? p.status : p.world;
  if (pool.length > 1) pool = pool.filter(x => x !== speech.text);
  speech = { text: pickOne(pool.length ? pool : p.status), key };
  return speech.text;
}
function sayNew() { const el = $('#speech'); if (!el) return; el.classList.add('fade'); setTimeout(() => { el.textContent = creatureLine(true); el.classList.remove('fade'); }, 250); }
setInterval(() => { if (P && tab === 'today' && !S.draft && document.visibilityState === 'visible' && Math.random() < .4) sayNew(); }, 20000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && P && tab === 'today' && !S.draft) { speech.text = ''; render(); } });

/* ---------------- views ---------------- */
const ICON_GEAR = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';
const ICON_X = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';

function render() {
  document.body.classList.toggle('in-workout', !!S.draft);
  $$('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  const y = window.scrollY;
  try { $('#view').innerHTML = S.draft ? viewWorkout() : ({ today: viewToday, calendar: viewCalendar, progress: viewProgress, cycle: viewCycle }[tab])(); }
  catch (err) { // never leave a blank screen: offer a way out
    console.error(err);
    $('#view').innerHTML = `<div class="card" style="margin-top:40px"><h2>Something went wrong</h2><p class="small muted" style="margin:8px 0 14px">Your saved data could not be shown. Save a backup first, then erase to start fresh.</p>
      <div class="btn-row"><button class="btn small" data-act="export">Save a backup</button><button class="btn danger small" data-act="reset">Erase all data</button></div></div>`;
  }
  window.scrollTo(0, y);
}

function greeting() { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; }
function sessionStyle(s) { return s === 'stretch' ? 'lav' : ''; }

function viewToday() {
  const st = todayStatus(), t = today(), ps = petState();
  const exp = st.exp, ses = P.sessions[exp];
  let hero;
  const photo = S.settings.catPhoto ? ' photo' : '';
  if (st.done.length) {
    const names = st.done.map(sTitle).join(' + ');
    hero = `<div class="hero rest"><div class="kicker">Today</div><button class="cat-btn${photo}" data-act="cat-pet" aria-label="Pet the cat">${catHTML(ps)}</button>
      <h2>All done! 🎉</h2><p class="sub">${esc(names)} logged. Next time: <b>${esc(ses.title)}</b>.</p>
      <div class="speech" id="speech" data-act="say">${esc(creatureLine())}</div>
      <div class="btn-row" style="margin-top:14px"><button class="btn ghost small" data-act="start" data-s="${exp}">Do ${esc(ses.title.toLowerCase())} anyway</button></div></div>`;
  } else if (st.blocked) {
    const opt = (P.schedule.optional || [])[0];
    hero = `<div class="hero rest"><div class="kicker">Rest day suggested</div><button class="cat-btn${photo}" data-act="cat-pet" aria-label="Pet the cat">${catHTML(ps)}</button>
      <h2>Rest or stretch 💤</h2><p class="sub">You did ${esc(ses.title.toLowerCase())} yesterday. Leave a day between strength days.</p>
      <div class="speech" id="speech" data-act="say">${esc(creatureLine())}</div>
      <div style="margin-top:14px;display:grid;gap:10px">${opt ? `<button class="btn lav" data-act="start" data-s="${opt}">Optional ${esc(P.sessions[opt].title.toLowerCase())}</button>` : ''}
      <button class="btn ghost" data-act="start" data-s="${exp}">Start ${esc(ses.title.toLowerCase())} anyway</button></div></div>`;
  } else {
    hero = `<div class="hero ${exp === 'stretch' ? 'stretch' : ''}"><div class="kicker">Up next</div>
      <button class="cat-btn${photo}" data-act="start" data-s="${exp}" aria-label="Start ${esc(ses.title)}">${catHTML(ps)}<span class="tap">Start!</span></button>
      <h2>${esc(ses.title)}</h2><p class="sub">About ${ses.minutes} min · ${sessionBlurb(exp)}</p>
      <div class="speech" id="speech" data-act="say">${esc(creatureLine())}</div>
      <div style="margin-top:14px"><button class="btn ${sessionStyle(exp)}" data-act="start" data-s="${exp}">Start ${esc(ses.title.toLowerCase())}</button></div></div>`;
  }
  const cyc = cycleInfo();
  const cycCard = `<button class="card soft between" style="width:100%;text-align:left" data-act="tab" data-t="cycle">
      <div class="row"><span style="font-size:26px">🌸</span><div><div style="font-weight:800">${cyc.lastStart ? `Cycle day ${cyc.day}` : 'Cycle tracker'}</div>
      <div class="small muted">${cyc.lastStart ? (cyc.daysToNext > 0 ? `Period in about ${cyc.daysToNext} day${cyc.daysToNext === 1 ? '' : 's'}` : cyc.daysToNext === 0 ? 'Period expected today' : `Period ${-cyc.daysToNext} day${cyc.daysToNext === -1 ? '' : 's'} late (estimate)`) : 'Log your first period day'}</div></div></div><span class="pill rose">Log</span></button>`;
  const wk = weekStrip();
  return `<div class="top"><div><div class="sub">${fmtDate(today())}</div><h1>${greeting()} ✨</h1></div><button class="icon-btn" data-act="settings" aria-label="Settings">${ICON_GEAR}</button></div>
    ${hero}${petCard(ps)}${wk}${cycCard}
    <div class="card"><div class="between"><h3>The plan</h3><button class="link small" data-act="rules">How it works</button></div>
      <p class="small muted" style="margin-top:6px">Cycle: ${P.schedule.cycle.map(s => P.sessions[s].title).join(' → ')}. ${esc(P.schedule.note)}</p></div>`;
}
function sessionBlurb(s) {
  const b = P.sessions[s].blocks; return b.map(x => x.title).join(', ');
}
function weekStrip() {
  const t = today(), d = parse(t), mon = addDays(t, -((d.getDay() + 6) % 7));
  let cells = '';
  for (let i = 0; i < 7; i++) {
    const day = addDays(mon, i), l = logsOn(day), pd = S.period.days[day];
    const dots = l.map(x => `<i class="${x.session === 'stretch' ? 'f' : x.session === 'alt' ? 'a' : 's'}"></i>`).join('') + (pd && isPeriodFlow(pd.flow) ? '<i class="p"></i>' : '');
    cells += `<button class="day ${day === t ? 'today' : ''}" data-act="day" data-d="${day}" style="aspect-ratio:auto;padding:6px 0"><span class="tiny muted">${DOW[i][0]}</span>${parse(day).getDate()}<span class="dots">${dots}</span></button>`;
  }
  return `<div class="card" style="padding:12px"><div class="cal">${cells}</div></div>`;
}

/* workout view */
function viewWorkout() {
  const d = S.draft, ses = P.sessions[d.session], nu = nextUp(), [g, t] = doneCount();
  let html = `<div class="wk-head"><div class="between"><div><div class="kicker">${fmtDate(d.date)}</div><h1>${esc(ses.title)}</h1></div>
     <div class="row"><button class="icon-btn" data-act="quit" aria-label="Close workout">${ICON_X}</button></div></div>
     <div class="prog-bar"><i style="width:${t ? Math.round(100 * g / t) : 0}%"></i></div></div>`;
  for (const b of ses.blocks) {
    html += `<div class="block-title"><h2>${esc(b.title)}</h2>${b.subtitle ? `<div class="small muted">${esc(b.subtitle)}</div>` : ''}</div>`;
    if (b.style === 'checklist') html += `<div class="ex">${b.items.map(id => taskRow(id, d.entries[id], nu)).join('')}</div>`;
    else html += b.items.map(id => EX(id).kind === 'task' ? `<div class="ex">${taskRow(id, d.entries[id], nu)}</div>` : EX(id).kind === 'hold' ? holdCard(id, d.entries[id], nu) : ladderCard(id, d.entries[id], nu, b)).join('');
  }
  html += `<div style="margin-top:22px;display:grid;gap:10px"><button class="btn sage" data-act="finish">Finish & save workout</button>
     <p class="tiny muted" style="text-align:center">Your progress is saved as you go, even if you close the app.</p></div>`;
  return html;
}
function taskRow(id, en, nu) {
  const e = EX(id), open = openTasks.has(id), isNext = nu && nu.id === id;
  const amt = e.seconds ? `${mmss(e.seconds)}${e.seconds >= 60 ? ' min' : ' s'}` : e.count || '';
  return `<div class="task ${en.done ? 'done' : ''}" style="${isNext ? 'background:var(--pink-50)' : ''}">
      <button class="check" data-act="task-toggle" data-id="${id}" aria-label="Done">${en.done ? '✓' : ''}</button>
      <button style="text-align:left;flex:1" data-act="task-open" data-id="${id}"><div class="t-name">${esc(e.name)}</div><div class="t-amt">${esc(amt)}</div></button>
      <button class="more" data-act="task-open" data-id="${id}">${open ? 'Hide' : 'Show me'}</button></div>
    ${open ? `<div class="task-detail">${mediaHTML(e.media)}${mediaNote(e.media)}<p class="cue">${esc(e.cue)}</p>
      ${e.seconds ? `<button class="btn small" style="margin-top:10px" data-act="task-timer" data-id="${id}">▶ Start ${mmss(e.seconds)}${e.seconds >= 60 ? ' min' : ' s'} timer</button>` : ''}</div>` : ''}`;
}
function rungChips(id, en) {
  const e = EX(id);
  if (e.rungs.length < 2 && !(e.alternatives || []).length) return '';
  return `<div class="rungs" role="tablist">${e.rungs.map((r, i) => `<button class="rung ${!en.alt && en.rung === i ? 'on' : ''}" data-act="rung" data-id="${id}" data-i="${i}" aria-label="Rung ${i + 1}: ${esc(r.name)}">${i + 1}</button>`).join('')}
    ${(e.alternatives || []).map(a => `<button class="rung alt ${en.alt === a.id ? 'on' : ''}" data-act="alt" data-id="${id}" data-a="${a.id}">Swap</button>`).join('')}</div>`;
}
function ladderCard(id, en, nu, b) {
  const e = EX(id), r = rungOf(id, en), type = r.type || e.type, t = targetFor(id, en);
  const isNext = nu && nu.id === id, allDone = en.sets.every(x => x != null);
  const lbl = e.group || '';
  const L = r.load;
  const loadUI = L ? `<div class="stepper"><span class="lbl">${esc(L.label)}${L.optional ? ' (optional)' : ''}</span>
      <button data-act="load" data-id="${id}" data-d="-1" aria-label="Less">−</button><span class="val">${en.load == null ? '—' : en.load} <span class="tiny muted">${esc(L.unit)}</span></span>
      <button data-act="load" data-id="${id}" data-d="1" aria-label="More">+</button></div>` : '';
  const tgt = type === 'time' ? `${e.sets} × ${t.seconds} s` : `${e.sets} × ${t.reps}${e.perSide ? ' per side' : ''}`;
  const sets = en.sets.map((v, i) => {
    const cur = isNext && nu.r === i, goal = type === 'time' ? t.seconds : t.reps;
    const cls = v == null ? (cur ? 'cur' : '') : (v >= goal ? 'ok' : 'miss');
    return `<button class="set ${cls}" data-act="set" data-id="${id}" data-i="${i}"><b>${v == null ? (cur ? '▶' : '·') : v}</b><span>Set ${i + 1}${v != null && type === 'time' ? ' · s' : ''}</span></button>`;
  }).join('');
  return `<article class="ex ${isNext ? 'next' : ''} ${allDone ? 'done' : ''}" id="ex-${id}">${mediaHTML(r.media)}
    <div class="ex-body"><div class="ex-name"><span class="ex-tag">${lbl}</span>${esc(e.name)}</div>
    ${rungChips(id, en)}<div class="rung-name">${en.alt ? 'Swap: ' : `Rung ${en.rung + 1}: `}${esc(r.name)}</div>
    ${r.cue ? `<p class="cue">${esc(r.cue)}</p>` : ''}${mediaNote(r.media)}
    ${r.warmupSet ? `<p class="cue">🔥 ${esc(r.warmupSet)}</p>` : ''}${e.note && !en.alt && en.rung === 0 ? `<p class="cue">💡 ${esc(e.note)}</p>` : ''}
    ${loadUI}<div class="target">Today: ${tgt} <span class="muted small">· ${type === 'time' ? `build to ${r.seconds.max} s` : `range ${e.reps[0]}–${e.reps[1]}`}</span></div>
    <div class="sets">${sets}</div></div></article>`;
}
function holdCard(id, en, nu) {
  const e = EX(id), r = e.rungs[en.rung], isNext = nu && nu.id === id;
  const sides = e.perSide ? ['Left', 'Right'] : [''];
  const isTask = false;
  const bubbles = en.holds.map((v, i) => {
    const side = sides[i % sides.length], n = Math.floor(i / sides.length) + 1;
    const cur = isNext && nu.r === i;
    return `<button class="set ${v ? 'ok' : cur ? 'cur' : ''}" data-act="hold" data-id="${id}" data-i="${i}"><b>${v ? '✓' : cur ? '▶' : en.level}</b><span>${e.holds > 1 ? `Hold ${n}` : 'Hold'}${side ? ' · ' + side[0] : ''}</span></button>`;
  }).join('');
  const levels = e.levels ? `<div class="rungs">${e.levels.map(s => `<button class="rung ${en.level === s ? 'on' : ''}" data-act="level" data-id="${id}" data-s="${s}">${s} s</button>`).join('')}</div>` : '';
  const chips = e.rungs.length > 1 ? `<div class="rungs">${e.rungs.map((x, i) => `<button class="rung ${en.rung === i ? 'on' : ''}" data-act="hrung" data-id="${id}" data-i="${i}">${i + 1}</button>`).join('')}</div>` : '';
  return `<article class="ex ${isNext ? 'next' : ''} ${en.holds.every(Boolean) ? 'done' : ''}" id="ex-${id}">${mediaHTML(r.media)}
    <div class="ex-body"><div class="ex-name">${esc(r.name)}</div>${e.target ? `<div class="small muted">${esc(e.target)}${e.perSide ? ' · each side' : ''}</div>` : (e.perSide ? '<div class="small muted">Each side</div>' : '')}
    ${chips}${e.rungs.length > 1 ? `<div class="rung-name small muted">Rung ${en.rung + 1} of ${e.rungs.length}</div>` : ''}
    ${r.cue ? `<p class="cue">${esc(r.cue)}</p>` : ''}${mediaNote(r.media)}${levels}
    <div class="sets">${bubbles}</div>
    ${e.levels ? `<label class="easy"><input type="checkbox" data-act="easy" data-id="${id}" ${en.easy ? 'checked' : ''}> Felt easy (under 3/10), go longer next time</label>` : ''}</div></article>`;
}

/* calendar */
function viewCalendar() {
  const [y, m] = calMonth.split('-').map(Number), first = new Date(y, m - 1, 1);
  const startOff = (first.getDay() + 6) % 7, start = addDays(ymd(first), -startOff), t = today();
  const pr = predictions(4), cyc = cycleInfo();
  let cells = DOW.map(d => `<div class="dow">${d[0]}</div>`).join('');
  for (let i = 0; i < 42; i++) {
    const day = addDays(start, i), dd = parse(day); if (i >= 35 && dd.getMonth() !== m - 1) break;
    const l = logsOn(day), pd = S.period.days[day], isP = pd && isPeriodFlow(pd.flow);
    const cls = ['day', dd.getMonth() !== m - 1 ? 'out' : '', day === t ? 'today' : '', isP ? 'period' : (pr.period.has(day) ? 'pred' : (S.settings.fertility && pr.fertile.has(day) ? 'fert' : ''))].join(' ');
    const dots = l.map(x => `<i class="${x.session === 'stretch' ? 'f' : x.session === 'alt' ? 'a' : 's'}"></i>`).join('') + (pd && (pd.symptoms || []).length && !isP ? '<i class="p" style="opacity:.4"></i>' : '');
    cells += `<button class="${cls}" data-act="day" data-d="${day}">${dd.getDate()}<span class="dots">${dots}</span></button>`;
  }
  const monthLogs = S.logs.filter(l => l.date.startsWith(calMonth));
  return `<div class="top"><h1>Calendar</h1><button class="btn ghost small" data-act="cal-today">Today</button></div>
    <div class="card"><div class="cal-head"><button class="icon-btn" data-act="cal-prev" aria-label="Previous month"><svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg></button>
      <h2>${MONTHS[m - 1]} ${y}</h2><button class="icon-btn" data-act="cal-next" aria-label="Next month"><svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg></button></div>
      <div class="cal">${cells}</div>
      <div class="legend"><span><i style="background:var(--pink-500)"></i>Strength</span><span><i style="background:var(--lav-600)"></i>Stretch</span><span><i style="background:var(--sage-600)"></i>Other</span><span><i style="background:var(--rose-100);box-shadow:inset 0 0 0 1.5px var(--rose)"></i>Period</span><span><i style="border:1.5px dashed var(--rose)"></i>Predicted</span>${S.settings.fertility ? '<span><i style="background:var(--butter)"></i>Fertile (est.)</span>' : ''}</div></div>
    <div class="card"><h3>${MONTHS[m - 1]} so far</h3><div class="row" style="margin-top:10px;gap:8px">
      <div class="stat"><b>${monthLogs.filter(l => l.session === 'strength').length}</b><span>Strength</span></div>
      <div class="stat"><b>${monthLogs.filter(l => l.session === 'stretch').length}</b><span>Stretch</span></div>
      <div class="stat"><b>${monthLogs.filter(l => l.session === 'alt').length}</b><span>Other</span></div></div></div>
    <p class="tiny muted" style="text-align:center">Tap any day to see what you did or log your cycle.</p>`;
}
function streak() { // consecutive weeks (Mon-start) with >=1 workout, counting back from this week
  let n = 0, t = today(), mon = addDays(t, -((parse(t).getDay() + 6) % 7));
  const has = m => S.logs.some(l => l.date >= m && l.date <= addDays(m, 6));
  if (!has(mon)) mon = addDays(mon, -7);
  while (has(mon)) { n++; mon = addDays(mon, -7); }
  return n;
}
function daySheet(day) {
  const l = logsOn(day), pd = S.period.days[day] || {};
  const logs = l.length ? l.map(x => `<div class="card"><div class="between"><h3>${esc(sTitle(x))}</h3><span class="pill ${x.session === 'stretch' ? 'lav' : x.session === 'alt' ? 'sage' : ''}">${new Date(x.finishedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span></div>
      <div class="hist" style="margin-top:6px">${Object.entries(x.entries).filter(([id, v]) => EX(id) && EX(id).kind !== 'task').map(([id, v]) => `<div><b>${esc(EX(id).name)}</b> · ${esc(v.rungName)}${v.load != null ? ` · ${esc(v.load)} ${esc(v.unit || '')}` : ''} · ${v.sets ? v.sets.map(s => s == null ? '–' : esc(s)).join(', ') + (v.type === 'time' ? ' s' : '') : `${esc(v.holds)} × ${esc(v.level)} s${v.easy ? ' (easy)' : ''}`}</div>`).join('') || `<span class="muted">${x.session === 'alt' ? `${x.minutes ? esc(x.minutes) + ' min · ' : ''}keeps ${esc(petName())} fed` : 'Warm-up only'}</span>`}</div>
      <button class="btn danger small" style="margin-top:10px" data-act="del-log" data-id="${esc(x.id)}">Delete this workout</button></div>`).join('') : `<p class="muted small" style="margin-bottom:12px">No workout logged.</p>`;
  openSheet(`<div class="grab"></div><h2>${fmtDate(day)}</h2>${logs}<h3 style="margin:8px 0 2px">Cycle log</h3>${periodForm(day, pd)}`);
}

/* progress */
function viewProgress() {
  const strength = ['pullup', 'squat', 'dip', 'hinge', 'row', 'pushup', 'core', 'pallof', 'backext'].filter(id => P.exercises[id]);
  const holds = Object.keys(P.exercises).filter(id => EX(id).kind === 'hold' && !EX(id).fixed);
  const total = S.logs.length;
  const row = id => {
    const e = EX(id), p = S.progress[id] || {}, en = { rung: p.rung || 0, alt: p.alt || null };
    const r = e.kind === 'hold' ? e.rungs[p.rung || 0] : rungOf(id, en);
    const hist = S.logs.filter(l => l.entries[id]).slice(-8);
    const vals = hist.map(l => { const v = l.entries[id]; return v.sets ? v.sets.reduce((a, b) => a + (b || 0), 0) + (v.rung || 0) * 30 + (v.load || 0) : v.level + v.rung * 60; });
    const img = r.media && r.media.frames[0] ? `<img src="${r.media.frames[0]}" alt="">` : `<img src="${esc(catSrc())}" alt="" style="object-fit:contain">`;
    const sub = e.kind === 'hold' ? `Rung ${(p.rung || 0) + 1} · ${p.level || e.seconds} s holds` : `${p.alt ? 'Swap' : 'Rung ' + ((p.rung || 0) + 1)}${p.load != null && r.load ? ` · ${esc(p.load)} ${r.load.unit}` : ''}${p.lastSets ? ` · last ${p.lastSets.map(s => s ?? '–').join('/')}` : ''}`;
    return `<button class="pr-row" style="width:100%;text-align:left" data-act="ex-hist" data-id="${id}">${img}<div class="grow"><div style="font-weight:800">${esc(e.name)}</div>
      <div class="small muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(r.name)}</div><div class="tiny muted">${esc(sub)}</div></div>${spark(vals)}</button>`;
  };
  return `<div class="top"><h1>Progress</h1><span class="pill">${total} workout${total === 1 ? '' : 's'}</span></div>
    <div class="card"><h3>Strength ladders</h3><div style="margin-top:6px">${strength.map(row).join('')}</div></div>
    <div class="card"><h3>Stretch ladders</h3><div style="margin-top:6px">${holds.map(row).join('')}</div></div>
    <p class="tiny muted" style="text-align:center">Tap an exercise for its full history. The app moves you up automatically when you hit the top of the range.</p>`;
}
function spark(v) {
  if (v.length < 2) return '<svg class="spark"></svg>';
  const mn = Math.min(...v), mx = Math.max(...v), w = 72, h = 28;
  const pts = v.map((x, i) => `${(i / (v.length - 1)) * (w - 4) + 2},${h - 3 - ((x - mn) / ((mx - mn) || 1)) * (h - 6)}`).join(' ');
  return `<svg class="spark" viewBox="0 0 ${w} ${h}"><polyline points="${pts}" fill="none" stroke="#E8839F" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
function exHistSheet(id) {
  const e = EX(id), hist = S.logs.filter(l => l.entries[id]).slice().reverse();
  const opts = e.kind === 'hold' ? e.rungs.map((r, i) => `<option value="${i}" ${(S.progress[id]?.rung || 0) === i ? 'selected' : ''}>Rung ${i + 1}: ${esc(r.name)}</option>`).join('')
    : e.rungs.map((r, i) => `<option value="${i}" ${!(S.progress[id]?.alt) && (S.progress[id]?.rung || 0) === i ? 'selected' : ''}>Rung ${i + 1}: ${esc(r.name)}</option>`).join('');
  openSheet(`<div class="grab"></div><h2>${esc(e.name)}</h2>
    <div class="field-l">Current rung (used next workout)</div>
    <select data-act="set-rung" data-id="${id}" style="width:100%;padding:12px;border-radius:14px;border:1.5px solid var(--line);background:#fff;font-size:16px">${opts}</select>
    <div class="field-l">History</div>
    <div class="card hist">${hist.length ? hist.map(l => { const v = l.entries[id]; return `<div><b>${fmtDate(l.date)}</b> · ${esc(v.rungName)}${v.load != null ? ` · ${esc(v.load)} ${esc(v.unit || '')}` : ''} · ${v.sets ? v.sets.map(s => esc(s ?? '–')).join(', ') + (v.type === 'time' ? ' s' : '') : `${esc(v.holds)} × ${esc(v.level)} s`}</div>`; }).join('') : '<span class="muted">Nothing logged yet.</span>'}</div>`);
}

/* ---------------- cycle tracking ---------------- */
const FLOWS = [['spotting', 'Spotting'], ['light', 'Light'], ['medium', 'Medium'], ['heavy', 'Heavy']];
const SYMPTOMS = ['Cramps', 'Bloating', 'Headache', 'Tender breasts', 'Back pain', 'Acne', 'Fatigue', 'Cravings', 'Nausea', 'Trouble sleeping'];
const MOODS = ['Happy', 'Calm', 'Energetic', 'Sensitive', 'Irritable', 'Anxious', 'Sad', 'Low energy'];
const isPeriodFlow = f => f === 'light' || f === 'medium' || f === 'heavy';
function periodRuns() {
  const days = Object.keys(S.period.days).filter(d => isPeriodFlow(S.period.days[d].flow)).sort();
  const runs = [];
  for (const d of days) { const last = runs[runs.length - 1]; if (last && diffDays(last.end, d) <= 2) last.end = d; else runs.push({ start: d, end: d }); }
  return runs;
}
function cycleInfo() {
  const runs = periodRuns(), t = today();
  if (!runs.length) return { lastStart: null };
  const lens = []; for (let i = 1; i < runs.length; i++) { const L = diffDays(runs[i - 1].start, runs[i].start); if (L >= 15 && L <= 60) lens.push(L); }
  const recent = lens.slice(-6);
  const avg = recent.length ? Math.round(recent.reduce((a, b) => a + b, 0) / recent.length) : 28;
  const plens = runs.slice(-6).map(r => diffDays(r.start, r.end) + 1);
  const avgP = Math.max(3, Math.round(plens.reduce((a, b) => a + b, 0) / plens.length));
  const last = runs[runs.length - 1].start;
  const day = diffDays(last, t) + 1, next = addDays(last, avg);
  return { lastStart: last, day, avg, avgP, next, daysToNext: diffDays(t, next), cycles: lens.length, runs };
}
function predictions(n) {
  const c = cycleInfo(), period = new Set(), fertile = new Set();
  if (!c.lastStart) return { period, fertile };
  let start = c.next; const t = today();
  // if the predicted start has passed with nothing logged, keep showing it from today until logged
  if (diffDays(start, t) > 0 && diffDays(c.lastStart, t) < c.avg + 10) start = t;
  for (let k = 0; k < n; k++) {
    const s = addDays(start, k * c.avg);
    for (let i = 0; i < c.avgP; i++) period.add(addDays(s, i));
    const ov = addDays(s, -14); for (let i = -5; i <= 1; i++) fertile.add(addDays(ov, i));
  }
  if (c.day <= c.avg - 14 + 2) { const ov = addDays(c.lastStart, c.avg - 14); for (let i = -5; i <= 1; i++) fertile.add(addDays(ov, i)); }
  return { period, fertile };
}
function viewCycle() {
  const c = cycleInfo(), t = today(), pd = S.period.days[t] || {};
  const C = 2 * Math.PI * 82, frac = c.lastStart ? Math.min(1, c.day / c.avg) : 0;
  const ring = `<div class="ring-big"><svg width="190" height="190"><circle cx="95" cy="95" r="82" fill="none" stroke="var(--rose-100)" stroke-width="14"/>
     <circle cx="95" cy="95" r="82" fill="none" stroke="var(--rose)" stroke-width="14" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - frac)}"/></svg>
     <div class="c">${c.lastStart ? `<span>Cycle day</span><b>${c.day}</b><span>${c.daysToNext > 0 ? `period in ~${c.daysToNext} d` : c.daysToNext === 0 ? 'period due today' : `${-c.daysToNext} d late (est.)`}</span>` : `<img src="${esc(catSrc())}" alt="" style="width:90px;height:90px;border-radius:50%;object-fit:cover"><span>No cycle logged yet</span>`}</div></div>`;
  const stats = c.lastStart ? `<div class="row" style="gap:8px;margin-top:6px"><div class="stat"><b>${c.avg} d</b><span>${c.cycles ? 'Avg cycle' : 'Cycle (default)'}</span></div>
      <div class="stat"><b>${c.avgP} d</b><span>Avg period</span></div><div class="stat"><b>${fmtDate(c.next).replace(/^\w+ /, '')}</b><span>Next (est.)</span></div></div>` : '';
  const yd = S.period.days[addDays(t, -1)], ongoing = !!(yd && isPeriodFlow(yd.flow));
  const todayLogged = pd.flow || (pd.symptoms || []).length || (pd.mood || []).length || pd.note;
  return `<div class="top"><h1>Cycle</h1><span class="pill rose">Private · on this phone</span></div>
    <div class="card" style="text-align:center">${ring}${stats}
      <div class="btn-row" style="margin-top:14px">${isPeriodFlow(pd.flow) ? '' : `<button class="btn" style="background:var(--rose)" data-act="period-start">${ongoing ? 'Still on my period' : 'Period started today'}</button>`}
      <button class="btn ghost" data-act="day-log" data-d="${t}">${todayLogged ? 'Edit today' : 'Log today'}</button></div></div>
    ${fertileCard(c)}
    <div class="card"><h3>Recent days</h3><div class="cal" style="margin-top:8px">${recentDays()}</div><p class="tiny muted" style="margin-top:8px">Tap a day to add or change flow, symptoms, mood and notes.</p></div>
    ${c.runs && c.runs.length ? `<div class="card"><h3>Past periods</h3><div class="hist" style="margin-top:6px">${c.runs.slice().reverse().slice(0, 8).map((r, i, a) => `<div><b>${fmtDate(r.start)}</b> · ${diffDays(r.start, r.end) + 1} days${a[i + 1] ? ` · cycle ${diffDays(a[i + 1].start, r.start)} d` : ''}</div>`).join('')}</div></div>` : ''}
    <p class="tiny muted" style="text-align:center;padding:0 10px">Predictions are averages of your logged cycles and can be off by several days. Not for birth control or medical decisions.</p>`;
}
function fertileCard(c) {
  if (!S.settings.fertility || !c.lastStart) return '';
  const fs = [...predictions(1).fertile].sort().filter(d => d >= today());
  return fs.length ? `<div class="card soft"><div class="row"><span style="font-size:22px">🌼</span><div><b>Estimated fertile window</b><div class="small muted">${fmtDate(fs[0])} – ${fmtDate(fs[fs.length - 1])}. A rough calendar estimate only.</div></div></div></div>` : '';
}
function recentDays() {
  const t = today(); let h = '';
  for (let i = 13; i >= 0; i--) {
    const d = addDays(t, -i), pd = S.period.days[d], isP = pd && isPeriodFlow(pd.flow);
    const mark = pd ? (pd.flow === 'heavy' ? '●●●' : pd.flow === 'medium' ? '●●' : pd.flow === 'light' ? '●' : pd.flow === 'spotting' ? '·' : (pd.symptoms || pd.mood || []).length || pd.note ? '✎' : '') : '';
    h += `<button class="day ${isP ? 'period' : ''} ${d === t ? 'today' : ''}" data-act="day-log" data-d="${d}" style="aspect-ratio:auto;padding:6px 0"><span class="tiny muted">${DOW[(parse(d).getDay() + 6) % 7][0]}</span>${parse(d).getDate()}<span class="tiny" style="color:var(--rose);height:12px;line-height:12px">${mark}</span></button>`;
  }
  return h;
}
function periodForm(day, pd) {
  const chip = (group, val, label, on, extra = '') => `<button class="chip ${extra} ${on ? 'on' : ''}" data-act="pchip" data-g="${group}" data-v="${esc(val)}" data-d="${day}">${esc(label)}</button>`;
  return `<div class="field-l">Flow</div><div class="chips">${FLOWS.map(([v, l]) => chip('flow', v, l, pd.flow === v, 'rose')).join('')}</div>
    <div class="field-l">Symptoms</div><div class="chips">${SYMPTOMS.map(s => chip('symptoms', s, s, (pd.symptoms || []).includes(s))).join('')}</div>
    <div class="field-l">Mood</div><div class="chips">${MOODS.map(s => chip('mood', s, s, (pd.mood || []).includes(s))).join('')}</div>
    <div class="field-l">Notes</div><textarea data-act="pnote" data-d="${day}" maxlength="2000" placeholder="Anything else?">${esc(pd.note || '')}</textarea>
    <button class="btn" style="margin-top:14px" data-act="close-sheet">Done</button>`;
}
function setPeriod(day, fn) {
  const pd = S.period.days[day] || {}; fn(pd);
  if (!pd.flow && !(pd.symptoms || []).length && !(pd.mood || []).length && !pd.note) delete S.period.days[day]; else S.period.days[day] = pd;
  save();
}

/* ---------------- sheets ---------------- */
let sheetCtx = null;
function openSheet(html, ctx) { sheetCtx = ctx || null; const s = $('#sheet'); s.innerHTML = html; s.hidden = false; $('#sheet-backdrop').hidden = false; s.scrollTop = 0; }
function closeSheet() { $('#sheet').hidden = true; $('#sheet-backdrop').hidden = true; sheetCtx = null; render(); }
function toast(msg, ms = 2400) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => t.hidden = true, ms); }

function setSheet(id, i) {
  const e = EX(id), en = S.draft.entries[id], r = rungOf(id, en), type = r.type || e.type, t = targetFor(id, en);
  const cur = en.sets[i] ?? (type === 'time' ? t.seconds : t.reps);
  const b = blockOf(id);
  if (type === 'time') {
    openSheet(`<div class="grab"></div><h2>${esc(r.name)} · set ${i + 1}</h2>
      <p class="sub">Target ${t.seconds} s. Start the timer, or enter how long you held.</p>
      <button class="btn" style="margin:14px 0" data-act="work-timer" data-id="${id}" data-i="${i}">▶ Start ${t.seconds} s timer</button>
      <div class="big-num" id="num">${cur}</div><div class="num-row"><button data-act="num" data-d="-5">−</button><span class="small muted">seconds</span><button data-act="num" data-d="5">+</button></div>
      <div class="btn-row"><button class="btn ghost" data-act="set-clear" data-id="${id}" data-i="${i}">Clear</button><button class="btn" data-act="set-save" data-id="${id}" data-i="${i}">Save set</button></div>`, { num: cur });
  } else {
    openSheet(`<div class="grab"></div><h2>${esc(e.name)} · set ${i + 1}</h2>
      <p class="sub">${esc(r.name)}${en.load != null && r.load ? ` · ${en.load} ${esc(r.load.unit)}` : ''}. Aim for ${t.reps}${e.perSide ? ' per side' : ''}, stop with 1–2 reps in the tank.</p>
      <div class="big-num" id="num">${cur}</div><div class="num-row"><button data-act="num" data-d="-1">−</button><span class="small muted">reps</span><button data-act="num" data-d="1">+</button></div>
      <div class="btn-row"><button class="btn ghost" data-act="set-clear" data-id="${id}" data-i="${i}">Clear</button><button class="btn" data-act="set-save" data-id="${id}" data-i="${i}">Save · rest ${b ? b.rest : 90} s</button></div>`, { num: cur });
  }
}
function blockOf(id) { return P.sessions[S.draft.session].blocks.find(b => b.items.includes(id)); }
function afterSet(id) {
  save(); const b = blockOf(id), nu = nextUp();
  const nxt = nu ? (EX(nu.id).kind === 'ladder' ? `Next: ${EX(nu.id).name}, set ${nu.r + 1}` : `Next: ${EX(nu.id).name}`) : 'Last one, nice!';
  if (b && b.rest && nu) startTimer({ kind: 'rest', seconds: b.rest, label: nxt, onDone: () => { toast('Rest over! ' + nxt); scrollToNext(); } });
  render(); if (!nu) toast('Everything done! Tap Finish 🎉');
}
function scrollToNext() { const nu = nextUp(); if (!nu) return; const el = document.getElementById('ex-' + nu.id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }

function settingsSheet() {
  const c = P.schedule.cycle;
  openSheet(`<div class="grab"></div><h2>Settings</h2>
    <div class="card"><h3>Picture on the start button</h3><p class="small muted" style="margin:6px 0 10px">Use any picture instead of the character (it stays on this phone). The power meter still works.</p>
      <div class="btn-row"><label class="btn small" style="width:auto">Choose photo<input type="file" accept="image/*" data-act="cat-file" hidden></label>${S.settings.catPhoto ? '<button class="btn ghost small" data-act="cat-reset">Use the character</button>' : ''}</div></div>
    <div class="card"><h3>Character name</h3><input data-act="pet-name" value="${esc(petName())}" maxlength="20" style="width:100%;margin-top:8px;padding:12px;border-radius:14px;border:1.5px solid var(--line);font-size:16px;background:#fff"></div>
    <div class="card"><h3>What's next</h3><p class="small muted" style="margin:6px 0 10px">Skip ahead or go back in the cycle.</p>
      <div class="chips">${c.map((s, i) => `<button class="chip ${S.queueIndex % c.length === i ? 'on' : ''}" data-act="queue" data-i="${i}">${i + 1}. ${esc(P.sessions[s].title)}</button>`).join('')}</div></div>
    <div class="card"><div class="between"><div><h3>Fertile window estimate</h3><p class="small muted">Off by default. Calendar estimate only.</p></div>
      <input type="checkbox" data-act="fert" ${S.settings.fertility ? 'checked' : ''} style="width:26px;height:26px;accent-color:var(--pink-500)"></div></div>
    <div class="card"><h3>Backup</h3><p class="small muted" style="margin:6px 0 10px">Everything lives only on this phone. Deleting the app deletes it, so save a backup now and then (Files, AirDrop, Notes).</p>
      <div class="btn-row"><button class="btn small" data-act="export">Save backup</button><label class="btn ghost small" style="width:auto">Restore<input type="file" accept="application/json,.json" data-act="import" hidden></label></div></div>
    <div class="card"><h3>About</h3><p class="small muted" style="margin-top:6px">Plan: ${esc(P.title)}. Exercise photos: ${P.credits.map(c => c.work ? `“${esc(c.work)}” by ${esc(c.author)}, <a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.source)}</a>, <a href="${esc(c.licenseUrl)}" target="_blank" rel="noopener">${esc(c.license)}</a>` : `<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.source)}</a> (${esc(c.license)})`).join('; ')}. Cat drawn for this app.</p>
      <button class="btn danger small" style="margin-top:12px" data-act="reset">Erase all data</button></div>
    <button class="btn" data-act="close-sheet">Done</button>`);
}
function rulesSheet() {
  openSheet(`<div class="grab"></div><h2>How it works</h2>
    <div class="card">${P.rules.map((r, i) => `<p style="margin-bottom:8px"><b>${i + 1}. ${esc(r.title)}</b> <span class="muted">${esc(r.text)}</span></p>`).join('')}</div>
    <div class="card soft"><p class="small">${esc(P.firstWeek)}</p></div>
    <div class="card"><h3>Stretch ladders</h3><p class="small muted" style="margin-top:6px">${esc(P.stretchRule)}</p></div>
    <div class="card"><h3>Using the app</h3><p class="small muted" style="margin-top:6px">Tap a set to log reps; the rest timer starts by itself and tells you what's next. Pick your rung with the number chips. When you hit the top of the range on every set, the app moves you up for next time. Tap a picture to pause it.</p></div>
    <div class="card"><h3>${esc(petName())}</h3><p class="small muted" style="margin-top:6px">Every plan workout makes ${esc(petName())} stronger, and streaks of workouts make it stronger faster. You get ${PET().restDaysPerWeek} rest days a week for free. Each empty day past that is a skip, and skips in a row hurt more and more. Logging another activity, like a jog, keeps it barely fed and your streak alive.</p></div>
    <button class="btn" data-act="close-sheet">Got it</button>`);
}
function celebrate(msgs, log) {
  const before = petState(S.logs.filter(l => l.id !== log.id)), after = petState();
  const c = document.createElement('div'); c.className = 'confetti';
  const cols = ['#F6B5C9', '#E8839F', '#D6C9F2', '#BFE3D0', '#FFEDB8'];
  for (let i = 0; i < 40; i++) { const p = document.createElement('i'); p.style.left = Math.random() * 100 + '%'; p.style.background = cols[i % cols.length]; p.style.animationDelay = Math.random() * .8 + 's'; c.appendChild(p); }
  document.body.appendChild(c); setTimeout(() => c.remove(), 3500);
  const mins = Math.max(1, Math.round((log.finishedAt - log.startedAt) / 60000));
  openSheet(`<div class="grab"></div><div class="celebrate">${S.settings.catPhoto ? `<img src="${esc(catSrc())}" alt="" style="border-radius:50%;object-fit:cover">` : `<div class="bouncy">${creatureSVG(after.stage.id, 130)}</div>`}<h2 style="margin-top:8px">Purr-fect! Workout saved</h2>
    <p style="font-weight:800;color:var(--sage-600);margin-top:4px">${esc(petName())} +${after.power - before.power} power${after.streak > 1 ? ` · 🔥 ${after.streak} streak` : ''}${after.stage.id !== before.stage.id ? ` · now ${esc(after.stage.label)}!` : ''}</p>
    <p class="sub">${esc(P.sessions[log.session].title)} · ${mins} min · next up: ${esc(P.sessions[expectedSession()].title)}</p></div>
    ${msgs.length ? `<div class="card"><h3>Level ups 🎉</h3><div class="hist" style="margin-top:6px">${msgs.map(m => `<div>${esc(m)}</div>`).join('')}</div></div>` : '<div class="card soft"><p class="small">Same numbers or one more rep next time. Slow and steady wins. 🐾</p></div>'}
    <button class="btn" data-act="close-sheet">Yay!</button>`);
}

/* ---------------- events ---------------- */
document.addEventListener('click', ev => {
  const el = ev.target.closest('[data-act]'); if (!el) return;
  const a = el.dataset.act, id = el.dataset.id, d = S.draft;
  const en = d && id ? d.entries[id] : null;
  switch (a) {
    case 'tab': tab = el.dataset.t; window.scrollTo(0, 0); render(); break;
    case 'start': if (d) { render(); break; } startWorkout(el.dataset.s); break;
    case 'say': sayNew(); break;
    case 'cat-pet': { el.classList.remove('wiggle'); void el.offsetWidth; el.classList.add('wiggle'); sayNew(); break; }
    case 'settings': settingsSheet(); break;
    case 'rules': rulesSheet(); break;
    case 'close-sheet': closeSheet(); break;
    case 'media': if (el.dataset.paused) delete el.dataset.paused; else el.dataset.paused = '1'; break;
    case 'quit': openSheet(`<div class="grab"></div><h2>Leave this workout?</h2><p class="sub" style="margin-bottom:14px">Your sets so far are kept. You can come back from the Today tab, or save what you did.</p>
        <div style="display:grid;gap:10px"><button class="btn sage" data-act="finish">Save what I did</button><button class="btn ghost" data-act="pause-w">Pause, come back later</button><button class="btn danger" data-act="discard">Discard this workout</button></div>`); break;
    case 'pause-w': S.draft._paused = true; save(); closeSheetOnly(); tabPause(); break;
    case 'discard': if (el.dataset.sure) { S.draft = null; save(); stopTimer(); wake(false); closeSheet(); } else { el.dataset.sure = 1; el.textContent = 'Tap again to discard'; } break;
    case 'finish': closeSheetOnly(); finishWorkout(); break;
    case 'task-toggle': touch(id); en.done = !en.done; save(); render(); break;
    case 'task-open': openTasks.has(id) ? openTasks.delete(id) : openTasks.add(id); render(); break;
    case 'task-timer': { touch(id); const e = EX(id); startTimer({ kind: 'work', seconds: e.seconds, label: e.name, onDone: () => { d.entries[id].done = true; save(); render(); toast(`${e.name} done ✓`); } }); break; }
    case 'rung': en.rung = +el.dataset.i; en.alt = null; en.load = startLoadFor(id, en); save(); render(); break;
    case 'alt': en.alt = en.alt === el.dataset.a ? null : el.dataset.a; en.load = startLoadFor(id, en); save(); render(); break;
    case 'load': { const r = rungOf(id, en), st = typeof r.load.step === 'number' ? r.load.step : 5; en.load = Math.max(0, (en.load ?? (r.load.direction === 'down' ? 40 : 0)) + st * +el.dataset.d); save(); render(); break; }
    case 'set': touch(id); setSheet(id, +el.dataset.i); break;
    case 'num': { sheetCtx.num = Math.max(0, sheetCtx.num + +el.dataset.d); $('#num').textContent = sheetCtx.num; break; }
    case 'set-save': d.entries[id].sets[+el.dataset.i] = sheetCtx.num; closeSheetOnly(); afterSet(id); break;
    case 'set-clear': d.entries[id].sets[+el.dataset.i] = null; save(); closeSheet(); break;
    case 'work-timer': { const i = +el.dataset.i, secs = sheetCtx.num; closeSheetOnly(); const nm = EX(id).name;
      startTimer({ kind: 'work', seconds: secs, label: `${nm} · set ${i + 1}`, onDone: () => { if (!S.draft) return; S.draft.entries[id].sets[i] = secs; afterSet(id); } }); render(); break; }
    case 'hold': { touch(id); const i = +el.dataset.i;
      if (en.holds[i]) { en.holds[i] = false; save(); render(); break; }
      const e = EX(id), sides = e.perSide ? ['left', 'right'] : [''];
      startTimer({ kind: 'work', seconds: en.level, label: `${e.rungs[en.rung].name}${sides[i % sides.length] ? ' · ' + sides[i % sides.length] : ''}`, onDone: () => { if (!S.draft) return; S.draft.entries[id].holds[i] = true; save(); render(); } }); break; }
    case 'hrung': en.rung = +el.dataset.i; save(); render(); break;
    case 'level': en.level = +el.dataset.s; save(); render(); break;
    case 'easy': en.easy = el.checked; save(); break;
    case 't-add': if (T) { T.endAt += 15000; T.total += 15; tickTimer(); } break;
    case 't-skip': { const t = T; stopTimer(); if (t && t.kind === 'rest') scrollToNext(); break; }
    case 'cal-prev': case 'cal-next': { const [y, m] = calMonth.split('-').map(Number), dt = new Date(y, m - 1 + (a === 'cal-next' ? 1 : -1), 1); calMonth = ymd(dt).slice(0, 7); render(); break; }
    case 'cal-today': calMonth = today().slice(0, 7); render(); break;
    case 'day': daySheet(el.dataset.d); break;
    case 'day-log': openSheet(`<div class="grab"></div><h2>${fmtDate(el.dataset.d)}</h2>${periodForm(el.dataset.d, S.period.days[el.dataset.d] || {})}`); break;
    case 'del-log': if (el.dataset.sure) { S.logs = S.logs.filter(l => l.id !== id); save(); closeSheet(); toast('Workout deleted'); } else { el.dataset.sure = 1; el.textContent = 'Tap again to delete'; } break;
    case 'pchip': { const g = el.dataset.g, v = el.dataset.v, day = el.dataset.d;
      setPeriod(day, pd => { if (g === 'flow') pd.flow = pd.flow === v ? undefined : v; else { pd[g] = pd[g] || []; pd[g] = pd[g].includes(v) ? pd[g].filter(x => x !== v) : pd[g].concat(v); } });
      el.classList.toggle('on'); if (g === 'flow') $$(`[data-g="flow"]`, $('#sheet')).forEach(x => { if (x !== el) x.classList.remove('on'); }); break; }
    case 'period-start': { const yd = S.period.days[addDays(today(), -1)]; setPeriod(today(), pd => { pd.flow = pd.flow && isPeriodFlow(pd.flow) ? pd.flow : (yd && isPeriodFlow(yd.flow) ? yd.flow : 'medium'); }); } toast('Logged 🌸 Tap the day to change flow'); render(); break;
    case 'ex-hist': exHistSheet(id); break;
    case 'alt-open': altSheet(); break;
    case 'alt-pick': sheetCtx.act = el.dataset.v; $$('[data-act="alt-pick"]').forEach(x => x.classList.toggle('on', x === el)); break;
    case 'alt-day': sheetCtx.day = el.dataset.v; $$('[data-act="alt-day"]').forEach(x => x.classList.toggle('on', x === el)); break;
    case 'alt-save': { const before = petState(); S.logs.push({ id: uid(), date: sheetCtx.day, session: 'alt', activity: sheetCtx.act, minutes: sheetCtx.num || null, startedAt: Date.now(), finishedAt: Date.now(), entries: {} }); save(); closeSheet(); const after = petState(); toast(`${sheetCtx ? '' : ''}${petName()} +${after.power - before.power} power 🐾`); break; }
    case 'queue': S.queueIndex = +el.dataset.i; save(); settingsSheet(); break;
    case 'cat-reset': S.settings.catPhoto = null; save(); settingsSheet(); break;
    case 'export': exportData(); break;
    case 'reset': if (el.dataset.sure) { S = blank(); save(); closeSheet(); toast('All data erased'); } else { el.dataset.sure = 1; el.textContent = 'Tap again to erase everything'; } break;
  }
});
function closeSheetOnly() { $('#sheet').hidden = true; $('#sheet-backdrop').hidden = true; }
function tabPause() { const d = S.draft; S.draft = null; S.paused = d; save(); stopTimer(); wake(false); tab = 'today'; render(); toast('Paused. Tap Resume on Today.'); }
function startLoadFor(id, en) { const p = prog(id); return p.loadFor === rungKey(en) && p.load !== undefined ? p.load : startLoad(rungOf(id, en)); }
document.addEventListener('change', ev => {
  const el = ev.target, a = el.dataset.act;
  if (a === 'fert') { S.settings.fertility = el.checked; save(); }
  if (a === 'set-rung') { const p = prog(el.dataset.id), e = EX(el.dataset.id); p.rung = +el.value; p.alt = null; if (e.kind !== 'hold') { p.load = startLoad(e.rungs[p.rung]); p.loadFor = 'r' + p.rung; } save(); toast('Saved for next workout'); }
  if (a === 'cat-file' && el.files[0]) resizeImage(el.files[0], 320).then(url => { S.settings.catPhoto = url; save(); settingsSheet(); toast('New cat! 🐱'); });
  if (a === 'import' && el.files[0]) el.files[0].text().then(raw => { try { const o = JSON.parse(raw); if (!o || !Array.isArray(o.logs)) throw 0; S = clean(o); save(); closeSheet(); toast('Backup restored'); } catch { toast('That file is not a catapp backup'); } });
});
document.addEventListener('input', ev => { const el = ev.target; if (el.dataset.act === 'pet-name') { S.settings.petName = el.value.trim() || undefined; save(); } if (el.dataset.act === 'pnote') setPeriod(el.dataset.d, pd => { pd.note = el.value || undefined; }); });
$('#tabs').addEventListener('click', ev => { const b = ev.target.closest('.tab'); if (!b) return; tab = b.dataset.tab; window.scrollTo(0, 0); render(); });
$('#sheet-backdrop').addEventListener('click', closeSheet);

function resizeImage(file, max) {
  return new Promise((res, rej) => { const img = new Image(); img.onload = () => {
    const s = Math.min(img.width, img.height), c = document.createElement('canvas'); c.width = c.height = max;
    c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, max, max);
    res(c.toDataURL('image/jpeg', 0.85)); URL.revokeObjectURL(img.src); }; img.onerror = rej; img.src = URL.createObjectURL(file); });
}
async function exportData() {
  const name = `catapp-backup-${today()}.json`, blob = new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' });
  const file = new File([blob], name, { type: 'application/json' });
  try { if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'catapp backup' }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/* paused workout resume hook on Today */
const _viewToday = viewToday;
viewToday = function () {
  const html = _viewToday();
  if (!S.paused) return html;
  return `<div class="card soft between"><div><b>Workout paused</b><div class="small muted">${esc(P.sessions[S.paused.session].title)} from ${fmtDate(S.paused.date)}</div></div><button class="btn small" data-act="resume">Resume</button></div>` + html;
};
document.addEventListener('click', ev => {
  const el = ev.target.closest('[data-act="resume"]'); if (!el || !S.paused) return;
  S.draft = S.paused; delete S.draft._paused; S.paused = null; save(); render(); wake(true);
});

/* ---------------- boot ---------------- */
fetch('plan.json', { cache: 'no-cache' }).then(r => r.json()).then(p => {
  P = p;
  if (!S.startDate) { S.startDate = S.logs.reduce((m, l) => l.date < m ? l.date : m, today()); save(); }
  if (S.draft && !P.sessions[S.draft.session]) S.draft = null;
  if (S.paused && !P.sessions[S.paused.session]) S.paused = null;
  if (S.draft) { // drop entries for exercises removed from the plan, add new ones
    const ses = P.sessions[S.draft.session];
    ses.blocks.forEach(b => b.items.forEach(id => { if (!S.draft.entries[id]) S.draft.entries[id] = newEntry(id); }));
    for (const id in S.draft.entries) if (!P.exercises[id]) delete S.draft.entries[id];
    wake(true);
  }
  render();
}).catch(err => { $('#view').innerHTML = `<div class="card"><h2>Couldn't load the plan</h2><p class="small muted">${esc(err.message)}</p></div>`; });
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
