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
  // Die Meeting-Liste ist ein Reiter im Blatt (m), keine eigene Seite mehr.
  if (view === 'meetings') {
    openSheet('meetings');
    return;
  }
  // Team ist eine Liste im Blatt (T) wie die Kontakte; eine Person geht als
  // eigenes Blatt auf.
  if (view === 'team' || (view === 'team:detail' && !state.personId)) {
    if (state.personId) view = 'team:detail';
    else { openSheet('team'); return; }
  }
  const previousView = currentView;
  const preserveMeetingState = previousView.startsWith('meetings') && view.startsWith('meetings');
  currentView = view;
  if (!isPageSheetView(view)) baseView = view;
  viewState = preserveMeetingState
    ? {
        meetingQuery: viewState.meetingQuery,
        meetingFilter: viewState.meetingFilter,
        meetingRange: viewState.meetingRange,
        ...state,
      }
    : state;
  resetScrollOnNextRender = true;
  if (isPageSheetView(previousView) && !isPageSheetView(view)) ghostPageSheet();
  render();
  const fromOverlay = pageSheetFromOverlay;
  const wasSheet = isPageSheetView(previousView) || fromOverlay;
  pageSheetFromOverlay = false;
  if (isPageSheetView(view)) {
    if (!wasSheet) animatePageSheet();
    else if (!fromOverlay && previousView.split(':')[0] !== view.split(':')[0]) animateTabIn(document.querySelector('#app .ps-body'), sheetTabIndex(view) < sheetTabIndex(previousView) ? -1 : 1);
  }
  else if (previousView.split(':')[0] !== view.split(':')[0]) animatePageEnter(view === 'reviews');
}

// ============================================================
// SEITEN — keine Seitenleiste: die Uebersicht ist der Startbildschirm.
// Alles ausser dem Teamboard geht als Blatt mit einer gemeinsamen
// Reiterzeile auf (js/sheets.js). Die frueheren Seiten (Archiv, Team,
// Notizen, Abschluesse, ein offenes Meeting) werden dafuer in ein Blatt ueber
// der Uebersicht gerendert ("Seitenblatt"); Esc fuehrt zurueck.
// Kleinbuchstaben = schnelle Blaetter, Grossbuchstaben = fruehere Seiten.
// ============================================================
const PAGES = [
  { key: 'N', view: 'notizen', label: 'Notizen' },
  // Abschluesse stehen nur zur passenden Zeit in der Zeile, die Taste gilt immer.
  { key: 'F', view: 'abschluss', label: 'Feierabend', title: 'Tagesabschluss', when: () => isShutdownTime() },
  { key: 'W', view: 'woche', label: 'Woche', title: 'Wochenabschluss', when: () => isWeekReviewDay() },
  { key: 'B', view: 'planung', label: 'Teamboard', full: true },
];
const PAGE_SHEET_VIEWS = ['overview', 'team', 'notizen', 'abschluss', 'woche', 'meetings'];
let baseView = 'reviews';
let pageSheetFromOverlay = false;

function isPageSheetView(view) {
  return PAGE_SHEET_VIEWS.includes(String(view).split(':')[0]);
}

function isPageSheetOpen() {
  return isPageSheetView(currentView);
}

// Von einem Blatt-Reiter auf eine fruehere Seite: ohne neues Hochfahren.
function openPageTab(view, state = {}) {
  const fromIdx = isOverlayOpen() ? sheetTabIndex(activeTabId()) : -1;
  if (isOverlayOpen()) { pageSheetFromOverlay = true; overlayReturn = null; overlayCloseInstant = true; closeOverlay(); }
  navigate(view, state);
  if (fromIdx >= 0) animateTabIn(document.querySelector('#app .ps-body'), sheetTabIndex(view) < fromIdx ? -1 : 1);
}

function goHome() {
  if (isPageSheetView(currentView)) navigate(baseView);
  else if (currentView !== 'reviews') navigate('reviews');
}

// Kurz und funktional: die neue Seite faehrt von unten herein, die
// Uebersicht blendet nur ein. prefers-reduced-motion schaltet das im CSS ab.
function animatePageEnter(home) {
  const app = document.getElementById('app');
  app.classList.remove('is-entering', 'is-entering-home');
  void app.offsetWidth;
  app.classList.add(home ? 'is-entering-home' : 'is-entering');
}

function animatePageSheet() {
  document.querySelector('#app .ps-card')?.classList.add('is-rising');
  document.querySelector('#app .ps-scrim')?.classList.add('is-rising');
}

// Zeile oben auf Uebersicht und Teamboard: dieselben Namen und Tasten wie
// die Reiter im Blatt.
function renderPageMenu(view) {
  const base = view.split(':')[0];
  const shown = PAGES.filter(p => !p.when || p.when() || p.view === base);
  const dot = page => page.view === 'abschluss' && !shutdownDoneToday() ? '<span class="page-menu-dot" aria-hidden="true"></span>' : '';
  const item = (key, label, onclick, on, extra = '') => `<button type="button" class="page-menu-item ${on ? 'is-on' : ''}" onclick="${onclick}" title="${esc(label)} (${esc(key)})"><kbd>${esc(key)}</kbd><span>${esc(label)}</span>${extra}</button>`;
  return `<nav class="page-menu" aria-label="Seiten">
    ${item('c', 'Kontakte', "openSheet('team')", false)}
    ${shown.map(p => item(p.key, p.label, `navigate('${p.view}')`, p.view === base, dot(p))).join('')}
    ${item(',', 'Einstellungen', "openSheet('settings')", false, window.pendingUpdate ? '<span class="page-menu-dot is-update" aria-hidden="true"></span>' : '')}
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
    // Ein offenes Meeting geht erst zur Meeting-Liste (js/meetingfocus.js).
    if (isOverlayOpen() || currentView === 'reviews' || currentView.startsWith('meetings:detail')) return;
    e.preventDefault();
    // Eine Person oder das Archiv: zurueck in die Liste, aus der man kam.
    // stopImmediatePropagation: sonst schliesst js/ui.js das Blatt gleich wieder.
    if (currentView === 'team:detail') { e.stopImmediatePropagation(); backToPeopleList('team', viewState.personId); }
    else if (currentView === 'overview') { e.stopImmediatePropagation(); openSheet('todos'); }
    else goHome();
    return;
  }
  if (e.key === 'Tab' && isPageSheetOpen() && !isOverlayOpen()) {
    e.preventDefault();
    cycleSheet(e.shiftKey ? -1 : 1);
    return;
  }
  const page = PAGES.find(p => p.key === e.key);
  if (!page) return;
  if (isOverlayOpen()) {
    if (!isSheetOpen()) return;
    e.preventDefault();
    if (page.full) { overlayReturn = null; closeOverlay(); navigate(page.view); }
    else openPageTab(page.view);
    return;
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
  overview: 'Aufgaben-Archiv',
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
  // Die Uebersicht hat keinen Kopf: Tasten in der Befehlszeile, Sync neben dem Team.
  if (!title || view === 'reviews') return '';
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
  // Im Seitenblatt stehen die Reiter oben im Blatt, hier nur Titel + Aktionen.
  const inSheet = isPageSheetView(view);
  return `
    <div class="page-head page-head-${view}${inSheet ? ' is-in-sheet' : ''}">
      ${isDashboard ? '' : `<div class="page-head-titlebox">
        ${eyebrow ? `<div class="page-head-eyebrow">${esc(eyebrow)}</div>` : ''}
        <h1 class="page-head-title">${esc(title)}</h1>
      </div>`}
      ${inSheet ? '' : renderPageMenu(view)}
      ${side}
    </div>
  `;
}

function renderViewHtml(view, init = false) {
  const later = fn => { if (init) setTimeout(fn, 0); };
  switch (view) {
    case 'overview': return renderOverview();
    case 'team': case 'team:detail': return renderTeam();
    case 'meetings:detail': later(initPrepBulletsAutoResize); return renderMeetings();
    case 'reviews': return renderReviews();
    case 'planung': return renderTeamboard();
    case 'notizen': later(initNotesView); return renderNotes();
    case 'woche': return renderWeeklyReview();
    case 'abschluss': later(initShutdownView); return renderShutdown();
    default: return renderReviews();
  }
}

// Der Hintergrund eines Seitenblatts ist nur Kulisse: ohne ids (sonst
// doppelt) und inert, also weder klick- noch fokussierbar.
function renderSheetBackdrop(view) {
  const html = renderPageHead(view.split(':')[0]) + renderViewHtml(view);
  return html.replace(/\s(id|for)="[^"]*"/g, '');
}

function render() {
  const app = document.getElementById('app');
  const scrollState = resetScrollOnNextRender ? null : captureScrollState();
  resetScrollOnNextRender = false;
  const base = currentView.split(':')[0];
  app.dataset.view = base;
  if (isPageSheetView(currentView)) {
    const tab = { meetings: 'meetings', overview: 'todos' }[base] || base;
    const head = currentView.startsWith('meetings:detail') || base === 'team' ? '' : renderPageHead(base);
    app.innerHTML = `
      <div class="ps-bg" inert aria-hidden="true">${renderSheetBackdrop(baseView)}</div>
      <div class="ps-scrim" onclick="goHome()"></div>
      <div class="modal modal-sheet ps-card" role="dialog" aria-label="${esc(PAGE_TITLES[base] || '')}">
        <div class="modal-header">${renderSheetTabs(tab)}<button class="modal-close" onclick="goHome()" title="Schließen (Esc)">&#x2715;</button></div>
        <div class="modal-body sheet-body ps-body">${head}${renderViewHtml(currentView, true)}</div>
      </div>`;
  } else {
    app.innerHTML = renderPageHead(base) + renderViewHtml(currentView, true);
  }
  if (typeof refreshOpenSheet === 'function') refreshOpenSheet();
  if (scrollState) restoreScrollState(scrollState);
  else window.scrollTo(0, 0);
  restoreOverviewSearchFocus();
  restoreMeetingSearchFocus();
  restorePlanungSearchFocus();
  restoreNotesSearchFocus();
}
