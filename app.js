'use strict';
/* Mon Temps — tâches + Pomodoro. Tout est stocké sur l'appareil (localStorage). */

const KEY = 'montemps.v1';
const DUR = { work: 25 * 60000, short: 5 * 60000, long: 15 * 60000 };
const PHASE_NAME = { work: 'Travail', short: 'Pause', long: 'Grande pause' };
const CIRC = 2 * Math.PI * 90;
const $ = (s) => document.querySelector(s);

/* ---------- Données ---------- */
let db = load();
function load() {
  const base = { tasks: [], log: [], timer: null, theme: 'auto' };
  try { return Object.assign(base, JSON.parse(localStorage.getItem(KEY)) || {}); }
  catch (e) { return base; }
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* stockage plein ou bloqué */ }
}
const pad = (n) => String(n).padStart(2, '0');
function dayKey(d) { d = d instanceof Date ? d : new Date(d); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
const today = () => dayKey(new Date());
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/* Les tâches non faites des jours passés sont reportées à aujourd'hui ; les faites sont supprimées après 1 jour. */
function rollover() {
  const t = today(); let changed = false;
  db.tasks = db.tasks.filter((x) => { if (x.date < t && x.done) { changed = true; return false; } return true; });
  db.tasks.forEach((x) => { if (x.date < t) { x.date = t; changed = true; } });
  const limit = Date.now() - 120 * 864e5;           // historique gardé 120 jours
  const n = db.log.length; db.log = db.log.filter((l) => l.t > limit);
  if (changed || n !== db.log.length) save();
}

/* ---------- Icônes ---------- */
const ICON = {
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
};
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

/* ---------- Thème ---------- */
function applyTheme() {
  const root = document.documentElement;
  if (db.theme === 'auto') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', db.theme);
  const dark = db.theme === 'dark' || (db.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  $('#meta-theme').setAttribute('content', dark ? '#0e1020' : '#f5f6fa');
  $('#btn-theme').textContent = dark ? '🌙' : '☀️';
  $('#btn-theme').setAttribute('aria-label', dark ? 'Passer en mode clair' : 'Passer en mode sombre');
}
$('#btn-theme').onclick = () => {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark' ||
    (db.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  db.theme = dark ? 'light' : 'dark'; save(); applyTheme();
};
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

/* ---------- Navigation ---------- */
const TITLES = { today: 'Aujourd’hui', timer: 'Minuteur', stats: 'Bilan' };
let view = 'today';
function show(v) {
  view = v;
  document.querySelectorAll('.view').forEach((s) => (s.hidden = s.id !== 'view-' + v));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === v));
  $('#screen-title').textContent = TITLES[v];
  if (v === 'today') renderToday();
  if (v === 'stats') renderStats();
  renderTimer();
  $('main').scrollTop = 0;
}
document.querySelectorAll('.tab').forEach((t) => (t.onclick = () => show(t.dataset.view)));

/* ---------- Boîtes de dialogue ---------- */
function ask(title, text, yes, no) {
  return new Promise((res) => {
    const d = $('#dlg-msg');
    $('#msg-title').textContent = title; $('#msg-text').textContent = text;
    $('#msg-yes').textContent = yes; const n = $('#msg-no'); n.textContent = no || ''; n.hidden = !no;
    let out = false;
    $('#msg-yes').onclick = () => { out = true; d.close(); };
    n.onclick = () => d.close();
    d.onclose = () => res(out);
    if (!d.open) d.showModal();
  });
}

/* ---------- Aujourd'hui ---------- */
function renderToday() {
  const t = today();
  const list = db.tasks.filter((x) => x.date === t)
    .sort((a, b) => a.time.localeCompare(b.time) || a.created - b.created);
  const ul = $('#task-list'); ul.textContent = '';
  list.forEach((task) => {
    const li = el('li', 'task' + (task.done ? ' done' : '') + (db.timer && db.timer.taskId === task.id ? ' active' : ''));
    const chk = el('button', 'check'); chk.setAttribute('aria-label', task.done ? 'Décocher' : 'Cocher');
    chk.innerHTML = '<span>' + ICON.check + '</span>';
    chk.onclick = () => { task.done = !task.done; save(); renderToday(); };
    const main = el('button', 'task-main');
    main.setAttribute('aria-label', 'Lancer le minuteur : ' + task.title);
    main.append(el('span', 'task-time', task.time), el('span', 'task-title', task.title));
    main.onclick = () => startFromTask(task);
    const ed = el('button', 'mini'); ed.innerHTML = ICON.edit; ed.setAttribute('aria-label', 'Modifier');
    ed.onclick = () => openTaskForm(task);
    const del = el('button', 'mini del'); del.innerHTML = ICON.trash; del.setAttribute('aria-label', 'Supprimer');
    del.onclick = async () => {
      if (await ask('Supprimer cette tâche ?', task.title, 'Supprimer', 'Annuler')) {
        db.tasks = db.tasks.filter((x) => x.id !== task.id); save(); renderToday();
      }
    };
    li.append(chk, main, ed, del); ul.append(li);
  });
  $('#today-empty').hidden = list.length > 0;
  const done = list.filter((x) => x.done).length;
  const d = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  $('#today-sub').textContent = d + (list.length ? ' · ' + done + '/' + list.length + ' faite' + (done > 1 ? 's' : '') : '');
}

function nowTime() { const d = new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
let editingId = null;
function openTaskForm(task) {
  editingId = task ? task.id : null;
  $('#dlg-task-title').textContent = task ? 'Modifier la tâche' : 'Nouvelle tâche';
  $('#f-title').value = task ? task.title : '';
  $('#f-time').value = task ? task.time : nowTime();
  $('#dlg-task').showModal();
  setTimeout(() => $('#f-title').focus(), 50);
}
$('#btn-add').onclick = () => openTaskForm(null);
$('#f-cancel').onclick = () => $('#dlg-task').close();
$('#form-task').onsubmit = (e) => {
  e.preventDefault();
  const title = $('#f-title').value.trim(); const time = $('#f-time').value;
  if (!title || !time) return;
  if (editingId) {
    const t = db.tasks.find((x) => x.id === editingId);
    if (t) { t.title = title; t.time = time; if (db.timer && db.timer.taskId === t.id) db.timer.title = title; }
  } else {
    db.tasks.push({ id: uid(), title, time, done: false, date: today(), created: Date.now() });
  }
  save(); $('#dlg-task').close(); renderToday();
};

/* ---------- Son, vibration, écran allumé ---------- */
let actx = null;
function audio() {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
  } catch (e) { /* pas de son */ }
  return actx;
}
['pointerdown', 'keydown'].forEach((ev) => addEventListener(ev, audio, { passive: true }));
function chime() {
  const c = audio();
  if (c) {
    const notes = [880, 1174.66, 1567.98, 1174.66, 880, 1174.66, 1567.98];
    notes.forEach((f, i) => {
      const t0 = c.currentTime + i * 0.28;
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.4, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.5);
      o.connect(g); g.connect(c.destination); o.start(t0); o.stop(t0 + 0.55);
    });
  }
  if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 600]);
}
let wake = null;
async function wakeLock(on) {
  try {
    if (on && !wake && 'wakeLock' in navigator && document.visibilityState === 'visible') {
      wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => (wake = null));
    } else if (!on && wake) { await wake.release(); wake = null; }
  } catch (e) { wake = null; }
}

/* ---------- Pomodoro ----------
   L'état garde l'HEURE DE FIN (endAt) et non un compteur : en quittant puis revenant
   dans l'appli, le temps restant est recalculé avec l'horloge, donc toujours juste. */
const now = () => Date.now();
const remaining = (t) => (t.status === 'running' ? Math.max(0, t.endAt - now()) : t.remaining);

function startTimer(task) {
  audio();
  db.timer = { taskId: task ? task.id : null, title: task ? task.title : 'Session libre',
    phase: 'work', status: 'running', total: DUR.work, remaining: DUR.work, endAt: now() + DUR.work, cycle: 0 };
  save(); show('timer');
}
async function startFromTask(task) {
  const t = db.timer;
  if (t && t.taskId === task.id && t.taskId) { show('timer'); return; }
  if (t && !(await ask('Remplacer le minuteur ?', 'Un minuteur est déjà en cours pour « ' + t.title + ' ». Le remplacer ?', 'Remplacer', 'Garder'))) return;
  if (t) logFocus(t);
  startTimer(task);
}
function logFocus(t) {
  if (t.phase !== 'work' || t.status === 'ready') return;
  const sec = Math.round((t.total - remaining(t)) / 1000);
  if (sec >= 10) db.log.push({ t: now(), sec, task: t.title });
}
function pauseTimer() { const t = db.timer; t.remaining = remaining(t); t.status = 'paused'; save(); renderTimer(); }
function resumeTimer() { const t = db.timer; audio(); t.endAt = now() + t.remaining; t.status = 'running'; save(); renderTimer(); }
function beginPhase() { const t = db.timer; audio(); t.endAt = now() + t.remaining; t.status = 'running'; save(); renderTimer(); }
async function stopTimer() {
  const t = db.timer; if (!t) return;
  const going = t.status !== 'ready';
  if (going && !(await ask('Arrêter le minuteur ?', t.phase === 'work' ? 'Le temps déjà travaillé sera gardé dans le bilan.' : 'La pause sera abandonnée.', 'Arrêter', 'Continuer'))) return;
  const cur = db.timer; if (!cur) return;
  logFocus(cur); db.timer = null; save(); wakeLock(false); renderTimer(); renderToday();
}
$('#btn-free').onclick = () => startTimer(null);
$('#btn-stop').onclick = stopTimer;
$('#btn-main').onclick = () => {
  const t = db.timer; if (!t) return;
  if (t.status === 'running') pauseTimer(); else if (t.status === 'paused') resumeTimer(); else beginPhase();
};

/* Fin d'une période : sonnerie + message, puis la période suivante attend mon feu vert. */
let alerting = false;
function completePhase() {
  const t = db.timer; if (!t || alerting) return;
  const wasWork = t.phase === 'work';
  if (wasWork) { db.log.push({ t: t.endAt, sec: Math.round(t.total / 1000), task: t.title }); t.cycle++; }
  const next = wasWork ? (t.cycle % 4 === 0 ? 'long' : 'short') : 'work';
  Object.assign(t, { phase: next, status: 'ready', total: DUR[next], remaining: DUR[next], endAt: 0 });
  save(); wakeLock(false); renderTimer(); renderStats(); chime();
  let title, text, yes;
  if (wasWork) {
    title = 'Session terminée 🎉';
    text = next === 'long' ? 'Bravo, 4 sessions de suite ! Prends une grande pause de 15 minutes.' : 'Bien joué ! Prends une pause de 5 minutes.';
    yes = next === 'long' ? 'Lancer la pause (15 min)' : 'Lancer la pause (5 min)';
  } else {
    title = 'Pause terminée ⏰'; text = 'C’est reparti ! Une nouvelle session de 25 minutes t’attend.'; yes = 'Lancer le travail';
  }
  alerting = true;
  ask(title, text, yes, 'Plus tard').then((go) => {
    alerting = false;
    if (go && db.timer && db.timer.status === 'ready') beginPhase();
    show('timer');
  });
}

function fmt(ms) { const s = Math.ceil(ms / 1000); return pad(Math.floor(s / 60)) + ':' + pad(s % 60); }
function renderTimer() {
  const t = db.timer;
  $('#tab-dot').hidden = !(t && t.status === 'running');
  $('#timer-idle').hidden = !!t; $('#timer-active').hidden = !t;
  if (!t) { document.title = 'Mon Temps'; return; }
  const rem = remaining(t);
  const cs = { work: 'var(--work)', short: 'var(--short)', long: 'var(--long)' }[t.phase];
  $('#timer-active').style.setProperty('--phase', cs);
  $('#phase-label').textContent = PHASE_NAME[t.phase];
  $('#timer-task').textContent = t.title;
  $('#time-left').textContent = fmt(rem);
  $('#time-hint').textContent = t.status === 'paused' ? 'En pause' : t.status === 'ready' ? 'Prêt' : '';
  $('#ring-fg').style.strokeDashoffset = String(CIRC * (1 - (t.total - rem) / t.total));
  const inCycle = t.phase === 'work' ? t.cycle % 4 : (t.phase === 'long' ? 4 : t.cycle % 4 || 4);
  const dots = $('#dots'); if (dots.children.length !== 4) { dots.textContent = ''; for (let i = 0; i < 4; i++) dots.append(el('span', 'dot')); }
  [...dots.children].forEach((d, i) => d.classList.toggle('on', i < inCycle));
  const m = $('#btn-main');
  m.textContent = t.status === 'running' ? 'Pause' : t.status === 'paused' ? 'Reprendre'
    : t.phase === 'work' ? 'Démarrer le travail' : 'Démarrer la pause';
  document.title = t.status === 'running' ? fmt(rem) + ' · ' + PHASE_NAME[t.phase] : 'Mon Temps';
  wakeLock(t.status === 'running');
}
function tick() {
  const t = db.timer;
  if (t && t.status === 'running' && now() >= t.endAt) completePhase();
  else if (t && view === 'timer') renderTimer();
}
setInterval(tick, 250);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { dayCheck(); tick(); if (db.timer && db.timer.status === 'running') wakeLock(true); }
});
addEventListener('pageshow', tick);

/* ---------- Bilan ---------- */
function focusSec(pred) {
  let s = db.log.filter(pred).reduce((a, l) => a + l.sec, 0);
  const t = db.timer;
  if (t && t.phase === 'work' && t.status !== 'ready' && pred({ t: now() })) s += Math.round((t.total - remaining(t)) / 1000);
  return s;
}
function dur(sec) {
  const m = Math.floor(sec / 60), h = Math.floor(m / 60);
  return h ? h + ' h ' + pad(m % 60) : m + ' min';
}
function weekDays() {
  const d = new Date(); d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));    // lundi
  return Array.from({ length: 7 }, (_, i) => { const x = new Date(d); x.setDate(d.getDate() + i); return dayKey(x); });
}
function renderStats() {
  const days = weekDays(), t = today();
  const per = days.map((k) => focusSec((l) => dayKey(l.t) === k));
  const todaySec = per[days.indexOf(t)] || 0;
  const weekSec = per.reduce((a, b) => a + b, 0);
  const nToday = db.log.filter((l) => dayKey(l.t) === t).length;
  const nWeek = db.log.filter((l) => days.includes(dayKey(l.t))).length;
  $('#stat-today').textContent = dur(todaySec);
  $('#stat-week').textContent = dur(weekSec);
  $('#stat-today-n').textContent = nToday + ' session' + (nToday > 1 ? 's' : '');
  $('#stat-week-n').textContent = nWeek + ' session' + (nWeek > 1 ? 's' : '');
  const max = Math.max(...per, 30 * 60);
  const chart = $('#chart'); chart.textContent = '';
  const names = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
  days.forEach((k, i) => {
    const col = el('div', 'bar-col' + (k === t ? ' today' : ''));
    const bar = el('div', 'bar' + (per[i] ? ' has' : ''));
    bar.style.height = Math.max(4, (per[i] / max) * 100 * 0.78) + '%';
    col.append(el('span', 'bar-val', per[i] ? dur(per[i]) : ''), bar, el('span', 'bar-day', names[i]));
    chart.append(col);
  });
  const byTask = {};
  db.log.filter((l) => dayKey(l.t) === t).forEach((l) => (byTask[l.task] = (byTask[l.task] || 0) + l.sec));
  const ul = $('#stat-tasks'); ul.textContent = '';
  const entries = Object.entries(byTask).sort((a, b) => b[1] - a[1]);
  if (!entries.length) ul.append(el('li', 'none', 'Rien pour l’instant. Lance un minuteur !'));
  entries.forEach(([name, sec]) => { const li = el('li'); li.append(el('span', '', name), el('strong', '', dur(sec))); ul.append(li); });
}

/* ---------- Installation & hors connexion ---------- */
let installEvt = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; $('#btn-install').hidden = false; });
$('#btn-install').onclick = async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; $('#btn-install').hidden = true; };
addEventListener('appinstalled', () => ($('#btn-install').hidden = true));
if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));

/* ---------- Démarrage ---------- */
let lastDay = today();
function dayCheck() { if (today() !== lastDay) { lastDay = today(); rollover(); if (view === 'today') renderToday(); if (view === 'stats') renderStats(); } }
setInterval(dayCheck, 30000);
rollover(); applyTheme(); show('today');
if (db.timer && db.timer.status === 'running') { tick(); if (db.timer) show('timer'); }
