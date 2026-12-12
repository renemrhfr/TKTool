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

// Statuszeile der Uebersicht: nur der faellige Monatsabschluss. Das Archiv
// der Rueckblicke steht im Impact-Blatt (i).
function renderMonthCloseAction() {
  const pending = monthToClose();
  return pending !== currentMonth()
    ? `<button class="btn btn-primary btn-sm dashboard-review-action" onclick="openMonthCarryover('${pending}')" title="Vormonat hat noch keinen Rückblick">${formatMonth(pending).split(' ')[0]} abschliessen</button>`
    : '';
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
// Ab hier wird das Alter gelb: ein Arbeitstag alt reicht schon.
const SYNC_STALE_HOURS = 8;

const SYNC_ICONS = {
  quick: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10a9 9 0 0 0-15-4l-3 3m0-6v6h6M3 14a9 9 0 0 0 15 4l3-3m0 6v-6h-6"/></svg>',
  // Jira: zwei verschraenkte Rauten, angelehnt ans Logo
  jira: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5 14.5 8 8 14.5 1.5 8z" opacity=".45"/><path d="M8 4.5 11.5 8 8 11.5 4.5 8z"/></svg>',
  // GitLab: Merge-Symbol, zwei Zweige laufen zusammen
  gitlab: '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="4" cy="3.5" r="1.8"/><circle cx="4" cy="12.5" r="1.8"/><circle cx="12" cy="12.5" r="1.8"/><path d="M4 5.3v5.4M5.6 4.4c4 0 6.4 2 6.4 6.3"/></svg>',
};

function renderDashboardSyncButton(kind, label, generatedAt, onclick) {
  const ageHours = generatedAt ? (Date.now() - Date.parse(generatedAt)) / 3600000 : Infinity;
  const stale = !(ageHours < SYNC_STALE_HOURS);
  return `
    <button class="btn btn-secondary btn-sm dashboard-review-action dashboard-sync dashboard-sync-${kind} ${stale ? 'dashboard-sync-stale' : ''}" onclick="${onclick}" title="${label}-Stand aktualisieren${stale ? ` (älter als ${SYNC_STALE_HOURS} Stunden)` : ''}">
      <span class="dashboard-sync-icon">${SYNC_ICONS[kind]}</span>
      <span>${label}</span>
      <span class="dashboard-sync-age">${esc(generatedAt ? agoLabel(generatedAt).replace(/^vor /, '') : 'nie')}</span>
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
  const quick = jira || gitlab
    ? `<button type="button" class="btn btn-secondary btn-sm dashboard-review-action dashboard-sync dashboard-sync-quick"
        onclick="startQuickImport()" title="Schnellimport für Jira und GitLab" aria-label="Schnellimport für Jira und GitLab">
        <span class="dashboard-sync-icon">${SYNC_ICONS.quick}</span>
      </button>` : '';
  return quick + jira + gitlab;
}
// ------------------------------------------------------------
// TEAM — eine Zeile pro Person, Taste 1–9 klappt die Tickets auf
// ------------------------------------------------------------
let openOverviewPersonId = null;

// "urlaub bis 12.08." — ohne das Enddatum weiss man nur, dass jemand heute
// weg ist, nicht ob man morgen wieder mit ihm rechnen kann.
// Naechste Abwesenheit innerhalb von `days` Tagen (fuer die Team-Chips).
function personNextAbsence(personId, days) {
  const today = todayStr();
  const until = toISO(addDays(parseISO(today), days));
  return data.blocks
    .filter(b => b.personId === personId && b.typ === 'abwesenheit' && b.start > today && b.start <= until)
    .sort((a, b) => a.start.localeCompare(b.start))[0] || null;
}

function teamFocusAbsenceLabel(absence) {
  const label = (absence.label || 'abwesend').toLocaleLowerCase('de-AT');
  return absence.end ? `${label} bis ${formatDateShort(absence.end)}` : label;
}

function toggleOverviewPerson(personId) {
  openOverviewPersonId = openOverviewPersonId === personId ? null : personId;
  const card = document.getElementById('overviewTeam');
  if (card) card.outerHTML = renderOverviewTeam();
  const panel = card && document.querySelector('#overviewTeam .ov-person.is-open');
  if (panel) {
    panel.scrollIntoView({ block: 'nearest', behavior: motionReduced() ? 'instant' : 'smooth' });
    if (!motionReduced()) panel.classList.add('is-revealing');
  }
}

// Vorschau statt Rueckschau: bei woechentlichem Rhythmus ist "wann war das
// letzte" immer dieselbe Antwort. Der Klick fuehrt in jedem Zustand ans Ziel —
// notfalls legt er das Gespraech gleich an.
// Alles zum 1:1 in einem Kasten: Termin, neue Punkte, offen, + Punkt.
function renderTeamFocusOneOnOneMetric(entry) {
  const p = entry.person;
  const meeting = entry.nextOneOnOne || entry.unscheduledOneOnOne
    || { id: '', type: 'oneOnOne', personId: p.id, date: todayStr() };
  const carryover = carryoverCount(oneOnOneCarryover(meeting));
  const points = oneOnOneOpenPrepCount(entry.nextOneOnOne || entry.unscheduledOneOnOne);
  const value = entry.nextOneOnOne
    ? oneOnOneDueLabel(entry.nextOneOnOne.date)
    : entry.unscheduledOneOnOne ? 'nicht terminiert' : 'keines geplant';
  const title = entry.nextOneOnOne ? 'Nächstes 1:1 öffnen'
    : entry.unscheduledOneOnOne ? '1:1 einplanen'
    : `Neues 1:1 mit ${p.name} anlegen`;
  const parts = [`<span class="ov-11-when">${esc(value)}</span>`];
  if (points) parts.push(`<span class="ov-11-num">${points}</span> ${points === 1 ? 'neuer Punkt' : 'neue Punkte'}`);
  if (carryover) parts.push(`<span class="ov-11-num">${carryover}</span> offen`);
  return `
    <div class="ov-11${entry.nextOneOnOne ? '' : ' is-warn'}">
      <button class="ov-11-main" type="button" onclick="event.stopPropagation(); openNextOneOnOne('${p.id}')" title="${esc(title)}">
        <span class="ov-11-tag">1:1</span>${parts.join('<span class="ov-11-sep">·</span>')}
      </button>
      <button class="ov-11-add" type="button" onclick="event.stopPropagation(); openQuickAdd('point', { text: '@${esc(p.name.split(' ')[0])} ' })" title="Punkt fürs nächste 1:1 notieren">+ Punkt</button>
    </div>`;
}

// Woran die Person gerade arbeitet — die Zahl allein zwingt zum Aufklappen.
// Kurztext fuer den Tooltip am Team-Chip; die Details zeigt die offene Person.
function teamFocusNowText(entry) {
  const work = entry.work;
  if (!work) return 'kein Jira-Stand';
  if (work.active.length) return `${work.active.length} in Arbeit: ${work.active.map(i => `${i.blockedSince ? '⛔ ' : ''}${i.title}`).join(', ')}`;
  if (work.waiting.length) return `wartet · ${work.waiting[0].waitingStatus}: ${work.waiting[0].title}`;
  if (work.next.length) return `als Nächstes: ${work.next[0].title}`;
  return 'nichts in Arbeit';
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

// Team als Leiste oben: eine Taste pro Person (1–9). Die Details erscheinen
// erst auf Tastendruck in voller Breite unter der Leiste, so braucht die
// Uebersicht keine zweite Spalte und passt auch auf schmale Bildschirme.
function renderOverviewTeam(entries = overviewTeamEntries()) {
  const month = currentMonth();
  if (openOverviewPersonId && !entries.some(e => e.person.id === openOverviewPersonId)) openOverviewPersonId = null;
  if (!entries.length) return '<div class="ov-team" id="overviewTeam"></div>';
  const chips = entries.map((entry, index) => {
    const p = entry.person;
    const open = p.id === openOverviewPersonId;
    const away = entry.absenceToday;
    const soon = !away && personNextAbsence(p.id, 10);
    const nowText = teamFocusNowText(entry);
    return `
      <div class="ov-chip${open ? ' is-open' : ''}${away ? ' is-absent' : ''}" data-person-id="${esc(p.id)}"
        onclick="toggleOverviewPerson('${p.id}')" title="${esc(`${p.name}: ${away ? teamFocusAbsenceLabel(away) + ' · ' : ''}${nowText}`)}${index < 9 ? ` (Taste ${index + 1})` : ''}">
        ${index < 9 ? `<kbd class="ov-person-key">${index + 1}</kbd>` : ''}
        ${personAvatar(p, 'sm', { absent: !!away })}
        <span class="ov-chip-name">${esc(p.name.split(' ')[0])}</span>
        ${away ? `<span class="ov-chip-away">${esc(absenceShort(away.label))}${away.end ? ` bis ${esc(formatDateShort(away.end))}` : ''}</span>`
          : soon ? `<span class="ov-chip-soon" title="${esc(teamFocusAbsenceLabel(soon))}">${esc(absenceShort(soon.label))} ab ${esc(dayLabel(soon.start))}</span>` : ''}
        ${triagePersonLed(p.id)}
      </div>`;
  }).join('');
  const entry = entries.find(e => e.person.id === openOverviewPersonId);
  let detail = '';
  if (entry) {
    const p = entry.person;
    const sup = personSupportInMonth(p, month);
    detail = `
      <div class="card ov-person is-open" data-person-id="${esc(p.id)}">
        <div class="ov-person-top">
          <button class="ov-person-avatar" type="button" onclick="openPersonById('${p.id}')" title="Teammitglied öffnen">${personAvatar(p, 'sm', { absent: !!entry.absenceToday })}</button>
          <div class="ov-person-main">
            <div class="ov-person-name">
              <span>${esc(p.name)}</span>
              ${sup ? `<span class="tl-sup-badge" title="Support ${esc(formatMonth(month))}">sup</span>` : ''}
              ${entry.absenceToday ? `<span class="tf-absent-mark">${esc(teamFocusAbsenceLabel(entry.absenceToday))}</span>` : ''}
            </div>
          </div>
          <div class="ov-person-actions">
            ${renderTeamFocusOneOnOneMetric(entry)}
            ${renderMemberLinkBar(p)}
          </div>
        </div>
        <div class="ov-person-detail">${renderPersonWorkPanel(p)}</div>
      </div>`;
  }
  return `
    <div class="ov-team" id="overviewTeam">
      <div class="ov-chips">${chips}</div>
      ${detail}
    </div>`;
}

// Die Uebersicht zeigt nur, was taeglich abgearbeitet wird: Posteingang
// und Team. Meetings/Events (m), Merge Requests (r), Impact & Focus (i)
// und Anwesenheit (v) sind eine Taste weg (js/sheets.js, js/presence.js).
// Nur bekannte Termine und Aufträge. Die Anzahl ist keine Aufwandsschätzung.
function briefMeeting(team) {
  return team.map(e => e.nextOneOnOne).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date))[0];
}

function renderBriefing(team) {
  const today = todayStr();
  const version = rrVersions().find(v => v.cutoff >= today);
  const parts = [];
  function add(key, action, title, detail, tone = '') {
    parts.push(`<button type="button" class="brief-item" onclick="${action}" title="${esc(title + ' · ' + detail).replaceAll('"', '&quot;')}">
      <kbd>${key}</kbd><span><strong>${esc(title)}</strong><small class="${tone}">${esc(detail)}</small></span>
    </button>`);
  }

  const next = briefMeeting(team);
  if (next) {
    const prep = oneOnOneOpenPrepCount(next);
    const carry = oneOnOneCarryover(next).openFollowUps.length;
    add('M', 'openBriefMeeting()', meetingTitleText(next),
      `${dayLabel(next.date)} · ${prep ? prep + (prep === 1 ? ' Punkt' : ' Punkte') : 'keine Punkte'}${carry ? ' · ' + carry + (carry === 1 ? ' Follow-up' : ' Follow-ups') : ''}`);
  }

  // Früheste Abwesenheit mit offenen Aufträgen der nächsten Version.
  const gap = version && rrAbsenceRows([version]).find(r => r.open && r.block.start <= version.cutoff);
  if (gap) {
    const days = workdaysBetween(today, dateShift(gap.block.start, -1));
    const when = gap.block.start <= today ? 'abwesend' : 'ab ' + dayLabel(gap.block.start) + ' weg';
    add('v', "openSheet('presence')", gap.person.name.split(' ')[0] + ' ' + when,
      gap.open + (gap.open === 1 ? ' Release-Auftrag' : ' Release-Aufträge') +
      (gap.block.start > today ? ' · ' + days + ' WT bis dahin' : ' · bis ' + formatDateShort(gap.block.end)), 'brief-warn');
  } else {
    const parallel = team.filter(e => e.work?.active.length >= TB_WIP_LIMIT);
    if (parallel.length) add('B', "navigate('planung')", 'Parallel in Arbeit',
      parallel.map(e => e.person.name.split(' ')[0] + ' · ' + e.work.active.length).join(', '), 'brief-warn');
  }

  if (version) {
    const risks = version.rows.filter(r => r.tone).length;
    add('z', "openSheet('release')", (version.freeze ? 'Freeze ' : 'Release ') + version.name,
      dayLabel(version.cutoff) + (jiraSyncData ? ' · ' + version.rows.length + ' offen' + (risks ? ' · ' + risks + ' mit Risiko' : '') : ' · ohne Jira-Daten'));
  }
  return parts.length ? `<div class="card brief">${parts.join('')}</div>` : '';
}

function openBriefMeeting() {
  const next = briefMeeting(overviewTeamEntries());
  if (next) openMeetingDetail(next.id);
  else openSheet('meetings');
}

function renderReviews() {
  const team = overviewTeamEntries();
  return `
    ${renderQuickAdd()}
    ${renderOverviewTeam(team)}
    ${renderBriefing(team)}
    <div class="ov-listwrap">${renderOverviewList()}</div>
    ${renderTriageStatus()}
    <div class="ov-links"><button type="button" class="ov-links-label" onclick="openSheet('links')" title="Links per Tastatur öffnen"><kbd>q</kbd> Links</button>${renderDashboardLinks()}</div>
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
        todoText: `${item.key} ${item.title} — Blocker von ${first} lösen${item.lastUpdate ? ` (${item.lastUpdate.text})` : ''}`,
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
        todoText: `${item.key} ${item.title} — mit ${first} klären, ob es noch in ${late.name} geht`,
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
        todoText: `${mr.project}!${mr.iid} ${mr.title} — Review organisieren`,
        href: mr.url, hrefTitle: 'In GitLab öffnen',
      });
    }
  }
  return entries;
}

// entry kommt aus der Triage mit (ALT/STL/CI/UNA gibt es nur dort);
// ohne entry wird er in needsYouEntries gesucht.
function addNeedsYouTodo(sourceRef, entry = needsYouEntries().find(e => e.sourceRef === sourceRef)) {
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
