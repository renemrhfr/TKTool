// ============================================================
// DASHBOARD / REVIEWS
// ============================================================
function renderReviewMeetingList(meetings, emptyText) {
  const rows = meetings.map(meeting => {
    const linkedCount = meetingItems(meeting.id).length;
    const date = meeting.date ? new Date(`${meeting.date}T12:00:00`) : null;
    const weekday = date ? date.toLocaleDateString('de-AT', { weekday: 'short' }).replace('.', '') : '';
    const day = date ? String(date.getDate()).padStart(2, '0') : '--';
    const metaDate = meeting.date ? formatDate(meeting.date) : 'ohne Datum';
    return `
      <div class="review-meeting-row" onclick="navigate('meetings:detail', {meetingId:'${meeting.id}'})">
        <div class="review-meeting-badge">
          <div class="review-meeting-badge-weekday">${esc(weekday)}</div>
          <div class="review-meeting-badge-day">${day}</div>
        </div>
        <div class="review-meeting-main">
          <div class="review-row-title">${meetingDisplayTitle(meeting)}</div>
          <div class="review-row-meta">
            ${meeting.personId ? '@' + esc(personName(meeting.personId)) + ' · ' : ''}${metaDate}
          </div>
        </div>
        <div class="review-row-side">
          ${meeting.date
            ? `${linkedCount} Follow-up${linkedCount === 1 ? '' : 's'}`
            : `<button class="btn btn-secondary btn-sm" onclick="event.stopPropagation();openScheduleMeetingDate('${meeting.id}')">Einplanen</button>`}
        </div>
      </div>
    `;
  });
  return renderReviewScheduleList(rows, emptyText);
}

function reviewMarkerRelativeLabel(date) {
  const diff = Math.round((parseISO(date) - parseISO(todayStr())) / 86400000);
  if (diff === 0) return 'heute';
  if (diff === 1) return 'morgen';
  if (diff <= 13) return `in ${diff} Tagen`;
  const weeks = Math.round(diff / 7);
  return `in ${weeks} Wochen`;
}

function renderReviewMarkerList(markers, emptyText) {
  const rows = markers.map(marker => {
    const date = marker.date ? new Date(`${marker.date}T12:00:00`) : null;
    const weekday = date ? date.toLocaleDateString('de-AT', { weekday: 'short' }).replace('.', '') : '';
    const day = date ? String(date.getDate()).padStart(2, '0') : '--';
    const color = marker.color || 'var(--accent)';
    return `
      <div class="review-meeting-row review-marker-row" onclick="openMarkerForm('${marker.id}')" style="--marker-color:${esc(color)}">
        <div class="review-meeting-badge review-marker-badge">
          <div class="review-meeting-badge-weekday">${esc(weekday)}</div>
          <div class="review-meeting-badge-day">${day}</div>
        </div>
        <div class="review-meeting-main">
          <div class="review-row-title">${esc(marker.label || 'Marker')}</div>
          <div class="review-row-meta">${marker.date ? formatDate(marker.date) : 'ohne Datum'}</div>
        </div>
        <div class="review-row-side review-marker-side">${marker.date ? reviewMarkerRelativeLabel(marker.date) : ''}</div>
      </div>
    `;
  });
  return renderReviewScheduleList(rows, emptyText);
}

function renderReviewScheduleList(rows, emptyText) {
  return `
    <div class="review-schedule-list">
      ${rows.length
        ? rows.join('')
        : `<div class="review-schedule-empty">${emptyText}</div>`}
    </div>
  `;
}

function dashboardLinkKind(link) {
  const value = `${link.kind || ''} ${link.title || ''} ${link.url || ''}`.toLocaleLowerCase('de-AT');
  if (value.includes('jira') || value.includes('atlassian')) return 'jira';
  if (value.includes('gitlab')) return 'gitlab';
  return 'link';
}

function dashboardLinkInitial(link) {
  return (link.title || 'L').trim().slice(0, 1).toUpperCase();
}

function renderDashboardLinkMark(link) {
  const kind = dashboardLinkKind(link);
  if (kind === 'jira' || kind === 'gitlab') return memberLinkIcon(kind);
  return esc(dashboardLinkInitial(link));
}

function renderDashboardLinks() {
  const links = (data.dashboardLinks || []).filter(link => link.title && link.url);
  return `
    <div class="dashboard-links">
      ${links.length ? links.map(link => {
        const href = normalizeExternalUrl(link.url);
        const kind = dashboardLinkKind(link);
        return `
          <div class="dashboard-link dashboard-link-${kind}">
            <a class="dashboard-link-main" href="${esc(href)}" target="_blank" rel="noopener noreferrer">
              <span class="dashboard-link-mark">${renderDashboardLinkMark(link)}</span>
              <span class="dashboard-link-title">${esc(link.title)}</span>
            </a>
            <button class="dashboard-link-edit" type="button" onclick="openDashboardLinkForm('${link.id}')" title="Link bearbeiten">&#9998;</button>
          </div>
        `;
      }).join('') : `
        <button class="dashboard-link-empty" onclick="openDashboardLinkForm()">
          <span class="dashboard-link-mark">+</span>
          <span class="dashboard-link-title">Ersten Link hinzufügen</span>
        </button>
      `}
      <button class="dashboard-link-add" onclick="openDashboardLinkForm()" title="Quick Link hinzufügen">+</button>
    </div>
  `;
}

function renderDashboardReviewAction() {
  const count = monthReviewMonths().length;
  const pending = monthToClose();
  const closeAction = pending !== currentMonth()
    ? `<button class="btn btn-primary btn-sm dashboard-review-action" onclick="openMonthCarryover('${pending}')" title="Vormonat hat noch keinen Rückblick">${formatMonth(pending).split(' ')[0]} abschliessen</button>`
    : '';
  return `
    ${closeAction}
    <button class="btn btn-secondary btn-sm dashboard-review-action" onclick="openMonthReviewsArchive()" title="Frühere Monatsrückblicke ansehen">
      <span>Monatsrückblicke</span>
      <span class="dashboard-review-count">${count}</span>
    </button>
  `;
}

// Wie alt sind Jira- und GitLab-Stand? Steht oben rechts, damit man vor dem
// Lesen der Karten weiss, ob sie noch stimmen. Klick oeffnet den Import.
// Ab einem Tag wird der Knopf gelb: dann zeigen die Karten gestern.
const SYNC_STALE_HOURS = 24;

const SYNC_ICONS = {
  // Jira: zwei verschraenkte Rauten, angelehnt ans Logo
  jira: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5 14.5 8 8 14.5 1.5 8z" opacity=".45"/><path d="M8 4.5 11.5 8 8 11.5 4.5 8z"/></svg>',
  // GitLab: Merge-Symbol, zwei Zweige laufen zusammen
  gitlab: '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="4" cy="3.5" r="1.8"/><circle cx="4" cy="12.5" r="1.8"/><circle cx="12" cy="12.5" r="1.8"/><path d="M4 5.3v5.4M5.6 4.4c4 0 6.4 2 6.4 6.3"/></svg>',
};

function renderDashboardSyncButton(kind, label, generatedAt, onclick) {
  const ageHours = generatedAt ? (Date.now() - Date.parse(generatedAt)) / 3600000 : Infinity;
  const stale = !(ageHours < SYNC_STALE_HOURS);
  return `
    <button class="btn btn-secondary btn-sm dashboard-review-action dashboard-sync dashboard-sync-${kind} ${stale ? 'dashboard-sync-stale' : ''}" onclick="${onclick}" title="${label}-Stand aktualisieren${stale ? ' (älter als ein Tag)' : ''}">
      <span class="dashboard-sync-icon">${SYNC_ICONS[kind]}</span>
      <span>${label}</span>
      <span class="dashboard-sync-age">${esc(generatedAt ? agoLabel(generatedAt) : 'nie')}</span>
      <span aria-hidden="true">&#8635;</span>
    </button>`;
}

function renderDashboardSyncButtons() {
  const jira = jiraSyncData || getJiraBaseUrl()
    ? renderDashboardSyncButton('jira', 'Jira', jiraSyncData && jiraSyncData.generatedAt, 'openJiraImport()')
    : '';
  const gitlab = gitlabSyncData || getGitlabGroupUrls().length
    ? renderDashboardSyncButton('gitlab', 'GitLab', gitlabSyncData && gitlabSyncData.generatedAt, 'openGitlabImport()')
    : '';
  return jira + gitlab;
}
// ------------------------------------------------------------
// TEAM — eine Zeile pro Person, Taste 1–9 klappt die Tickets auf
// ------------------------------------------------------------
let openOverviewPersonId = null;

// "urlaub bis 12.08." — ohne das Enddatum weiss man nur, dass jemand heute
// weg ist, nicht ob man morgen wieder mit ihm rechnen kann.
function teamFocusAbsenceLabel(absence) {
  const label = (absence.label || 'abwesend').toLocaleLowerCase('de-AT');
  return absence.end ? `${label} bis ${formatDateShort(absence.end)}` : label;
}

function toggleOverviewPerson(personId) {
  openOverviewPersonId = openOverviewPersonId === personId ? null : personId;
  const card = document.getElementById('overviewTeam');
  if (card) card.outerHTML = renderOverviewTeam();
  document.querySelector(`.ov-person[data-person-id="${personId}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

// Vorschau statt Rueckschau: bei woechentlichem Rhythmus ist "wann war das
// letzte" immer dieselbe Antwort. Der Klick fuehrt in jedem Zustand ans Ziel —
// notfalls legt er das Gespraech gleich an.
function renderTeamFocusOneOnOneMetric(entry) {
  const meeting = entry.nextOneOnOne || entry.unscheduledOneOnOne
    || { id: '', type: 'oneOnOne', personId: entry.person.id, date: todayStr() };
  const carryover = carryoverCount(oneOnOneCarryover(meeting));
  const points = oneOnOneOpenPrepCount(entry.nextOneOnOne || entry.unscheduledOneOnOne);
  const value = entry.nextOneOnOne
    ? oneOnOneDueLabel(entry.nextOneOnOne.date)
    : entry.unscheduledOneOnOne ? 'nicht terminiert' : 'keines geplant';
  const noteParts = [
    points ? `${points} ${points === 1 ? 'Punkt' : 'Punkte'}` : '',
    carryover ? `${carryover} mitzunehmen` : '',
  ].filter(Boolean);
  const title = entry.nextOneOnOne ? 'Nächstes 1:1 öffnen'
    : entry.unscheduledOneOnOne ? '1:1 einplanen'
    : `Neues 1:1 mit ${entry.person.name} anlegen`;
  return `
    <button class="ov-oneonone ${entry.nextOneOnOne ? '' : 'is-warn'}" type="button" onclick="event.stopPropagation(); openNextOneOnOne('${entry.person.id}')" title="${esc(title)}">
      1:1 ${esc(value)}${noteParts.length ? ` · ${esc(noteParts.join(' · '))}` : ''}
    </button>`;
}

// Woran die Person gerade arbeitet — die Zahl allein zwingt zum Aufklappen.
function renderTeamFocusNow(entry) {
  const work = entry.work;
  if (!work) return '<span class="ov-now is-empty">kein Jira-Stand</span>';
  const active = work.active;
  const current = active.find(i => i.blockedSince) || active[0];
  if (current) {
    const count = active.length;
    const all = active.map(i => `${i.blockedSince ? '⛔ ' : ''}${i.title} (${workAgeLabel(i) || i.status})`).join('\n');
    return `<span class="ov-now"${count > 1 ? ` title="${esc(all)}"` : ''}>${count > 1 ? `<span class="ov-now-count${count >= TB_WIP_LIMIT ? ' is-high' : ''}">${count}×</span> ` : ''}${current.blockedSince ? '⛔ ' : ''}${esc(current.title)}${count === 1 && current.since ? ` <span class="ov-now-age">${esc(workAgeLabel(current))}</span>` : ''}</span>`;
  }
  if (work.waiting.length) return `<span class="ov-now is-empty">wartet · ${esc(work.waiting[0].waitingStatus)}: ${esc(work.waiting[0].title)}</span>`;
  if (work.next.length) return `<span class="ov-now is-empty">als Nächstes: ${esc(work.next[0].title)}</span>`;
  return '<span class="ov-now is-empty">nichts in Arbeit</span>';
}

function overviewTeamEntries() {
  const today = todayStr();
  return data.persons
    .filter(person => person.type !== 'kontakt')
    .sort(comparePersonsByName)
    .map(person => {
      const nextOneOnOne = personNextOneOnOne(person.id);
      return {
        person,
        absenceToday: personAbsenceOnDate(person.id, today),
        work: personWorkItems(person),
        nextOneOnOne,
        unscheduledOneOnOne: nextOneOnOne ? null : personUnscheduledOneOnOne(person.id),
      };
    });
}

function renderOverviewTeam() {
  const month = currentMonth();
  const entries = overviewTeamEntries();
  if (openOverviewPersonId && !entries.some(e => e.person.id === openOverviewPersonId)) openOverviewPersonId = null;
  return `
    <div class="card ov-team" id="overviewTeam">
      <div class="ov-group-head">
        <span class="ov-group-title">Team</span>
        <span class="ov-group-side"><button class="ov-link" type="button" onclick="navigate('planung')">Teamboard →</button></span>
      </div>
      ${entries.length ? entries.map((entry, index) => {
        const p = entry.person;
        const open = p.id === openOverviewPersonId;
        const sup = personSupportInMonth(p, month);
        return `
          <div class="ov-person${open ? ' is-open' : ''}${entry.absenceToday ? ' is-absent' : ''}" data-person-id="${esc(p.id)}">
            <div class="ov-person-head" onclick="toggleOverviewPerson('${p.id}')" title="Tickets ${open ? 'einklappen' : 'zeigen'} (Taste ${index + 1})">
              ${index < 9 ? `<kbd class="ov-person-key">${index + 1}</kbd>` : '<span class="ov-person-key"></span>'}
              <button class="ov-person-avatar" type="button" onclick="event.stopPropagation(); openPersonById('${p.id}')" title="Teammitglied öffnen">
                ${personAvatar(p, 'sm', { absent: !!entry.absenceToday })}
              </button>
              <div class="ov-person-main">
                <div class="ov-person-name">
                  <span>${esc(p.name)}</span>
                  ${sup ? `<span class="tl-sup-badge" title="Support ${esc(formatMonth(month))}">sup</span>` : ''}
                  ${entry.absenceToday ? `<span class="tf-absent-mark" title="${esc(`${entry.absenceToday.label || 'Abwesend'} · ${formatDate(entry.absenceToday.start)} – ${formatDate(entry.absenceToday.end)}`)}">${esc(teamFocusAbsenceLabel(entry.absenceToday))}</span>` : ''}
                </div>
                <div class="ov-person-line">${renderTeamFocusNow(entry)}</div>
                <div class="ov-person-line">${renderTeamFocusOneOnOneMetric(entry)}
                  <button class="ov-point" type="button" onclick="event.stopPropagation(); openQuickAdd('point', { text: '@${esc(p.name.split(' ')[0])} ' })" title="Punkt fürs nächste 1:1 notieren">+ Punkt</button>
                </div>
              </div>
              ${triagePersonLed(p.id)}
            </div>
            ${open ? `<div class="ov-person-detail">${renderPersonWorkPanel(p)}</div>` : ''}
          </div>`;
      }).join('') : '<div class="ov-empty">Keine Teammitglieder vorhanden</div>'}
    </div>`;
}

function renderReviews() {
  const today = todayStr();
  const upcomingMeetings = data.meetings
    .filter(meeting => meeting.type !== 'oneOnOne' && meeting.date && meeting.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 5);
  const upcomingMarkers = (data.markers || [])
    .filter(marker => marker.date && marker.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 5);
  const month = currentMonth();
  return `
    <div class="section-header">
      ${renderDashboardLinks()}
      <div class="dashboard-header-actions">
        ${renderDashboardSyncButtons()}
        ${renderDashboardReviewAction()}
      </div>
    </div>

    ${renderQuickAdd()}

    <div class="ov-grid">
      <div class="ov-col-main">
        ${renderOverviewList()}
      </div>
      <div class="ov-col-side">
        ${renderOverviewTeam()}
        <div class="card review-schedule-card">
          <div class="card-header"><span class="card-title">Nächste Meetings</span></div>
          ${renderReviewMeetingList(upcomingMeetings, 'Keine kommenden Meetings')}
        </div>
        <div class="card review-schedule-card">
          <div class="card-header"><span class="card-title">Events</span></div>
          ${renderReviewMarkerList(upcomingMarkers, 'Keine kommenden Events')}
        </div>
      </div>
    </div>

    ${renderGitlabMergeRequests()}
    ${renderMonthlyFocusPanel(month)}
    ${renderMonthImpactPanel(month)}
  `;
}

// ------------------------------------------------------------
// BRAUCHT DICH — was das Team gerade von dir braucht
// ------------------------------------------------------------
// Blocker, zu viel parallel, Auftraege nach dem Code Freeze, liegengebliebene
// Reviews. Angezeigt und abgearbeitet wird das im Posteingang (js/triage.js),
// der weitere Signale dazunimmt.
function needsYouOpenTodo(sourceRef) {
  return data.items.find(i => i.sourceRef === sourceRef && i.status !== 'done') || null;
}

function needsYouEntries() {
  const entries = [];
  const today = todayStr();
  for (const person of data.persons.filter(p => p.type !== 'kontakt').sort(comparePersonsByName)) {
    const work = personWorkItems(person);
    if (!work) continue;
    const first = person.name.split(' ')[0];
    const all = [...work.active, ...work.waiting, ...work.next];
    for (const item of all.filter(i => i.blockedSince)) {
      const days = Math.max(0, workdaysBetween(item.blockedSince, today) - 1);
      entries.push({
        tone: 'danger', person, key: item.key, sourceRef: `blocked:${person.id}:${item.key}`, since: item.blockedSince,
        title: `${first} ist blockiert`, subject: item.title,
        meta: `⛔ seit ${formatDateShort(item.blockedSince)}${days ? ` (${days} ${days === 1 ? 'Werktag' : 'Werktage'})` : ''}${item.lastUpdate ? ` · „${item.lastUpdate.text}“` : ''}`,
        todoText: `${item.key}: Blocker von ${first} lösen${item.lastUpdate ? ` (${item.lastUpdate.text})` : ''}`,
        href: jiraUrl(item.key), hrefTitle: 'In Jira öffnen',
        resolve: `setWorkBlocked('${person.id}','${esc(item.key)}',false)`,
      });
    }
    if (work.active.length >= TB_WIP_LIMIT) {
      entries.push({
        tone: 'danger', person, sourceRef: `wip:${person.id}`, level: work.active.length,
        title: `${first} hat ${work.active.length} Aufträge parallel`,
        meta: work.active.map(i => `${i.title}${i.since ? ` (${workAgeLabel(i)})` : ''}`).join(' · '),
        actions: `<button class="btn btn-primary btn-sm" onclick="openOneOnOnePointForm('${person.id}')">1:1-Punkt</button>
          <button class="btn btn-secondary btn-sm" onclick="navigate('planung')">Teamboard</button>`,
      });
    }
    for (const item of work.active) {
      const late = item.fixVersions.map(v => versionBadge(v, true)).find(b => b.tone === 'danger');
      if (!late || item.blockedSince) continue;
      entries.push({
        tone: 'danger', person, key: item.key, sourceRef: `release:${item.key}`,
        title: `Fix Version ${late.name} ist durch, Auftrag noch offen`, subject: item.title,
        meta: `${late.title} · @${person.name}`,
        todoText: `${item.key}: mit ${first} klären, ob es noch in ${late.name} geht`,
        href: jiraUrl(item.key), hrefTitle: 'In Jira öffnen',
      });
    }
  }
  if (typeof gitlabOpenVisible === 'function') {
    const cutoff = Date.now() - GITLAB_STALE_DAYS * 86400000;
    for (const mr of gitlabOpenVisible()) {
      if (mr.draft || gitlabApprovalCount(mr) || !(Date.parse(mr.createdAt) <= cutoff)) continue;
      const author = mr.author ? (data.persons.find(p => personGitlabUsername(p) === mr.author.username) || null) : null;
      entries.push({
        tone: 'warn', person: author, sourceRef: `mr:${mr.url}`, since: mr.createdAt,
        title: `MR ${gitlabAgeLabel(mr.createdAt, 'seit')} ohne Review`, key: `${mr.project}!${mr.iid}`, subject: mr.title,
        meta: mr.author ? `@${mr.author.name}` : '',
        todoText: `Review für ${mr.project}!${mr.iid} organisieren (${mr.title})`,
        href: mr.url, hrefTitle: 'In GitLab öffnen',
      });
    }
  }
  return entries;
}

function addNeedsYouTodo(sourceRef) {
  const entry = needsYouEntries().find(e => e.sourceRef === sourceRef);
  if (!entry || needsYouOpenTodo(sourceRef)) return;
  const today = todayStr();
  data.items.push({
    id: uid(), type: 'todo', status: 'todo', text: entry.todoText,
    personId: entry.person ? entry.person.id : null, meetingId: null,
    date: today, month: today.slice(0, 7), notes: null, sourceRef,
  });
  saveData(data);
  toast('Als Todo für heute angelegt');
  render();
}
