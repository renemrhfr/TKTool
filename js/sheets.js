// ============================================================
// BLAETTER — alles, was nicht taeglich abgearbeitet wird, eine Taste weg
// ============================================================
// Die Uebersicht zeigt nur Posteingang und Team. Meetings/Events, Merge
// Requests, Impact/Focus und alle Todos kommen als Blatt von rechts, Anwesenheit (v)
// als eigenes Raster (js/presence.js). Die Tasten gelten auf jeder Seite,
// solange man nicht tippt. Dieselbe Taste oder Esc schliesst.

const SHEETS = {
  v: { id: 'presence', label: 'Anwesenheit' },
  o: { id: 'todos', label: 'Alle Todos' },
  m: { id: 'meetings', label: 'Meetings & Events' },
  r: { id: 'mrs', label: 'Merge Requests' },
  i: { id: 'impact', label: 'Impact & Focus' },
  q: { id: 'links', label: 'Links' },
  c: { id: 'contacts', label: 'Kontakte' },
  ',': { id: 'settings', label: 'Einstellungen' },
};
let openSheetId = null;

// / im Blatt filtert den offenen Reiter (ausserhalb eines Blatts ist / die
// globale Suche): Suchen in dem, was gerade zu sehen ist. Esc leert.
let sheetFilter = '';
let sheetFilterOpen = false;
const SHEET_FILTER_UNITS = '.review-meeting-row, .review-marker-row, .review-due-item, .sheet-link, .impact-entry, .impact-person-chip, .dashboard-focus-item';
function sheetFilterMatch(text) {
  const words = qaNormalize(sheetFilter).split(/\s+/).filter(Boolean);
  const hay = qaNormalize(text || '');
  return words.every(w => hay.includes(w));
}
function resetSheetFilter() { sheetFilter = ''; sheetFilterOpen = false; }
function applySheetFilter() {
  const body = document.querySelector('#modal.modal-sheet .sheet-body');
  if (!body || openSheetId === 'todos' || openSheetId === 'contacts' || openSheetId === 'settings') return;
  body.querySelectorAll(SHEET_FILTER_UNITS).forEach(el => { el.hidden = !!sheetFilter && !sheetFilterMatch(el.textContent); });
}
function renderSheetFilter() {
  if (['presence', 'contacts', 'settings'].includes(openSheetId) || (!sheetFilterOpen && !sheetFilter)) return '';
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
    meetings: data.meetings.filter(m => m.type !== 'oneOnOne' && m.date && m.date >= today).sort((a, b) => a.date.localeCompare(b.date)),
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
      <div class="sheet-foot"><span class="mf-muted"><kbd>j</kbd><kbd>k</kbd> wählen · <kbd>⏎</kbd> Details · <kbd>e</kbd> erledigt · <kbd>s</kbd> morgen · <kbd>S</kbd> später · <kbd>n</kbd> nachhaken · <kbd>u</kbd> rückgängig · <kbd>/</kbd> filtern</span>
        <button class="ov-link" type="button" onclick="closeOverlay();navigate('overview')">zur Aufgaben-Seite →</button></div>`;
  }
  if (id === 'meetings') {
    const { meetings, markers } = sheetUpcoming();
    return `
      <div class="card review-schedule-card"><div class="card-header"><span class="card-title">Nächste Meetings</span>
        <button class="ov-link" type="button" onclick="closeOverlay();navigate('meetings')">alle Meetings →</button></div>
        ${renderReviewMeetingList(sheetFilter ? meetings : meetings.slice(0, 8), 'Keine kommenden Meetings')}</div>
      <div class="card review-schedule-card"><div class="card-header"><span class="card-title">Events</span></div>
        ${renderReviewMarkerList(sheetFilter ? markers : markers.slice(0, 8), 'Keine kommenden Events')}</div>${SHEET_ROW_FOOT}`;
  }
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
  if (id === 'impact') return renderMonthImpactPanel(currentMonth()) + renderMonthlyFocusPanel(currentMonth());
  if (id === 'contacts') return renderContactsSheet();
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

function contactList() {
  return data.persons.filter(p => p.type === 'kontakt').slice().sort(comparePersonsByName)
    .filter(p => !sheetFilter || sheetFilterMatch(p.name));
}

function contactExactMatch(name) {
  const n = qaNormalize(name.trim());
  return !!n && data.persons.some(p => qaNormalize(p.name) === n);
}

function renderContactRows() {
  const today = todayStr();
  const list = contactList();
  const name = sheetFilter.trim();
  const add = name && !contactExactMatch(name)
    ? `<div class="contact-add-hint"><kbd>⏎</kbd> „${esc(name)}“ als Kontakt anlegen${list.length ? ' · <kbd>↓</kbd> in die Liste' : ''}</div>`
    : '';
  const rows = list.map(p => {
    const open = data.items.filter(i => i.personId === p.id && !i.deleted && i.status !== 'done' && !isGrowthEntry(i)).sort(compareByDueDate);
    return `<button type="button" class="contact-row" data-person-id="${p.id}" onclick="editContact('${p.id}')" title="Bearbeiten (⏎)">
      <span class="contact-row-head">${personAvatar(p, 'sm')}<span class="contact-row-name">${esc(p.name)}</span>
        <span class="contact-row-count">${open.length ? `${open.length} offen` : ''}</span></span>
      ${open.map(i => `<span class="contact-item"><b class="contact-item-status">${CONTACT_STATUS[i.status] || ''}</b><span class="contact-item-text">${esc(i.text || i.title || '')}</span>${i.date ? `<span class="contact-item-date">${esc(i.date > today ? dayLabel(i.date) : formatDateShort(i.date))}</span>` : ''}</span>`).join('')}
    </button>`;
  }).join('');
  return add + (rows || (name ? '' : '<div class="ov-empty">Noch keine Kontakte. Namen tippen, ⏎ legt an.</div>'));
}

function renderContactsSheet() {
  return `
    <div class="card sheet-contacts">
      <div class="contact-search"><input id="contactInput" class="contact-input" autocomplete="off" spellcheck="false"
        placeholder="Kontakt suchen oder neu anlegen …" value="${esc(sheetFilter)}"
        oninput="onContactInput(this.value)" onkeydown="onContactKey(event)"></div>
      <div class="contact-rows" id="contactRows">${renderContactRows()}</div>
    </div>
    <div class="sheet-foot"><span class="mf-muted">tippen sucht · <kbd>⏎</kbd> anlegen · <kbd>↓</kbd> Liste · <kbd>j</kbd><kbd>k</kbd> wählen · <kbd>⏎</kbd> bearbeiten · <kbd>/</kbd> zurück ins Feld</span></div>`;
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
  const person = { id: uid(), name, type: 'kontakt', pushDirection: '' };
  data.persons.push(person);
  saveData(data);
  resetSheetFilter();
  openSheet('contacts');
  const i = contactList().findIndex(p => p.id === person.id);
  document.getElementById('contactInput')?.blur();
  sheetRowIndex = i;
  markSheetRow();
  flashSelection();
  toast(`Kontakt „${name}“ angelegt`);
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

// Meetings- und MR-Blatt: Zeilen per Tastatur waehlen und oeffnen. Was
// woandershin fuehrt, schliesst das Blatt; was einen Dialog oeffnet
// (Event, Einplanen), kehrt danach ins Blatt zurueck.
const SHEET_ROW_SEL = '.review-meeting-row, .review-due-item-main, .sheet-link-row, .contact-row, .theme-option, .theme-action';
const SHEET_COL_SEL = '.review-due-section, .review-schedule-card, .theme-menu-section';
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

// I: Jira- und GitLab-Import nacheinander. Schliesst der Jira-Dialog (nach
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
  const opensDialog = row.classList.contains('review-marker-row') || (nested && nested !== row && row.contains(nested));
  if (opensDialog) { const id = openSheetId; overlayReturn = () => openSheet(id); }
  else closeOverlay();
}

document.addEventListener('click', e => {
  if (!isSheetOpen() || ['todos', 'contacts', 'settings'].includes(openSheetId)) return;
  const row = e.target.closest && e.target.closest(SHEET_ROW_SEL);
  if (row && row.closest('#modal')) prepareSheetRowClick(row, e.target);
}, true);

// Ein Modal, viele Reiter: die Taste springt auf ihren Reiter, Tab und
// Shift+Tab wechseln, dieselbe Taste oder Esc schliesst.
function renderSheetTabs(id) {
  return `<span class="sheet-tabs">${Object.entries(SHEETS).map(([k, s]) => `<button type="button" class="sheet-tab ${s.id === id ? 'is-on' : ''}" onclick="openSheet('${s.id}')"><kbd>${k}</kbd>${esc(s.label)}</button>`).join('')}</span>`;
}

function cycleSheet(delta) {
  const ids = Object.values(SHEETS).map(s => s.id);
  const i = ids.indexOf(openSheetId);
  openSheet(ids[(i + delta + ids.length) % ids.length]);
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
  if (openSheetId !== id) { sheetRowIndex = -1; resetSheetFilter(); }
  openSheetId = id;
  const modal = document.getElementById('modal');
  if (id === 'presence') return openPresence();
  modal.className = 'modal';
  modal.innerHTML = renderSheet(id);
  openOverlay();
  modal.classList.add('modal-sheet');
  applySheetFilter();
  if (sheetRowIndex >= 0) markSheetRow();
  else if (id === 'contacts') focusContactInput();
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

// Befehlszeile der Uebersicht im Ruhezustand: was eine Taste weg ist. Die
// Erfassen-Tasten (n w h c p) stehen rechts daneben (js/quickadd.js).
function renderSheetMenu() {
  const today = todayStr();
  const { meetings, markers } = sheetUpcoming();
  const todayMeetings = meetings.filter(m => m.date === today).length;
  const away = data.persons.filter(p => p.type !== 'kontakt' && personAbsenceOnDate(p.id, today)).length;
  const team = data.persons.filter(p => p.type !== 'kontakt').length;
  const openMrs = gitlabSyncData ? gitlabOpenVisible().length : 0;
  const nextMarker = markers[0];
  const item = (key, label, note, onclick) => `<button type="button" class="ov-menu-item" onclick="${onclick}"><kbd>${key}</kbd><span>${esc(label)}</span>${note ? `<span class="ov-menu-note">${esc(note)}</span>` : ''}</button>`;
  return `
    <span class="ov-menu">
      ${item('v', 'Anwesend', `${team - away}/${team}`, "openSheet('presence')")}
      ${item('o', 'Todos', `${sheetOpenTodos().todo.length}`, "openSheet('todos')")}
      ${item('m', 'Meetings', [todayMeetings ? `${todayMeetings} heute` : '', nextMarker ? `${nextMarker.kind === 'release' ? 'Release' : nextMarker.kind === 'freeze' ? 'Freeze' : nextMarker.label} ${reviewMarkerRelativeLabel(nextMarker.date)}` : ''].filter(Boolean).join(' · '), "openSheet('meetings')")}
      ${item('r', 'MRs', openMrs ? `${openMrs}` : '', "openSheet('mrs')")}
      ${item('i', 'Impact', '', "openSheet('impact')")}
      ${item('q', 'Links', '', "openSheet('links')")}
      ${item('c', 'Kontakte', '', "openSheet('contacts')")}
      ${item('?', '', '', 'openTriageHelp()')}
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
  if (isSheetOpen() && e.key === '/' && openSheetId === 'contacts') { e.preventDefault(); e.stopPropagation(); focusContactInput(); return; }
  if (isSheetOpen() && e.key === '/' && openSheetId !== 'presence' && openSheetId !== 'settings') { e.preventDefault(); e.stopPropagation(); openSheetFilter(); return; }
  if (isSheetOpen() && openSheetId !== 'todos' && openSheetId !== 'presence') {
    const move = { j: 1, ArrowDown: 1, k: -1, ArrowUp: -1 }[e.key];
    if (move < 0 && openSheetId === 'contacts' && sheetRowIndex <= 0) { e.preventDefault(); focusContactInput(); return; }
    if (move) { e.preventDefault(); moveSheetRow(move); return; }
    const col = { h: -1, ArrowLeft: -1, l: 1, ArrowRight: 1 }[e.key];
    if (col) { e.preventDefault(); jumpSheetColumn(col); return; }
    if (e.key === 'g' || e.key === 'G') { e.preventDefault(); edgeSheetColumn(e.key === 'G'); return; }
    if (e.key === 'Enter' && sheetRowIndex >= 0) {
      const row = sheetRows()[sheetRowIndex];
      if (row) { e.preventDefault(); e.stopPropagation(); row.click(); return; }
    }
  }
  if (e.key === 'I' && !isOverlayOpen()) { e.preventDefault(); startCombinedImport(); return; }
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
