'use strict';
/* Mon Temps v2 — tâches, profils, Pomodoro, bilan, rappels.
   Tout est stocké sur l'appareil (localStorage). Aucun serveur, aucune clé. */

const KEY = 'montemps.v1';
const VERSION = '2.6';
const PHASE_NAME = { work: 'Travail', short: 'Pause', long: 'Grande pause' };
const CIRC = 2 * Math.PI * 90;
const $ = (s) => document.querySelector(s);
const EMOJIS = ['🎓', '💼', '🏃', '🏠', '✨', '📚', '🎨', '🧘', '💻', '🛒'];
const PRESETS = [
  { key: 'etudes', name: 'Études', emoji: '🎓' }, { key: 'travail', name: 'Travail', emoji: '💼' },
  { key: 'sport', name: 'Sport', emoji: '🏃' }, { key: 'maison', name: 'Maison', emoji: '🏠' },
  { key: 'perso', name: 'Perso', emoji: '✨' },
];
const RHYTHMS = [
  { k: 'classic', label: 'Classique', sub: '25 min de travail · 5 min de pause', w: 25, s: 5, l: 15 },
  { k: 'long', label: 'Long', sub: '50 min de travail · 10 min de pause', w: 50, s: 10, l: 20 },
  { k: 'short', label: 'Court', sub: '15 min de travail · 3 min de pause', w: 15, s: 3, l: 10 },
];
const GOALS = [30, 60, 120, 180, 240];
const REMINDS = [[null, 'Non'], [0, 'À l’heure'], [5, '5 min avant'], [10, '10 min avant'], [30, '30 min avant']];

/* ---------- Données ---------- */
const defaults = () => ({ name: '', onboarded: false, active: null, profiles: [], goal: 120,
  notifEnd: true, remind: 5, sound: 'carillon', volume: 0.8, daily: false, dailyTime: '08:00', permAsked: false, lastBackup: 0 });
let db = load();
function load() {
  const base = { tasks: [], log: [], recur: [], reminders: [], timer: null, theme: 'auto', nid: 1000 };
  try {
    const s = JSON.parse(localStorage.getItem(KEY)) || {};
    const out = Object.assign(base, s);
    out.settings = Object.assign(defaults(), s.settings || {});
    if (!Array.isArray(out.recur)) out.recur = [];
    if (!Array.isArray(out.reminders)) out.reminders = [];
    return out;
  } catch (e) { base.settings = defaults(); return base; }
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* stockage plein */ } pushWidget(); }
const S = () => db.settings;
const pad = (n) => String(n).padStart(2, '0');
function dayKey(d) { d = d instanceof Date ? d : new Date(d); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
const today = () => dayKey(new Date());
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const DAYN = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const DAYL = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
const DAYF = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const wdIndex = (d) => (d.getDay() + 6) % 7;                    // lundi = 0
function repeatKind(days) { const k = days.join(); return k === '0,1,2,3,4,5,6' ? 'daily' : k === '0,1,2,3,4' ? 'weekdays' : 'custom'; }
function repeatText(days) { const k = repeatKind(days); return k === 'daily' ? 'Tous les jours' : k === 'weekdays' ? 'Lun–Ven' : days.map((d) => DAYL[d]).join(', '); }
const taskOf = (id) => db.tasks.find((x) => x.id === id);
const workMin = (task) => (profById(task.profile) || activeP()).work;
function addSpent(taskId, sec, session) {          // temps réellement passé sur la tâche
  const t = taskId && taskOf(taskId); if (!t) return;
  t.spent = (t.spent || 0) + sec; if (session) t.sess = (t.sess || 0) + 1;
}
const mkProfile = (name, emoji, w, s, l) => ({ id: uid(), name, emoji, work: w, short: s, long: l });
const profById = (id) => S().profiles.find((p) => p.id === id) || S().profiles[0];
const activeP = () => profById(S().active);

function ensureProfiles() {
  if (!S().profiles.length) S().profiles.push(mkProfile('Perso', '✨', 25, 5, 15));
  if (!S().profiles.some((p) => p.id === S().active)) S().active = S().profiles[0].id;
  db.tasks.forEach((t) => { if (!S().profiles.some((p) => p.id === t.profile)) t.profile = S().profiles[0].id; });
  db.recur.forEach((r) => { if (!S().profiles.some((p) => p.id === r.profile)) r.profile = S().profiles[0].id; });
  if (db.timer && !db.timer.durs) db.timer.durs = { work: 25 * 60000, short: 5 * 60000, long: 15 * 60000 };   // minuteur de la v1
}
/* Tâches non faites des jours passés : reportées à aujourd'hui. Faites : supprimées. */
function rollover() {
  const t = today(); let changed = false;
  db.tasks = db.tasks.filter((x) => { if (x.date < t && (x.done || x.rid)) { changed = true; return false; } return true; });  // les répétées d'hier disparaissent
  db.tasks.forEach((x) => { if (x.date < t) { x.date = t; changed = true; } });
  const limit = Date.now() - 120 * 864e5;
  const n = db.log.length; db.log = db.log.filter((l) => l.t > limit);
  if (ensureRecurring() || changed || n !== db.log.length) save();
}
/* Crée la tâche du jour pour chaque série qui tombe aujourd'hui (une seule fois par jour). */
function ensureRecurring() {
  const t = today(), wd = wdIndex(new Date()); let ch = false;
  db.recur.forEach((r) => {
    if (r.last === t || !r.days.includes(wd)) return;
    r.last = t; ch = true;
    if (!db.tasks.some((x) => x.rid === r.id && x.date === t))
      db.tasks.push({ id: uid(), title: r.title, time: r.time, done: false, date: t, created: Date.now(), profile: r.profile, nid: ++db.nid, rid: r.id, est: r.est || 0 });
  });
  return ch;
}

/* ---------- Petits outils d'interface ---------- */
const ICON = {
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  snooze: '<svg viewBox="0 0 24 24"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M5 3L2 6M19 3l3 3"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
};
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function toggle(checked, onchange, label) {
  const w = el('label', 'switch'); const i = el('input'); i.type = 'checkbox'; i.checked = !!checked;
  if (label) i.setAttribute('aria-label', label);
  i.onchange = () => onchange(i.checked); w.append(i, el('span')); return w;
}
function select(opts, value, onchange) {
  const s = el('select');
  opts.forEach(([v, l]) => { const o = el('option', '', l); o.value = String(v); s.append(o); });
  s.value = String(value); s.onchange = () => onchange(s.value); return s;
}
function row(label, control, sub) {
  const r = el('div', 'set-row'); const l = el('div', 'lbl', label);
  if (sub) l.append(el('small', '', sub));
  r.append(l); if (control) r.append(control); return r;
}
const fmtMin = (m) => (m >= 60 ? Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + pad(m % 60) : '') : m + ' min');
const fmtGoal = (m) => (m >= 60 ? (m / 60) + ' h' : m + ' min');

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
const TITLES = { today: 'Aujourd’hui', timer: 'Minuteur', reminders: 'Rappels', stats: 'Bilan', settings: 'Réglages' };
let view = 'today';
function show(v) {
  view = v;
  document.querySelectorAll('.view').forEach((s) => (s.hidden = s.id !== 'view-' + v));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === v));
  $('#screen-title').textContent = TITLES[v];
  if (v === 'today') renderToday();
  if (v === 'stats') renderStats();
  if (v === 'reminders') renderReminders();
  if (v === 'settings') renderSettings();
  renderRemBadge();
  renderTimer();
  $('main').scrollTop = 0;
}
document.querySelectorAll('.tab').forEach((t) => (t.onclick = () => show(t.dataset.view)));

/* ---------- Boîtes de dialogue ---------- */
function ask(title, text, yes, no, alt) {
  return new Promise((res) => {
    const d = $('#dlg-msg');
    $('#msg-title').textContent = title; $('#msg-text').textContent = text;
    $('#msg-yes').textContent = yes; const n = $('#msg-no'); n.textContent = no || ''; n.hidden = !no;
    const a = $('#msg-alt'); a.textContent = alt || ''; a.hidden = !alt; $('#msg-btns').classList.toggle('col', !!alt);
    let out = false;
    $('#msg-yes').onclick = () => { out = true; d.close(); };
    a.onclick = () => { out = 'alt'; d.close(); };
    n.onclick = () => d.close();
    d.onclose = () => res(out);
    if (!d.open) d.showModal();
  });
}

/* ---------- Notifications ----------
   Application Android (Capacitor) : vraies notifications programmées, qui sonnent même écran éteint.
   Navigateur : notification seulement si l'appli est en arrière-plan (pas de programmation possible). */
const cap = window.Capacitor;
const native = !!(cap && cap.isNativePlatform && cap.isNativePlatform() && cap.nativePromise);
const LN = native ? new Proxy({}, { get: (_, m) => (o) => cap.nativePromise('LocalNotifications', m, o || {}) }) : null;
/* Android fixe le son d'une notification sur son « canal » : un canal par sonnerie. */
function chanSpec() {
  const s = S().sound;
  if (s === 'silent') return { id: 'mt-silent', name: 'Minuteur (silencieux)', importance: 2, vibration: false };
  if (s === 'phone' || !SOUNDS[s]) return { id: 'mon-temps', name: 'Minuteur et rappels', importance: 5, vibration: true };
  return { id: 'mt-' + s, name: 'Minuteur — ' + SOUNDS[s].name, importance: 5, vibration: true, sound: 'mt_' + s + '.wav' };
}
const chanId = () => chanSpec().id;
const madeChannels = new Set();
async function ensureChannel() {
  const c = chanSpec(); if (!LN || madeChannels.has(c.id)) return; madeChannels.add(c.id);
  try { await LN.createChannel(Object.assign({ description: 'Fin des sessions et rappels de tâches', visibility: 1, lights: true }, c)); } catch (e) { /* tant pis */ }
}
async function permState() {
  try {
    if (LN) return (await LN.checkPermissions()).display;
    if ('Notification' in window) return Notification.permission === 'default' ? 'prompt' : Notification.permission;
  } catch (e) { /* rien */ }
  return 'denied';
}
async function ensureNotifPerms(interactive) {
  let st = await permState();
  if (st === 'prompt' || st === 'prompt-with-rationale') {
    if (!interactive && S().permAsked) return false;
    S().permAsked = true; save();
    try {
      if (LN) st = (await LN.requestPermissions()).display;
      else st = (await Notification.requestPermission()) === 'granted' ? 'granted' : 'denied';
    } catch (e) { st = 'denied'; }
  }
  if (st === 'granted' && LN) await ensureChannel();
  return st === 'granted';
}
async function exactOk() {
  if (!LN) return true;
  try { return (await LN.checkExactNotificationSetting()).exact_alarm !== 'denied'; } catch (e) { return true; }
}
async function askExact() {
  if (!LN || await exactOk()) return;
  if (await ask('Sonnerie à l’heure pile', 'Pour que la notification arrive à la seconde près, même écran éteint, autorise « Alarmes et rappels » pour Mon Temps.', 'Ouvrir les réglages', 'Plus tard')) {
    try { await LN.changeExactNotificationSetting(); } catch (e) { /* rien */ }
  }
}
function phaseTexts(t, ended) {            // textes de la notification de fin de `ended`
  if (ended === 'work') {
    const next = (t.cycle + 1) % 4 === 0 ? t.durs.long : t.durs.short;
    return ['Session terminée 🎉', t.title + ' — bravo ! Pause de ' + Math.round(next / 60000) + ' min.'];
  }
  return ['Pause terminée ⏰', 'C’est reparti : ' + t.title];
}
let endNotif = false;                                   // vrai si Android va déjà sonner à la fin
async function scheduleEnd() {
  const t = db.timer; endNotif = false;
  if (!LN || !t || t.status !== 'running' || !S().notifEnd) return;
  try {
    if (!(await permState() === 'granted')) return;
    await ensureChannel();
    const [title, body] = phaseTexts(t, t.phase);
    await LN.cancel({ notifications: [{ id: 1 }] });
    await LN.schedule({ notifications: [{ id: 1, title, body, channelId: chanId(),
      schedule: { at: new Date(t.endAt), allowWhileIdle: true } }] });
    endNotif = true;
  } catch (e) { /* tant pis */ }
}
async function cancelEnd() { endNotif = false; if (LN) try { await LN.cancel({ notifications: [{ id: 1 }] }); } catch (e) { /* rien */ } }

let syncing = Promise.resolve();
function syncReminders() { syncing = syncing.then(doSync).catch(() => {}); }
let notifGranted = false;
async function doSync() {
  if (!LN) return;
  notifGranted = false;
  const pend = (await LN.getPending()).notifications || [];
  const old = pend.filter((n) => n.id >= 1000 || n.id === 2).map((n) => ({ id: n.id }));
  if (old.length) await LN.cancel({ notifications: old });
  if (!S().onboarded || (await permState()) !== 'granted') return;
  notifGranted = true;
  await ensureChannel();
  const list = [];
  const rm = S().remind;
  if (rm !== null && rm !== undefined) {
    db.tasks.filter((t) => t.date === today() && !t.done).forEach((t) => {
      if (!t.nid) t.nid = ++db.nid;
      const [h, m] = t.time.split(':').map(Number);
      const at = new Date(); at.setHours(h, m, 0, 0); at.setMinutes(at.getMinutes() - rm);
      if (at.getTime() > Date.now() + 1000) list.push({ id: t.nid, channelId: chanId(),
        title: '⏰ ' + t.title, body: rm ? 'Dans ' + rm + ' min (' + t.time + ')' : 'C’est l’heure ! (' + t.time + ')',
        schedule: { at, allowWhileIdle: true } });
    });
    db.recur.forEach((r) => {                       // jours à venir (les séries n'ont pas encore de tâche)
      if (!r.nid) { r.nid = db.nid + 1; db.nid += 8; }
      for (let off = 1; off <= 7; off++) {
        const d = new Date(); d.setDate(d.getDate() + off);
        if (!r.days.includes(wdIndex(d))) continue;
        const [h, m] = r.time.split(':').map(Number); const at = new Date(d); at.setHours(h, m, 0, 0); at.setMinutes(at.getMinutes() - rm);
        list.push({ id: r.nid + off, channelId: chanId(), title: '⏰ ' + r.title,
          body: rm ? 'Dans ' + rm + ' min (' + r.time + ')' : 'C’est l’heure ! (' + r.time + ')', schedule: { at, allowWhileIdle: true } });
      }
    });
    save();
  }
  db.reminders.filter((r) => !r.done).forEach((r) => {            // rappels écrits à la main
    if (!r.nid) r.nid = ++db.nid;
    const at = r.repeat === 'none' ? r.at : r.at > Date.now() ? r.at : nextOcc(r);
    if (at <= Date.now() + 1000) return;
    const sc = { at: new Date(at), allowWhileIdle: true };
    if (r.repeat !== 'none') sc.every = { daily: 'day', weekly: 'week', monthly: 'month' }[r.repeat];
    list.push({ id: r.nid, channelId: chanId(), title: '🔔 ' + r.text, body: 'Rappel · ' + whenText(at), schedule: sc });
  });
  save();
  if (S().daily) {
    const [h, m] = S().dailyTime.split(':').map(Number);
    list.push({ id: 2, channelId: chanId(), title: 'Bonjour' + (S().name ? ' ' + S().name : '') + ' 👋',
      body: 'Prépare ta journée : ajoute tes tâches du jour.', schedule: { on: { hour: h, minute: m }, allowWhileIdle: true } });
  }
  if (list.length) await LN.schedule({ notifications: list });
}
function webNotify(title, body) {
  if (native || !('Notification' in window) || Notification.permission !== 'granted' || !document.hidden) return;
  const opts = { body, icon: 'icons/icon-192.png', vibrate: [300, 150, 300], tag: 'mt-end' };
  if (navigator.serviceWorker) navigator.serviceWorker.ready.then((r) => r.showNotification(title, opts)).catch(() => {});
  else new Notification(title, opts);
}

/* ---------- Écran Aujourd'hui ---------- */
function greeting() {
  const h = new Date().getHours();
  const g = h < 5 ? 'Bonsoir' : h < 18 ? 'Bonjour' : 'Bonsoir';
  return g + (S().name ? ' ' + S().name : '') + ' 👋';
}
function streak() {
  const days = new Set(db.log.filter((l) => l.sec >= 60).map((l) => dayKey(l.t)));
  if (focusSec((l) => dayKey(l.t) === today()) >= 60) days.add(today());
  const d = new Date(); d.setHours(12, 0, 0, 0);
  if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1);
  let n = 0; while (days.has(dayKey(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
function backupNudge() {
  const old = !S().lastBackup || Date.now() - S().lastBackup > 7 * 864e5;
  const has = db.log.length >= 3 || db.tasks.length >= 3;
  const b = $('#nudge'); b.hidden = !(old && has && S().onboarded && !S().nudgeOff);
}
function renderGoal() {
  backupNudge();
  const sec = focusSec((l) => dayKey(l.t) === today());
  const goal = S().goal * 60, pct = Math.min(100, Math.round((sec / goal) * 100));
  $('#goal-text').textContent = '🎯 ' + dur(sec) + ' / ' + fmtGoal(S().goal);
  const n = streak(); $('#streak-text').textContent = n ? '🔥 ' + n + ' jour' + (n > 1 ? 's' : '') : '';
  const f = $('#goal-fill'); f.style.width = pct + '%'; f.classList.toggle('done', sec >= goal);
}
function renderChips() {
  const box = $('#chips'); box.textContent = '';
  S().profiles.forEach((p) => {
    const b = el('button', 'pchip' + (p.id === S().active ? ' on' : ''), p.emoji + ' ' + p.name);
    b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', p.id === S().active);
    b.onclick = () => { S().active = p.id; save(); renderToday(); };
    box.append(b);
  });
  const add = el('button', 'pchip add', '+ Profil'); add.onclick = () => openProfileForm(null); box.append(add);
}
function renderToday() {
  const t = today(); renderRemBadge();
  renderChips(); renderGoal();
  const list = db.tasks.filter((x) => x.date === t && x.profile === S().active)
    .sort((a, b) => a.time.localeCompare(b.time) || a.created - b.created);
  const ul = $('#task-list'); ul.textContent = '';
  list.forEach((task) => {
    const li = el('li', 'task' + (task.done ? ' done' : '') + (db.timer && db.timer.taskId === task.id ? ' active' : ''));
    const chk = el('button', 'check'); chk.setAttribute('aria-label', task.done ? 'Décocher' : 'Cocher');
    chk.innerHTML = '<span>' + ICON.check + '</span>';
    chk.onclick = () => { task.done = !task.done; save(); renderToday(); syncReminders(); };
    const main = el('button', 'task-main');
    main.setAttribute('aria-label', 'Lancer le minuteur : ' + task.title);
    const rr = task.rid && db.recur.find((x) => x.id === task.rid);
    main.append(el('span', 'task-time', task.time + (task.rid ? ' · 🔁' + (rr ? ' ' + repeatText(rr.days) : '') : '')), el('span', 'task-title', task.title));
    if (task.est) {
      const sess = task.sess || 0, left = Math.max(0, task.est - sess) * workMin(task);
      const bar = el('span', 'est-bar'); const fill = el('i'); fill.style.width = Math.min(100, Math.round(sess / task.est * 100)) + '%';
      if (sess >= task.est) fill.className = 'full'; bar.append(fill);
      main.append(el('span', 'est-txt', '🍅 ' + sess + '/' + task.est + (sess >= task.est ? ' · estimation atteinte ✓' : ' · reste ~' + fmtMin(left))), bar);
    }
    main.onclick = () => startFromTask(task);
    const ed = el('button', 'mini'); ed.innerHTML = ICON.edit; ed.setAttribute('aria-label', 'Modifier');
    ed.onclick = () => openTaskForm(task);
    const del = el('button', 'mini del'); del.innerHTML = ICON.trash; del.setAttribute('aria-label', 'Supprimer');
    del.onclick = async () => {
      const rec = task.rid && db.recur.some((x) => x.id === task.rid);
      const r = rec ? await ask('Supprimer cette tâche répétée ?', task.title, 'Toute la série', 'Annuler', 'Seulement aujourd’hui')
                    : await ask('Supprimer cette tâche ?', task.title, 'Supprimer', 'Annuler');
      if (!r) return;
      if (r === true && rec) db.recur = db.recur.filter((x) => x.id !== task.rid);
      db.tasks = db.tasks.filter((x) => x.id !== task.id); save(); renderToday(); syncReminders();
    };
    li.append(chk, main, ed, del); ul.append(li);
  });
  const todo = list.filter((x) => !x.done && x.est);
  const eb = $('#est-total'); eb.hidden = !todo.length;
  if (todo.length) { const left = todo.reduce((a, x) => a + Math.max(0, x.est - (x.sess || 0)) * workMin(x), 0); eb.textContent = left ? '⏳ Il reste environ ' + fmtMin(left) + ' de concentration pour tes tâches estimées' : '✅ Estimations atteintes : pense à cocher tes tâches'; }
  $('#today-empty').hidden = list.length > 0;
  const done = list.filter((x) => x.done).length;
  const d = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  $('#today-sub').textContent = greeting() + ' · ' + d + (list.length ? ' · ' + done + '/' + list.length + ' faite' + (done > 1 ? 's' : '') : '');
}

function nowTime() { const d = new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
let editingId = null, fDays = new Set();
function drawDays() {
  const box = $('#f-days'); box.textContent = '';
  DAYN.forEach((n, i) => {
    const b = el('button', 'dchip' + (fDays.has(i) ? ' on' : ''), n); b.type = 'button'; b.setAttribute('aria-label', DAYF[i]); b.setAttribute('aria-pressed', fDays.has(i));
    b.onclick = () => { if (fDays.has(i)) fDays.delete(i); else fDays.add(i); drawDays(); };
    box.append(b);
  });
}
$('#f-repeat').onchange = () => {
  const v = $('#f-repeat').value; $('#f-days').hidden = v !== 'custom';
  if (v === 'custom') { if (!fDays.size) fDays.add(wdIndex(new Date())); drawDays(); }
};
function drawEst(workM, value) {
  const sel = $('#f-est'); sel.textContent = '';
  const o0 = el('option', '', 'Aucune'); o0.value = '0'; sel.append(o0);
  for (let n = 1; n <= 8; n++) { const o = el('option', '', n + ' session' + (n > 1 ? 's' : '') + ' · ' + fmtMin(n * workM)); o.value = String(n); sel.append(o); }
  sel.value = String(value || 0);
}
function openTaskForm(task) {
  editingId = task ? task.id : null;
  drawEst(task ? workMin(task) : activeP().work, task ? task.est : 0);
  const r = task && task.rid && db.recur.find((x) => x.id === task.rid);
  fDays = new Set(r ? r.days : []);
  $('#f-repeat').value = r ? repeatKind(r.days) : 'none'; $('#f-repeat').onchange();
  $('#dlg-task-title').textContent = task ? 'Modifier la tâche' : 'Nouvelle tâche (' + activeP().emoji + ' ' + activeP().name + ')';
  $('#f-title').value = task ? task.title : '';
  $('#f-time').value = task ? task.time : nowTime();
  $('#dlg-task').showModal();
  setTimeout(() => $('#f-title').focus(), 50);
}
$('#btn-add').onclick = () => openTaskForm(null);
$('#f-cancel').onclick = () => $('#dlg-task').close();
$('#form-task').onsubmit = async (e) => {
  e.preventDefault();
  const title = $('#f-title').value.trim(); const time = $('#f-time').value;
  if (!title || !time) return;
  const est = +$('#f-est').value || 0; const kind = $('#f-repeat').value;
  const days = kind === 'daily' ? [0, 1, 2, 3, 4, 5, 6] : kind === 'weekdays' ? [0, 1, 2, 3, 4] : kind === 'custom' ? [...fDays].sort() : [];
  if (kind === 'custom' && !days.length) { await ask('Choisis au moins un jour', 'Touche les lettres pour choisir les jours de répétition.', 'OK'); return; }
  let note = null;
  if (editingId) {
    const t = db.tasks.find((x) => x.id === editingId);
    if (t) {
      t.title = title; t.time = time; t.est = est; if (db.timer && db.timer.taskId === t.id) db.timer.title = title;
      const r = t.rid && db.recur.find((x) => x.id === t.rid);
      if (r && !days.length) { db.recur = db.recur.filter((x) => x !== r); delete t.rid; }       // répétition arrêtée
      else if (r) Object.assign(r, { title, time, days, est });                                        // modifie toute la série
      else if (days.length) { const nr = mkRecur(title, time, t.profile, days, est); t.rid = nr.id; nr.last = today(); }
    }
  } else if (days.length) {
    const r = mkRecur(title, time, S().active, days, est);
    if (days.includes(wdIndex(new Date()))) {
      r.last = today(); db.tasks.push({ id: uid(), title, time, done: false, date: today(), created: Date.now(), profile: S().active, nid: ++db.nid, rid: r.id, est });
    } else note = 'Première occurrence : ' + DAYF[days.find((d) => d > wdIndex(new Date())) ?? days[0]] + ' à ' + time + '.';
  } else {
    db.tasks.push({ id: uid(), title, time, done: false, date: today(), created: Date.now(), profile: S().active, nid: ++db.nid, est });
  }
  save(); $('#dlg-task').close(); renderToday(); syncReminders();
  if (note) ask('Tâche répétée créée 🔁', note, 'OK');
};
function mkRecur(title, time, profile, days, est) {
  const r = { id: uid(), title, time, profile, days, est: est || 0, last: '', created: Date.now() }; db.recur.push(r); return r;
}

/* ---------- Profils ---------- */
let editingProfile = null, pEmoji = EMOJIS[0];
function openProfileForm(p) {
  editingProfile = p ? p.id : null; pEmoji = p ? p.emoji : EMOJIS[S().profiles.length % EMOJIS.length];
  $('#dlg-profile-title').textContent = p ? 'Modifier le profil' : 'Nouveau profil';
  $('#p-name').value = p ? p.name : '';
  $('#p-work').value = p ? p.work : 25; $('#p-short').value = p ? p.short : 5; $('#p-long').value = p ? p.long : 15;
  const box = $('#p-emojis'); box.textContent = '';
  EMOJIS.forEach((e) => {
    const b = el('button', e === pEmoji ? 'on' : '', e); b.type = 'button';
    b.onclick = () => { pEmoji = e; [...box.children].forEach((c) => c.classList.toggle('on', c === b)); };
    box.append(b);
  });
  $('#dlg-profile').showModal();
}
$('#p-cancel').onclick = () => $('#dlg-profile').close();
const clampN = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(+v) || lo));
$('#form-profile').onsubmit = (e) => {
  e.preventDefault();
  const name = $('#p-name').value.trim(); if (!name) return;
  const w = clampN($('#p-work').value, 1, 180), s = clampN($('#p-short').value, 1, 60), l = clampN($('#p-long').value, 1, 90);
  if (editingProfile) Object.assign(profById(editingProfile), { name, emoji: pEmoji, work: w, short: s, long: l });
  else { const p = mkProfile(name, pEmoji, w, s, l); S().profiles.push(p); S().active = p.id; }
  save(); $('#dlg-profile').close(); show(view);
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
function playSound(id) {
  const spec = SOUNDS[id] || SOUNDS.carillon, c = audio(); if (!c) return;
  spec.notes.forEach((n) => {
    const t0 = c.currentTime + n.t, a = n.a || 0.02, pk = Math.max(0.0002, n.g * S().volume);
    const o = c.createOscillator(), g = c.createGain();
    o.type = n.w || 'sine'; o.frequency.value = n.f;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(pk, t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + n.d);
    o.connect(g); g.connect(c.destination); o.start(t0); o.stop(t0 + n.d + 0.05);
  });
}
function chime() {                                      // sonnerie de fin quand l'appli est ouverte
  const s = S().sound;
  if (s !== 'silent') { playSound(SOUNDS[s] ? s : 'carillon'); if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 600]); }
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
   L'état garde l'HEURE DE FIN (endAt) et non un compteur : si je quitte l'appli puis je reviens,
   le temps restant est recalculé avec l'horloge, donc toujours juste. */
const now = () => Date.now();
const remaining = (t) => (t.status === 'running' ? Math.max(0, t.endAt - now()) : t.remaining);
const mins = (p) => ({ work: p.work * 60000, short: p.short * 60000, long: p.long * 60000 });

function startTimer(task) {
  audio();
  const p = task ? profById(task.profile) : activeP(); const durs = mins(p);
  db.timer = { taskId: task ? task.id : null, title: task ? task.title : 'Session libre', durs,
    phase: 'work', status: 'running', total: durs.work, remaining: durs.work, endAt: now() + durs.work, cycle: 0 };
  save(); show('timer');
  if (S().notifEnd) ensureNotifPerms(false).then(() => scheduleEnd()); else cancelEnd();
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
  if (sec >= 10) { db.log.push({ t: now(), sec, task: t.title }); addSpent(t.taskId, sec, false); }
}
function pauseTimer() { const t = db.timer; t.remaining = remaining(t); t.status = 'paused'; save(); cancelEnd(); renderTimer(); }
function resumeTimer() { const t = db.timer; audio(); t.endAt = now() + t.remaining; t.status = 'running'; save(); scheduleEnd(); renderTimer(); }
function beginPhase() { resumeTimer(); }
async function stopTimer() {
  const t = db.timer; if (!t) return;
  if (t.status !== 'ready' && !(await ask('Arrêter le minuteur ?', t.phase === 'work' ? 'Le temps déjà travaillé sera gardé dans le bilan.' : 'La pause sera abandonnée.', 'Arrêter', 'Continuer'))) return;
  const cur = db.timer; if (!cur) return;
  logFocus(cur); db.timer = null; save(); cancelEnd(); wakeLock(false); renderTimer(); renderToday();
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
  const [ntitle, nbody] = phaseTexts(t, t.phase);
  let reached = false;
  if (wasWork) {
    db.log.push({ t: t.endAt, sec: Math.round(t.total / 1000), task: t.title }); t.cycle++;
    addSpent(t.taskId, Math.round(t.total / 1000), true);
    const tk = t.taskId && taskOf(t.taskId); reached = !!(tk && tk.est && tk.sess >= tk.est);
  }
  const next = wasWork ? (t.cycle % 4 === 0 ? 'long' : 'short') : 'work';
  Object.assign(t, { phase: next, status: 'ready', total: t.durs[next], remaining: t.durs[next], endAt: 0 });
  save(); wakeLock(false); renderTimer(); renderStats(); renderGoal();
  if (document.hidden) webNotify(ntitle, nbody); else if (!endNotif) chime();   // Android sonne déjà s'il a une notification
  if (LN) setTimeout(() => { if (!document.hidden) LN.removeDeliveredNotifications({ notifications: [{ id: 1 }] }).catch(() => {}); }, 1500);
  let title, text, yes;
  const lg = Math.round(t.durs.long / 60000), sh = Math.round(t.durs.short / 60000), wk = Math.round(t.durs.work / 60000);
  if (wasWork) {
    title = 'Session terminée 🎉';
    text = next === 'long' ? 'Bravo, 4 sessions de suite ! Prends une grande pause de ' + lg + ' minutes.' : 'Bien joué ! Prends une pause de ' + sh + ' minutes.';
    if (reached) text += ' ✅ Estimation atteinte : tu peux cocher la tâche !';
    yes = 'Lancer la pause (' + (next === 'long' ? lg : sh) + ' min)';
  } else {
    title = 'Pause terminée ⏰'; text = 'C’est reparti ! Une nouvelle session de ' + wk + ' minutes t’attend.'; yes = 'Lancer le travail';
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
  const tk = t.taskId && taskOf(t.taskId), te = $('#timer-est'); te.hidden = !(tk && tk.est);
  if (tk && tk.est) te.textContent = t.phase === 'work' ? '🍅 Session ' + Math.min(tk.est, (tk.sess || 0) + 1) + ' sur ' + tk.est : '🍅 ' + (tk.sess || 0) + ' sur ' + tk.est + ' sessions terminées';
  $('#time-left').textContent = fmt(rem);
  $('#time-hint').textContent = t.status === 'paused' ? 'En pause' : t.status === 'ready' ? 'Prêt' : '';
  $('#ring-fg').style.strokeDashoffset = String(CIRC * (1 - (t.total - rem) / t.total));
  const inCycle = t.phase === 'work' ? t.cycle % 4 : (t.phase === 'long' ? 4 : t.cycle % 4 || 4);
  const dots = $('#dots'); if (dots.children.length !== 4) { dots.textContent = ''; for (let i = 0; i < 4; i++) dots.append(el('span', 'dot')); }
  [...dots.children].forEach((d, i) => d.classList.toggle('on', i < inCycle));
  $('#btn-main').textContent = t.status === 'running' ? 'Pause' : t.status === 'paused' ? 'Reprendre'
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
function dur(sec) { const m = Math.floor(sec / 60), h = Math.floor(m / 60); return h ? h + ' h ' + pad(m % 60) : m + ' min'; }
function weekDays() {
  const d = new Date(); d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => { const x = new Date(d); x.setDate(d.getDate() + i); return dayKey(x); });
}
function renderStats() {
  const days = weekDays(), t = today();
  const per = days.map((k) => focusSec((l) => dayKey(l.t) === k));
  const todaySec = per[days.indexOf(t)] || 0;
  const weekSec = per.reduce((a, b) => a + b, 0);
  const nToday = db.log.filter((l) => dayKey(l.t) === t).length;
  const nWeek = db.log.filter((l) => days.includes(dayKey(l.t))).length;
  $('#stat-today').textContent = dur(todaySec); $('#stat-week').textContent = dur(weekSec);
  $('#stat-today-n').textContent = nToday + ' session' + (nToday > 1 ? 's' : '');
  $('#stat-week-n').textContent = nWeek + ' session' + (nWeek > 1 ? 's' : '');
  const n = streak(); $('#stat-streak').textContent = n + ' jour' + (n > 1 ? 's' : '');
  $('#stat-goal').textContent = Math.min(999, Math.round(todaySec / (S().goal * 60) * 100)) + ' %';
  $('#stat-goal-n').textContent = 'sur ' + fmtGoal(S().goal);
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

/* ---------- Rappels (notes qui me rappellent) ---------- */
const REP = { none: 'Une seule fois', daily: 'Tous les jours', weekly: 'Chaque semaine', monthly: 'Chaque mois' };
function whenText(ts) {
  const d = new Date(ts), n = new Date(), tm = new Date(n); tm.setDate(tm.getDate() + 1);
  const t = pad(d.getHours()) + ':' + pad(d.getMinutes()), k = dayKey(d);
  if (k === dayKey(n)) return 'Aujourd’hui ' + t;
  if (k === dayKey(tm)) return 'Demain ' + t;
  return d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }) + ' ' + t;
}
function nextOcc(r) {                              // prochaine occurrence à venir d'un rappel répété
  const d = new Date(r.at), day = d.getDate(); let guard = 0;
  do {
    if (r.repeat === 'daily') d.setDate(d.getDate() + 1);
    else if (r.repeat === 'weekly') d.setDate(d.getDate() + 7);
    else { d.setDate(1); d.setMonth(d.getMonth() + 1); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); }
  } while (d.getTime() <= Date.now() && ++guard < 2000);
  return d.getTime();
}
function quickAt(kind) {
  const d = new Date();
  if (kind === '10m') d.setMinutes(d.getMinutes() + 10);
  else if (kind === '1h') d.setHours(d.getHours() + 1);
  else if (kind === 'evening') { d.setHours(20, 0, 0, 0); if (d.getTime() <= Date.now() + 60000) d.setDate(d.getDate() + 1); }
  else { d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); }
  if (kind === '10m' || kind === '1h') d.setSeconds(0, 0); return Math.max(d.getTime(), Date.now() + 5000);
}
let toastT = null;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 2600); }
function createRem(text, at, repeat) {
  db.reminders.push({ id: uid(), text, at, repeat: repeat || 'none', done: false, fired: false, nid: ++db.nid, created: Date.now() });
  save(); renderReminders(); renderRemBadge();
  toast('🔔 Rappel : ' + whenText(at));
  ensureNotifPerms(true).then(() => syncReminders());
}
function renderQuick() {
  const box = $('#rem-quick'); if (box.children.length) return;
  [['10m', 'Dans 10 min'], ['1h', 'Dans 1 h'], ['evening', 'Ce soir 20 h'], ['tomorrow', 'Demain 9 h'], ['pick', '📅 Choisir…']].forEach(([k, label]) => {
    const b = el('button', 'pchip' + (k === 'pick' ? ' add' : ''), label); b.type = 'button';
    b.onclick = () => {
      const inp = $('#rem-text'), text = inp.value.trim();
      if (k === 'pick') { openRemForm(null, text); return; }
      if (!text) { inp.classList.add('err'); inp.focus(); setTimeout(() => inp.classList.remove('err'), 900); toast('Écris d’abord ton rappel 👆'); return; }
      createRem(text, quickAt(k)); inp.value = '';
    };
    box.append(b);
  });
}
function remItem(r) {
  const late = !r.done && r.at <= Date.now();
  const li = el('li', 'task rem' + (r.done ? ' done' : '') + (late ? ' late' : ''));
  const chk = el('button', 'check'); chk.setAttribute('aria-label', r.done ? 'Remettre' : 'Fait'); chk.innerHTML = '<span>' + ICON.check + '</span>';
  chk.onclick = () => completeRem(r);
  const main = el('button', 'task-main'); main.setAttribute('aria-label', 'Modifier le rappel : ' + r.text);
  main.append(el('span', 'task-time', (late ? '⚠️ ' : '') + whenText(r.at) + (r.repeat !== 'none' ? ' · 🔁 ' + REP[r.repeat] : '')), el('span', 'task-title', r.text));
  main.onclick = () => openRemForm(r);
  li.append(chk, main);
  if (late) { const sn = el('button', 'mini'); sn.innerHTML = ICON.snooze; sn.setAttribute('aria-label', 'Reporter de 10 minutes'); sn.onclick = () => snoozeRem(r); li.append(sn); }
  const del = el('button', 'mini del'); del.innerHTML = ICON.trash; del.setAttribute('aria-label', 'Supprimer');
  del.onclick = async () => { if (await ask('Supprimer ce rappel ?', r.text, 'Supprimer', 'Annuler')) { db.reminders = db.reminders.filter((x) => x.id !== r.id); save(); renderReminders(); renderRemBadge(); syncReminders(); } };
  li.append(del); return li;
}
function completeRem(r) {
  if (r.done) { r.done = false; r.fired = r.at <= Date.now(); }
  else if (r.repeat !== 'none') { r.at = nextOcc(r); r.fired = false; toast('Prochain rappel : ' + whenText(r.at)); }
  else { r.done = true; r.doneAt = Date.now(); }
  save(); renderReminders(); renderRemBadge(); syncReminders();
}
function snoozeRem(r) { r.at = Date.now() + 10 * 60000; r.fired = false; save(); renderReminders(); renderRemBadge(); syncReminders(); toast('Reporté à ' + whenText(r.at)); }
function renderReminders() {
  renderQuick();
  const n = Date.now(), tk = today(), tm = new Date(); tm.setDate(tm.getDate() + 1); const tmk = dayKey(tm);
  const act = db.reminders.filter((r) => !r.done).sort((a, b) => a.at - b.at);
  const groups = [['En retard', act.filter((r) => r.at <= n)], ['Aujourd’hui', act.filter((r) => r.at > n && dayKey(r.at) === tk)],
    ['Demain', act.filter((r) => r.at > n && dayKey(r.at) === tmk)], ['Plus tard', act.filter((r) => r.at > n && dayKey(r.at) > tmk)],
    ['Terminés', db.reminders.filter((r) => r.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0)).slice(0, 5)]];
  const box = $('#rem-list'); box.textContent = '';
  groups.forEach(([name, list]) => {
    if (!list.length) return;
    const h = el('h2', name === 'En retard' ? 'late-h' : '', name); const ul = el('ul', 'tasks'); list.forEach((r) => ul.append(remItem(r))); box.append(h, ul);
  });
  $('#rem-empty').hidden = db.reminders.length > 0;
}
function renderRemBadge() {
  const n = Date.now(), late = db.reminders.filter((r) => !r.done && r.at <= n).length;
  $('#rem-dot').hidden = !late;
  const tk = today(), todo = db.reminders.filter((r) => !r.done && (r.at <= n || dayKey(r.at) === tk));
  const b = $('#rem-today'); b.hidden = !todo.length;
  if (todo.length) b.textContent = '🔔 ' + todo.length + ' rappel' + (todo.length > 1 ? 's' : '') + ' aujourd’hui' + (late ? ' · ' + late + ' en retard' : '');
  b.classList.toggle('late', !!late);
}
$('#rem-today').onclick = () => show('reminders');
$('#rem-text').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#rem-quick').children[0].click(); } };
let editingRem = null;
function toDateTime(ts) { const d = new Date(ts); return [dayKey(d), pad(d.getHours()) + ':' + pad(d.getMinutes())]; }
function openRemForm(r, text) {
  editingRem = r ? r.id : null;
  $('#dlg-rem-title').textContent = r ? 'Modifier le rappel' : 'Nouveau rappel';
  const [dd, tt] = toDateTime(r ? r.at : quickAt('1h'));
  $('#r-text').value = r ? r.text : (text || ''); $('#r-date').value = dd; $('#r-time').value = tt; $('#r-repeat').value = r ? r.repeat : 'none';
  $('#dlg-rem').showModal(); setTimeout(() => $('#r-text').focus(), 50);
}
$('#r-cancel').onclick = () => $('#dlg-rem').close();
$('#form-rem').onsubmit = async (e) => {
  e.preventDefault();
  const text = $('#r-text').value.trim(), at = new Date($('#r-date').value + 'T' + $('#r-time').value).getTime(), repeat = $('#r-repeat').value;
  if (!text || isNaN(at)) return;
  if (at <= Date.now()) { await ask('Heure déjà passée', 'Choisis une date et une heure à venir.', 'OK'); return; }
  if (editingRem) { const r = db.reminders.find((x) => x.id === editingRem); if (r) Object.assign(r, { text, at, repeat, done: false, fired: false }); save(); renderReminders(); renderRemBadge(); syncReminders(); }
  else { createRem(text, at, repeat); $('#rem-text').value = ''; }
  $('#dlg-rem').close();
};
/* Au moment du rappel : message + sonnerie si l'appli est ouverte, notification sinon. */
function checkReminders() {
  const n = Date.now(), due = db.reminders.filter((r) => !r.done && !r.fired && r.at <= n);
  if (!due.length) return;
  if (!document.hidden && $('#dlg-msg').open) return;                      // un autre message est affiché : on réessaie
  due.forEach((r) => (r.fired = true)); save(); renderRemBadge(); if (view === 'reminders') renderReminders();
  const first = due[0], more = due.length > 1 ? ' (+ ' + (due.length - 1) + ' autre' + (due.length > 2 ? 's' : '') + ')' : '';
  if (document.hidden) { webNotify('🔔 Rappel', first.text); return; }
  if (!(LN && notifGranted)) chime();                                      // sinon Android sonne déjà
  ask('🔔 Rappel', first.text + more, 'Fait ✓', 'Plus tard', 'Reporter de 10 min').then((r) => {
    if (r === true) completeRem(first); else if (r === 'alt') snoozeRem(first);
  });
}
setInterval(checkReminders, 1000);

/* ---------- Sauvegarde / restauration ----------
   Un fichier .json que je garde où je veux (Drive, WhatsApp, e-mail…). Rien n'est envoyé automatiquement. */
function backupJSON() {
  return JSON.stringify({ app: 'mon-temps', format: 1, date: new Date().toISOString(),
    data: { tasks: db.tasks, log: db.log, recur: db.recur, reminders: db.reminders, settings: db.settings, theme: db.theme } }, null, 1);
}
const NP = (plugin, method, opts) => cap.nativePromise(plugin, method, opts || {});
async function doBackup() {
  const json = backupJSON(), name = 'mon-temps-sauvegarde-' + today() + '.json';
  try {
    if (native) {
      const f = await NP('Filesystem', 'writeFile', { path: name, data: json, directory: 'CACHE', encoding: 'utf8' });
      await NP('Share', 'share', { title: 'Sauvegarde Mon Temps', dialogTitle: 'Enregistrer la sauvegarde', files: [f.uri] });
    } else {
      const file = new File([json], name, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: 'Sauvegarde Mon Temps' });
      else { const a = el('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
    }
  } catch (e) {
    if (e && /cancel|abort/i.test(String(e.message || e.name || e))) return;     // annulé par moi
    await ask('Sauvegarde impossible', 'Essaie « Copier » pour coller la sauvegarde dans un message ou une note.', 'OK'); return;
  }
  S().lastBackup = Date.now(); save(); if (view === 'settings') renderSettings();
}
async function copyBackup() {
  try { await navigator.clipboard.writeText(backupJSON()); S().lastBackup = Date.now(); save(); await ask('Copié ✓', 'La sauvegarde est dans le presse-papiers. Colle-la dans une note ou un message à toi-même.', 'OK'); if (view === 'settings') renderSettings(); }
  catch (e) { await ask('Copie impossible', 'Utilise plutôt « Sauvegarder ».', 'OK'); }
}
function cleanBackup(j) {
  const d = j && j.app === 'mon-temps' && j.data; if (!d || !Array.isArray(d.tasks) || !Array.isArray(d.log) || !d.settings || !Array.isArray(d.settings.profiles)) return null;
  const str = (v, n) => String(v == null ? '' : v).slice(0, n);
  const profiles = d.settings.profiles.filter((p) => p && p.id).map((p) => ({ id: str(p.id, 40), name: str(p.name, 24) || 'Profil', emoji: str(p.emoji, 4) || '✨',
    work: clampN(p.work, 1, 180), short: clampN(p.short, 1, 60), long: clampN(p.long, 1, 90) }));
  if (!profiles.length) return null;
  const tasks = d.tasks.filter((t) => t && typeof t.title === 'string' && /^\d\d:\d\d$/.test(t.time || '') && /^\d{4}-\d\d-\d\d$/.test(t.date || ''))
    .map((t) => ({ id: str(t.id, 40) || uid(), title: str(t.title, 80), time: t.time, done: !!t.done, date: t.date, created: +t.created || Date.now(), profile: str(t.profile, 40), rid: t.rid ? str(t.rid, 40) : undefined,
      est: clampN(t.est || 0, 0, 8), sess: Math.max(0, Math.round(+t.sess || 0)), spent: Math.max(0, Math.round(+t.spent || 0)) }));
  const recur = (Array.isArray(d.recur) ? d.recur : []).filter((r) => r && r.id && typeof r.title === 'string' && /^\d\d:\d\d$/.test(r.time || '') && Array.isArray(r.days))
    .map((r) => ({ id: str(r.id, 40), title: str(r.title, 80), time: r.time, profile: str(r.profile, 40), days: [...new Set(r.days.map(Number).filter((n) => n >= 0 && n <= 6))].sort(), est: clampN(r.est || 0, 0, 8), last: /^\d{4}-\d\d-\d\d$/.test(r.last || '') ? r.last : '', created: +r.created || Date.now() }))
    .filter((r) => r.days.length);
  const reminders = (Array.isArray(d.reminders) ? d.reminders : []).filter((r) => r && typeof r.text === 'string' && +r.at > 0)
    .map((r) => ({ id: str(r.id, 40) || uid(), text: str(r.text, 120), at: +r.at, repeat: ['none', 'daily', 'weekly', 'monthly'].includes(r.repeat) ? r.repeat : 'none',
      done: !!r.done, doneAt: +r.doneAt || 0, fired: !!r.fired, nid: 0, created: +r.created || Date.now() }));
  const log = d.log.filter((l) => l && +l.t > 0 && +l.sec > 0).map((l) => ({ t: +l.t, sec: Math.round(+l.sec), task: str(l.task, 80) }));
  const st = Object.assign(defaults(), d.settings, { profiles, name: str(d.settings.name, 24), onboarded: true,
    goal: GOALS.includes(+d.settings.goal) ? +d.settings.goal : 120,
    sound: SOUNDS[d.settings.sound] || ['phone', 'silent'].includes(d.settings.sound) ? d.settings.sound : 'carillon',
    volume: Math.min(1, Math.max(0.2, +d.settings.volume || 0.8)) });
  return { tasks, log, recur, reminders, settings: st, theme: ['auto', 'light', 'dark'].includes(d.theme) ? d.theme : 'auto' };
}
async function restoreFrom(file) {
  let c = null;
  try { c = cleanBackup(JSON.parse(await file.text())); } catch (e) { /* fichier illisible */ }
  if (!c) { await ask('Fichier non reconnu', 'Ce fichier n’est pas une sauvegarde Mon Temps.', 'OK'); return; }
  if (!(await ask('Restaurer cette sauvegarde ?', c.tasks.length + ' tâche(s), ' + c.settings.profiles.length + ' profil(s), ' + c.log.length + ' session(s). Les données actuelles seront remplacées.', 'Restaurer', 'Annuler'))) return;
  await cancelEnd();
  if (LN) { try { const p = (await LN.getPending()).notifications || []; if (p.length) await LN.cancel({ notifications: p.map((n) => ({ id: n.id })) }); } catch (e) { /* rien */ } }
  localStorage.setItem(KEY, JSON.stringify({ tasks: c.tasks, log: c.log, recur: c.recur, reminders: c.reminders, timer: null, theme: c.theme, nid: 1000, settings: c.settings }));
  location.reload();
}
function backupAge() {
  const t = S().lastBackup; if (!t) return 'Jamais sauvegardé';
  const d = Math.floor((Date.now() - t) / 864e5); return 'Dernière sauvegarde : ' + (d === 0 ? 'aujourd’hui' : d === 1 ? 'hier' : 'il y a ' + d + ' jours');
}

$('#nudge-go').onclick = () => show('settings');
$('#nudge-x').onclick = () => { S().nudgeOff = true; save(); backupNudge(); };

/* ---------- Widget de l'écran d'accueil (application Android) ----------
   L'appli envoie un petit instantané (tâches, objectif, minuteur) au widget natif, qui l'affiche. */
function widgetSnapshot() {
  const t = db.timer, d = today();
  const list = db.tasks.filter((x) => x.date === d && !x.done).sort((a, b) => a.time.localeCompare(b.time) || a.created - b.created);
  const sec = focusSec((l) => dayKey(l.t) === d), goal = S().goal;
  return { date: d, goalText: '🎯 ' + dur(sec) + ' / ' + fmtGoal(goal), goalPct: Math.min(100, Math.round(sec / (goal * 60) * 100)), streak: streak(),
    total: db.tasks.filter((x) => x.date === d).length,
    tasks: list.slice(0, 4).map((x) => ({ time: x.time, title: x.title, est: x.est || 0, sess: x.sess || 0 })), more: Math.max(0, list.length - 4),
    timer: t ? { phase: PHASE_NAME[t.phase], title: t.title, status: t.status, endAt: t.endAt || 0, remaining: remaining(t) } : null };
}
let widgetTimer = null;
function pushWidget() {
  if (!native || !S().onboarded) return;
  clearTimeout(widgetTimer);
  widgetTimer = setTimeout(() => { try { NP('MonTempsWidget', 'update', { json: JSON.stringify(widgetSnapshot()) }).catch(() => {}); } catch (e) { /* rien */ } }, document.hidden ? 0 : 400);
}
document.addEventListener('visibilitychange', () => { if (document.hidden) pushWidget(); });
async function addWidget() {
  let r = { requested: false };
  try { r = await NP('MonTempsWidget', 'pin'); } catch (e) { /* ancienne version */ }
  pushWidget();
  if (!r.requested) await ask('Ajouter le widget', 'Appuie longtemps sur un espace vide de ton écran d’accueil, touche « Widgets », cherche « Mon Temps » et glisse-le sur l’écran.', 'OK');
  else setTimeout(() => { if (view === 'settings') renderSettings(); }, 2500);
}

/* ---------- Réglages ---------- */
function notifBlock(box, st) {
  const sec = el('div', 'set-sec');
  sec.append(
    row('Notification de fin du minuteur', toggle(S().notifEnd, (v) => { S().notifEnd = v; save(); if (v) ensureNotifPerms(true).then(() => { scheduleEnd(); if (view === 'settings') renderSettings(); }); else cancelEnd(); }, 'Notification de fin'), 'Sonne même si l’écran est éteint'),
    row('Rappel avant chaque tâche', select(REMINDS, S().remind === null ? 'null' : S().remind, (v) => { S().remind = v === 'null' ? null : +v; save(); ensureNotifPerms(true).then(syncReminders); })),
    row('Rappel chaque matin', toggle(S().daily, (v) => { S().daily = v; save(); ensureNotifPerms(true).then(syncReminders); }, 'Rappel quotidien'), 'Pour préparer ta journée'));
  if (S().daily) { const ti = el('input'); ti.type = 'time'; ti.value = S().dailyTime; ti.onchange = () => { if (ti.value) { S().dailyTime = ti.value; save(); syncReminders(); } }; sec.append(row('Heure du rappel', ti)); }
  if (st !== 'granted') {
    const b = el('button', 'btn primary', 'Autoriser'); b.onclick = async () => { S().permAsked = false; await ensureNotifPerms(true); renderSettings(); syncReminders(); };
    sec.append(row('Notifications non autorisées', b, 'Autorise-les pour recevoir les alertes'));
  }
  box.append(sec);
}
let rsTok = 0;
async function renderSettings() {
  const tok = ++rsTok; const box = $('#view-settings');
  const st = await permState(); const exact = native ? await exactOk() : true;
  if (view !== 'settings' || tok !== rsTok) return;
  box.textContent = '';
  box.append(el('h2', '', 'Toi'));
  const me = el('div', 'set-sec'); const ni = el('input'); ni.type = 'text'; ni.maxLength = 24; ni.value = S().name; ni.placeholder = 'Ton prénom';
  ni.onchange = () => { S().name = ni.value.trim(); save(); syncReminders(); }; me.append(row('Prénom', ni));
  const gs = select(GOALS.map((g) => [g, fmtGoal(g)]), GOALS.includes(S().goal) ? S().goal : 120, (v) => { S().goal = +v; save(); });
  me.append(row('Objectif par jour', gs, 'Temps de concentration visé')); box.append(me);

  box.append(el('h2', '', 'Profils'));
  const ps = el('div', 'set-sec');
  S().profiles.forEach((p) => {
    const r = el('div', 'set-row prow'); r.append(el('span', 'emo', p.emoji));
    const l = el('div', 'lbl', p.name); l.append(el('small', '', p.work + ' min · pause ' + p.short + ' · grande pause ' + p.long)); r.append(l);
    const ed = el('button', 'mini'); ed.innerHTML = ICON.edit; ed.setAttribute('aria-label', 'Modifier ' + p.name); ed.onclick = () => openProfileForm(p); r.append(ed);
    if (S().profiles.length > 1) {
      const del = el('button', 'mini del'); del.innerHTML = ICON.trash; del.setAttribute('aria-label', 'Supprimer ' + p.name);
      del.onclick = async () => {
        if (!(await ask('Supprimer le profil « ' + p.name + ' » ?', 'Ses tâches seront aussi supprimées.', 'Supprimer', 'Annuler'))) return;
        db.tasks = db.tasks.filter((x) => x.profile !== p.id); db.recur = db.recur.filter((x) => x.profile !== p.id); S().profiles = S().profiles.filter((x) => x.id !== p.id);
        ensureProfiles(); save(); syncReminders(); renderSettings();
      };
      r.append(del);
    }
    ps.append(r);
  });
  const add = el('button', 'btn primary', '+ Nouveau profil'); add.onclick = () => openProfileForm(null);
  ps.append(row('', add)); box.append(ps);

  box.append(el('h2', '', 'Sonnerie'));
  const sn = el('div', 'set-sec'); const rows = [];
  const choices = Object.keys(SOUNDS).map((k) => [k, SOUNDS[k].name, '']);
  if (native) choices.push(['phone', 'Son par défaut du téléphone', 'Choisi par Android']);
  choices.push(['silent', 'Silencieux', 'Notification sans son']);
  choices.forEach(([id, name, sub]) => {
    const b = el('button', 'snd' + (S().sound === id ? ' on' : '')); b.setAttribute('aria-pressed', S().sound === id);
    const l = el('span', 'snd-l', name); if (sub) l.append(el('small', '', sub));
    b.append(l, el('span', 'snd-ck', '✓')); rows.push([id, b]);
    b.onclick = () => {
      S().sound = id; save(); rows.forEach(([i, r]) => { r.classList.toggle('on', i === id); r.setAttribute('aria-pressed', i === id); });
      if (SOUNDS[id]) playSound(id);
      if (db.timer && db.timer.status === 'running') scheduleEnd();
      syncReminders();
    };
    sn.append(b);
  });
  const vo = el('input'); vo.type = 'range'; vo.min = 20; vo.max = 100; vo.step = 10; vo.value = Math.round(S().volume * 100); vo.setAttribute('aria-label', 'Volume');
  vo.onchange = () => { S().volume = +vo.value / 100; save(); if (SOUNDS[S().sound]) playSound(S().sound); };
  sn.append(row('Volume de l’appli ouverte', vo, native ? 'Écran éteint : le volume « notifications » du téléphone s’applique' : 'Notification : réglée par ton navigateur'));
  box.append(sn);
  box.append(el('h2', '', 'Notifications')); notifBlock(box, st);
  if (native) {
    const ex = el('div', 'set-sec'); const ok = exact;
    const b = el('button', 'btn', ok ? 'Activées ✓' : 'Activer'); b.onclick = askExact;
    ex.append(row('Alarmes précises', b, 'Pour sonner à la seconde près écran éteint')); box.append(ex);
  }

  if (native) {
    let wc = 0; try { wc = (await NP('MonTempsWidget', 'status')).count || 0; } catch (e) { /* rien */ }
    if (tok === rsTok) {
      box.append(el('h2', '', 'Écran d’accueil'));
      const wg = el('div', 'set-sec'); const wb = el('button', 'btn primary', wc ? 'Ajouter un autre' : 'Ajouter'); wb.onclick = addWidget;
      wg.append(row('Widget Mon Temps', wb, wc ? '✓ ' + wc + ' widget' + (wc > 1 ? 's' : '') + ' sur ton écran d’accueil' : 'Tâches du jour, objectif et minuteur')); box.append(wg);
    }
  }
  box.append(el('h2', '', 'Données'));
  const bk = el('div', 'set-sec');
  const bb = el('button', 'btn primary', 'Sauvegarder'); bb.onclick = doBackup;
  bk.append(row('Sauvegarder mes données', bb, backupAge()));
  const fi = el('input'); fi.type = 'file'; fi.accept = '.json,application/json'; fi.hidden = true; fi.id = 'restore-file';
  fi.onchange = () => { if (fi.files[0]) restoreFrom(fi.files[0]); fi.value = ''; };
  const rb = el('button', 'btn', 'Restaurer'); rb.onclick = () => fi.click();
  bk.append(row('Restaurer une sauvegarde', rb, 'Choisis un fichier .json'), fi);
  const cb = el('button', 'btn', 'Copier'); cb.onclick = copyBackup;
  bk.append(row('Copier dans le presse-papiers', cb, 'Si le partage ne marche pas')); box.append(bk);
  const dd = el('div', 'set-sec'); const rs = el('button', 'btn danger', 'Tout effacer');
  rs.onclick = async () => {
    if (!(await ask('Tout effacer ?', 'Tâches, profils et bilan seront supprimés de ce téléphone. Impossible d’annuler.', 'Tout effacer', 'Annuler'))) return;
    await cancelEnd(); if (LN) { try { const p = (await LN.getPending()).notifications || []; if (p.length) await LN.cancel({ notifications: p.map((n) => ({ id: n.id })) }); } catch (e) { /* rien */ } }
    localStorage.removeItem(KEY); location.reload();
  };
  dd.append(row('Effacer mes données', rs, 'Tout est stocké sur ce téléphone seulement')); box.append(dd);
  if (!native) {
    const up = el('div', 'set-sec'); const ub = el('button', 'btn', 'Mettre à jour');
    ub.onclick = async () => {
      try { (await navigator.serviceWorker.getRegistrations()).forEach((r) => r.unregister()); (await caches.keys()).forEach((k) => caches.delete(k)); } catch (e) { /* rien */ }
      location.reload();
    };
    up.append(row('Charger la dernière version', ub, 'Recharge l’appli (tes données restent)')); box.append(up);
  }
  box.append(el('p', 'sub', 'Mon Temps ' + VERSION + (native ? ' (application)' : ' (web)') + ' · aucune donnée envoyée sur internet'));
}

/* ---------- Première ouverture (onboarding) ---------- */
const ob = { step: 0, name: '', picks: new Set(['etudes']), rhythm: 'classic', custom: { w: 25, s: 5, l: 15 },
  goal: 120, end: true, remind: 5, daily: false, time: '08:00' };
function optBtn(on, html, sub, click) {
  const b = el('button', 'opt' + (on ? ' on' : '')); b.type = 'button';
  const w = el('div'); w.append(document.createTextNode(html)); if (sub) w.append(el('small', '', sub));
  b.append(w); b.onclick = click; return b;
}
const OB_STEPS = [
  (box) => {
    box.append(el('div', 'ob-hero', '⏱️'), el('h2', '', 'Bienvenue sur Mon Temps'),
      el('p', '', 'Organise ta journée et reste concentré. Quelques questions et c’est prêt (30 secondes).'));
    const i = el('input'); i.type = 'text'; i.maxLength = 24; i.placeholder = 'Comment t’appelles-tu ?'; i.value = ob.name;
    i.oninput = () => (ob.name = i.value); i.setAttribute('aria-label', 'Ton prénom'); box.append(i);
  },
  (box) => {
    box.append(el('h2', '', 'Que veux-tu organiser ?'), el('p', '', 'Chaque choix devient un profil avec ses propres tâches. Tu pourras en ajouter d’autres.'));
    const g = el('div', 'opts two');
    PRESETS.forEach((p) => g.append(optBtn(ob.picks.has(p.key), p.emoji + '  ' + p.name, '', () => {
      if (ob.picks.has(p.key)) ob.picks.delete(p.key); else ob.picks.add(p.key); renderOb();
    })));
    box.append(g);
  },
  (box) => {
    box.append(el('h2', '', 'Ton rythme de concentration'), el('p', '', 'Tu pourras le changer pour chaque profil.'));
    const g = el('div', 'opts');
    RHYTHMS.forEach((r) => g.append(optBtn(ob.rhythm === r.k, r.label, r.sub, () => { ob.rhythm = r.k; renderOb(); })));
    g.append(optBtn(ob.rhythm === 'custom', 'Personnalisé', 'Je choisis mes durées', () => { ob.rhythm = 'custom'; renderOb(); }));
    box.append(g);
    if (ob.rhythm === 'custom') {
      const tr = el('div', 'trio');
      [['Travail (min)', 'w', 180], ['Pause (min)', 's', 60], ['Grande pause', 'l', 90]].forEach(([lab, k, mx]) => {
        const l = el('label', '', lab); const i = el('input'); i.type = 'number'; i.min = 1; i.max = mx; i.value = ob.custom[k];
        i.oninput = () => (ob.custom[k] = clampN(i.value, 1, mx)); l.append(i); tr.append(l);
      });
      box.append(tr);
    }
  },
  (box) => {
    box.append(el('h2', '', 'Ton objectif par jour'), el('p', '', 'Combien de temps de concentration veux-tu viser chaque jour ?'));
    const g = el('div', 'opts two');
    GOALS.forEach((m) => g.append(optBtn(ob.goal === m, fmtGoal(m), m === 120 ? 'Recommandé' : '', () => { ob.goal = m; renderOb(); })));
    box.append(g);
  },
  (box) => {
    box.append(el('h2', '', 'Notifications'), el('p', '', 'Pour ne rien oublier, même écran éteint. Tu pourras tout changer dans Réglages.'));
    const s = el('div', 'set-sec');
    s.append(row('Fin du minuteur', toggle(ob.end, (v) => (ob.end = v), 'Fin du minuteur'), 'Sonne à la fin de chaque période'),
      row('Rappel avant une tâche', select(REMINDS, ob.remind === null ? 'null' : ob.remind, (v) => (ob.remind = v === 'null' ? null : +v))),
      row('Rappel chaque matin', toggle(ob.daily, (v) => { ob.daily = v; renderOb(); }, 'Rappel du matin')));
    if (ob.daily) { const ti = el('input'); ti.type = 'time'; ti.value = ob.time; ti.onchange = () => { if (ti.value) ob.time = ti.value; }; s.append(row('Heure', ti)); }
    box.append(s);
  },
];
function renderOb() {
  const box = $('#ob-body'); box.textContent = ''; OB_STEPS[ob.step](box);
  const dots = $('#ob-dots'); dots.textContent = ''; OB_STEPS.forEach((_, i) => dots.append(el('i', i <= ob.step ? 'on' : '')));
  $('#ob-back').style.visibility = ob.step ? 'visible' : 'hidden';
  const last = ob.step === OB_STEPS.length - 1;
  $('#ob-next').textContent = last ? 'C’est parti !' : 'Suivant';
  $('#ob-next').disabled = ob.step === 1 && ob.picks.size === 0;
  box.scrollTop = 0;
}
$('#ob-back').onclick = () => { if (ob.step) { ob.step--; renderOb(); } };
$('#ob-next').onclick = () => { if (ob.step < OB_STEPS.length - 1) { ob.step++; renderOb(); } else finishOb(); };
async function finishOb() {
  const r = ob.rhythm === 'custom' ? ob.custom : RHYTHMS.find((x) => x.k === ob.rhythm);
  Object.assign(S(), { name: ob.name.trim(), goal: ob.goal, notifEnd: ob.end, remind: ob.remind, daily: ob.daily, dailyTime: ob.time, onboarded: true });
  S().profiles = PRESETS.filter((p) => ob.picks.has(p.key)).map((p) => mkProfile(p.name, p.emoji, r.w, r.s, r.l));
  S().active = S().profiles[0] && S().profiles[0].id;
  ensureProfiles(); save();
  $('#onboard').hidden = true; show('today');
  if (ob.end || ob.remind !== null || ob.daily) { if (await ensureNotifPerms(true)) { syncReminders(); askExact(); } }
}

/* ---------- Installation & hors connexion ---------- */
let installEvt = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; $('#btn-install').hidden = false; });
$('#btn-install').onclick = async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; $('#btn-install').hidden = true; };
addEventListener('appinstalled', () => ($('#btn-install').hidden = true));
if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));

/* ---------- Démarrage ---------- */
let lastDay = today();
function dayCheck() { if (today() !== lastDay) { lastDay = today(); rollover(); syncReminders(); show(view); } }
setInterval(dayCheck, 30000);
ensureProfiles(); rollover(); applyTheme(); show('today'); pushWidget();
if (!S().onboarded) { $('#onboard').hidden = false; renderOb(); }
else syncReminders();
if (db.timer && db.timer.status === 'running') { tick(); if (db.timer) show('timer'); }
