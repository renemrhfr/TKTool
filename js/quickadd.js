// ============================================================
// SCHNELLERFASSUNG — eine Zeile statt Formular
// ============================================================
// Steht oben auf der Uebersicht. Eine Taste waehlt, was entsteht, der Rest
// steht im Text:
//
//   n  Todo        "Kapazitätsplanung schicken !!fr"        (!! = harte Frist)
//   w  Warte auf   "Review für Thomas @philipp !mi"         (Frist sonst +2 Werktage)
//   h  Highlight   "@lena Architektur-Review souverän moderiert"
//   c  Concern     "@david Blocker erst im Standup erwähnt"
//   p  1:1-Punkt   "@jonas PR-Größe ansprechen"
//
//   @name   Person (Vorname reicht, Anfang genuegt)
//   !datum  nur Datum ("anschauen am")    !!datum  harte Frist
//   (>datum geht weiter wie !datum. Bei "Warte auf" ist das Datum immer
//   die Frist zum Nachhaken, ein oder zwei ! sind dort gleich.)
//   datum:  heute, morgen, übermorgen, mo … so, 12.12., 12.12.2027, +3 (Tage), +2w (Wochen)
//
// Enter speichert und bleibt in der Zeile (fuer den naechsten Eintrag),
// Tab wechselt die Art, Esc verlaesst die Zeile. Das grosse Erfassen
// (Strg+K) bleibt fuer alles, was mehr Felder braucht.

const QA_MODES = [
  { id: 'todo', key: 'n', label: 'Todo', placeholder: 'Erfassen: n Todo · w Warte auf · h Highlight · c Concern · p 1:1-Punkt' },
  { id: 'waiting', key: 'w', label: 'Warte auf', placeholder: 'Was soll jemand tun? @Person  !Frist (sonst +2 Werktage)' },
  { id: 'highlight', key: 'h', label: 'Highlight', placeholder: '@Person Was lief gut?' },
  { id: 'concern', key: 'c', label: 'Concern', placeholder: '@Person Was ist dir aufgefallen?' },
  { id: 'point', key: 'p', label: '1:1-Punkt', placeholder: '@Person Was willst du im 1:1 ansprechen?' },
];
const QA_WAITING_WORKDAYS = 2;

// Lebt ueber render() hinweg: die Uebersicht wird nach jedem Speichern neu
// gezeichnet, der angefangene Text darf dabei nicht verloren gehen.
const qaState = { mode: 'todo', draft: '', editId: null, sourceRef: null, link: '', focus: false };

function qaMode() {
  return QA_MODES.find(m => m.id === qaState.mode) || QA_MODES[0];
}

// --- Parsen -------------------------------------------------------------
function qaNormalize(s) {
  return String(s || '').toLocaleLowerCase('de-AT').normalize('NFD').replace(/[̀-ͯ]/g, '');
}

function qaFindPerson(token, { teamOnly = false } = {}) {
  const q = qaNormalize(token);
  if (!q) return { person: null, matches: [] };
  const pool = data.persons.filter(p => !p.deleted && (!teamOnly || p.type !== 'kontakt'));
  const exact = pool.filter(p => qaNormalize(p.name.split(' ')[0]) === q || qaNormalize(p.name.replace(/\s+/g, '')) === q);
  const matches = exact.length ? exact : pool.filter(p =>
    qaNormalize(p.name).split(/\s+/).some(part => part.startsWith(q)) || qaNormalize(p.name.replace(/\s+/g, '')).startsWith(q));
  // Teammitglieder vor Kontakten, sonst alphabetisch.
  matches.sort((a, b) => (a.type === 'kontakt') - (b.type === 'kontakt') || comparePersonsByName(a, b));
  return { person: matches.length === 1 ? matches[0] : null, matches };
}

const QA_WEEKDAYS = { so: 0, mo: 1, di: 2, mi: 3, do: 4, fr: 5, sa: 6 };

function qaParseDate(token) {
  const t = qaNormalize(token).replace(/\.$/, '');
  const today = parseISO(todayStr());
  if (t === 'heute' || t === 'h') return toISO(today);
  if (t === 'morgen' || t === 'm') return toISO(addDays(today, 1));
  if (t === 'ubermorgen' || t === 'uebermorgen') return toISO(addDays(today, 2));
  const wd = t.slice(0, 2);
  if (t.length <= 10 && wd in QA_WEEKDAYS && /^[a-z]+$/.test(t)) {
    const diff = (QA_WEEKDAYS[wd] - today.getDay() + 7) % 7;
    return toISO(addDays(today, diff));
  }
  let m = t.match(/^\+(\d{1,3})([wd]?)$/);
  if (m) return toISO(addDays(today, Number(m[1]) * (m[2] === 'w' ? 7 : 1)));
  m = t.match(/^(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?$/);
  if (m) {
    let year = m[3] ? Number(m[3].length === 2 ? '20' + m[3] : m[3]) : today.getFullYear();
    const d = new Date(year, Number(m[2]) - 1, Number(m[1]), 12);
    if (d.getDate() !== Number(m[1])) return '';
    // "3.1." im Dezember meint den Januar danach.
    if (!m[3] && toISO(d) < toISO(today)) d.setFullYear(year + 1);
    return toISO(d);
  }
  return '';
}

function parseQuickAdd(raw, mode = qaState.mode) {
  const teamOnly = mode === 'highlight' || mode === 'concern' || mode === 'point';
  const out = { text: '', person: null, personToken: '', personMatches: [], deadline: '', date: '', errors: [] };
  const rest = [];
  for (const word of String(raw || '').split(/\s+/).filter(Boolean)) {
    if (word.length > 1 && word[0] === '@' && !out.personToken) {
      out.personToken = word.slice(1);
      const found = qaFindPerson(out.personToken, { teamOnly });
      out.person = found.person;
      out.personMatches = found.matches;
      continue;
    }
    const marker = word.match(/^(!!|!|>)(.+)$/);
    if (marker) {
      const iso = qaParseDate(marker[2]);
      if (iso) {
        if (marker[1] === '!!' || mode === 'waiting') out.deadline = iso; else out.date = iso;
        continue;
      }
    }
    rest.push(word);
  }
  out.text = rest.join(' ').trim();
  if (out.personToken && !out.person) {
    out.errors.push(out.personMatches.length > 1
      ? `@${out.personToken}: ${out.personMatches.slice(0, 3).map(p => p.name.split(' ')[0]).join(', ')}…`
      : `@${out.personToken} unbekannt`);
  }
  if (mode !== 'todo' && !out.person && !out.personToken) out.errors.push('@Person fehlt');
  if (mode === 'waiting' && !out.deadline) out.deadline = addWorkdaysISO(todayStr(), QA_WAITING_WORKDAYS);
  return out;
}

// --- Darstellung --------------------------------------------------------
function qaDateLabel(iso) {
  const today = todayStr();
  if (iso === today) return 'heute';
  if (iso === toISO(addDays(parseISO(today), 1))) return 'morgen';
  return `${formatWeekdayShort(iso)} ${formatDateShort(iso)}`;
}

function qaPreviewHtml() {
  const mode = qaMode();
  if (!qaState.draft.trim()) {
    return qaState.editId ? 'Bestehendes Todo wird weitergegeben — @Person und !Frist ergänzen'
      : mode.id === 'waiting' ? `<span>${esc(mode.label)}:</span> @Person · !Frist (sonst +2 Werktage) · Tab wechselt · Esc schließt`
      : `<span>${esc(mode.label)}:</span> @Person · !Datum · !!harte Frist · Tab wechselt · Esc schließt`;
  }
  const p = parseQuickAdd(qaState.draft);
  const chips = [`<span class="qa-chip">${esc(mode.label)}</span>`];
  if (p.person) chips.push(`<span class="qa-chip">@${esc(p.person.name)}</span>`);
  if (p.deadline) chips.push(`<span class="qa-chip is-danger">${qaMode().id === 'waiting' ? 'Frist' : 'harte Frist'} ${esc(qaDateLabel(p.deadline))}</span>`);
  if (p.date) chips.push(`<span class="qa-chip">am ${esc(qaDateLabel(p.date))}</span>`);
  if (qaState.editId) chips.push('<span class="qa-chip">bestehendes Todo</span>');
  if (qaState.link) chips.push('<span class="qa-chip">mit Link</span>');
  const errs = p.errors.map(e => `<span class="qa-err">${esc(e)}</span>`).join('');
  const details = ['todo', 'waiting'].includes(qaState.mode) ? ' <kbd>⇧⏎</kbd> mit Details' : '';
  return chips.join('') + errs + (p.errors.length ? '' : `<span class="qa-enter"><kbd>⏎</kbd> speichern${details}</span>`);
}

// Eine Befehlszeile wie in Vim: in Ruhe die Blaetter (v o m r i q ?) und
// die Erfassen-Arten. Leertaste, dann n/w/h/c/p verwandelt sie in das Eingabefeld.
function renderQuickAdd() {
  const mode = qaMode();
  const onReviews = currentView === 'reviews';
  return `
    <div class="qa ${qaState.focus ? 'is-active' : ''}${qaState.draft ? ' has-draft' : ''}" id="quickAdd">
      <div class="qa-modes" role="tablist">
        ${QA_MODES.map(m => `<button type="button" class="qa-mode ${m.id === mode.id ? 'is-on' : ''}" onclick="openQuickAdd('${m.id}')" title="Leertaste, dann ${m.key}"><kbd>${m.key}</kbd>${esc(m.label)}</button>`).join('')}
      </div>
      <div class="qa-line">
      ${onReviews ? `<span class="qa-idle">${renderSheetMenu()}<span class="qa-idle-add"><kbd class="qa-space" title="Leertaste, dann die Art">␣</kbd><span class="qa-idle-then">dann</span>${QA_MODES.map(m => `<button type="button" class="qa-key" onclick="openQuickAdd('${m.id}')" title="${esc(m.label)} erfassen (Leertaste, dann ${m.key})"><kbd>${m.key}</kbd></button>`).join('')}<span class="qa-idle-label">erfassen</span></span></span>` : ''}
      <input class="qa-input" id="qaInput" autocomplete="off" spellcheck="false" value="${esc(qaState.draft)}"
        placeholder="${qaState.focus || qaState.draft ? esc(mode.placeholder) : ''}" data-placeholder="${esc(mode.placeholder)}" aria-label="Schnellerfassung: ${esc(mode.label)}"
        oninput="qaState.draft=this.value;updateQuickAddPreview()" onkeydown="onQuickAddKey(event)"
        onfocus="qaState.focus=true;this.placeholder=this.dataset.placeholder;document.getElementById('quickAdd').classList.add('is-active')"
        onblur="qaState.focus=false;if(!this.value)this.placeholder='';document.getElementById('quickAdd')?.classList.remove('is-active')">
      </div>
      <div class="qa-preview" id="qaPreview">${qaPreviewHtml()}</div>
    </div>`;
}

function updateQuickAddPreview() {
  const el = document.getElementById('qaPreview');
  if (el) el.innerHTML = qaPreviewHtml();
}

// Oeffnet die Zeile in einer Art. prefill ersetzt den Text, ohne prefill
// bleibt ein angefangener Entwurf stehen.
function openQuickAdd(modeId, prefill = null) {
  qaState.mode = modeId;
  if (prefill) {
    qaState.draft = prefill.text || '';
    qaState.editId = prefill.editId || null;
    qaState.sourceRef = prefill.sourceRef || null;
    qaState.link = prefill.link || '';
  }
  const bar = document.getElementById('quickAdd');
  if (!bar) { navigate('reviews'); return setTimeout(() => openQuickAdd(modeId, prefill), 0); }
  bar.outerHTML = renderQuickAdd();
  const input = document.getElementById('qaInput');
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}

function resetQuickAdd() {
  Object.assign(qaState, { draft: '', editId: null, sourceRef: null, link: '' });
}

function onQuickAddKey(e) {
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    // Erst Kontext/Text weg, beim zweiten Esc raus aus der Zeile.
    if (qaState.draft || qaState.editId || qaState.sourceRef) { resetQuickAdd(); openQuickAdd(qaState.mode); }
    else e.target.blur();
    return;
  }
  if (e.key === 'Tab') {
    e.preventDefault();
    const i = QA_MODES.findIndex(m => m.id === qaState.mode);
    const next = QA_MODES[(i + (e.shiftKey ? -1 : 1) + QA_MODES.length) % QA_MODES.length];
    openQuickAdd(next.id);
    return;
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    saveQuickAdd({ details: e.shiftKey });
  }
}

// --- Speichern ----------------------------------------------------------
// details: danach gleich den Bearbeiten-Dialog mit dem Notizfeld oeffnen.
function saveQuickAdd({ details = false } = {}) {
  const mode = qaState.mode;
  const p = parseQuickAdd(qaState.draft, mode);
  if (p.errors.length) { toast(p.errors[0], 2500, 'error'); return; }
  if (!p.text && !(mode === 'waiting' && qaState.editId)) { toast('Text fehlt', 2000, 'error'); return; }
  const today = todayStr();
  const personId = p.person ? p.person.id : null;
  const first = p.person ? p.person.name.split(' ')[0] : '';
  let msg = '';
  let savedId = null;

  if (mode === 'todo' || mode === 'waiting') {
    const date = p.deadline || p.date || today;
    const fields = {
      text: p.text, personId, date, month: date.slice(0, 7), deadline: !!p.deadline,
      status: mode === 'waiting' ? 'waiting' : 'todo',
      ...(mode === 'waiting' ? { nudgedAt: today } : {}),
    };
    const existing = qaState.editId ? data.items.find(i => i.id === qaState.editId) : null;
    if (existing) {
      triageRememberItem('weitergegeben', existing, ['text', 'personId', 'date', 'month', 'deadline', 'status', 'nudgedAt']);
      Object.assign(existing, fields, { text: p.text || existing.text });
      savedId = existing.id;
    } else {
      const item = {
        id: uid(), type: 'todo', meetingId: null, notes: qaState.link || null,
        ...(qaState.sourceRef ? { sourceRef: qaState.sourceRef } : {}), ...fields,
      };
      data.items.push(item);
      savedId = item.id;
      triageRemember(mode === 'waiting' ? 'weitergegeben' : 'Todo angelegt', () => { data.items = data.items.filter(i => i.id !== item.id); });
    }
    msg = mode === 'waiting'
      ? `Wartet auf ${first} · Frist ${qaDateLabel(p.deadline)}`
      : `Todo ${p.deadline ? `mit Frist ${qaDateLabel(p.deadline)}` : `für ${qaDateLabel(date)}`}${first ? ` · @${first}` : ''}`;
  } else if (mode === 'highlight' || mode === 'concern') {
    const date = p.date || today;
    const item = { id: uid(), type: mode, status: 'done', text: p.text, personId, meetingId: null, date, month: date.slice(0, 7), notes: null };
    data.items.push(item);
    triageRemember(mode === 'highlight' ? 'Highlight' : 'Concern', () => { data.items = data.items.filter(i => i.id !== item.id); });
    msg = `${mode === 'highlight' ? 'Highlight' : 'Concern'} für ${first} notiert`;
  } else if (mode === 'point') {
    const meeting = addOneOnOnePoint(personId, p.text, qaState.link);
    msg = meeting.date ? `Punkt fürs 1:1 mit ${first} am ${formatDateShort(meeting.date)}` : `Punkt fürs 1:1 mit ${first} (noch ohne Datum)`;
  }

  // Ausgeloest aus dem Posteingang: Auswahl springt weiter.
  if (qaState.sourceRef || qaState.editId) triageAdvanceFrom(qaState.sourceRef || `todo:${qaState.editId}`)();
  resetQuickAdd();
  saveData(data);
  toast(msg + ' · z macht es rückgängig', 2600);
  render();
  if (details && savedId) {
    openEditItem(savedId);
    setTimeout(() => document.getElementById('editNotes')?.focus(), 60);
    return;
  }
  // Gleich weiter erfassen koennen.
  setTimeout(() => document.getElementById('qaInput')?.focus(), 0);
}

// --- Leertaste = erfassen ----------------------------------------------------
// Jede Taste hat genau eine Bedeutung: einfache Buchstaben wirken auf das
// Gewaehlte (p = Auswahl als 1:1-Punkt), Neues beginnt immer mit der
// Leertaste, danach die Art (wie ein Vim-Leader). Leertaste zweimal = Todo.
let captureLeader = null;
function captureLeaderContext() {
  if (typeof isPresenceOpen === 'function' && isPresenceOpen()) return 'presence';
  if (isOverlayOpen()) return null;
  if (currentView === 'reviews') return 'reviews';
  if (String(currentView).startsWith('meetings:detail') && typeof mfMeeting === 'function' && mfMeeting()) return 'meeting';
  return null;
}
function captureLeaderChoices(ctx) {
  if (ctx === 'reviews') return QA_MODES.map(m => ({ key: m.key, label: m.label, run: () => openQuickAdd(m.id) }));
  if (ctx === 'meeting') {
    const m = mfMeeting();
    return [
      ...mfModes(m).map(x => ({ key: x.key, label: x.label, run: () => mfOpenQuick(x.id) })),
      { key: 'p', label: 'Punkt', run: () => addPrepBullet(m.id) },
      { key: 'm', label: 'Mitschrift', run: () => mfFocusNotes() },
    ];
  }
  return [];
}
function showCaptureLeader(ctx) {
  const choices = captureLeaderChoices(ctx);
  captureLeader = ctx;
  let el = document.getElementById('leaderHint');
  if (!el) { el = document.createElement('div'); el.id = 'leaderHint'; el.className = 'leader-hint'; document.body.appendChild(el); }
  el.innerHTML = `<span class="leader-hint-title"><kbd>␣</kbd> erfassen:</span>`
    + choices.map(c => `<span class="leader-hint-item"><kbd>${esc(c.key)}</kbd>${esc(c.label)}</span>`).join('')
    + `<span class="leader-hint-esc"><kbd>Esc</kbd></span>`;
  el.hidden = false;
  document.getElementById('quickAdd')?.classList.add('is-leader');
}
function hideCaptureLeader() {
  captureLeader = null;
  const el = document.getElementById('leaderHint');
  if (el) el.hidden = true;
  document.getElementById('quickAdd')?.classList.remove('is-leader');
}
// Alte Gewohnheit (n/w/h/c/f ohne Leertaste): nur ein Hinweis, keine zweite Bedeutung.
function captureLeaderNudge(key) {
  toast(`Erfassen: Leertaste, dann ${key}`);
}
window.addEventListener('keydown', e => {
  if (captureLeader) {
    if (['Shift', 'CapsLock'].includes(e.key)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const ctx = captureLeader;
    hideCaptureLeader();
    if (e.key === 'Escape' || e.ctrlKey || e.metaKey || e.altKey) return;
    const choices = captureLeaderChoices(ctx);
    const choice = e.key === ' ' ? choices[0] : choices.find(c => c.key === e.key);
    if (choice) choice.run();
    return;
  }
  if (e.key !== ' ' || e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return;
  const ctx = captureLeaderContext();
  if (!ctx) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (ctx === 'presence') { document.getElementById('presenceInput')?.focus(); return; }
  showCaptureLeader(ctx);
}, true);
document.addEventListener('mousedown', () => { if (captureLeader) hideCaptureLeader(); }, true);
