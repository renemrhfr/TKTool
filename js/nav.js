// ============================================================
// ROUTER
// ============================================================
let currentView = 'reviews';
let viewState = {};
let pendingOverviewSearchSelection = null;
let pendingMeetingSearchSelection = null;
let pendingPlanungSearchSelection = null;
let pendingNotesSearchSelection = null;
let sudoMode = false;

function isSudoMode() {
  return sudoMode;
}

function toggleSudoMode() {
  sudoMode = !sudoMode;
  toast(`sudo ${sudoMode ? 'on' : 'off'}`);
  render();
}

function sudoLockedPlaceholder(label = 'Interner Bereich') {
  return `
    <div class="sudo-locked-placeholder" aria-label="${esc(label)} gesperrt">
      <div class="sudo-locked-scrim" aria-hidden="true">
        <span></span><span></span><span></span>
      </div>
      <div class="sudo-locked-message">
        <strong>${esc(label)}</strong>
        <span>Sudo Mode mit Cmd/Ctrl+Shift+S aktivieren</span>
      </div>
    </div>
  `;
}

function navigate(view, state = {}) {
  const previousView = currentView;
  const preserveMeetingState = previousView.startsWith('meetings') && view.startsWith('meetings');
  currentView = view;
  viewState = preserveMeetingState
    ? {
        meetingQuery: viewState.meetingQuery,
        meetingFilter: viewState.meetingFilter,
        meetingRange: viewState.meetingRange,
        ...state,
      }
    : state;
  resetScrollOnNextRender = true;
  render();
  if (previousView.split(':')[0] !== view.split(':')[0]) animatePageEnter(view === 'reviews');
}

// ============================================================
// SEITEN — keine Seitenleiste mehr: die Uebersicht ist der Startbildschirm,
// jede andere Seite liegt eine Grossbuchstaben-Taste entfernt (Shift =
// "ganze Seite"; die Kleinbuchstaben oeffnen Reiter im Blatt, js/sheets.js).
// Esc fuehrt von jeder Seite zurueck auf die Uebersicht.
// ============================================================
const PAGES = [
  { key: 'O', view: 'overview', label: 'Aufgaben' },
  { key: 'B', view: 'planung', label: 'Teamboard' },
  { key: 'M', view: 'meetings', label: 'Meetings' },
  { key: 'T', view: 'team', label: 'Team' },
  { key: 'N', view: 'notizen', label: 'Notizen' },
  // Abschluesse stehen nur zur passenden Zeit in der Zeile, die Taste gilt immer.
  { key: 'F', view: 'abschluss', label: 'Tagesabschluss', short: 'Feierabend', when: () => isShutdownTime() },
  { key: 'W', view: 'woche', label: 'Wochenabschluss', short: 'Woche', when: () => isWeekReviewDay() },
];

function goHome() {
  if (currentView !== 'reviews') navigate('reviews');
}

// Kurz und funktional: die neue Seite faehrt von unten herein, die
// Uebersicht blendet nur ein. prefers-reduced-motion schaltet das im CSS ab.
function animatePageEnter(home) {
  const app = document.getElementById('app');
  app.classList.remove('is-entering', 'is-entering-home');
  void app.offsetWidth;
  app.classList.add(home ? 'is-entering-home' : 'is-entering');
}

function renderPageMenu(view) {
  const base = view.split(':')[0];
  const shown = PAGES.filter(p => !p.when || p.when() || p.view === base);
  const dot = page => page.view === 'abschluss' && !shutdownDoneToday() ? '<span class="page-menu-dot" aria-hidden="true"></span>' : '';
  return `<nav class="page-menu" aria-label="Seiten">
    ${shown.map(p => `<button type="button" class="page-menu-item ${p.view === base ? 'is-on' : ''}" onclick="navigate('${p.view}')" title="${esc(p.label)} (Shift+${p.key})"><kbd>${p.key}</kbd><span>${esc(p.short || p.label)}</span>${dot(p)}</button>`).join('')}
    <button type="button" class="page-menu-item" onclick="openSheet('contacts')" title="Kontakte (c)"><kbd>c</kbd><span>Kontakte</span></button>
    <button type="button" class="page-menu-item" onclick="openSheet('settings')" title="Einstellungen (,)"><kbd>,</kbd><span>Einstellungen</span>${window.pendingUpdate ? '<span class="page-menu-dot is-update" aria-hidden="true"></span>' : ''}</button>
  </nav>`;
}

document.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  // Esc im Feld einer Seite: erst raus aus dem Feld, das naechste Esc geht heim.
  if (isTypingTarget(e.target)) {
    if (e.key === 'Escape' && !e.defaultPrevented && !isOverlayOpen() && e.target.closest('#app') && currentView !== 'reviews') e.target.blur();
    return;
  }
  if (e.key === 'Escape') {
    // Meeting-Fokus geht erst zur Meeting-Liste (js/meetingfocus.js).
    if (isOverlayOpen() || currentView === 'reviews' || currentView.startsWith('meetings:detail')) return;
    e.preventDefault();
    goHome();
    return;
  }
  const page = PAGES.find(p => p.key === e.key);
  if (!page) return;
  if (isOverlayOpen()) {
    if (!isSheetOpen()) return;
    closeOverlay();
  }
  e.preventDefault();
  if (currentView.split(':')[0] === page.view) goHome();
  else navigate(page.view);
});

// ============================================================
// RENDER
// ============================================================

// render() ersetzt das komplette #app-innerHTML. Ohne das hier verliert
// jeder Klick (Block aufklappen, draggen, filtern) die Scrollposition --
// die Seite und Container wie #planung-timeline springen nach oben.
// Beim Viewwechsel ist oben aber richtig, darum das Flag.
let resetScrollOnNextRender = false;

function scrollKeyOf(el) {
  if (el.id) return '#' + CSS.escape(el.id);
  const cls = Array.from(el.classList).map(c => '.' + CSS.escape(c)).join('');
  return cls ? el.tagName.toLowerCase() + cls : null;
}

function captureScrollState() {
  const snapshot = { window: window.scrollY, elements: [] };
  const seen = new Map();
  document.querySelectorAll('#app *').forEach(el => {
    const key = scrollKeyOf(el);
    if (!key) return;
    const index = seen.get(key) || 0;
    seen.set(key, index + 1);
    if (el.scrollTop || el.scrollLeft) {
      snapshot.elements.push({ key, index, top: el.scrollTop, left: el.scrollLeft });
    }
  });
  return snapshot;
}

function restoreScrollState(snapshot) {
  snapshot.elements.forEach(({ key, index, top, left }) => {
    const el = document.querySelectorAll('#app ' + key)[index];
    if (!el) return;
    el.scrollTop = top;
    el.scrollLeft = left;
  });
  window.scrollTo(0, snapshot.window);
}

const PAGE_TITLES = {
  reviews: 'Übersicht',
  planung: 'Teamboard',
  overview: 'Aufgaben',
  meetings: 'Meetings',
  team: 'Team',
  notizen: 'Notizen',
  woche: 'Wochenabschluss',
  abschluss: 'Tagesabschluss',
};

// Anlegen gehoert pro Seite an dieselbe Stelle: rechts oben im Seitenkopf.
function renderPageHeadActions(view) {
  const btn = (label, onclick, primary = false, title = '') =>
    `<button class="btn ${primary ? 'btn-primary' : 'btn-secondary'}" onclick="${onclick}"${title ? ` title="${esc(title)}"` : ''}>${label}</button>`;
  switch (view) {
    case 'meetings':
      return btn('+ 1:1', "openMeetingForm('oneOnOne')")
        + btn('+ Meeting', "openMeetingForm('meeting')")
        + btn('+ Standup', 'openTodayStandup()', true, 'Standup für ein Datum öffnen oder anlegen — alle Anwesenden sind schon eingetragen');
    case 'notizen':
      return isSudoMode() ? btn('+ Notiz', 'openNoteForm()', true) : '';
    case 'planung':
      return btn('Abwesenheit', 'openAbsenceForm()')
        + btn('Support-Rotation', 'openSupportEditor()')
        + btn('+ Marker', 'openMarkerForm(null)', true);
    case 'team':
      return btn('+ Teammitglied', "openPersonForm(null, 'team')", true);
    case 'overview':
      return btn('+ Aufgabe', `openCapture({ type: 'todo', status: 'todo', month: '${viewState.month || currentMonth()}' })`, true);
    case 'woche':
      return btn('Export .md', 'exportWeeklyReview()', false, 'Wochenabschluss als Markdown herunterladen');
    default:
      return '';
  }
}

function renderPageHead(view) {
  const title = PAGE_TITLES[view];
  if (!title) return '';
  const isDashboard = view === 'reviews';
  const week = view === 'woche' ? weekRange() : null;
  const eyebrow = view === 'abschluss'
    ? new Date().toLocaleDateString('de-AT', { weekday: 'long', day: 'numeric', month: 'long' })
    : week ? `KW ${isoWeekNumber(week.start)} · ${formatDateShort(week.start)}–${formatDateShort(week.end)}` : '';
  // Die Uebersicht hat bewusst keine Zahlen-Pillen rechts oben: nicht
  // anklickbar, und dasselbe steht direkt darunter in "Braucht dich".
  // Sync-Stand und Monatsrueckblicke sitzen hier in der Titelzeile, damit die
  // Uebersicht ohne eigenen Kopfbereich auskommt.
  const side = isDashboard
    ? `<div class="page-head-actions">${renderDashboardSyncButtons()}${renderDashboardReviewAction()}</div>`
    : week
      ? `<div class="page-head-side">${renderWeeklyReviewStats()}<div class="page-head-actions">${renderPageHeadActions(view)}</div></div>`
      : view === 'abschluss'
        ? `<div class="page-head-side">${renderShutdownStepper()}</div>`
        : `<div class="page-head-actions">${renderPageHeadActions(view)}</div>`;
  return `
    <div class="page-head page-head-${view}">
      ${isDashboard ? '' : `<div class="page-head-titlebox">
        ${eyebrow ? `<div class="page-head-eyebrow">${esc(eyebrow)}</div>` : ''}
        <h1 class="page-head-title"><button type="button" class="page-back" onclick="goHome()" title="Zurück zur Übersicht (Esc)"><kbd>Esc</kbd></button>${esc(title)}</h1>
      </div>`}
      ${renderPageMenu(view)}
      ${side}
    </div>
  `;
}

function render() {
  const app = document.getElementById('app');
  const scrollState = resetScrollOnNextRender ? null : captureScrollState();
  resetScrollOnNextRender = false;
  app.dataset.view = currentView.split(':')[0];
  switch (currentView) {
    case 'overview': app.innerHTML = renderOverview(); break;
    case 'team': app.innerHTML = renderTeam(); break;
    case 'team:detail': app.innerHTML = renderTeam(); break;
    case 'meetings': app.innerHTML = renderMeetings(); setTimeout(initPrepBulletsAutoResize, 0); break;
    case 'meetings:detail': app.innerHTML = renderMeetings(); setTimeout(initPrepBulletsAutoResize, 0); break;
    case 'reviews': app.innerHTML = renderReviews(); break;
    case 'planung': app.innerHTML = renderTeamboard(); break;
    case 'notizen': app.innerHTML = renderNotes(); setTimeout(initNotesView, 0); break;
    case 'woche': app.innerHTML = renderWeeklyReview(); break;
    case 'abschluss': app.innerHTML = renderShutdown(); setTimeout(initShutdownView, 0); break;
    default: app.innerHTML = renderReviews();
  }
  app.insertAdjacentHTML('afterbegin', renderPageHead(currentView.split(':')[0]));
  if (typeof refreshOpenSheet === 'function') refreshOpenSheet();
  if (scrollState) restoreScrollState(scrollState);
  else window.scrollTo(0, 0);
  restoreOverviewSearchFocus();
  restoreMeetingSearchFocus();
  restorePlanungSearchFocus();
  restoreNotesSearchFocus();
}
