// ============================================================
// BLAETTER — alles, was nicht taeglich abgearbeitet wird, eine Taste weg
// ============================================================
// Die Uebersicht zeigt nur Posteingang und Team. Meetings/Events, Merge
// Requests, Impact/Focus und alle Todos kommen als Blatt von rechts, Anwesenheit (v)
// als eigenes Raster (js/presence.js). Die Tasten gelten auf jeder Seite,
// solange man nicht tippt. Dieselbe Taste oder Esc schliesst.

const SHEETS = {
  o: { id: 'todos', label: 'Alle Todos' },
  m: { id: 'meetings', label: 'Meetings & Events' },
  r: { id: 'mrs', label: 'Merge Requests' },
  i: { id: 'impact', label: 'Impact & Focus' },
};
let openSheetId = null;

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

function renderSheetBody(id) {
  if (id === 'todos') {
    const t = sheetOpenTodos();
    const section = (title, items, empty) => `
      <div class="card"><div class="card-header"><span class="card-title">${title} <span class="mf-count">${items.length}</span></span></div>
        ${items.length ? `<ul class="item-list">${items.map(i => renderItem(i)).join('')}</ul>` : `<div class="ov-empty">${empty}</div>`}</div>`;
    return `
      <div class="sheet-todos">
        ${section('Todo', t.todo, 'Keine offenen Todos.')}
        ${section('Warte auf', t.waiting, 'Du wartest auf niemanden.')}
        ${t.backlog.length ? section('Backlog', t.backlog, '') : ''}
      </div>
      <div class="sheet-foot"><button class="ov-link" type="button" onclick="closeOverlay();navigate('overview')">zur Aufgaben-Seite →</button></div>`;
  }
  if (id === 'meetings') {
    const { meetings, markers } = sheetUpcoming();
    return `
      <div class="card review-schedule-card"><div class="card-header"><span class="card-title">Nächste Meetings</span>
        <button class="ov-link" type="button" onclick="closeOverlay();navigate('meetings')">alle Meetings →</button></div>
        ${renderReviewMeetingList(meetings.slice(0, 8), 'Keine kommenden Meetings')}</div>
      <div class="card review-schedule-card"><div class="card-header"><span class="card-title">Events</span></div>
        ${renderReviewMarkerList(markers.slice(0, 8), 'Keine kommenden Events')}</div>`;
  }
  if (id === 'mrs') return renderGitlabMergeRequests() || '<div class="ov-empty">Noch kein GitLab-Import.</div>';
  if (id === 'impact') return renderMonthImpactPanel(currentMonth()) + renderMonthlyFocusPanel(currentMonth());
  return '';
}

function renderSheet(id) {
  const keys = Object.entries(SHEETS);
  return `
    <div class="modal-header">
      <span class="sheet-tabs">${keys.map(([k, s]) => `<button type="button" class="sheet-tab ${s.id === id ? 'is-on' : ''}" onclick="openSheet('${s.id}')"><kbd>${k}</kbd>${esc(s.label)}</button>`).join('')}</span>
      <button class="modal-close" onclick="closeOverlay()" title="Schließen (Esc)">&#x2715;</button>
    </div>
    <div class="modal-body sheet-body">${renderSheetBody(id)}</div>`;
}

function isSheetOpen() {
  return isOverlayOpen() && document.getElementById('modal').classList.contains('modal-sheet');
}

function openSheet(id) {
  openSheetId = id;
  const modal = document.getElementById('modal');
  modal.innerHTML = renderSheet(id);
  openOverlay();
  modal.classList.add('modal-sheet');
}

// render() zeichnet die Seite neu; ein offenes Blatt soll mitziehen (z. B.
// nachdem im Blatt ein Focus geloescht wurde).
function refreshOpenSheet() {
  if (isSheetOpen() && openSheetId) document.getElementById('modal').innerHTML = renderSheet(openSheetId);
  else if (typeof isPresenceOpen === 'function' && isPresenceOpen()) rerenderPresence();
}

// Schmale Leiste unter dem Kopf der Uebersicht: was eine Taste weg ist.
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
    <div class="ov-menu">
      ${item('v', 'Anwesenheit', `${team - away}/${team} da`, 'openPresence()')}
      ${item('o', 'Alle Todos', `${sheetOpenTodos().todo.length} offen`, "openSheet('todos')")}
      ${item('m', 'Meetings', [todayMeetings ? `${todayMeetings} heute` : '', nextMarker ? `${nextMarker.kind === 'release' ? 'Release' : nextMarker.kind === 'freeze' ? 'Freeze' : nextMarker.label} ${reviewMarkerRelativeLabel(nextMarker.date)}` : ''].filter(Boolean).join(' · '), "openSheet('meetings')")}
      ${item('r', 'Merge Requests', openMrs ? `${openMrs} offen` : '', "openSheet('mrs')")}
      ${item('i', 'Impact & Focus', '', "openSheet('impact')")}
      ${item('?', 'Tastatur', '', 'openTriageHelp()')}
    </div>`;
}

document.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return;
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
