// ============================================================
// BLAETTER — alles, was nicht taeglich abgearbeitet wird, eine Taste weg
// ============================================================
// Die Uebersicht zeigt nur Posteingang und Team. Meetings/Events, Merge
// Requests, Impact/Focus und alle Todos kommen als Blatt von rechts, Anwesenheit (v)
// als eigenes Raster (js/presence.js). Die Tasten gelten auf jeder Seite,
// solange man nicht tippt. Dieselbe Taste oder Esc schliesst.

const SHEETS = {
  v: { id: 'presence', label: 'Anwesenheit' },
  o: { id: 'todos', label: 'Todos' },
  m: { id: 'meetings', label: 'Meetings' },
  r: { id: 'mrs', label: 'MRs' },
  z: { id: 'release', label: 'Release' },
  i: { id: 'impact', label: 'Impact' },
  q: { id: 'links', label: 'Links' },
  // c zeigt zuerst das Team; im Blatt schaltet ←/→ auf die Kontakte um.
  c: { id: 'team', label: 'Kontakte' },
  ',': { id: 'settings', label: 'Einstellungen' },
};
let openSheetId = null;

// / im Blatt filtert den offenen Reiter (ausserhalb eines Blatts ist / die
// globale Suche): Suchen in dem, was gerade zu sehen ist. Esc leert.
let sheetFilter = '';
let sheetFilterOpen = false;
const SHEET_FILTER_UNITS = '.rr-row, .rr-away, .review-meeting-row, .review-marker-row, .review-due-item, .sheet-link, .impact-entry, .impact-person-chip, .dashboard-focus-item';
function sheetFilterMatch(text) {
  const words = qaNormalize(sheetFilter).split(/\s+/).filter(Boolean);
  const hay = qaNormalize(text || '');
  return words.every(w => hay.includes(w));
}
function resetSheetFilter() { sheetFilter = ''; sheetFilterOpen = false; }
function applySheetFilter() {
  const body = document.querySelector('#modal.modal-sheet .sheet-body');
  if (!body || ['todos', 'contacts', 'team', 'settings'].includes(openSheetId)) return;
  body.querySelectorAll(SHEET_FILTER_UNITS).forEach(el => { el.hidden = !!sheetFilter && !sheetFilterMatch(el.textContent); });
}
function renderSheetFilter() {
  if (['presence', 'contacts', 'team', 'settings'].includes(openSheetId) || (!sheetFilterOpen && !sheetFilter)) return '';
  return `<span class="sheet-filter"><kbd>/</kbd><input id="sheetFilterInput" class="sheet-filter-input" autocomplete="off" spellcheck="false" placeholder="filtern …"
    value="${esc(sheetFilter)}" oninput="onSheetFilterInput(this.value)" onkeydown="onSheetFilterKey(event)"></span>`;
}
function onSheetFilterInput(value) {
  sheetFilter = value;
  sheetRowIndex = -1;
  const body = document.querySelector('#modal.modal-sheet .sheet-body');
  if (body) body.innerHTML = renderSheetBody(openSheetId);
  applySheetFilter();
}
function openSheetFilter() {
  sheetFilterOpen = true;
  if (!document.getElementById('sheetFilterInput')) openSheet(openSheetId);
  const input = document.getElementById('sheetFilterInput');
  if (input) { input.focus(); input.select(); }
}
function onSheetFilterKey(e) {
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    resetSheetFilter();
    openSheet(openSheetId);
  } else if (e.key === 'Enter' || e.key === 'ArrowDown') {
    // Zurueck in die Liste, erster Treffer gewaehlt.
    e.preventDefault();
    e.stopPropagation();
    e.target.blur();
    if (openSheetId === 'todos') { const first = sheetTodoEntries()[0]; if (first) { sheetSelRef = first.sourceRef; rerenderTriage(); } }
    else { sheetRowIndex = -1; moveSheetRow(1); }
  } else if (e.key === 'Tab') {
    e.preventDefault();
    e.stopPropagation();
    resetSheetFilter();
    cycleSheet(e.shiftKey ? -1 : 1);
  }
}

function sheetUpcoming() {
  const today = todayStr();
  return {
    meetings: data.meetings.filter(m => m.date && m.date >= today).sort((a, b) => a.date.localeCompare(b.date)),
    markers: (data.markers || []).filter(m => m.date && m.date >= today).sort((a, b) => a.date.localeCompare(b.date)),
  };
}

function sheetOpenTodos() {
  const open = data.items.filter(i => i.type === 'todo' && !i.deleted && !isGrowthEntry(i) && i.status !== 'done');
  return {
    todo: open.filter(i => i.status === 'todo').sort(compareByDueDate),
    waiting: open.filter(i => i.status === 'waiting').sort(compareByDueDate),
    backlog: open.filter(i => i.status === 'backlog').sort(compareByDueDate),
  };
}

// Gruppen wie auf der Aufgaben-Seite, Zeilen wie im Posteingang.
function sheetTodoGroups() {
  const today = todayStr();
  const t = sheetOpenTodos();
  const weekEnd = toISO(addDays(parseISO(today), 6));
  const todo = t.todo.map(i => {
    const e = todoEntry(i, today);
    // Zukuenftiges Datum: der Tag statt "seit -3 Tagen".
    return i.date > today ? { ...e, right: `${i.deadline ? 'Frist ' : ''}${dayLabel(i.date)}` } : e;
  });
  return [
    { id: 'todo', label: 'Fällig', entries: todo.filter(e => !e.item.date || e.item.date <= today) },
    { id: 'week', label: 'Diese Woche', entries: todo.filter(e => e.item.date > today && e.item.date <= weekEnd) },
    { id: 'later', label: 'Später', entries: todo.filter(e => e.item.date > weekEnd) },
    { id: 'waiting', label: 'Warte auf', entries: t.waiting.map(i => todoEntry(i, today)) },
    { id: 'backlog', label: 'Backlog', entries: t.backlog.map(i => ({ ...todoEntry(i, today), right: '' })) },
  ].map(g => sheetFilter ? { ...g, entries: g.entries.filter(e => sheetFilterMatch(sheetTodoText(e))) } : g);
}
function sheetTodoText(e) {
  const i = e.item || {};
  return [e.title, e.meta, i.text, i.title, i.notes, i.personId ? personName(i.personId) : ''].filter(Boolean).join(' ');
}

function sheetTodoEntries() {
  return sheetTodoGroups().flatMap(g => g.entries);
}

function renderSheetBody(id) {
  if (id === 'todos') {
    const groups = sheetTodoGroups();
    const flat = groups.flatMap(g => g.entries);
    if (!flat.some(e => e.sourceRef === sheetSelRef)) sheetSelRef = flat.length ? flat[0].sourceRef : null;
    return `
      <div class="card ov-inbox sheet-todo-list">
        ${groups.filter(g => g.entries.length || g.id === 'todo').map(g => `
          <div class="ov-group">
            <div class="ov-group-head"><span class="ov-group-title">${esc(g.label)}${g.entries.length ? ` <span class="ov-count">${g.entries.length}</span>` : ''}</span></div>
            ${g.entries.length ? g.entries.map(e => renderOverviewRow(e, e.sourceRef === sheetSelRef)).join('') : '<div class="ov-empty">Keine offenen Todos.</div>'}
          </div>`).join('')}
      </div>
      <div class="sheet-foot"><span class="mf-muted"><kbd>j</kbd><kbd>k</kbd> wählen · <kbd>⏎</kbd> Details · <kbd>e</kbd> erledigt · <kbd>s</kbd> morgen · <kbd>S</kbd> später · <kbd>n</kbd> nachhaken · <kbd>Entf</kbd> löschen · <kbd>u</kbd> rückgängig · <kbd>/</kbd> filtern</span>
        <button class="ov-link" type="button" onclick="openPageTab('overview')">Archiv, Monate, Export →</button></div>`;
  }
  if (id === 'meetings') return renderMeetingSheet();
  if (id === 'release') return renderReleaseRadar();
  if (id === 'mrs') return (renderGitlabMergeRequests() || '<div class="ov-empty">Noch kein GitLab-Import.</div>') + SHEET_ROW_FOOT;
  if (id === 'links') {
    const links = (data.dashboardLinks || []).filter(l => l.title && l.url);
    return `
      <div class="card sheet-links">
        ${links.map(l => {
          const href = normalizeExternalUrl(l.url);
          let host = '';
          try { host = new URL(href).host; } catch {}
          return `<div class="sheet-link"><a class="sheet-link-row dashboard-link-${dashboardLinkKind(l)}" href="${esc(href)}" target="_blank" rel="noopener noreferrer">
              <span class="dashboard-link-mark">${renderDashboardLinkMark(l)}</span><span class="sheet-link-title">${esc(l.title)}</span><span class="sheet-link-host">${esc(host)}</span></a>
            <button class="sheet-link-move" type="button" onclick="moveDashboardLink('${l.id}',-1)" title="Nach oben (Alt+↑ oder K)">&#9650;</button>
            <button class="sheet-link-move" type="button" onclick="moveDashboardLink('${l.id}',1)" title="Nach unten (Alt+↓ oder J)">&#9660;</button>
            <button class="dashboard-link-edit" type="button" onclick="overlayReturn=()=>openSheet('links');openDashboardLinkForm('${l.id}')" title="Link bearbeiten (⏎)">&#9998;</button></div>`;
        }).join('') || '<div class="ov-empty">Noch keine Links.</div>'}
        <button class="ov-link sheet-link-add" type="button" onclick="overlayReturn=()=>openSheet('links');openDashboardLinkForm()">+ Link hinzufügen</button>
      </div><div class="sheet-foot"><span class="mf-muted"><kbd>j</kbd><kbd>k</kbd> wählen · <kbd>⏎</kbd> bearbeiten · <kbd>⇧⏎</kbd> öffnen · <kbd>J</kbd><kbd>K</kbd> bzw. <kbd>Alt</kbd>+<kbd>↑</kbd><kbd>↓</kbd> verschieben · <kbd>/</kbd> filtern</span></div>`;
  }
  if (id === 'impact') return `<div class="sheet-impact-actions">${renderDashboardReviewAction()}</div>` + renderMonthImpactPanel(currentMonth()) + renderMonthlyFocusPanel(currentMonth());
  if (id === 'contacts' || id === 'team') return renderContactsSheet();
  if (id === 'settings') return `<div class="theme-menu settings-sheet" id="themeMenu" role="menu" aria-label="Einstellungen">${settingsMenuHtml()}</div>
    <div class="sheet-foot"><span class="mf-muted"><kbd>j</kbd><kbd>k</kbd> wählen · <kbd>h</kbd><kbd>l</kbd> Spalte · <kbd>⏎</kbd> auswählen</span></div>`;
  return '';
}

// ------------------------------------------------------------
// KONTAKTE — statt eigener Seite ein Reiter: tippen sucht, ⏎ legt an,
// wenn es den Namen noch nicht gibt. Unter jedem Kontakt steht, was mit
// ihm offen ist.
// ------------------------------------------------------------
const CONTACT_STATUS = { todo: 'TODO', waiting: 'WRT', backlog: 'BKL' };

// Team (T) und Kontakte (c) sind dieselbe Liste, nur andere Personen.
function peopleKind() {
  return openSheetId === 'team' ? 'team' : 'kontakt';
}

function contactList() {
  const kind = peopleKind();
  return data.persons.filter(p => (kind === 'kontakt') === (p.type === 'kontakt')).slice().sort(comparePersonsByName)
    .filter(p => !sheetFilter || sheetFilterMatch(p.name));
}

function contactExactMatch(name) {
  const n = qaNormalize(name.trim());
  return !!n && data.persons.some(p => qaNormalize(p.name) === n);
}

function renderTeamRowNote(p, today) {
  const away = personAbsenceOnDate(p.id, today);
  const next = away ? null : personNextAbsence(p.id, 10);
  const one = personNextOneOnOne(p.id);
  return [
    away ? `<span class="contact-note is-away">${esc(away.label || 'abwesend')} heute</span>` : '',
    next ? `<span class="contact-note">${esc(absenceShort(next.label))} ab ${esc(dayLabel(next.start))}</span>` : '',
    one ? `<span class="contact-note">1:1 ${esc(meetingRelativeDate(one.date))}</span>` : '',
  ].join('');
}

function renderContactRows() {
  const today = todayStr();
  const kind = peopleKind();
  const list = contactList();
  const name = sheetFilter.trim();
  const add = name && !contactExactMatch(name)
    ? `<div class="contact-add-hint"><kbd>⏎</kbd> „${esc(name)}“ als ${kind === 'team' ? 'Teammitglied' : 'Kontakt'} anlegen${list.length ? ' · <kbd>↓</kbd> in die Liste' : ''}</div>`
    : '';
  const rows = list.map(p => {
    const open = data.items.filter(i => i.personId === p.id && !i.deleted && i.status !== 'done' && !isGrowthEntry(i)).sort(compareByDueDate);
    const go = kind === 'team' ? `openTeamPerson('${p.id}')` : `editContact('${p.id}')`;
    return `<button type="button" class="contact-row" data-person-id="${p.id}" onclick="${go}" title="${kind === 'team' ? 'Öffnen' : 'Bearbeiten'} (⏎)">
      <span class="contact-row-head">${personAvatar(p, 'sm')}<span class="contact-row-name">${esc(p.name)}</span>
        ${kind === 'team' ? renderTeamRowNote(p, today) : ''}
        <span class="contact-row-count">${open.length ? `${open.length} offen` : ''}</span></span>
      ${open.map(i => `<span class="contact-item"><b class="contact-item-status">${CONTACT_STATUS[i.status] || ''}</b><span class="contact-item-text">${esc(i.text || i.title || '')}</span>${i.date ? `<span class="contact-item-date">${esc(i.date > today ? dayLabel(i.date) : formatDateShort(i.date))}</span>` : ''}</span>`).join('')}
    </button>`;
  }).join('');
  const empty = kind === 'team' ? 'Noch kein Team. Namen tippen, ⏎ legt an.' : 'Noch keine Kontakte. Namen tippen, ⏎ legt an.';
  return add + (rows || (name ? '' : `<div class="ov-empty">${empty}</div>`));
}

function renderContactsSheet() {
  const team = peopleKind() === 'team';
  return `
    <div class="card sheet-contacts">
      <div class="people-switch" role="tablist" aria-label="Personen">
        <button type="button" class="people-switch-btn ${team ? 'is-on' : ''}" onclick="openSheet('team')">Team</button>
        <button type="button" class="people-switch-btn ${team ? '' : 'is-on'}" onclick="openSheet('contacts')">Kontakte</button>
        <span class="people-switch-hint mf-muted"><kbd>←</kbd><kbd>→</kbd> wechseln</span>
      </div>
      <div class="contact-search"><input id="contactInput" class="contact-input" autocomplete="off" spellcheck="false"
        placeholder="${team ? 'Team: suchen oder neu anlegen …' : 'Kontakt suchen oder neu anlegen …'}" value="${esc(sheetFilter)}"
        oninput="onContactInput(this.value)" onkeydown="onContactKey(event)"></div>
      <div class="contact-rows" id="contactRows">${renderContactRows()}</div>
    </div>
    <div class="sheet-foot"><span class="mf-muted">tippen sucht · <kbd>⏎</kbd> anlegen · <kbd>↓</kbd> Liste · <kbd>j</kbd><kbd>k</kbd> wählen · <kbd>⏎</kbd> ${team ? 'öffnen' : 'bearbeiten'} · <kbd>/</kbd> zurück ins Feld</span></div>`;
}

function onContactInput(value) {
  sheetFilter = value;
  sheetRowIndex = -1;
  const rows = document.getElementById('contactRows');
  if (rows) rows.innerHTML = renderContactRows();
}

function focusContactInput() {
  const input = document.getElementById('contactInput');
  if (!input) return;
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
  sheetRowIndex = -1;
  markSheetRow();
}

function onContactKey(e) {
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    if (sheetFilter) { e.target.value = ''; onContactInput(''); } else closeOverlay();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    e.stopPropagation();
    const name = sheetFilter.trim();
    if (name && !contactExactMatch(name)) createContact(name);
    else if (contactList().length) { e.target.blur(); sheetRowIndex = -1; moveSheetRow(1); }
  } else if (e.key === 'ArrowDown') {
    e.preventDefault();
    e.stopPropagation();
    e.target.blur();
    sheetRowIndex = -1;
    moveSheetRow(1);
  } else if (e.key === 'Tab') {
    e.preventDefault();
    e.stopPropagation();
    resetSheetFilter();
    cycleSheet(e.shiftKey ? -1 : 1);
  }
}

function createContact(name) {
  const kind = peopleKind();
  const person = { id: uid(), name, type: kind, pushDirection: '' };
  data.persons.push(person);
  saveData(data);
  resetSheetFilter();
  openSheet(kind === 'team' ? 'team' : 'contacts');
  const i = contactList().findIndex(p => p.id === person.id);
  document.getElementById('contactInput')?.blur();
  sheetRowIndex = i;
  markSheetRow();
  flashSelection();
  toast(`${kind === 'team' ? 'Teammitglied' : 'Kontakt'} „${name}“ angelegt`);
}

function openTeamPerson(id) {
  openPageTab('team:detail', { personId: id });
}

function backToPeopleList(kind, id) {
  openSheet(kind === 'team' ? 'team' : 'contacts');
  document.getElementById('contactInput')?.blur();
  sheetRowIndex = contactList().findIndex(p => p.id === id);
  if (sheetRowIndex >= 0) markSheetRow();
}

function openContact(id) {
  resetSheetFilter();
  openSheet('contacts');
  document.getElementById('contactInput')?.blur();
  sheetRowIndex = contactList().findIndex(p => p.id === id);
  markSheetRow();
  flashSelection();
}

function editContact(id) {
  overlayReturn = () => openSheet('contacts');
  openPersonForm(id);
}

// Ein kurzes Aufleuchten der gewaehlten Zeile nach Anlegen/Springen.
function flashSelection() {
  const el = document.querySelector('#modal .is-kbd-sel');
  if (!el) return;
  el.classList.remove('is-flash');
  void el.offsetWidth;
  el.classList.add('is-flash');
}

// ------------------------------------------------------------
// MEETINGS — eine Tastaturliste statt eigener Seite: heute, kommend, ohne
// Datum, zuletzt; rechts die Events. / sucht in allen Meetings (Titel,
// Personen, Mitschrift), ⏎ oeffnet das Meeting.
// ------------------------------------------------------------
const MEETING_SHEET_RECENT_DAYS = 30;

function meetingSearchText(m) {
  return [meetingDisplayTitle(m), m.title, meetingFormatLabel(m), ...meetingParticipantIds(m).map(personName), m.notes, m.prep]
    .filter(x => typeof x === 'string').join(' ');
}

function meetingSheetGroups() {
  const today = todayStr();
  const from = dateShift(today, -MEETING_SHEET_RECENT_DAYS);
  const all = data.meetings.filter(m => !sheetFilter || sheetFilterMatch(meetingSearchText(m)));
  const asc = (a, b) => (a.date || '').localeCompare(b.date || '');
  return [
    { id: 'today', label: 'Heute', list: all.filter(m => m.date === today).sort(asc) },
    { id: 'next', label: 'Kommend', list: all.filter(m => m.date > today).sort(asc) },
    { id: 'undated', label: 'Ohne Datum', list: all.filter(m => !m.date) },
    { id: 'past', label: sheetFilter ? 'Vergangen' : `Letzte ${MEETING_SHEET_RECENT_DAYS} Tage`,
      list: all.filter(m => m.date && m.date < today && (sheetFilter || m.date >= from)).sort((a, b) => asc(b, a)) },
  ];
}

function renderMeetingSheetRow(m) {
  const fmt = meetingFormatLabel(m);
  const people = meetingParticipantIds(m);
  const follow = meetingItems(m.id).filter(i => i.status !== 'done').length;
  const prep = parsePrepBullets(m.prep).filter(b => !b.done && b.text.trim()).length;
  const meta = [
    m.type === 'oneOnOne' ? '' : people.length ? `${people.length} Personen` : '',
    prep ? `${prep} Punkt${prep === 1 ? '' : 'e'} vorbereitet` : '',
    follow ? `${follow} offen` : '',
  ].filter(Boolean).join(' · ');
  const when = m.date ? meetingRelativeDate(m.date) : '';
  const date = m.date ? `${formatWeekdayShort(m.date)} ${formatDateShort(m.date)}` : '';
  return `<div class="mt-row" role="button" tabindex="-1" onclick="openMeetingDetail('${m.id}')">
      <span class="mt-date">${esc(date || '––')}</span>
      <span class="mt-fmt mt-fmt-${esc(fmt)}">${esc(fmt === 'standup' ? 'STU' : fmt.toUpperCase())}</span>
      <span class="mt-main"><span class="mt-title">${meetingDisplayTitle(m)}</span>${meta ? `<span class="mt-meta">${esc(meta)}</span>` : ''}</span>
      <span class="mt-side">${m.date ? esc(when !== date ? when : '') : `<button class="btn btn-secondary btn-sm" type="button" onclick="event.stopPropagation();openScheduleMeetingDate('${m.id}')">Einplanen</button>`}</span>
    </div>`;
}

function renderMeetingSheet() {
  const groups = meetingSheetGroups();
  const { markers } = sheetUpcoming();
  const shown = groups.filter(g => g.list.length || g.id === 'today');
  return `
    <div class="mt-cols">
      <div class="card mt-list review-schedule-card">
        <div class="card-header"><span class="card-title">Meetings</span>
          <span class="mt-new">
            <button class="ov-link" type="button" onclick="overlayReturn=()=>openSheet('meetings');openTodayStandup()">+ Standup</button>
            <button class="ov-link" type="button" onclick="overlayReturn=()=>openSheet('meetings');openMeetingForm('oneOnOne')">+ 1:1</button>
            <button class="ov-link" type="button" onclick="overlayReturn=()=>openSheet('meetings');openMeetingForm('meeting')">+ Meeting</button>
          </span></div>
        ${shown.map(g => `
          <div class="mt-group">
            <div class="ov-group-head"><span class="ov-group-title">${esc(g.label)}${g.list.length ? ` <span class="ov-count">${g.list.length}</span>` : ''}</span></div>
            ${g.list.length ? g.list.map(renderMeetingSheetRow).join('') : '<div class="ov-empty">Heute keine Meetings.</div>'}
          </div>`).join('')}
        ${sheetFilter ? '' : '<div class="mt-hint mf-muted">Ältere Meetings: <kbd>/</kbd> sucht in allen</div>'}
      </div>
      <div class="card review-schedule-card"><div class="card-header"><span class="card-title">Events</span></div>
        ${renderReviewMarkerList(sheetFilter ? markers : markers.slice(0, 10), 'Keine kommenden Events')}</div>
    </div>${SHEET_ROW_FOOT}`;
}

// Meetings- und MR-Blatt: Zeilen per Tastatur waehlen und oeffnen. Was
// woandershin fuehrt, schliesst das Blatt; was einen Dialog oeffnet
// (Event, Einplanen), kehrt danach ins Blatt zurueck.
const SHEET_ROW_SEL = '.review-meeting-row, .mt-row, .rr-row, .rr-away, .review-due-item-main, .sheet-link-row, .contact-row, .theme-option, .theme-action';
const SHEET_COL_SEL = '.rr-col, .review-due-section, .review-schedule-card, .theme-menu-section';
const SHEET_ROW_FOOT = '<div class="sheet-foot"><span class="mf-muted"><kbd>j</kbd><kbd>k</kbd> wählen · <kbd>h</kbd><kbd>l</kbd> Spalte · <kbd>g</kbd><kbd>G</kbd> Anfang/Ende · <kbd>⏎</kbd> öffnen · <kbd>/</kbd> filtern</span></div>';
let sheetRowIndex = -1;

function sheetRows() {
  return [...document.querySelectorAll(`#modal.modal-sheet ${SHEET_ROW_SEL.split(', ').join(', #modal.modal-sheet ')}`)]
    .filter(r => !r.closest('[hidden]'));
}

function markSheetRow() {
  const rows = sheetRows();
  rows.forEach((r, i) => r.classList.toggle('is-kbd-sel', i === sheetRowIndex));
  rows[sheetRowIndex]?.scrollIntoView({ block: 'nearest' });
}

function moveSheetRow(delta) {
  const rows = sheetRows();
  if (!rows.length) return;
  sheetRowIndex = sheetRowIndex < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, sheetRowIndex + delta));
  markSheetRow();
}

// h/l (←/→): in die Nachbarspalte (MR: Offen / Zuletzt gemerged; Meetings /
// Events), gleiche Höhe. g/G: Anfang/Ende der aktuellen Spalte.
function sheetColumns() {
  const rows = sheetRows();
  const cols = [];
  rows.forEach((r, i) => {
    const col = r.closest(SHEET_COL_SEL) || r.closest('.modal-body');
    let c = cols.find(x => x.el === col);
    if (!c) cols.push(c = { el: col, idx: [] });
    c.idx.push(i);
  });
  return cols;
}

function jumpSheetColumn(delta) {
  const cols = sheetColumns();
  if (!cols.length) return;
  const ci = Math.max(0, cols.findIndex(c => c.idx.includes(sheetRowIndex)));
  const pos = sheetRowIndex >= 0 ? cols[ci].idx.indexOf(sheetRowIndex) : 0;
  const target = cols[Math.max(0, Math.min(cols.length - 1, ci + delta))];
  sheetRowIndex = target.idx[Math.min(Math.max(pos, 0), target.idx.length - 1)];
  markSheetRow();
}

function edgeSheetColumn(last) {
  const cols = sheetColumns();
  if (!cols.length) return;
  const col = cols.find(c => c.idx.includes(sheetRowIndex)) || cols[0];
  sheetRowIndex = last ? col.idx[col.idx.length - 1] : col.idx[0];
  markSheetRow();
}

// Reihenfolge der Quick-Links: Zeile verschieben, Auswahl wandert mit.
function moveDashboardLink(id, delta) {
  const list = (data.dashboardLinks || []).filter(l => l.title && l.url);
  const i = list.findIndex(l => l.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= list.length) return;
  const all = data.dashboardLinks;
  const a = all.indexOf(list[i]), b = all.indexOf(list[j]);
  [all[a], all[b]] = [all[b], all[a]];
  saveData(data);
  sheetRowIndex = j;
  render();
  markSheetRow();
}

// Pro Schritt ein eigener Tastendruck für den neuen Browser-Tab.
// Die Einzeldialoge bleiben für Status, Gruppen und Filter zuständig.
function startQuickImport() {
  const steps = [
    { label: 'Jira', url: jiraQueryUrl(), load: importJiraJson, summary: jiraImportSummary },
    { label: 'GitLab', url: gitlabQueryUrl(), load: importGitlabJson, summary: gitlabImportSummary },
  ].filter(step => /^(?:https?:\/\/|blob:)/i.test(step.url));
  if (!steps.length) return startCombinedImport();
  showQuickImportStep(steps, 0);
}

function showQuickImportStep(steps, index) {
  const step = steps[index];
  const next = steps[index + 1];
  const modal = document.getElementById('modal');
  modal.innerHTML = `
    <div class="modal-header">
      <span class="modal-title">Schnellimport · ${index + 1} von ${steps.length}</span>
      <button class="modal-close" aria-label="Schließen" onclick="closeOverlay()">&#x2715;</button>
    </div>
    <form class="modal-body quick-import">
      <label for="quickImportText">${step.label}-Antwort einfügen</label>
      <div class="form-hint">Im neuen Tab alles kopieren und hier einfügen.
        <a target="_blank" rel="noopener">Abfrage erneut öffnen</a>
      </div>
      <textarea class="form-textarea" id="quickImportText" rows="4" spellcheck="false"
        placeholder="JSON aus ${step.label}" required></textarea>
      <div role="alert" hidden></div>
      <div class="quick-import-actions">
        ${next ? '<button type="button" class="btn btn-secondary">Überspringen</button>' : ''}
        <button type="submit" class="btn btn-primary">${next ? 'Weiter zu ' + next.label : 'Fertig'} · Enter</button>
      </div>
    </form>`;
  const form = modal.querySelector('form');
  const field = form.querySelector('textarea');
  const link = form.querySelector('a');
  const error = form.querySelector('[role="alert"]');
  link.href = step.url;
  link.onclick = () => field.focus();
  field.focus();
  if (next) form.querySelector('[type="button"]').onclick = () => showQuickImportStep(steps, index + 1);
  field.onkeydown = e => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    if (!e.repeat) form.requestSubmit();
  };
  form.onsubmit = async e => {
    e.preventDefault();
    if (field.readOnly) return;
    error.hidden = true;
    field.readOnly = true;
    const buttons = form.querySelectorAll('button');
    buttons.forEach(b => b.disabled = true);
    try {
      const snapshot = await step.load(field.value.trim());
      field.value = '';
      render();
      toast(step.summary(snapshot));
      // Während des Schreibens kann Esc den Dialog bereits geschlossen haben.
      if (!isOverlayOpen() || !modal.contains(form)) return;
      if (next) showQuickImportStep(steps, index + 1);
      else closeOverlay();
    } catch (err) {
      field.readOnly = false;
      buttons.forEach(b => b.disabled = false);
      if (!isOverlayOpen() || !modal.contains(form)) return toast(err.message, 3500, 'error');
      error.textContent = err.message || 'Einspielen fehlgeschlagen';
      error.hidden = false;
      field.focus();
      field.select();
    }
  };
  openOverlay();
  modal.scrollTop = 0;
  if (index) animateTabIn(form, 1);
  link.click();
}

// Ohne konfigurierte Abfragen die vollständigen Dialoge öffnen. Schliesst der Jira-Dialog (nach
// dem Einspielen oder mit Esc zum Ueberspringen), gleitet GitLab herein.
function startCombinedImport() {
  const modal = document.getElementById('modal');
  const slide = () => { modal.classList.remove('is-swap'); void modal.offsetWidth; modal.classList.add('is-swap'); };
  if (typeof openJiraImport === 'function' && (jiraSyncData || getJiraBaseUrl())) {
    overlayReturn = () => {
      if (!(gitlabSyncData || getGitlabGroupUrls().length)) return;
      openGitlabImport();
      openOverlay();
      slide();
    };
    openJiraImport();
    openOverlay();
    slide();
    toast('Import 1/2: Jira · Esc überspringt', 2200);
  } else {
    openGitlabImport();
    openOverlay();
    slide();
  }
}

// Vor dem eigentlichen Klick: Blatt schliessen oder Rueckweg merken.
function prepareSheetRowClick(row, target) {
  const nested = target && target.closest('button, a');
  const opensDialog = row.classList.contains('review-marker-row') || row.dataset.dialog || (nested && nested !== row && row.contains(nested));
  if (opensDialog) { const id = openSheetId; overlayReturn = () => openSheet(id); }
  else closeOverlay();
}

document.addEventListener('click', e => {
  if (!isSheetOpen() || ['todos', 'contacts', 'team', 'settings'].includes(openSheetId)) return;
  const row = e.target.closest && e.target.closest(SHEET_ROW_SEL);
  if (row && row.closest('#modal')) prepareSheetRowClick(row, e.target);
}, true);

// Ein Modal, viele Reiter: die Taste springt auf ihren Reiter, Tab und
// Shift+Tab wechseln, dieselbe Taste oder Esc schliesst.
// Eine Reiterzeile fuer alles: schnelle Blaetter (Kleinbuchstaben) und die
// frueheren Seiten (Grossbuchstaben, js/nav.js). Das Teamboard bleibt
// Vollbild und steht deshalb nicht hier.
function sheetTabList() {
  const page = key => {
    const p = PAGES.find(x => x.key === key);
    return { key, page: p.view, label: p.label, when: p.when };
  };
  const sheet = key => ({ key, sheet: SHEETS[key].id, label: SHEETS[key].label });
  return [sheet('v'), sheet('o'), sheet('m'), sheet('r'), sheet('z'), sheet('i'), sheet('q'), sheet('c'),
    page('N'), page('F'), page('W'), sheet(',')];
}

function activeTabId() {
  if (isSheetOpen() && openSheetId) return openSheetId;
  if (isPageSheetView(currentView)) { const b = currentView.split(':')[0]; return { meetings: 'meetings', overview: 'todos' }[b] || b; }
  return openSheetId;
}

// Position eines Reiters in der Reiterzeile (fuer die Gleitrichtung).
function sheetTabIndex(id) {
  const base = String(id || '').split(':')[0];
  const tid = { contacts: 'team', overview: 'todos' }[base] || base;
  return sheetTabList().findIndex(t => (t.sheet || t.page) === tid);
}

function renderSheetTabs(id) {
  return `<span class="sheet-tabs">${sheetTabList().filter(t => !t.when || t.when() || t.page === id).map(t => {
    const tid = t.sheet || t.page;
    const go = t.sheet ? `openSheet('${t.sheet}')` : `openPageTab('${t.page}')`;
    const on = tid === id || (tid === 'team' && id === 'contacts');
    return `<button type="button" class="sheet-tab ${on ? 'is-on' : ''}" onclick="${go}"><kbd>${esc(t.key)}</kbd>${esc(t.label)}</button>`;
  }).join('')}</span>`;
}

function cycleSheet(delta) {
  const tabs = sheetTabList().filter(t => !t.when || t.when());
  const cur = activeTabId() === 'contacts' ? 'team' : activeTabId();
  const i = Math.max(0, tabs.findIndex(t => (t.sheet || t.page) === cur));
  const next = tabs[(i + delta + tabs.length) % tabs.length];
  if (next.sheet) openSheet(next.sheet); else openPageTab(next.page);
}

// Aus einem Seitenblatt (Team, Notizen …) in ein schnelles Blatt: die
// Seite verschwindet ohne Animation, das Blatt steht an derselben Stelle.
function leavePageSheet() {
  if (!isPageSheetView(currentView)) return;
  currentView = baseView;
  viewState = {};
  resetScrollOnNextRender = true;
  render();
}

function renderSheet(id) {
  return `
    <div class="modal-header">
      ${renderSheetTabs(id)}
      ${renderSheetFilter()}
      <button class="modal-close" onclick="closeOverlay()" title="Schließen (Esc)">&#x2715;</button>
    </div>
    <div class="modal-body sheet-body">${renderSheetBody(id)}</div>`;
}

function isSheetOpen() {
  return isOverlayOpen() && document.getElementById('modal').classList.contains('modal-sheet');
}

function openSheet(id) {
  // Kommt man von einem anderen Reiter (Blatt oder Seitenblatt), gleitet nur
  // der Inhalt in Richtung des Wechsels; sonst faehrt das Blatt hoch.
  const fromPage = isPageSheetView(currentView);
  const fromIdx = fromPage ? sheetTabIndex(currentView) : isSheetOpen() || (typeof isPresenceOpen === 'function' && isPresenceOpen()) ? sheetTabIndex(activeTabId()) : -1;
  leavePageSheet();
  if (fromPage) document.getElementById('overlay').classList.add('is-tab-open');
  if (openSheetId !== id) { sheetRowIndex = -1; resetSheetFilter(); }
  openSheetId = id;
  const modal = document.getElementById('modal');
  if (id === 'presence') return openPresence();
  modal.className = 'modal';
  modal.innerHTML = renderSheet(id);
  openOverlay();
  modal.classList.add('modal-sheet');
  const toIdx = sheetTabIndex(id);
  if (fromIdx >= 0 && fromIdx !== toIdx) animateTabIn(modal.querySelector('.sheet-body'), toIdx < fromIdx ? -1 : 1);
  applySheetFilter();
  if (sheetRowIndex >= 0) markSheetRow();
  else if (id === 'contacts' || id === 'team') focusContactInput();
}

// render() zeichnet die Seite neu; ein offenes Blatt soll mitziehen (z. B.
// nachdem im Blatt ein Focus geloescht wurde).
function refreshOpenSheet() {
  if (isPresenceOpen()) rerenderPresence();
  else if (isSheetOpen() && openSheetId) {
    const typing = document.activeElement?.id === 'contactInput';
    document.getElementById('modal').innerHTML = renderSheet(openSheetId);
    applySheetFilter();
    if (typing) focusContactInput();
    else if (sheetRowIndex >= 0) markSheetRow();
  }
}

// Weitere Ziele der oberen Leiste. Die direkten Tasten
// funktionieren auch dann, wenn die zugehörige Aktion im Menü steht.
function overviewMore(label, content, note = '') {
  return `<span class="ov-extra">
    <button type="button" class="ov-menu-item ov-extra-toggle" aria-expanded="false"
      onclick="toggleOverviewMore(this)">${esc(label)}${note ? `<span class="ov-menu-note">${esc(note)}</span>` : ''}</button>
    <span class="ov-extra-panel" hidden>${content}</span>
  </span>`;
}

function toggleOverviewMore(button) {
  const panel = button.nextElementSibling;
  panel.hidden = !panel.hidden;
  button.setAttribute('aria-expanded', String(!panel.hidden));
  if (panel.hidden) return;
  const rect = button.getBoundingClientRect();
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - panel.offsetWidth - 8));
  panel.style.left = (left - rect.left) + 'px';
  const up = rect.top > window.innerHeight - rect.bottom;
  panel.classList.toggle('opens-up', up);
  panel.style.maxHeight = Math.max(80, (up ? rect.top : window.innerHeight - rect.bottom) - 18) + 'px';
}

function closeOverviewMore() {
  const button = document.querySelector('.ov-extra-toggle[aria-expanded="true"]');
  if (button) toggleOverviewMore(button);
}

document.addEventListener('click', e => {
  if (!e.target.closest('.ov-extra-toggle[aria-expanded="true"]')) closeOverviewMore();
}, true);
window.addEventListener('resize', closeOverviewMore);
window.addEventListener('keydown', e => {
  const button = document.querySelector('.ov-extra-toggle[aria-expanded="true"]');
  if (!button || ['Shift', 'Alt', 'Control', 'Meta', 'Tab', 'Enter'].includes(e.key)) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    e.stopImmediatePropagation();
    const items = [...button.nextElementSibling.querySelectorAll('button')];
    const current = items.indexOf(document.activeElement);
    const next = e.key === 'ArrowDown' ? current + 1 : (current <= 0 ? items.length : current) - 1;
    items[next % items.length].focus();
    return;
  }
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopImmediatePropagation();
    button.focus({ preventScroll: true });
  }
  closeOverviewMore();
}, true);
document.addEventListener('focusin', e => {
  if (!e.target.closest('.ov-extra')) closeOverviewMore();
});

function overviewMenuItem(key, label, note, onclick) {
  return `<button type="button" class="ov-menu-item" onclick="${onclick}"><kbd>${key}</kbd><span>${esc(label)}</span>${note ? `<span class="ov-menu-note">${esc(note)}</span>` : ''}</button>`;
}

function overviewPageItem(p) {
  const pending = p.view === 'abschluss' && !shutdownDoneToday();
  return overviewMenuItem(p.key, p.label, pending ? '•' : '', `navigate('${p.view}')`);
}

function overviewTimedItems() {
  return PAGES.filter(p => p.when?.()).map(overviewPageItem).join('');
}

// Auch bei dauerhaft offenem Tab wechseln die Zeitfenster mittags und
// um Mitternacht. Nur die beiden Kürzel ändern, damit Entwürfe bleiben.
function scheduleOverviewTimes() {
  const now = new Date();
  const next = new Date(now);
  next.setHours(now.getHours() < 12 ? 12 : 24, 0, 0, 0);
  setTimeout(() => {
    const slot = document.querySelector('#quickAdd .ov-timed');
    if (slot) slot.innerHTML = overviewTimedItems();
    scheduleOverviewTimes();
  }, next - now);
}
scheduleOverviewTimes();

function renderSheetMenu() {
  const today = todayStr();
  const { meetings } = sheetUpcoming();
  const todayMeetings = meetings.filter(m => m.date === today).length;
  const away = data.persons.filter(p => p.type !== 'kontakt' && personAbsenceOnDate(p.id, today)).length;
  const team = data.persons.filter(p => p.type !== 'kontakt').length;
  const openMrs = gitlabSyncData ? gitlabOpenVisible().length : 0;
  const more = `
    ${overviewMenuItem('i', 'Impact', '', "openSheet('impact')")}
    ${overviewMenuItem('q', 'Links', '', "openSheet('links')")}
    ${overviewMenuItem('c', 'Kontakte', '', "openSheet('team')")}
    ${PAGES.filter(p => !p.full && !p.when).map(overviewPageItem).join('')}
    ${overviewMenuItem(',', 'Einstellungen', window.pendingUpdate ? 'Update' : '', "openSheet('settings')")}
    ${overviewMenuItem('?', 'Tastenkürzel', '', 'openTriageHelp()')}`;
  return `
    <span class="ov-menu">
      ${overviewMenuItem('v', 'Anwesend', `${team - away}/${team}`, "openSheet('presence')")}
      ${overviewMenuItem('o', 'Todos', `${sheetOpenTodos().todo.length}`, "openSheet('todos')")}
      ${overviewMenuItem('m', 'Meetings', todayMeetings ? `${todayMeetings} heute` : '', "openSheet('meetings')")}
      ${overviewMenuItem('r', 'MRs', openMrs ? `${openMrs}` : '', "openSheet('mrs')")}
      ${overviewMenuItem('z', 'Release', releaseRadarMenuNote(), "openSheet('release')")}
      ${PAGES.filter(p => p.full).map(overviewPageItem).join('')}
      <span class="ov-timed">${overviewTimedItems()}</span>
      <span class="ov-menu-sep" aria-hidden="true"></span>
      ${overviewMore('Mehr', more, window.pendingUpdate ? '•' : '')}
    </span>`;
}

document.addEventListener('keydown', e => {
  const linksSheet = isSheetOpen() && openSheetId === 'links';
  if (e.ctrlKey || e.metaKey || (e.altKey && !linksSheet) || isTypingTarget(e.target)) return;
  if (linksSheet && sheetRowIndex >= 0) {
    const shift = e.key === 'J' || (e.altKey && e.key === 'ArrowDown') ? 1 : e.key === 'K' || (e.altKey && e.key === 'ArrowUp') ? -1 : 0;
    const link = (data.dashboardLinks || []).filter(l => l.title && l.url)[sheetRowIndex];
    if (shift && link) { e.preventDefault(); moveDashboardLink(link.id, shift); return; }
    // Wie ueberall: ⏎ in TKTool (bearbeiten), ⇧⏎ nach draussen (Link oeffnen).
    if (e.key === 'Enter' && link) {
      e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey) sheetRows()[sheetRowIndex]?.click();
      else { overlayReturn = () => openSheet('links'); openDashboardLinkForm(link.id); }
      return;
    }
  }
  if (isSheetOpen() && e.key === 'Tab') { e.preventDefault(); cycleSheet(e.shiftKey ? -1 : 1); return; }
  if (isSheetOpen() && e.key === '/' && (openSheetId === 'contacts' || openSheetId === 'team')) { e.preventDefault(); e.stopPropagation(); focusContactInput(); return; }
  if (isSheetOpen() && e.key === '/' && openSheetId !== 'presence' && openSheetId !== 'settings') { e.preventDefault(); e.stopPropagation(); openSheetFilter(); return; }
  if (isSheetOpen() && (openSheetId === 'team' || openSheetId === 'contacts')) {
    const side = { ArrowLeft: 'team', h: 'team', ArrowRight: 'contacts', l: 'contacts' }[e.key];
    if (side) { e.preventDefault(); if (side !== openSheetId) { openSheet(side); document.getElementById('contactInput')?.blur(); } return; }
    if (e.key === 'c') { e.preventDefault(); closeOverlay(); return; }
  }
  if (isSheetOpen() && openSheetId !== 'todos' && openSheetId !== 'presence') {
    const move = { j: 1, ArrowDown: 1, k: -1, ArrowUp: -1 }[e.key];
    if (move < 0 && (openSheetId === 'contacts' || openSheetId === 'team') && sheetRowIndex <= 0) { e.preventDefault(); focusContactInput(); return; }
    if (move) { e.preventDefault(); moveSheetRow(move); return; }
    const col = { h: -1, ArrowLeft: -1, l: 1, ArrowRight: 1 }[e.key];
    if (col) { e.preventDefault(); jumpSheetColumn(col); return; }
    if (e.key === 'g' || e.key === 'G') { e.preventDefault(); edgeSheetColumn(e.key === 'G'); return; }
    if (e.key === 'Enter' && e.shiftKey && openSheetId === 'release') {
      const key = rrSelectedKey();
      if (key && jiraUrl(key)) { e.preventDefault(); e.stopPropagation(); openExternal(jiraUrl(key)); return; }
    }
    if (e.key === 'Enter' && sheetRowIndex >= 0) {
      const row = sheetRows()[sheetRowIndex];
      if (row) { e.preventDefault(); e.stopPropagation(); row.click(); return; }
    }
  }
  const sheet = SHEETS[e.key];
  if (!sheet) return;
  if (isSheetOpen()) {
    e.preventDefault();
    if (openSheetId === sheet.id) closeOverlay(); else openSheet(sheet.id);
    return;
  }
  if (isOverlayOpen()) return;
  e.preventDefault();
  openSheet(sheet.id);
}, true);

// Esc im offenen Meeting: zurueck in die Liste, das Meeting bleibt gewaehlt.
function backToMeetingList(meetingId) {
  openSheet('meetings');
  const rows = sheetRows();
  const i = rows.findIndex(r => (r.getAttribute('onclick') || '').includes(`'${meetingId}'`));
  if (i >= 0) { sheetRowIndex = i; markSheetRow(); }
}
