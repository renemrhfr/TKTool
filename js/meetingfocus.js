// ============================================================
// MEETING-FOKUS — 1:1 und Standup ohne Ablenkung, mit Tasten
// ============================================================
// Ein geoeffnetes Meeting nimmt die ganze Breite ein (Liste weg, Esc
// fuehrt zurueck). Oben eine Zeile mit den Tasten, darunter nur, was im
// Gespraech gebraucht wird. Alles Seltene (Art, Export, Loeschen)
// steht klein rechts im Kopf, der Titel wird direkt angeklickt.
//
// Erfassen wie ueberall mit der Leertaste, dann (quickadd.js):
//   t  Todo/Follow-up Zeile "Text @person !!frist" wie in der Uebersicht (du)
//   w  Warte auf      die Person liefert, Frist zum Nachhaken (+2 Werktage)
//   h  Highlight      c  Concern     (nur 1:1, Person ist vorbelegt)
//   p  Punkt          neuer Vorbereitungspunkt
//   m  Mitschrift
// Ohne Leertaste: j/k Person, ⏎ ins Feld (startet die Runde),
//   a  Ausgeblendetes zeigen (1:1: Woran die Person arbeitet)
//   Esc zurueck zur Liste · ? Hilfe

const MF_MODES = [
  { id: 'followup', key: 't', label: 'Todo (Follow-up)', placeholder: 'Follow-up: Was erledigst du? @Person  !Datum  !!harte Frist' },
  { id: 'waiting', key: 'w', label: 'Warte auf', placeholder: 'Was liefert die Person? @Person  !Frist (sonst +2 Werktage)' },
  { id: 'highlight', key: 'h', label: 'Highlight', placeholder: 'Was lief gut?' },
  { id: 'concern', key: 'c', label: 'Concern', placeholder: 'Was ist dir aufgefallen?' },
];
const mfState = { mode: 'followup', draft: '', focus: false };

function mfMeeting() {
  return currentView === 'meetings:detail' ? data.meetings.find(m => m.id === viewState.meetingId) || null : null;
}

function mfModes(m) {
  return m && m.type === 'oneOnOne' ? MF_MODES : MF_MODES.slice(0, 2);
}

function mfMode(m) {
  const modes = mfModes(m);
  return modes.find(x => x.id === mfState.mode) || modes[0];
}

// --- Kopf -----------------------------------------------------------------
function renderMeetingFocusHead(m) {
  const person = m.personId ? data.persons.find(p => p.id === m.personId) : null;
  return `
    <div class="mf-head">
      <button type="button" class="mf-back" onclick="backToMeetingList('${esc(m.id)}')" title="Zur Meeting-Liste (Esc)"><kbd>Esc</kbd> Meetings</button>
      <div class="mf-title">
        ${person
          ? `<button type="button" class="mf-person-link" onclick="openPersonById('${person.id}')" title="Zu ${esc(person.name)}">${personAvatar(person, 'sm')}<span class="mf-title-text">${esc(meetingDisplayTitle(m))}</span></button>`
          : `<span class="mf-title-text is-editable" contenteditable="plaintext-only" spellcheck="false" title="Klicken zum Ändern"
              onkeydown="onMeetingTitleKey(event)" onblur="saveMeetingTitleInline('${m.id}', this)">${esc(m.title || '')}</span>`}
        <button type="button" class="mf-date" title="Datum ändern" onclick="openScheduleMeetingDate('${m.id}')">${m.date ? esc(meetingRelativeDate(m.date)) : 'ohne Datum · einplanen'}</button>
        ${m.type === 'oneOnOne' && m.personId ? renderMeetingMemberLinks(m.personId) : ''}
      </div>
      <div class="mf-more">
        ${m.type !== 'oneOnOne' ? renderMeetingFormatPicker(`setMeetingFormat('${m.id}','%')`, meetingFormat(m)) : ''}
        <button type="button" class="mf-more-btn" onclick="exportMeeting('${m.id}')">Export .md</button>
        <button type="button" class="mf-more-btn is-danger" onclick="deleteMeeting('${m.id}')">Löschen</button>
        <button type="button" class="mf-more-btn" onclick="openMeetingFocusHelp()" title="Alle Tasten"><kbd>?</kbd> Tasten</button>
      </div>
    </div>
    ${renderMeetingInsightLine(m)}`;
}

// Titel direkt im Kopf aendern: Enter speichert, Esc verwirft.
function onMeetingTitleKey(e) {
  if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); }
  if (e.key === 'Escape') {
    e.preventDefault(); e.stopPropagation();
    const m = mfMeeting();
    e.target.textContent = m ? m.title || '' : '';
    e.target.blur();
  }
}

function saveMeetingTitleInline(id, el) {
  const meeting = data.meetings.find(m => m.id === id);
  if (!meeting) return;
  const title = el.textContent.replace(/\s+/g, ' ').trim();
  if (!title) { el.textContent = meeting.title || ''; toast('Titel nötig'); return; }
  if (title === meeting.title) return;
  meeting.title = title;
  saveData(data);
  toast('Titel gespeichert');
}

// Insights als eine Zeile statt Tabelle.
function renderMeetingInsightLine(m) {
  const parts = [];
  const items = meetingItems(m.id);
  if (items.length) {
    const done = items.filter(i => i.status === 'done').length;
    parts.push(`Follow-ups ${done}/${items.length} erledigt`);
  }
  if (m.type === 'oneOnOne' && m.personId) {
    const person = data.persons.find(p => p.id === m.personId);
    const ref = m.date || todayStr();
    const prior = data.meetings
      .filter(x => x.type === 'oneOnOne' && x.personId === m.personId && x.id !== m.id && x.date && x.date < ref)
      .sort((a, b) => b.date.localeCompare(a.date))[0];
    if (prior) {
      const gap = Math.round((parseISO(ref) - parseISO(prior.date)) / 86400000);
      parts.push(`${gap} Tage seit letztem 1:1 (<a href="#" onclick="event.preventDefault();openMeetingDetail('${prior.id}')">${formatDateShort(prior.date)}</a>)`);
    }
  } else if (m.title) {
    const prior = data.meetings.filter(x => x.title === m.title && x.id !== m.id && x.date && m.date && x.date < m.date)
      .sort((a, b) => b.date.localeCompare(a.date))[0];
    if (prior) parts.push(`vorheriges <a href="#" onclick="event.preventDefault();openMeetingDetail('${prior.id}')">${formatDateShort(prior.date)}</a>`);
  }
  return parts.length ? `<div class="mf-insights">${parts.join(' · ')}</div>` : '';
}

// --- 1:1: Offen als eine Liste --------------------------------------
// Push-Richtung und Wins/Concerns: intern, deshalb ein Kasten, der nur im
// Sudo Mode lesbar ist (sonst der verschwommene Hinweis wie im Team).
function renderMeetingPrivate(m, person) {
  if (!isSudoMode()) return `<section class="mf-box mf-private-box">${sudoLockedPlaceholder('Push · Wins / Concerns')}</section>`;
  const signals = oneOnOneCarryover(m).recentSignals;
  return `
    <section class="mf-box mf-push-box mf-private-box">
      <div class="mf-section-head"><span class="mf-section-title">Push</span>
        <button type="button" class="mf-more-btn" onclick="openPersonById('${person.id}')">ändern</button></div>
      <div class="mf-push-text">${person.pushDirection ? esc(person.pushDirection) : '<span class="mf-muted">Keine Push-Richtung gesetzt.</span>'}</div>
      <div class="mf-section-head mf-subhead"><span class="mf-section-title">Wins / Concerns</span><span class="mf-section-note"><kbd>␣ h</kbd> <kbd>␣ c</kbd> erfassen</span></div>
      ${signals.length
        ? signals.map(i => mfTakeawayRow(i, i.type === 'concern' ? 'CON' : 'WIN', i.type === 'concern' ? 'warn' : 'ok')).join('')
        : '<div class="mf-muted">Nichts in letzter Zeit.</div>'}
    </section>`;
}

function mfTakeawayRow(item, code, tone, tail = '') {
  const today = todayStr();
  const overdue = item.status !== 'done' && item.date && item.date < today && item.type === 'todo';
  const right = item.type === 'todo'
    ? (item.date ? `${overdue ? 'überfällig ' : ''}${formatDateShort(item.date)}` : '')
    : formatDateShort(item.date);
  const check = item.type === 'todo'
    ? `<button class="ov-check" type="button" onclick="event.stopPropagation();toggleItem('${item.id}')" title="Erledigt">&#10003;</button>`
    : '<span class="ov-noavatar"></span>';
  return `
    <div class="mf-row" onclick="openEditItem('${item.id}')" title="Bearbeiten">
      <span class="mf-code is-${tone}">${code}</span>
      ${check}
      <span class="mf-text">${esc(item.text)}${item.status === 'waiting' ? ' <span class="mf-tag">wartet</span>' : ''}${item.deadline ? ' <span class="mf-tag is-danger">Frist</span>' : ''}</span>
      <span class="mf-right ${overdue ? 'is-danger' : ''}">${esc(right)}${tail}</span>
    </div>`;
}

function renderOneOnOneTakeaways(m) {
  const person = m.personId ? data.persons.find(p => p.id === m.personId) : null;
  if (m.type !== 'oneOnOne' || !person) return '';
  const c = oneOnOneCarryover(m);
  const rows = [
    ...c.openFollowUps.map(i => mfTakeawayRow(i, 'FUP', 'warn')),
    ...c.openTodos.map(i => mfTakeawayRow(i, 'TODO', 'muted')),
  ];
  const total = c.openFollowUps.length + c.openTodos.length;
  return `
    <section class="mf-section mf-box">
      <div class="mf-section-head"><span class="mf-section-title">Offen ${total ? `<span class="mf-count">${total}</span>` : ""}</span><span class="mf-section-note">aus früheren 1:1s und deine Todos mit der Person</span></div>
      ${rows.join('')}
    </section>`;
}

// --- Schnellzeile ----------------------------------------------------------
function renderMeetingQuick(m) {
  const mode = mfMode(m);
  const modes = mfModes(m);
  return `
    <div class="qa mf-quick ${mfState.focus ? 'is-active' : ''}" id="mfQuick">
      <div class="qa-line">
        ${modes.length > 1
          ? modes.map(x => `<button type="button" class="qa-mode ${x.id === mode.id ? 'is-on' : ''}" onclick="mfOpenQuick('${x.id}')"><kbd>${x.key}</kbd>${esc(x.label)}</button>`).join('')
          : `<span class="qa-current"><kbd>${mode.key}</kbd>${esc(mode.label)}</span>`}
        <input class="qa-input" id="mfInput" autocomplete="off" spellcheck="false" value="${esc(mfState.draft)}"
          placeholder="${esc(mode.placeholder)}"
          oninput="mfState.draft=this.value;mfUpdatePreview()" onkeydown="onMeetingQuickKey(event)"
          onfocus="mfState.focus=true;this.closest('.qa').classList.add('is-active')"
          onblur="mfState.focus=false;this.closest('.qa')?.classList.remove('is-active')">
      </div>
      <div class="qa-preview" id="mfPreview">${mfPreviewHtml(m)}</div>
    </div>`;
}

function mfParse(m) {
  const mode = mfMode(m);
  return parseQuickAdd(mfState.draft, mode.id === 'followup' ? 'todo' : mode.id);

}

function mfPreviewHtml(m) {
  const mode = mfMode(m);
  if (!mfState.draft.trim()) {
    return mode.id === 'followup'
      ? 'Dein Todo aus diesem Meeting · @Person · !Datum · !!harte Frist · Tab wechselt · ⏎ speichert · Esc'
      : mode.id === 'waiting'
      ? `Die Person liefert${meetingDefaultPersonId(m) ? ` (${esc(personName(meetingDefaultPersonId(m)).split(' ')[0])})` : ', @Person nötig'} · !Frist sonst +2 Werktage · Tab wechselt · ⏎ speichert`
      : `Wird ${mode.label} für ${esc(personName(m.personId))} · ⏎ speichert · Tab wechselt · Esc`;
  }
  const p = mfParse(m);
  const chips = [`<span class="qa-chip">${esc(mode.label)}</span>`];
  const defaultId = meetingDefaultPersonId(m);
  const person = p.person || (defaultId ? data.persons.find(x => x.id === defaultId) : null);
  if (person) chips.push(`<span class="qa-chip">@${esc(person.name)}</span>`);
  if (p.deadline) chips.push(`<span class="qa-chip is-danger">${mode.id === 'waiting' ? 'Frist' : 'harte Frist'} ${esc(qaDateLabel(p.deadline))}</span>`);
  if (p.date) chips.push(`<span class="qa-chip">am ${esc(qaDateLabel(p.date))}</span>`);
  const errs = p.errors.filter(e => !/fehlt/.test(e) || !defaultId);
  return chips.join('') + errs.map(e => `<span class="qa-err">${esc(e)}</span>`).join('')
    + (errs.length ? '' : '<span class="qa-enter"><kbd>⏎</kbd> speichern</span>');
}

function mfUpdatePreview() {
  const m = mfMeeting();
  const el = document.getElementById('mfPreview');
  if (m && el) el.innerHTML = mfPreviewHtml(m);
}

function mfOpenQuick(modeId) {
  mfState.mode = modeId;
  const m = mfMeeting();
  const box = document.getElementById('mfQuick');
  if (m && box) box.outerHTML = renderMeetingQuick(m);
  const input = document.getElementById('mfInput');
  if (!input) return;
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
  input.scrollIntoView({ block: 'nearest' });
}

function onMeetingQuickKey(e) {
  const m = mfMeeting();
  if (!m) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    if (mfState.draft) { mfState.draft = ''; e.target.value = ''; mfUpdatePreview(); } else e.target.blur();
    return;
  }
  if (e.key === 'Tab') {
    e.preventDefault();
    const modes = mfModes(m);
    const i = modes.findIndex(x => x.id === mfMode(m).id);
    mfOpenQuick(modes[(i + (e.shiftKey ? -1 : 1) + modes.length) % modes.length].id);
    return;
  }
  if (e.key === 'Enter') { e.preventDefault(); saveMeetingQuick(m); }
}

function saveMeetingQuick(m) {
  const mode = mfMode(m);
  const p = mfParse(m);
  if (!p.text) { toast('Text fehlt', 2000, 'error'); return; }
  const defaultId = meetingDefaultPersonId(m);
  const errs = p.errors.filter(e => !/fehlt/.test(e) || !defaultId);
  if (errs.length) { toast(errs[0], 2500, 'error'); return; }
  const personId = p.person ? p.person.id : defaultId;
  const today = todayStr();
  let item;
  if (mode.id === 'followup') {
    const date = p.deadline || p.date || m.date || today;
    item = { id: uid(), type: 'todo', status: 'todo', text: p.text, personId, meetingId: m.id, date, month: date.slice(0, 7), deadline: !!p.deadline, notes: null };
  } else if (mode.id === 'waiting') {
    if (!personId) { toast('@Person fehlt', 2500, 'error'); return; }
    const date = p.deadline || addWorkdaysISO(today, TRIAGE_RULES.urgeWorkdays);
    item = { id: uid(), type: 'todo', status: 'waiting', text: p.text, personId, meetingId: m.id, date, month: date.slice(0, 7), deadline: true, nudgedAt: today, notes: null };
  } else {
    const date = p.date || m.date || today;
    item = { id: uid(), type: mode.id, status: 'done', text: p.text, personId, meetingId: null, date, month: date.slice(0, 7), notes: null };
  }
  data.items.push(item);
  triageRemember(mode.label, () => { data.items = data.items.filter(i => i.id !== item.id); });
  mfState.draft = '';
  saveData(data);
  toast(`${mode.label} gespeichert`, 1800);
  render();
  setTimeout(() => mfOpenQuick(mode.id), 0);
}

// --- Aktionen ---------------------------------------------------------------
function mfFocusNotes() {
  const el = document.getElementById('mfNotes');
  if (!el) return;
  el.focus();
  el.setSelectionRange(el.value.length, el.value.length);
  el.scrollIntoView({ block: 'center' });
}

// Runde: j/k waehlt die Person (Rahmen), Enter springt in ihr erstes Feld.
let mfPersonIdx = -1;
function mfPersons() { return Array.from(document.querySelectorAll('.standup-person:not(.is-absent)')); }
function mfMarkPerson() {
  const list = mfPersons();
  document.querySelectorAll('.standup-person.is-current').forEach(el => el.classList.remove('is-current'));
  const el = list[mfPersonIdx];
  if (el) { el.classList.add('is-current'); el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
}
function mfMovePerson(delta) {
  const list = mfPersons();
  if (!list.length) return;
  mfPersonIdx = Math.max(0, Math.min(list.length - 1, mfPersonIdx + delta));
  mfMarkPerson();
}
function mfEnterPerson() {
  const el = mfPersons()[mfPersonIdx];
  const input = el && el.querySelector('.standup-input');
  if (input) { input.focus(); input.scrollIntoView({ block: 'nearest' }); }
}
function mfStartRound() {
  mfPersonIdx = 0;
  mfMarkPerson();
  mfEnterPerson();
}
// Fokus in einem Feld markiert die Person mit (auch per Maus/Tab).
document.addEventListener('focusin', e => {
  const person = e.target.closest && e.target.closest('.standup-person');
  if (!person) return;
  const idx = mfPersons().indexOf(person);
  if (idx >= 0 && (idx !== mfPersonIdx || !person.classList.contains("is-current"))) { mfPersonIdx = idx; mfMarkPerson(); }
});

function mfAutoGrow(el) {
  el.style.height = 'auto';
  el.style.height = Math.max(140, el.scrollHeight + 2) + 'px';
}

function openMeetingFocusHelp() {
  const rows = [
    ['⏎', 'Standup: Runde starten bzw. ins Feld der Person · im Feld: speichern, nächstes Feld'],
    ['j / k', 'Standup: nächste / vorige Person'],
    ['↑ ↓', 'Standup: Feld wechseln'],
    ['!!', 'Standup: am Anfang des Stands = blockiert'],
    ['␣ t', 'Todo / Follow-up: du erledigst (@Person, !Datum, !!harte Frist)'],
    ['␣ w', 'Warte auf: die Person liefert, Frist zum Nachhaken'],
    ['␣ h / ␣ c', '1:1: Highlight / Concern für die Person'],
    ['␣ p', 'neuer Vorbereitungspunkt'],
    ['␣ m', 'in die Mitschrift schreiben'],
    ['@', 'Meeting: Person dazuholen (Team oder Kontakt), zeigt alles Offene mit ihr'],
    ['#', 'Meeting/Team: bestehende Todos anhängen'],
    ['Tab', 'in der Zeile: Art wechseln'],
    ['a', '1:1: Ausgeblendetes zeigen (Woran die Person arbeitet)'],
    ['Esc', 'Feld verlassen · zurück zur Liste'],
    ['u', 'letzte Erfassung rückgängig'],
  ];
  document.getElementById('modal').innerHTML = `
    <div class="modal-header"><span class="modal-title">Tastatur im Meeting</span><button class="modal-close" onclick="closeOverlay()">&#x2715;</button></div>
    <div class="modal-body"><table class="ov-help">${rows.map(([k, t]) => `<tr><td><kbd>${esc(k)}</kbd></td><td>${esc(t)}</td></tr>`).join('')}</table></div>`;
  openOverlay();
}

document.addEventListener('keydown', e => {
  if (!String(currentView).startsWith('meetings:detail') || e.ctrlKey || e.metaKey || e.altKey) return;
  if (isOverlayOpen() || isTypingTarget(e.target)) return;
  const m = mfMeeting();
  if (!m) return;
  // Erfassen (Leertaste, dann t/w/h/c/p/m) steckt in quickadd.js.
  const map = {
    Escape: () => backToMeetingList(m.id),
    j: () => isStandupMeeting(m) && mfMovePerson(1),
    k: () => isStandupMeeting(m) && mfMovePerson(-1),
    Enter: () => isStandupMeeting(m) && (mfPersonIdx >= 0 ? mfEnterPerson() : mfStartRound()),
    a: () => m.type === 'oneOnOne' && toggleMeetingStatusSection(),
    u: () => { triageUndoLast(); },
    '?': () => openMeetingFocusHelp(),
  };
  if (!map[e.key]) return;
  e.preventDefault();
  // Sonst schliesst das allgemeine Esc (js/ui.js) die Liste gleich wieder.
  if (e.key === 'Escape') e.stopImmediatePropagation();
  map[e.key]();
});
