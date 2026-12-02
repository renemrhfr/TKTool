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
  document.querySelectorAll('#nav button').forEach(b => {
    b.classList.toggle('active', b.dataset.view === (view.startsWith('kontakte') ? 'team' : view.split(':')[0]));
  });
}

document.getElementById('nav').addEventListener('click', e => {
  const button = e.target.closest('button[data-view]');
  if (button) navigate(button.dataset.view);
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
  kontakte: 'Team',
  notizen: 'Notizen',
  search: 'Suche',
  woche: 'Wochenabschluss',
  abschluss: 'Tagesabschluss',
};

// Die Uebersicht bekommt Datum und die Zahlen, nach denen man morgens
// zuerst fragt: was brennt, was ist heute, wer wartet auf ein 1:1.
function renderPageHeadStats() {
  const today = todayStr();
  const needs = needsYouEntries().filter(e => !(e.todoText && needsYouOpenTodo(e.sourceRef))).length;
  const dueNow = data.items.filter(item => item.type === 'todo' && item.status === 'todo' && item.date && item.date <= today).length;
  const weekEnd = toISO(addDays(parseISO(today), 6));
  const meetingsToday = data.meetings.filter(meeting => meeting.date === today).length;
  const oneOnOnes = data.meetings.filter(meeting => meeting.type === 'oneOnOne' && meeting.date >= today && meeting.date <= weekEnd).length;
  const stat = (value, label, tone = '') => `<span class="page-stat${tone ? ' page-stat-' + tone : ''}"><strong>${value}</strong>${label}</span>`;
  return `
    <div class="page-head-stats">
      ${stat(needs, needs === 1 ? 'braucht dich' : 'brauchen dich', needs ? 'danger' : '')}
      ${stat(dueNow, 'heute dran', dueNow ? 'warning' : '')}
      ${stat(meetingsToday, meetingsToday === 1 ? 'Meeting heute' : 'Meetings heute')}
      ${stat(oneOnOnes, oneOnOnes === 1 ? '1:1 diese Woche' : '1:1s diese Woche')}
    </div>
  `;
}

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
    case 'kontakte':
      return btn('+ Kontakt', "openPersonForm(null, 'kontakt')", true);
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
  const eyebrow = isDashboard || view === 'abschluss'
    ? new Date().toLocaleDateString('de-AT', { weekday: 'long', day: 'numeric', month: 'long' })
    : week ? `KW ${isoWeekNumber(week.start)} · ${formatDateShort(week.start)}–${formatDateShort(week.end)}` : '';
  const side = isDashboard
    ? renderPageHeadStats()
    : week
      ? `<div class="page-head-side">${renderWeeklyReviewStats()}<div class="page-head-actions">${renderPageHeadActions(view)}</div></div>`
      : view === 'abschluss'
        ? `<div class="page-head-side">${renderShutdownStepper()}</div>`
        : `<div class="page-head-actions">${renderPageHeadActions(view)}</div>`;
  return `
    <div class="page-head page-head-${view}">
      <div>
        ${eyebrow ? `<div class="page-head-eyebrow">${esc(eyebrow)}</div>` : ''}
        <h1 class="page-head-title">${esc(title)}</h1>
      </div>
      ${side}
    </div>
  `;
}

// Der Wochenabschluss steht nur Freitag bis Sonntag in der Navigation, der
// Tagesabschluss ab Mittag — ausser man ist gerade drin. Der Punkt am
// Tagesabschluss verschwindet, sobald der Tag abgeschlossen ist.
function syncWeeklyNav() {
  const button = document.querySelector('#nav button[data-view="woche"]');
  if (button) button.hidden = !isWeekReviewDay() && currentView !== 'woche';
  const shutdown = document.querySelector('#nav button[data-view="abschluss"]');
  if (shutdown) {
    shutdown.hidden = !isShutdownTime() && currentView !== 'abschluss';
    shutdown.classList.toggle('is-done', shutdownDoneToday());
  }
}

function render() {
  const app = document.getElementById('app');
  const scrollState = resetScrollOnNextRender ? null : captureScrollState();
  resetScrollOnNextRender = false;
  app.dataset.view = currentView.split(':')[0];
  syncGlobalSearchInput();
  switch (currentView) {
    case 'overview': app.innerHTML = renderOverview(); break;
    case 'team': app.innerHTML = renderTeam(); break;
    case 'team:detail': app.innerHTML = renderTeam(); break;
    case 'kontakte': app.innerHTML = renderKontakte(); break;
    case 'kontakte:detail': app.innerHTML = renderKontaktDetail(); break;
    case 'meetings': app.innerHTML = renderMeetings(); setTimeout(initPrepBulletsAutoResize, 0); break;
    case 'meetings:detail': app.innerHTML = renderMeetings(); setTimeout(initPrepBulletsAutoResize, 0); break;
    case 'reviews': app.innerHTML = renderReviews(); break;
    case 'planung': app.innerHTML = renderTeamboard(); break;
    case 'notizen': app.innerHTML = renderNotes(); setTimeout(initNotesView, 0); break;
    case 'search': app.innerHTML = renderSearch(); break;
    case 'woche': app.innerHTML = renderWeeklyReview(); break;
    case 'abschluss': app.innerHTML = renderShutdown(); setTimeout(initShutdownView, 0); break;
    default: app.innerHTML = renderOverview();
  }
  app.insertAdjacentHTML('afterbegin', renderPageHead(currentView.split(':')[0]));
  syncWeeklyNav();
  if (scrollState) restoreScrollState(scrollState);
  else window.scrollTo(0, 0);
  restoreOverviewSearchFocus();
  restoreMeetingSearchFocus();
  restorePlanungSearchFocus();
  restoreNotesSearchFocus();
}
