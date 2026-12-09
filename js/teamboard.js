// ============================================================
// TEAMBOARD — wer arbeitet woran, ohne Datumspflege
// ============================================================
// Die Planung mit Von-Bis-Bloecken hat ein Problem: wird jemand nicht
// fertig, muss man das Datum nachziehen. Das Teamboard liest stattdessen
// alles aus Jira ab: welcher Auftrag gerade in Umsetzung ist, seit wann,
// was in Review/QA wartet und was als Naechstes zugewiesen ist. Gespeichert
// wird nur, was Jira nicht weiss: Standup-Updates und "blockiert seit".
//
// Die Einheit ist der Auftrag (das Ticket ueber den Subtasks), nicht der
// Subtask. Zehn Subtasks am selben Auftrag sind "1 in Arbeit".

// --- Welche Status heissen "in Arbeit"? ----------------------------
function jiraWorkStatuses() {
  const setting = jiraStatusSetting();
  return normalizeStatusList(setting && setting.work);
}

function isJiraWorkStatus(status) {
  const name = String(status || '').trim().toLowerCase();
  return !!name && jiraWorkStatuses().some(s => s.toLowerCase() === name);
}

function toggleJiraWorkStatus(status) {
  const name = String(status || '').trim();
  if (!name) return;
  const current = jiraWorkStatuses();
  updateJiraStatusSetting({
    work: isJiraWorkStatus(name)
      ? current.filter(s => s.toLowerCase() !== name.toLowerCase())
      : current.concat(name),
  });
}

// Ist der Auftrag in Umsetzung? Mit Einstellung zaehlt nur die Liste. Ohne
// faellt es auf Jiras Status-Kategorie zurueck, damit das Board auch vor dem
// ersten Einstellen etwas Sinnvolles zeigt.
function isAuftragStatusInWork(status, statusCategory) {
  if (statusCategory === 'done') return false;
  if (jiraWorkStatuses().length) return isJiraWorkStatus(status);
  return statusCategory === 'indeterminate' && !isJiraHandoverStatus(status);
}

// Alles, was der Snapshot ueber einen Auftrag weiss. Der eigene Datensatz
// (refs) hat Fix Version und Datum; sonst reicht der Status, den jeder
// Subtask im parent-Feld mitbringt.
function auftragInfo(key, fallbackTicket = null) {
  const own = jiraTicketInfo(key);
  const viaChild = fallbackTicket && fallbackTicket.parentKey === key ? fallbackTicket : null;
  return {
    key,
    summary: (own && own.summary) || jiraSummaryForKey(key) || (viaChild && viaChild.parentSummary) || key,
    status: (own && own.status) || (viaChild && viaChild.parentStatus) || '',
    statusCategory: (own && own.statusCategory) || (viaChild && viaChild.parentStatusCategory) || '',
    fixVersions: (own && own.fixVersions) || [],
    statusChangedAt: (own && own.statusChangedAt) || '',
  };
}

// Beim Import: seit wann ist jeder Auftrag in Umsetzung? Jira liefert nur
// den Wechsel der Status-Kategorie, nicht den Wechsel in einen bestimmten
// Status. Deshalb merkt sich der Snapshot den ersten Import, in dem der
// Auftrag in Arbeit war. Beim allerersten Mal (oder nach einer geaenderten
// Einstellung) muss die Kategorie-Aenderung aus Jira reichen.
function jiraWorkSinceFor(prev, next) {
  const today = todayStr();
  const prevSince = (prev && prev.workSince) || {};
  const prevInWork = new Set();
  const collect = (snap, onKey) => {
    const seen = new Map();
    for (const list of Object.values((snap && snap.assignees) || {})) {
      for (const t of list || []) {
        const sub = jiraIsSubtask(t) && t.parentKey;
        const key = sub ? t.parentKey : String(t.key || '').toUpperCase();
        const ref = (snap.refs || {})[key];
        const status = ref ? ref.status : sub ? t.parentStatus : t.status;
        const cat = ref ? ref.statusCategory : sub ? t.parentStatusCategory : t.statusCategory;
        const changed = (ref && ref.statusChangedAt) || (!sub && t.statusChangedAt) || '';
        if (!seen.has(key)) seen.set(key, { status, cat, changed });
      }
    }
    for (const [key, info] of seen) onKey(key, info);
  };
  collect(prev, (key, info) => { if (isAuftragStatusInWork(info.status, info.cat)) prevInWork.add(key); });
  const since = {};
  collect(next, (key, info) => {
    if (!isAuftragStatusInWork(info.status, info.cat)) return;
    if (prevSince[key]) since[key] = prevSince[key];
    else if (prev && !prevInWork.has(key)) since[key] = today;
    else since[key] = (info.changed || '').slice(0, 10) || today;
  });
  return since;
}

function auftragWorkSince(info) {
  const stored = jiraSyncData && jiraSyncData.workSince && jiraSyncData.workSince[info.key];
  return stored || (info.statusChangedAt || '').slice(0, 10) || '';
}

// --- Was Jira nicht weiss: Updates und Blocker ----------------------
// Gespeichert wird beides an einem schlanken Datensatz pro Person und
// Auftrag. Technisch ist das ein Block ohne Datum: so laufen Sync, Merge
// und Aufraeumen ueber die vorhandenen Wege, und die Updates aus der Zeit
// der Planung sind ohne Migration weiter da.
function workRecord(personId, key) {
  const list = (data.blocks || []).filter(b => b.personId === personId && !isAbsenceBlock(b)
    && b.jiraRef && jiraAuftragKey(b.jiraRef) === key);
  if (!list.length) return null;
  // Der mit Inhalt gewinnt, sonst der zuletzt angelegte.
  return list.find(b => b.blockedSince) || list.find(b => blockUpdates(b).length) || list[list.length - 1];
}

function ensureWorkRecord(personId, key) {
  const existing = workRecord(personId, key);
  if (existing) return existing;
  const record = {
    id: uid(), personId, typ: 'ticket', label: jiraSummaryForKey(key) || key,
    start: '', end: '', done: false, jiraRef: key, jiraSummary: null, notiz: null,
  };
  data.blocks.push(record);
  return record;
}

function workUpdatesFor(personId, key) {
  const list = (data.blocks || []).filter(b => b.personId === personId && !isAbsenceBlock(b)
    && b.jiraRef && jiraAuftragKey(b.jiraRef) === key);
  return list.flatMap(b => blockUpdates(b).map(u => ({ ...u, recordId: b.id })))
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
}

function workBlockedSince(personId, key) {
  const r = workRecord(personId, key);
  return r && r.blockedSince ? r.blockedSince : '';
}

function addWorkUpdate(personId, key, text, meetingId = null, date = todayStr()) {
  const clean = String(text || '').trim();
  if (!clean) return false;
  const r = ensureWorkRecord(personId, key);
  r.updates = [...blockUpdates(r), { id: uid(), date, text: clean, meetingId }];
  saveData(data);
  return true;
}

function setWorkBlocked(personId, key, blocked, date = todayStr()) {
  const r = ensureWorkRecord(personId, key);
  r.blockedSince = blocked ? (r.blockedSince || date) : null;
  // Wer den Blocker aufloest, raeumt auch "du kuemmerst dich" ab.
  if (!blocked) r.needsYouTodoId = null;
  saveData(data);
  render();
}

// --- Releases: Fix Version, Freeze, Release ---------------------------
// Marker sind Freeze oder Release und haengen an einer Fix Version. Das
// Release-Datum kann auch aus Jira kommen (Fix Version mit releaseDate).
const MARKER_KINDS = [
  { val: 'freeze', label: 'Code Freeze', color: '#3b82f6' },
  { val: 'release', label: 'Release', color: '#ef4444' },
];

function markerKind(marker) {
  if (marker && (marker.kind === 'freeze' || marker.kind === 'release')) return marker.kind;
  return '';
}

function markerTitle(marker) {
  const kind = MARKER_KINDS.find(k => k.val === markerKind(marker));
  if (kind && marker.version) return `${kind.label} ${marker.version}`;
  return marker.label || (kind ? kind.label : 'Marker');
}

function markerColor(marker) {
  const kind = MARKER_KINDS.find(k => k.val === markerKind(marker));
  return kind ? kind.color : (marker.color || 'var(--accent)');
}

function jiraKnownVersions() {
  const names = new Map();
  const add = v => { if (v && v.name && !names.has(v.name)) names.set(v.name, v); };
  for (const ref of Object.values((jiraSyncData && jiraSyncData.refs) || {})) (ref.fixVersions || []).forEach(add);
  for (const list of Object.values((jiraSyncData && jiraSyncData.assignees) || {})) {
    for (const t of list || []) (t.fixVersions || []).forEach(add);
  }
  for (const m of data.markers || []) if (m.version) add({ name: m.version, releaseDate: '' });
  return [...names.values()].sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
}

function versionDates(name) {
  const markers = (data.markers || []).filter(m => m.version === name);
  const freeze = markers.find(m => markerKind(m) === 'freeze');
  const release = markers.find(m => markerKind(m) === 'release');
  const jira = jiraKnownVersions().find(v => v.name === name);
  return {
    freeze: freeze ? freeze.date : '',
    release: release ? release.date : ((jira && jira.releaseDate) || ''),
  };
}

// Badge pro Fix Version. Farbe nur, wenn die Arbeit noch laeuft: gelb ab
// fuenf Werktagen vor dem Freeze (oder Release, wenn es keinen gibt), rot
// danach.
function versionBadge(version, stillOpen) {
  const dates = versionDates(version.name);
  const cutoff = dates.freeze || dates.release;
  let tone = '', title = `Fix Version ${version.name}`;
  if (cutoff) {
    const today = todayStr();
    const label = dates.freeze ? 'Code Freeze' : 'Release';
    title += ` · ${label} ${formatDate(cutoff)}`;
    if (stillOpen && cutoff < today) { tone = 'danger'; title += ' — vorbei, noch offen'; }
    else if (stillOpen && workdaysBetween(today, cutoff) - 1 <= 5) { tone = 'warn'; title += ` — in ${Math.max(0, workdaysBetween(today, cutoff) - 1)} Werktagen`; }
  }
  return { name: version.name, tone, title };
}

function renderVersionBadges(item) {
  return (item.fixVersions || []).map(v => {
    const b = versionBadge(v, item.state !== 'done');
    return `<span class="tb-version ${b.tone ? 'tb-version-' + b.tone : ''}" title="${esc(b.title)}">${esc(b.name)}</span>`;
  }).join('');
}

// --- Das Modell pro Person -------------------------------------------
// active   Auftrag in Umsetzung, die Person hat offene Subtasks dazu
// waiting  alles Offene der Person liegt in Review/QA
// next     zugewiesen, aber der Auftrag ist noch nicht in Umsetzung
function personWorkItems(person) {
  const tickets = jiraTicketsForPerson(person);
  if (tickets === null) return null;
  const groups = new Map();
  for (const t of tickets) {
    if (t.statusCategory === 'done') continue;
    const key = jiraAuftragKey(t.key);
    if (!groups.has(key)) groups.set(key, { key, tickets: [], sample: t });
    groups.get(key).tickets.push(t);
  }
  const items = [];
  for (const g of groups.values()) {
    const info = auftragInfo(g.key, g.sample);
    if (info.statusCategory === 'done') continue;
    const subtasks = g.tickets.filter(t => t.key !== g.key);
    const allHandover = g.tickets.every(t => isJiraHandoverStatus(t.status));
    const inWork = isAuftragStatusInWork(info.status, info.statusCategory)
      // Direkt zugewiesener Auftrag ohne Subtasks: sein eigener Status zaehlt.
      || (!subtasks.length && isAuftragStatusInWork(g.tickets[0].status, g.tickets[0].statusCategory));
    const state = allHandover ? 'waiting' : inWork ? 'active' : 'next';
    const blockedSince = workBlockedSince(person.id, g.key);
    const updates = workUpdatesFor(person.id, g.key);
    const since = state === 'active' ? auftragWorkSince(info) : '';
    items.push({
      personId: person.id, key: g.key, title: info.summary, status: info.status, state,
      tickets: g.tickets, subtasks, fixVersions: info.fixVersions, since,
      days: since ? Math.max(0, daysBetween(since, todayStr()) - 1) : 0,
      blockedSince, updates, lastUpdate: updates[updates.length - 1] || null,
      waitingStatus: allHandover ? String(g.tickets[0].status || '') : '',
    });
  }
  const byAge = (a, b) => (!!b.blockedSince - !!a.blockedSince) || (b.days - a.days) || a.key.localeCompare(b.key, 'de', { numeric: true });
  return {
    active: items.filter(i => i.state === 'active').sort(byAge),
    waiting: items.filter(i => i.state === 'waiting').sort(byAge),
    next: items.filter(i => i.state === 'next').sort((a, b) => a.key.localeCompare(b.key, 'de', { numeric: true })),
  };
}

const TB_WIP_LIMIT = 3;
const TB_AGE_WARN_DAYS = 10;

function workAgeLabel(item) {
  if (!item.since) return '';
  if (item.days === 0) return 'seit heute';
  if (item.days === 1) return 'seit 1 Tag';
  return `seit ${item.days} Tagen`;
}

// Tooltip: offene Subtasks mit Status und die letzten Updates.
function workItemTooltip(item) {
  const lines = [`${item.key} · ${item.title}`];
  if (item.status) lines.push(`Auftrag: ${item.status}${item.since ? ` (in Umsetzung seit ${formatDate(item.since)})` : ''}`);
  if (item.subtasks.length) {
    lines.push('', `Offene Subtasks (${item.subtasks.length}):`);
    item.subtasks.forEach(t => lines.push(`  ${t.key} ${t.summary} — ${t.status}`));
  }
  if (item.blockedSince) lines.push('', `⛔ blockiert seit ${formatDate(item.blockedSince)}`);
  const recent = item.updates.slice(-3).reverse();
  if (recent.length) {
    lines.push('', 'Standup:');
    recent.forEach(u => lines.push(`  ${formatDateShort(u.date)}: ${u.text}`));
  }
  lines.push('', jiraUrl(item.key) ? 'Klick: Status & Notiz · Strg/⌘-Klick oder Ticketnummer: Jira' : 'Klick: Status & Notiz');
  return lines.join('\n');
}

function renderWorkCard(item, options = {}) {
  const { compact = false } = options;
  const href = jiraUrl(item.key);
  const old = item.state === 'active' && item.days >= TB_AGE_WARN_DAYS;
  const age = item.blockedSince
    ? `⛔ blockiert seit ${formatDateShort(item.blockedSince)}`
    : item.state === 'waiting' ? `wartet · ${item.waitingStatus}`
    : workAgeLabel(item);
  const mrs = workItemMrs(item);
  const open = item.subtasks.length ? `${item.subtasks.length} offen` : '';
  const cls = [
    'tb-card',
    item.blockedSince ? 'tb-card-blocked' : '',
    old && !item.blockedSince ? 'tb-card-old' : '',
    item.state !== 'active' ? 'tb-card-muted' : '',
  ].filter(Boolean).join(' ');
  return `
    <div class="${cls}" role="button" tabindex="0" title="${esc(workItemTooltip(item))}"
      onclick="onWorkCardClick(event, '${item.personId}', '${esc(item.key)}')" onkeydown="if (event.key === 'Enter') onWorkCardClick(event, '${item.personId}', '${esc(item.key)}')">
      <span class="tb-card-top">${href
        ? `<a class="tb-card-key" href="${esc(href)}" target="_blank" rel="noopener" onclick="event.stopPropagation()" title="In Jira öffnen">${esc(item.key)} ↗</a>`
        : `<span class="tb-card-key">${esc(item.key)}</span>`}${renderVersionBadges(item)}</span>
      <span class="tb-card-title">${esc(item.title)}</span>
      <span class="tb-card-age ${item.blockedSince ? 'is-danger' : old ? 'is-warn' : ''}">${esc([age, open].filter(Boolean).join(' · '))}</span>
      ${mrs.map(mr => `<span class="tb-card-mr">${renderMrChip(mr, { mini: true })}</span>`).join('')}
      ${!compact && item.lastUpdate ? `<span class="tb-card-update">${formatDateShort(item.lastUpdate.date)}: ${esc(item.lastUpdate.text)}</span>` : ''}
    </div>`;
}

// Klick auf die Karte: Status & Notiz. Strg/⌘-Klick oder mittlere Taste: Jira.
function onWorkCardClick(event, personId, key) {
  if ((event.ctrlKey || event.metaKey) && jiraUrl(key)) {
    window.open(jiraUrl(key), '_blank', 'noopener');
    return;
  }
  openWorkItemModal(personId, key);
}

function findWorkItem(personId, key) {
  const person = data.persons.find(p => p.id === personId);
  const work = person && personWorkItems(person);
  if (!work) return null;
  return [...work.active, ...work.waiting, ...work.next].find(i => i.key === key) || null;
}

function openWorkItemModal(personId, key) {
  const person = data.persons.find(p => p.id === personId);
  const item = findWorkItem(personId, key);
  if (!person || !item) return;
  const href = jiraUrl(item.key);
  const updates = item.updates.slice().reverse();
  const mrs = workItemMrs(item);
  const state = item.state === 'active' ? `in Arbeit${item.since ? ` seit ${formatDate(item.since)}` : ''}`
    : item.state === 'waiting' ? `wartet · ${item.waitingStatus}` : 'als Nächstes';
  document.getElementById('modal').innerHTML = `
    <div class="modal-header">
      <span class="modal-title">${esc(item.key)} · ${esc(person.name.split(' ')[0])}</span>
      <button class="modal-close" onclick="closeOverlay()">&#x2715;</button>
    </div>
    <div class="modal-body wi-modal">
      <div class="wi-title">${esc(item.title)}</div>
      <div class="wi-meta">${esc(state)}${item.fixVersions.length ? ' · ' + renderVersionBadges(item) : ''}${href ? ` · <a href="${esc(href)}" target="_blank" rel="noopener">In Jira öffnen ↗</a>` : ''}</div>
      ${item.subtasks.length ? `<div class="wi-section">Offene Subtasks</div>
        <ul class="wi-subtasks">${item.subtasks.map(t => `<li><span class="wi-key">${esc(t.key)}</span> ${esc(t.summary)} <span class="wi-status">${esc(t.status)}</span></li>`).join('')}</ul>` : ''}
      ${mrs.length ? `<div class="wi-section">Merge Requests</div><div class="wi-mrs">${mrs.map(mr => `<div class="wi-mr">${renderMrChip(mr, { mini: true })}<span>${esc(mr.title)}</span></div>`).join('')}</div>` : ''}
      <label class="wi-blocked ${item.blockedSince ? 'is-on' : ''}">
        <input type="checkbox" ${item.blockedSince ? 'checked' : ''} onchange="toggleWorkItemBlocked('${personId}', '${esc(item.key)}', this.checked)">
        blockiert${item.blockedSince ? ` seit ${formatDate(item.blockedSince)}` : ''}
      </label>
      <div class="wi-section">Status / Notiz</div>
      <textarea class="form-textarea" id="wiUpdate" placeholder="z.B. hängt an Freigabe vom Fachbereich" onkeydown="if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') saveWorkItemUpdate('${personId}', '${esc(item.key)}')"></textarea>
      <button class="btn btn-primary wi-save" onclick="saveWorkItemUpdate('${personId}', '${esc(item.key)}')">Eintragen</button>
      ${updates.length ? `<div class="wi-section">Verlauf</div>
        <ul class="wi-updates">${updates.map(u => `<li><span class="wi-date">${formatDateShort(u.date)}</span><span class="wi-text">${esc(u.text)}</span>
          <button class="wi-del" title="Eintrag löschen" onclick="deleteWorkItemUpdate('${personId}', '${esc(item.key)}', '${u.recordId}', '${u.id}')">&#x2715;</button></li>`).join('')}</ul>` : ''}
    </div>`;
  openOverlay();
  setTimeout(() => document.getElementById('wiUpdate')?.focus(), 30);
}

function saveWorkItemUpdate(personId, key) {
  const el = document.getElementById('wiUpdate');
  if (!el || !addWorkUpdate(personId, key, el.value)) return;
  render();
  openWorkItemModal(personId, key);
  toast('Eingetragen');
}

function toggleWorkItemBlocked(personId, key, blocked) {
  setWorkBlocked(personId, key, blocked);
  openWorkItemModal(personId, key);
}

function deleteWorkItemUpdate(personId, key, recordId, updateId) {
  const r = data.blocks.find(b => b.id === recordId);
  if (!r) return;
  r.updates = blockUpdates(r).filter(u => u.id !== updateId);
  saveData(data);
  render();
  openWorkItemModal(personId, key);
}

// --- Marker-Leiste ----------------------------------------------------
// Eine schmale Zeitachse ueber acht Wochen: Wochen mit KW und Montag,
// Werktage als kleine Striche, heute, Freeze und Release als Pillen,
// darunter die Besetzung (aufklappbar pro Person). Mit den Pfeilen blaettert man
// vier Wochen weiter — damit man sieht, dass der Freeze erst in sechs
// Wochen ist. Rechts steht in Klartext, wie weit die naechsten weg sind,
// auch wenn sie ausserhalb des sichtbaren Ausschnitts liegen.
const TB_STRIP_WEEKS = 8;

function tbStripOffset() {
  return Number(viewState.tbStripOffset) || 0;
}

function shiftTeamboardStrip(weeks) {
  viewState.tbStripOffset = weeks === 0 ? 0 : tbStripOffset() + weeks;
  render();
}

function renderMarkerStrip() {
  const today = todayStr();
  const monday = addDays(startOfWeek(parseISO(today)), tbStripOffset() * 7);
  const days = [];
  for (let w = 0; w < TB_STRIP_WEEKS; w++) {
    for (let d = 0; d < 5; d++) days.push(toISO(addDays(monday, w * 7 + d)));
  }
  const first = days[0], last = days[days.length - 1];
  const pos = iso => ((days.indexOf(iso) + 0.5) / days.length) * 100;
  const team = data.persons.filter(p => p.type !== 'kontakt');
  const markers = (data.markers || []).filter(m => m.date && m.date >= first && m.date <= last && days.includes(m.date))
    .sort((a, b) => a.date.localeCompare(b.date));

  const weeks = Array.from({ length: TB_STRIP_WEEKS }, (_, w) => {
    const iso = days[w * 5];
    return `<span class="tbs-week" style="left:${(w * 5 / days.length) * 100}%;width:${(5 / days.length) * 100}%">
      <span class="tbs-kw">KW ${isoWeekNumber(iso)}</span> <span class="tbs-mon">${formatDateShort(iso)}</span></span>`;
  }).join('');
  const ticks = days.map((iso, i) => `<i class="tbs-tick ${i % 5 === 0 ? 'is-week' : ''}" style="left:${pos(iso)}%"></i>`).join('');

  // Liegen zwei Marker eng beieinander, rutscht der zweite eine Zeile hoch.
  let lastPos = -100, row = 0;
  const pills = markers.map(m => {
    const x = pos(m.date);
    row = x - lastPos < 14 ? (row ? 0 : 1) : 0;
    lastPos = x;
    return `<button type="button" class="tbs-marker ${row ? 'is-raised' : ''}" style="left:${x}%;--mc:${esc(markerColor(m))}" onclick="openMarkerForm('${m.id}')" title="${esc(`${markerTitle(m)} · ${formatWeekdayShort(m.date)} ${formatDate(m.date)}`)}">
      <span class="tbs-pill">${esc(markerTitle(m))} · ${formatDateShort(m.date)}</span><span class="tbs-dot"></span></button>`;
  }).join('');
  const todayLine = days.includes(today) ? `<i class="tbs-today" style="left:${pos(today)}%"><span>heute</span></i>` : '';

  const summary = upcomingVersionGroups(2).map(g => `<span><b>${esc(g.version || markerTitle(g.markers[0]))}</b> ${
    g.markers.map(m => `<span style="color:${esc(markerColor(m))}">${markerKind(m) === 'freeze' ? 'Freeze' : 'Release'}</span> ${markerWhen(m.date)}`).join(' · ')
  }${g.open ? ` · ${g.open} ${g.open === 1 ? 'Auftrag' : 'Aufträge'} offen` : ''}</span>`).join('');

  return `
    <div class="tbs">
      <div class="tbs-head">
        <div class="tbs-nav">
          <button type="button" class="tbs-btn" onclick="shiftTeamboardStrip(-4)" title="4 Wochen zurück">&#8592;</button>
          <button type="button" class="tbs-btn ${tbStripOffset() ? '' : 'is-active'}" onclick="shiftTeamboardStrip(0)">heute</button>
          <button type="button" class="tbs-btn" onclick="shiftTeamboardStrip(4)" title="4 Wochen vor">&#8594;</button>
          <span class="tbs-range">${formatDateShort(first)} – ${formatDateShort(last)}</span>
        </div>
        <div class="tbs-summary">${summary || '<span>Keine kommenden Marker</span>'}</div>
      </div>
      <div class="tbs-track tbs-lane ${markers.length ? '' : 'is-bare'}">
        ${pills}
        <i class="tbs-line"></i>${ticks}${todayLine}
        ${weeks}
      </div>
      ${renderStaffingRows(days, team)}
    </div>`;
}

// --- Besetzung: wer ist an welchem Tag da --------------------------------
// Eine Zeile mit der Zahl der Anwesenden pro Werktag; aufgeklappt eine Zeile
// pro Person mit Abwesenheiten und Support-Monat, wie frueher im Planner.
const TB_STAFF_WARN = 0.3;   // ab 30 % weg: gelb
const TB_STAFF_DANGER = 0.5; // ab der Haelfte weg: rot

function toggleTeamboardStaffing() {
  viewState.tbStaffOpen = !viewState.tbStaffOpen;
  render();
}

function staffingTone(away, total) {
  if (!total || !away) return '';
  const share = away / total;
  return share >= TB_STAFF_DANGER ? 'is-danger' : share >= TB_STAFF_WARN ? 'is-warn' : '';
}

function personAbsenceSpans(person, days) {
  const first = days[0], last = days[days.length - 1];
  return data.blocks
    .filter(b => b.personId === person.id && b.typ === 'abwesenheit' && b.start && b.end && b.start <= last && b.end >= first)
    .map(b => {
      const idx = days.map((iso, i) => (iso >= b.start && iso <= b.end ? i : -1)).filter(i => i >= 0);
      return idx.length ? { block: b, start: idx[0], end: idx[idx.length - 1] } : null;
    })
    .filter(Boolean);
}

function personSupportSpans(person, days) {
  const spans = [];
  days.forEach((iso, i) => {
    if (!personSupportInMonth(person, iso.slice(0, 7))) return;
    const prev = spans[spans.length - 1];
    if (prev && prev.end === i - 1 && prev.month === iso.slice(0, 7)) prev.end = i;
    else spans.push({ start: i, end: i, month: iso.slice(0, 7) });
  });
  return spans;
}

function renderStaffingRows(days, team) {
  if (!team.length) return '';
  const today = todayStr();
  const n = days.length;
  const left = i => (i / n) * 100;
  const width = (a, b) => ((b - a + 1) / n) * 100;
  // Hintergrund: Tage, an denen viele fehlen, leicht gelb/rot.
  const tints = days.map((iso, i) => {
    const away = team.filter(p => personAbsenceOnDate(p.id, iso));
    const tone = staffingTone(away.length, team.length);
    if (!tone && iso !== today) return '';
    const tip = `${formatWeekdayShort(iso)} ${formatDate(iso)}: ${team.length - away.length} von ${team.length} da${away.length ? ` · weg: ${away.map(p => p.name.split(' ')[0]).join(', ')}` : ''}`;
    return `<span class="tbs-tint ${tone} ${iso === today ? 'is-today' : ''}" style="left:${left(i)}%;width:${width(i, i)}%" title="${esc(tip)}"></span>`;
  }).join('');
  const absBar = (person, a, withName) => {
    const b = a.block;
    const label = b.label || 'Abwesend';
    const days = a.end - a.start + 1;
    // Kurze Abwesenheiten (1–2 Tage) haben fuer Name und Grund keinen Platz.
    const text = days <= 2 ? (withName ? personInitials(person) : '') : withName ? `${person.name.split(' ')[0]} · ${label}` : label;
    return `<button type="button" class="tbs-abs" style="--pc:${personAccentColor(person)};left:${left(a.start)}%;width:${width(a.start, a.end)}%;top:${a.lane * 19 + 2}px" onclick="openBlockForm('${b.id}')" title="${esc(`${person.name}: ${label} ${formatDate(b.start)} – ${formatDate(b.end)}`)}"><span>${esc(text)}</span></button>`;
  };
  const open = !!viewState.tbStaffOpen;
  const people = team.slice().sort(comparePersonsByName);
  let summaryRow;
  if (open) {
    summaryRow = '<span class="tbs-none">pro Person · Klick auf den Namen trägt eine Abwesenheit ein</span>';
  } else {
    // Zugeklappt: alle Abwesenheiten als Balken mit Namen, Ueberlappungen
    // rutschen in die naechste Zeile.
    const spans = people.flatMap(p => personAbsenceSpans(p, days).map(a => ({ ...a, person: p })))
      .sort((x, y) => x.start - y.start || y.end - x.end);
    const laneEnds = [];
    for (const sp of spans) {
      let lane = laneEnds.findIndex(end => end < sp.start);
      if (lane < 0) { lane = laneEnds.length; laneEnds.push(sp.end); } else laneEnds[lane] = sp.end;
      sp.lane = lane;
    }
    const height = Math.max(1, laneEnds.length) * 19 + 3;
    summaryRow = `<div class="tbs-lane tbs-lane-row" style="height:${height}px">${tints}${spans.map(sp => absBar(sp.person, sp, true)).join('')
      || '<span class="tbs-none">niemand abwesend</span>'}</div>`;
  }
  const rows = open ? people.map(person => {
    const sup = personSupportSpans(person, days).map(s =>
      `<span class="tbs-sup" style="left:${left(s.start)}%;width:${width(s.start, s.end)}%" title="${esc(`${person.name}: Support ${formatMonth(s.month)}`)}">Support</span>`).join('');
    const abs = personAbsenceSpans(person, days).map(a => absBar(person, { ...a, lane: 0 }, false)).join('');
    return `<div class="tbs-row"><button type="button" class="tbs-label tbs-person" onclick="openAbsenceForm('${person.id}')" title="Abwesenheit für ${esc(person.name)} eintragen"><i class="tbs-pdot" style="background:${personAccentColor(person)}"></i>${esc(person.name.split(' ')[0])}</button><div class="tbs-lane tbs-lane-row">${sup}${abs}</div></div>`;
  }).join('') : '';
  return `
    <div class="tbs-staff ${open ? 'is-open' : ''}">
      <div class="tbs-row tbs-row-top">
        <button type="button" class="tbs-label tbs-toggle" onclick="toggleTeamboardStaffing()" title="${open ? 'Zuklappen' : 'Pro Person aufklappen, mit Support-Monaten'}">${open ? '&#9662;' : '&#9656;'} Abwesend</button>
        ${summaryRow}
      </div>
      ${rows}
    </div>`;
}

// Kommende Marker nach Fix Version gruppiert: Freeze und Release derselben
// Version betreffen dieselben offenen Auftraege, die Zahl steht nur einmal.
function upcomingVersionGroups(limit = 2) {
  const today = todayStr();
  const open = versionOpenCounts();
  const groups = [];
  for (const m of (data.markers || []).filter(m => m.date >= today && markerKind(m)).sort((a, b) => a.date.localeCompare(b.date))) {
    const g = m.version && groups.find(x => x.version === m.version);
    if (g) g.markers.push(m);
    else groups.push({ version: m.version || '', markers: [m], open: (m.version && open.get(m.version)) || 0 });
  }
  return groups.slice(0, limit);
}

function markerWhen(date) {
  const today = todayStr();
  const wd = workdaysBetween(today, date) - 1;
  return date === today ? 'heute' : wd <= 0 ? 'morgen' : wd < 15 ? `in ${wd} Werktagen` : `in ${Math.round(wd / 5)} Wochen`;
}

function versionOpenCounts() {
  const counts = new Map();
  const seen = new Set();
  for (const person of data.persons.filter(p => p.type !== 'kontakt')) {
    const work = personWorkItems(person);
    if (!work) continue;
    for (const item of [...work.active, ...work.next]) {
      if (seen.has(item.key)) continue;
      seen.add(item.key);
      for (const v of item.fixVersions) counts.set(v.name, (counts.get(v.name) || 0) + 1);
    }
  }
  return counts;
}

// --- Die Seite --------------------------------------------------------
function teamboardPeople() {
  return data.persons.filter(p => p.type !== 'kontakt').slice().sort(comparePersonsByName);
}

function renderWipBar(count) {
  const hot = count >= TB_WIP_LIMIT;
  const cells = Math.max(TB_WIP_LIMIT, count);
  return `<div class="tb-wip" title="${count} ${count === 1 ? 'Auftrag' : 'Aufträge'} in Arbeit${hot ? ' — viel parallel' : ''}">${
    Array.from({ length: cells }, (_, i) => `<i class="${i < count ? (hot ? 'is-hot' : 'is-on') : ''}"></i>`).join('')
  }</div>`;
}

function renderTeamboardColumn(person) {
  const today = todayStr();
  const absence = personAbsenceOnDate(person.id, today);
  const work = personWorkItems(person);
  const support = personSupportInMonth(person, currentMonth());
  const head = `
    <div class="tb-col-head">
      <button class="tb-col-person" type="button" onclick="openPersonById('${person.id}')" title="Teammitglied öffnen">
        ${personAvatar(person, 'sm', { absent: !!absence })}<span>${esc(person.name.split(' ')[0])}</span>
      </button>
      ${support ? '<span class="tl-sup-badge" title="Support diesen Monat">sup</span>' : ''}
      ${absence ? `<span class="tb-col-absent" title="${esc(`${absence.label || 'Abwesend'} ${formatDate(absence.start)} – ${formatDate(absence.end)}`)}">${esc((absence.label || 'abwesend'))} bis ${formatDateShort(absence.end)}</span>` : ''}
    </div>`;
  if (!work) {
    return `<div class="tb-col">${head}<div class="tb-empty">${person.jiraAccountId ? 'Noch kein Jira-Import' : 'Keine Jira Account-ID hinterlegt'}</div></div>`;
  }
  const count = work.active.length;
  const section = (label, items, empty) => `
    <div class="tb-section-label">${label}${items.length ? ` <span>${items.length}</span>` : ''}</div>
    ${items.length ? items.map(i => renderWorkCard(i)).join('') : empty ? `<div class="tb-empty">${empty}</div>` : ''}`;
  return `
    <div class="tb-col ${absence ? 'is-absent' : ''} ${count >= TB_WIP_LIMIT ? 'is-hot' : ''}">
      ${head}
      ${renderWipBar(count)}
      <div class="tb-col-count">${count} in Arbeit${work.waiting.length ? ` · ${work.waiting.length} wartet` : ''}</div>
      ${section('In Arbeit', work.active, absence ? 'pausiert' : 'nichts in Arbeit')}
      ${work.waiting.length ? section('Wartet · Review/QA', work.waiting) : ''}
      ${section('Als Nächstes', work.next, 'nichts zugewiesen')}
      ${renderLooseMrs(person, work)}
    </div>`;
}

function renderLooseMrs(person, work) {
  const loose = personLooseMrs(person, work);
  if (!loose.length) return '';
  return `
    <div class="tb-section-label">MR ohne Ticket <span>${loose.length}</span></div>
    ${loose.map(mr => `<div class="tb-loose-mr"><span class="tb-loose-title" title="${esc(mr.title)}">${esc(mr.title)}</span>${renderMrChip(mr, { mini: true })}</div>`).join('')}`;
}

function renderTeamboard() {
  const people = teamboardPeople();
  const waiting = jiraWaitingTickets();
  return `
    <div class="tb-toolbar">
      <span class="tb-toolbar-note" title="Ab ${TB_WIP_LIMIT} Aufträgen parallel wird der Balken rot, ab ${TB_AGE_WARN_DAYS} Tagen in Arbeit die Karte gelb. Ein MR ohne Review wird nach ${GITLAB_STALE_DAYS} Tagen gelb.">Aus Jira ${esc(jiraSyncAgeLabel() || '— noch nicht eingespielt')} · Klick öffnet Jira · ${MR_ICON} Merge Request mit Review- und Pipeline-Status</span>
      ${gitlabUnmappedCount() ? `<button type="button" class="tb-gl-map" onclick="openGitlabMappingForm()" title="MRs von GitLab-Usern, die noch keinem Teammitglied zugeordnet sind">GitLab-User zuordnen (${gitlabUnmappedCount()} offen)</button>` : ''}
      ${renderJiraChangesChip()}
    </div>
    ${renderMarkerStrip()}
    ${people.length
      ? `<div class="tb-board">${people.map(renderTeamboardColumn).join('')}</div>`
      : '<div class="team-empty-copy">Noch keine Teammitglieder.</div>'}
    ${waiting.length ? `<button class="dashboard-waiting tb-waiting" onclick="openWaitingQueue()"><strong>Warteschlange · ${waiting.length} Tickets</strong><span>${esc(waitingStatusCounts(waiting))}</span><span>Teamweit ansehen →</span></button>` : ''}
  `;
}

function openAbsenceForm(personId = '') {
  openBlockForm(null, personId);
  const typ = document.getElementById('blockTyp');
  if (typ) { typ.value = 'abwesenheit'; onBlockTypChange(); }
  const label = document.getElementById('blockLabel');
  if (label) label.focus();
}

// Kompakte Liste fuer 1:1 und Team-Ansicht: dieselben Karten, gruppiert.
function renderPersonWorkPanel(person, options = {}) {
  const { withMrs = false } = options;
  const work = personWorkItems(person);
  if (!work) {
    return `<div class="tb-empty">${person.jiraAccountId ? 'Noch kein Jira-Import.' : 'Keine Jira Account-ID hinterlegt.'}</div>`;
  }
  const col = (label, items, empty) => `
    <div class="tb-panel-col">
      <div class="tb-section-label">${label}${items.length ? ` <span>${items.length}</span>` : ''}</div>
      ${items.length ? items.map(i => renderWorkCard(i, { compact: false })).join('') : `<div class="tb-empty">${empty}</div>`}
    </div>`;
  const mrs = withMrs ? personOpenMrs(person) : [];
  return `
    <div class="tb-panel">
      ${col('In Arbeit', work.active, 'nichts in Arbeit')}
      <div class="tb-panel-col">
        <div class="tb-section-label">Wartet · Review/QA${work.waiting.length ? ` <span>${work.waiting.length}</span>` : ''}</div>
        ${work.waiting.length ? work.waiting.map(i => renderWorkCard(i)).join('') : '<div class="tb-empty">nichts</div>'}
        <div class="tb-section-label" style="margin-top:12px">Als Nächstes${work.next.length ? ` <span>${work.next.length}</span>` : ''}</div>
        ${work.next.length ? work.next.map(i => renderWorkCard(i)).join('') : '<div class="tb-empty">nichts zugewiesen</div>'}
      </div>
      ${withMrs ? `
        <div class="tb-panel-col">
          <div class="tb-section-label">Merge Requests${mrs.length ? ` <span>${mrs.length}</span>` : ''}</div>
          ${mrs.length ? mrs.map(renderPersonMrCard).join('') : '<div class="tb-empty">keine offenen</div>'}
        </div>` : ''}
    </div>`;
}

// --- GitLab: Personen zuordnen und MRs an Auftraege haengen -------------
// In GitLab heissen die Leute anders als in Jira. Zuordnung ueber das Feld
// gitlabUsername am Teammitglied; aeltere Profile haben nur den MR-Link,
// aus dem der Username gelesen wird.
function personGitlabUsername(person) {
  if (person.gitlabUsername) return person.gitlabUsername;
  const match = String(person.gitlabMrUrl || '').match(/(?:author|assignee)_username=([^&]+)/);
  return match ? decodeURIComponent(match[1]) : '';
}

// Alle Autoren aus dem GitLab-Import, fuer die Auswahl.
function gitlabKnownAuthors() {
  if (!gitlabSyncData) return [];
  const map = new Map();
  for (const mr of [...(gitlabSyncData.open || []), ...(gitlabSyncData.merged || [])]) {
    if (mr.author && mr.author.username) map.set(mr.author.username, mr.author.name || mr.author.username);
  }
  return [...map].map(([username, name]) => ({ username, name })).sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

function normalizePersonName(value) {
  return String(value || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]+/g, ' ').trim();
}

// Vorschlag fuer die Auswahl: gleicher Name, sonst gleicher Vorname, wenn eindeutig.
function suggestGitlabUsername(person, authors = gitlabKnownAuthors()) {
  const full = normalizePersonName(person.name);
  const exact = authors.find(a => normalizePersonName(a.name) === full);
  if (exact) return exact.username;
  const firstName = full.split(' ')[0];
  const byFirst = authors.filter(a => normalizePersonName(a.name).split(' ')[0] === firstName);
  return byFirst.length === 1 ? byFirst[0].username : '';
}

function renderGitlabUserSelect(id, person) {
  const authors = gitlabKnownAuthors();
  const current = person ? personGitlabUsername(person) : '';
  const suggested = !current && person ? suggestGitlabUsername(person, authors) : '';
  const value = current || suggested;
  const options = authors.slice();
  if (current && !options.some(a => a.username === current)) options.unshift({ username: current, name: current });
  return `<select class="form-input" id="${id}">
    <option value="">— nicht zugeordnet —</option>
    ${options.map(a => `<option value="${esc(a.username)}" ${a.username === value ? 'selected' : ''}>${esc(a.name)} (@${esc(a.username)})${a.username === suggested ? ' · Vorschlag' : ''}</option>`).join('')}
  </select>`;
}

// Teammitglieder ohne GitLab-User, obwohl es MRs von unbekannten Autoren gibt.
function gitlabUnmappedCount() {
  if (!gitlabSyncData) return 0;
  const team = data.persons.filter(p => p.type !== 'kontakt');
  const mapped = new Set(team.map(personGitlabUsername).filter(Boolean));
  const unknownAuthors = new Set(gitlabOpenVisible().map(mr => mr.author && mr.author.username).filter(u => u && !mapped.has(u)));
  return unknownAuthors.size ? Math.min(unknownAuthors.size, team.filter(p => !personGitlabUsername(p)).length) : 0;
}

function openGitlabMappingForm() {
  const team = data.persons.filter(p => p.type !== 'kontakt').slice().sort(comparePersonsByName);
  document.getElementById('modal').innerHTML = `
    <div class="modal-header">
      <span class="modal-title">GitLab-User zuordnen</span>
      <button class="modal-close" onclick="closeOverlay()">&#x2715;</button>
    </div>
    <div class="modal-body">
      <p class="form-hint" style="margin-bottom:12px">In GitLab heißen die Leute anders als in Jira. Hier verknüpfst du sie einmal, dann hängen die Merge Requests an der richtigen Spalte. Vorschläge kommen aus gleichen Namen.</p>
      ${team.map(p => `<div class="form-group gl-map-row"><label class="form-label">${esc(p.name)}</label>${renderGitlabUserSelect(`glmap_${p.id}`, p)}</div>`).join('')}
      <button class="btn btn-primary" style="width:100%" onclick="saveGitlabMapping()">Speichern</button>
    </div>`;
  openOverlay();
}

function saveGitlabMapping() {
  for (const p of data.persons.filter(p => p.type !== 'kontakt')) {
    const el = document.getElementById(`glmap_${p.id}`);
    if (el) p.gitlabUsername = el.value;
  }
  saveData(data);
  closeOverlay();
  toast('GitLab-User zugeordnet');
  render();
}

function personOpenMrs(person) {
  const user = personGitlabUsername(person);
  if (!user) return [];
  return gitlabOpenVisible().filter(mr => mr.author && mr.author.username === user)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

// Jira-Keys im Titel oder Branch-Namen, z.B. "POL-401 SSO" oder "feature/pol-401-sso".
function gitlabMrKeys(mr) {
  const text = `${mr.title || ''} ${mr.sourceBranch || ''}`.toUpperCase();
  return new Set(text.match(/[A-Z][A-Z0-9]+-\d+/g) || []);
}

// Offene MRs zu einem Auftrag: Key des Auftrags oder eines seiner Tickets.
function workItemMrs(item) {
  if (typeof gitlabOpenVisible !== 'function' || !gitlabSyncData) return [];
  const keys = new Set([item.key, ...item.tickets.map(t => t.key)]);
  return gitlabOpenVisible().filter(mr => [...gitlabMrKeys(mr)].some(k => keys.has(k)));
}

const MR_ICON = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><circle cx="4" cy="3.5" r="1.8" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="4" cy="12.5" r="1.8" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="12" cy="12.5" r="1.8" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M4 5.3v5.4M12 10.7V7a2.5 2.5 0 0 0-2.5-2.5H7" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';

function renderMrChip(mr, options = {}) {
  const approvals = gitlabApprovalCount(mr);
  const stale = !mr.draft && !approvals && Date.parse(mr.createdAt) <= Date.now() - GITLAB_STALE_DAYS * 86400000;
  const tone = mr.draft ? 'is-draft' : approvals ? 'is-ok' : stale ? 'is-warn' : '';
  const state = mr.draft ? 'Draft' : approvals ? `${approvals} approval${approvals === 1 ? '' : 's'}` : 'ohne approval';
  const pipe = mr.pipeline === 'failed' ? ' · Pipeline rot' : '';
  const pipeState = { failed: 'rot', success: 'grün', running: 'läuft', pending: 'wartet' }[mr.pipeline] || '–';
  const url = esc(mr.url).replace(/"/g, '&quot;');
  return `<span class="tb-mr ${options.mini ? 'tb-mr-mini' : ''} ${tone} ${mr.pipeline === 'failed' ? 'is-failed' : ''}" role="link" tabindex="0" data-url="${url}"
    onclick="event.preventDefault();event.stopPropagation();openGitlabMr(this)"
    title="${esc(`MR ${mr.project}!${mr.iid}: ${mr.title}\nReview: ${state}\nPipeline: ${pipeState}\n${gitlabAgeLabel(mr.createdAt, 'offen seit')} · Klick öffnet GitLab`)}">${options.mini
      ? renderMrSegments(mr, approvals, stale)
      : `MR !${esc(mr.iid)} · ${esc(state)}${pipe ? ' · Pipeline <b>✕</b>' : ''}`}</span>`;
}

// Review und Pipeline immer beide, mit Wort davor — ein Haken allein waere
// mehrdeutig, und eine Angabe, die mal fehlt, mal da ist, liest keiner.
function renderMrSegments(mr, approvals, stale) {
  const review = mr.draft ? ['', 'Draft']
    : approvals ? ['ok', 'Review ✓']
    : [stale ? 'warn' : '', 'Review offen'];
  const pipeline = {
    success: ['ok', 'Pipeline ✓'], failed: ['bad', 'Pipeline ✕'],
    running: ['', 'Pipeline läuft'], pending: ['', 'Pipeline wartet'],
  }[mr.pipeline] || ['', 'Pipeline –'];
  return `${MR_ICON}<span class="tb-seg tb-seg-${review[0] || 'none'}">${review[1]}</span><span class="tb-seg tb-seg-${pipeline[0] || 'none'}">${pipeline[1]}</span>`;
}

// MRs einer Person, die zu keinem ihrer Auftraege passen.
function personLooseMrs(person, work) {
  const items = work ? [...work.active, ...work.waiting, ...work.next] : [];
  const keys = new Set(items.flatMap(i => [i.key, ...i.tickets.map(t => t.key)]));
  return personOpenMrs(person).filter(mr => ![...gitlabMrKeys(mr)].some(k => keys.has(k)));
}

function renderPersonMrCard(mr) {
  const approvals = gitlabApprovalCount(mr);
  return `
    <a class="tb-card tb-card-muted" href="${esc(mr.url)}" target="_blank" rel="noopener" title="In GitLab öffnen">
      <span class="tb-card-key">${esc(mr.project)}!${esc(mr.iid)}</span>
      <span class="tb-card-title">${esc(mr.title)}</span>
      <span class="tb-card-age">${approvals
        ? `<span class="badge badge-done">${approvals} approval${approvals === 1 ? '' : 's'}</span>`
        : '<span class="badge badge-concern">ohne approval</span>'} ${esc(gitlabAgeLabel(mr.createdAt, 'seit'))}</span>
    </a>`;
}

// Eine Zeile mit den naechsten Freeze-/Release-Terminen, fuer den Standup.
// Im Meeting-Fokus rechts oben: je Fix Version eine Kopfzeile, darunter
// Freeze/Release als Zeilen mit fester Spaltenbreite, damit auch bei
// langen Versionsnamen und schmalen Bildschirmen alles untereinander steht.
function renderUpcomingReleaseLine() {
  const groups = upcomingVersionGroups(2);
  if (!groups.length) return '';
  return `<div class="release-line mf-box">${groups.map(g => `
    <div class="rl-group">
      <div class="rl-head"><span class="rl-version">${esc(g.version || markerTitle(g.markers[0]))}</span>${g.open ? `<span class="rl-open">${g.open} ${g.open === 1 ? 'Auftrag' : 'Aufträge'} offen</span>` : ''}</div>
      ${g.markers.map(m => {
        const kind = MARKER_KINDS.find(k => k.val === markerKind(m));
        return `<div class="rl-row"><span class="release-line-pill" style="background:${esc(markerColor(m))}">${esc(kind && m.version ? (kind.val === 'freeze' ? 'Freeze' : kind.label) : markerTitle(m))}</span><span class="rl-date">${formatWeekdayShort(m.date)} ${formatDateShort(m.date)}</span><span class="rl-when">${markerWhen(m.date)}</span></div>`;
      }).join('')}
    </div>`).join('')}</div>`;
}
