// ============================================================
// UEBERSICHT — Posteingang, abzuarbeiten per Tastatur
// ============================================================
// Die Uebersicht ist eine einzige Liste in drei Gruppen:
//   Braucht dich      Signale aus Jira, GitLab und Blockern (das Team)
//   Heute dran        eigene Todos bis heute, harte Fristen zuerst
//   Warte auf andere  weitergegebene Todos; abgelaufene Frist = Signal
// Signale entstehen beim Zeichnen aus den Daten, es gibt keinen Push.
// Farbe steht nie allein: ‼ / ! plus ein Kuerzel (BLK, MR, …).
//
// Signale kann man nicht erledigen, nur ansehen: "gesehen" blendet sie aus,
// bis sie schaerfer werden, "zurueckstellen" bis zu einem Tag. Beides liegt
// in data.settings (id 'triage') und gilt damit auf allen Geraeten.
// Todos sind echte Todos: erledigen, verschieben, weitergeben, urgieren.

// Schwellen an einer Stelle. Tage sind Kalendertage.
const TRIAGE_RULES = {
  stillDays: 5,       // Ticket in Arbeit ohne Bewegung (Jira "updated")
  ageDays: 10,        // Auftrag so lange in Arbeit (wie TB_AGE_WARN_DAYS im Teamboard)
  waitingDays: 5,     // "Warte auf …" ohne Frist: so lange ohne Rueckmeldung
  urgeWorkdays: 2,    // Urgiert: naechste Erinnerung in x Werktagen
};

const TRIAGE_SETTING_ID = 'triage';
const TRIAGE_GLYPH = { danger: '‼', warn: '!' };
const TRIAGE_LABEL = {
  BLK: 'blockiert', WIP: 'zu viele parallele Aufträge', REL: 'Freeze oder Release vorbei', FRZ: 'Freeze naht', MR: 'Review fehlt', CI: 'Pipeline rot',
  UNA: 'ohne Approval gemerged', ALT: 'lange in Arbeit', STL: 'ohne Bewegung', FRI: 'harte Frist', WRT: 'wartet / Frist abgelaufen',
};

let triageSelRef = null;
let triageShowHandled = false;
let triageShowAllSignals = false;
const TRIAGE_TOP = 5;

function toggleTriageAllSignals() {
  triageShowAllSignals = !triageShowAllSignals;
  rerenderTriage();
}
let triageUndo = null;

// --- Zustand (gesehen / zurueckgestellt) ---------------------------------
function triageSetting() {
  let s = (data.settings || []).find(x => x.id === TRIAGE_SETTING_ID);
  if (!s) {
    s = { id: TRIAGE_SETTING_ID, seen: {}, snoozed: {} };
    (data.settings = data.settings || []).push(s);
  }
  s.seen = s.seen || {};
  s.snoozed = s.snoozed || {};
  return s;
}

function triageReadSetting() {
  return (data.settings || []).find(x => x.id === TRIAGE_SETTING_ID) || { seen: {}, snoozed: {} };
}

// Gesehen bleibt gesehen, bis dieser Wert steigt: eskaliert (doppelte Schwelle), oder ein
// vierter Auftrag parallel.
function triageLevel(entry) {
  return (entry.tone === 'danger' || entry.escalated ? 1000 : 0) + (entry.level || 0);
}

// Wann ein gesehenes Signal wiederkommt: der Tag, an dem es "schlimmer"
// wird (gelb -> rot bei doppelter Schwelle, Blocker jede Woche). WIP haengt
// an der Zahl der Auftraege, nicht am Datum.
const TRIAGE_DOUBLED = () => ({ ALT: 2 * TRIAGE_RULES.ageDays, STL: 2 * TRIAGE_RULES.stillDays, MR: 2 * GITLAB_STALE_DAYS, CI: 3 });

function blockedLevelOn(since, iso) {
  return Math.floor(Math.max(0, workdaysBetween(since, iso) - 1) / 5);
}

function triageReturnInfo(entry) {
  const since = entry.since ? String(entry.since).slice(0, 10) : '';
  if (entry.code === 'WIP') return { date: '', text: 'bei einem weiteren Auftrag parallel' };
  if (entry.code === 'BLK' && since) {
    const level = blockedLevelOn(since, todayStr());
    let d = parseISO(todayStr());
    for (let i = 0; i < 40; i++) {
      d = addDays(d, 1);
      if (blockedLevelOn(since, toISO(d)) > level) return { date: toISO(d), text: 'wenn es eine weitere Woche blockiert ist' };
    }
  }
  const doubled = TRIAGE_DOUBLED()[entry.code];
  if (doubled && since && !entry.escalated) {
    const date = toISO(addDays(parseISO(since), doubled));
    const what = { ALT: `${doubled} Tage in Arbeit`, STL: `${doubled} Tage ohne Bewegung`, MR: `${doubled} Tage ohne Review`, CI: `${doubled} Tage rote Pipeline` }[entry.code];
    return { date, text: `dann ${what}` };
  }
  return null;
}

function triageWorseHint(entry) {
  const r = triageReturnInfo(entry);
  if (!r) return 'Gesehen · kommt nicht wieder, solange es so bleibt (S stellt auf ein Datum zurück)';
  return r.date ? `Gesehen · kommt wieder ${dayLabel(r.date)}, ${r.text}` : `Gesehen · kommt wieder ${r.text}`;
}

function triageHandledReason(entry) {
  if (entry.kind !== 'signal') return '';
  if (entry.taken) {
    return entry.taken.status === 'waiting'
      ? `weitergegeben an ${(personName(entry.taken.personId) || '…').split(' ')[0]}`
      : 'du kümmerst dich';
  }
  const s = triageReadSetting();
  const until = s.snoozed && s.snoozed[entry.sourceRef];
  if (until && until > todayStr()) return `zurück ${formatWeekdayShort(until)} ${formatDateShort(until)}`;
  const seen = s.seen && s.seen[entry.sourceRef];
  if (seen && seen.level >= triageLevel(entry)) {
    const r = triageReturnInfo(entry);
    return r ? `gesehen · wieder ${r.date ? dayLabel(r.date) : r.text}` : 'gesehen · kommt nicht wieder';
  }
  return '';
}

// --- Hilfen -------------------------------------------------------------------
function itemFieldChangedAt(item, field) {
  const at = item && item._syncFields && item._syncFields[field] && item._syncFields[field].changedAt;
  return at ? String(at).slice(0, 10) : '';
}

// Mit Frist ist das Datum die Frist, nicht der Beginn des Wartens.
function waitingSince(item) {
  return [itemFieldChangedAt(item, 'status'), item.deadline ? '' : item.date, item.nudgedAt].filter(Boolean).sort().pop() || '';
}

function daysSinceISO(iso, today = todayStr()) {
  return iso ? Math.max(0, daysBetween(String(iso).slice(0, 10), today) - 1) : null;
}

function addWorkdaysISO(fromISO, n) {
  let d = parseISO(fromISO);
  for (let left = n; left > 0;) {
    d = addDays(d, 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) left--;
  }
  return toISO(d);
}

function nextMondayISO() {
  const d = parseISO(todayStr());
  d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7));
  return toISO(d);
}

function dayLabel(iso) {
  const today = todayStr();
  if (iso === today) return 'heute';
  if (iso === toISO(addDays(parseISO(today), 1))) return 'morgen';
  return `${formatWeekdayShort(iso)} ${formatDateShort(iso)}`;
}

function gitlabPerson(user) {
  return user ? (data.persons.find(p => personGitlabUsername(p) === user.username) || null) : null;
}

// --- Signale (Braucht dich) ----------------------------------------------------
function triageSignals() {
  const today = todayStr();
  const entries = needsYouEntries().map(e => ({ ...e }));
  if (typeof releaseRadarSignals === 'function') entries.push(...releaseRadarSignals());
  const byRef = new Map(entries.map(e => [e.sourceRef, e]));

  // Jira: Auftrag lange in Arbeit, Tickets ohne Bewegung. Ein Eintrag pro
  // Auftrag und Person.
  for (const person of data.persons.filter(p => p.type !== 'kontakt').sort(comparePersonsByName)) {
    const work = personWorkItems(person);
    if (!work) continue;
    const first = person.name.split(' ')[0];
    for (const item of [...work.active, ...work.waiting]) {
      if (item.blockedSince) continue;
      const still = item.tickets
        .filter(t => t.statusCategory !== 'done' && t.updated)
        .map(t => ({ t, days: daysSinceISO(t.updated, today) }))
        .filter(x => x.days >= TRIAGE_RULES.stillDays)
        .sort((a, b) => b.days - a.days);
      const old = item.state === 'active' && item.days >= TRIAGE_RULES.ageDays;
      if (!old && !still.length) continue;
      entries.push({
        tone: 'warn', code: old ? 'ALT' : 'STL', person, key: item.key, subject: item.title,
        sourceRef: `work:${person.id}:${item.key}`,
        title: old ? `${first}: seit ${item.days} Tagen in Arbeit` : `${first}: ${still[0].t.key} seit ${still[0].days} Tagen ohne Bewegung`,
        meta: [old ? item.status : '', ...still.map(x => `${x.t.key} ${x.days} T still (${x.t.status})`),
          item.lastUpdate ? `„${item.lastUpdate.text}“` : ''].filter(Boolean).join(' · '),
        since: old ? item.since : String(still[0].t.updated).slice(0, 10),
        todoText: `${item.key} ${item.title} — mit ${first} schauen, wo es hängt`,
        href: jiraUrl(item.key), hrefTitle: 'Jira',
      });
    }
  }

  // GitLab: rote Pipeline (haengt am Review-Eintrag, wenn es den gibt),
  // gemerged ohne Approval.
  if (gitlabSyncData) {
    for (const mr of gitlabOpenVisible().filter(m => !m.draft && m.pipeline === 'failed')) {
      const existing = byRef.get(`mr:${mr.url}`);
      if (existing) { existing.meta = [existing.meta, 'Pipeline rot'].filter(Boolean).join(' · '); continue; }
      entries.push({
        tone: 'warn', code: 'CI', person: gitlabPerson(mr.author), sourceRef: `ci:${mr.url}`,
        title: 'Pipeline rot', key: `${mr.project}!${mr.iid}`, subject: mr.title,
        meta: mr.author ? `@${mr.author.name}` : '', since: mr.createdAt,
        todoText: `${mr.project}!${mr.iid} ${mr.title} — rote Pipeline ansprechen`,
        href: mr.url, hrefTitle: 'GitLab',
      });
    }
    for (const mr of gitlabMergedRecently().filter(m => !gitlabApprovalCount(m))) {
      entries.push({
        tone: 'warn', code: 'UNA', person: gitlabPerson(mr.author), sourceRef: `una:${mr.url}`,
        title: 'Ohne Approval gemerged', key: `${mr.project}!${mr.iid}`, subject: mr.title,
        meta: `${mr.mergedBy ? `von @${mr.mergedBy.name}` : ''}${mr.targetBranch ? ` nach ${mr.targetBranch}` : ''}`.trim(),
        since: mr.mergedAt,
        todoText: `${mr.project}!${mr.iid} ${mr.title} — ohne Approval gemerged, mit ${mr.author ? mr.author.name.split(' ')[0] : 'Autor'} klären`,
        href: mr.url, hrefTitle: 'GitLab',
      });
    }
  }

  const codeOf = ref => ({ blocked: 'BLK', wip: 'WIP', release: 'REL', mr: 'MR' }[ref.split(':')[0]] || '');
  for (const e of entries) {
    e.kind = 'signal';
    e.code = e.code || codeOf(e.sourceRef);
    e.taken = needsYouOpenTodo(e.sourceRef);
    e.age = daysSinceISO(e.since, today);
    // "Schlimmer" = was ein "gesehen" wieder aufhebt: eskaliert, wenn
    // es doppelt so lange liegt wie die Schwelle; ein Blocker steigt jede
    // weitere Woche; WIP mit jedem zusaetzlichen Auftrag (level aus needsYou).
    // Rot heisst "heute handeln": nur Blocker (und abgelaufene harte
    // Fristen bei den Todos). WIP und Fix Version sind gelb; wer doppelt so
    // lange liegt, eskaliert intern (gesehen hebt sich auf), bleibt aber gelb.
    if (e.code === 'WIP' || e.code === 'REL') e.tone = 'warn';
    const doubled = TRIAGE_DOUBLED()[e.code];
    if (e.tone === 'warn' && doubled && e.age != null && e.age >= doubled) e.escalated = true;
    if (e.code === 'BLK' && e.since) e.level = blockedLevelOn(e.since, today);
    e.handled = triageHandledReason(e);
    e.right = e.age == null ? '' : e.age === 0 ? 'heute' : e.age === 1 ? '1 Tag' : `${e.age} Tage`;
    if (e.hrefTitle === 'In Jira öffnen') e.hrefTitle = 'Jira';
    if (e.hrefTitle === 'In GitLab öffnen') e.hrefTitle = 'GitLab';
  }
  const rank = e => (e.tone === 'danger' ? 2 : e.tone === 'warn' ? 1 : 0) + (e.escalated ? 0.5 : 0);
  return entries.sort((a, b) => (rank(b) - rank(a)) || ((b.age ?? -1) - (a.age ?? -1)) || a.sourceRef.localeCompare(b.sourceRef));
}

// --- Todos (Heute dran, Warte auf andere) --------------------------------------
function todoEntry(item, today) {
  const person = item.personId ? data.persons.find(p => p.id === item.personId) || null : null;
  const meeting = item.meetingId ? data.meetings.find(m => m.id === item.meetingId) : null;
  const meta = [meeting ? meetingTitleText(meeting) : '', item.sourceRef ? 'aus „Braucht dich“' : '', previewText(item.notes)].filter(Boolean).join(' · ');
  const base = { item, person, sourceRef: `todo:${item.id}`, title: item.text, meta };
  if (item.status === 'waiting') {
    const since = waitingSince(item);
    const days = daysSinceISO(since, today) || 0;
    const due = item.deadline && item.date;
    const late = due && item.date <= today;
    const slow = !due && days >= TRIAGE_RULES.waitingDays;
    return {
      ...base, kind: 'waiting', code: late || slow ? 'WRT' : '', tone: late ? 'danger' : slow ? 'warn' : '',
      right: due ? (item.date < today ? `abgelaufen ${formatDateShort(item.date)}` : item.date === today ? 'läuft heute ab' : `bis ${dayLabel(item.date)}`)
        : since ? `wartet ${days === 0 ? 'seit heute' : days === 1 ? 'seit gestern' : `seit ${days} Tagen`}` : '',
      rightTone: late ? 'danger' : slow ? 'warn' : '',
    };
  }
  const due = item.deadline && item.date;
  const age = daysSinceISO(item.date, today) || 0;
  return {
    ...base, kind: 'todo', code: due ? 'FRI' : '', tone: due ? 'danger' : '',
    right: due ? (item.date === today ? 'Frist heute' : `Frist war ${dayLabel(item.date)}`) : age === 0 ? '' : age === 1 ? 'seit gestern' : `seit ${age} Tagen`,
    rightTone: due ? 'danger' : '',
  };
}

function overviewGroups() {
  const today = todayStr();
  const open = data.items.filter(i => i.type === 'todo' && !i.deleted && i.status !== 'done');
  const signals = triageSignals().filter(e => triageShowHandled || !e.handled);
  const todayItems = open.filter(i => i.status === 'todo' && i.date && i.date <= today)
    .sort((a, b) => (!!b.deadline - !!a.deadline) || a.date.localeCompare(b.date))
    .map(i => todoEntry(i, today));
  const rank = { danger: 2, warn: 1, '': 0 };
  const waiting = open.filter(i => i.status === 'waiting').map(i => todoEntry(i, today))
    .sort((a, b) => (rank[b.tone] - rank[a.tone]) || waitingSince(a.item).localeCompare(waitingSince(b.item)));
  const hidden = triageShowAllSignals ? 0 : Math.max(0, signals.length - TRIAGE_TOP);
  // Nichts brennt oder nichts faellig: zeigen, was als Naechstes dran waere.
  const calm = !signals.some(e => !e.handled) || !todayItems.length;
  const next = calm
    ? open.filter(i => i.status === 'todo' && (!i.date || i.date > today))
      .sort((a, b) => (!!b.deadline - !!a.deadline) || (a.date || '9999').localeCompare(b.date || '9999'))
      .slice(0, TRIAGE_TOP)
      .map(i => ({ ...todoEntry(i, today), right: i.date ? `${i.deadline ? 'Frist ' : ''}${dayLabel(i.date)}` : 'ohne Datum' }))
    : [];
  return [
    { id: 'signals', label: 'Braucht dich', entries: hidden ? signals.slice(0, TRIAGE_TOP) : signals, hidden, total: signals.length, empty: 'Nichts brennt.' },
    { id: 'today', label: 'Heute dran', entries: todayItems, empty: next.length ? '' : 'Nichts für heute.' },
    { id: 'next', label: 'Als Nächstes', entries: next, empty: '' },
    { id: 'waiting', label: 'Warte auf andere', entries: waiting, empty: '' },
  ];
}

function overviewEntries() {
  return overviewGroups().flatMap(g => g.entries);
}

// --- Darstellung ------------------------------------------------------------
function triageKeysFor(entry) {
  const keys = [];
  if (entry.kind === 'signal') {
    const inner = triageInnerTarget(entry);
    if (inner) keys.push(['⏎', inner]);
    if (entry.href) keys.push([inner ? '⇧⏎' : '⏎', entry.hrefTitle || 'Link']);
    keys.push(['e', 'gesehen'], ['s', 'morgen'], ['S', 'später…']);
    if (entry.todoText && !entry.taken) keys.push(['t', 'als Todo'], ['d', 'weitergeben']);
    if (entry.resolve) keys.push(['b', 'Blocker gelöst']);
  } else if (entry.kind === 'todo') {
    keys.push(['⏎', 'bearbeiten'], ['e', 'erledigt'], ['s', 'morgen'], ['S', 'später…'], ['d', 'weitergeben']);
  } else {
    keys.push(['⏎', 'bearbeiten'], ['e', 'erledigt'], ['n', 'nachhaken'], ['d', 'an jemand anderen']);
  }
  if (entry.person && entry.person.type !== 'kontakt') keys.push(['p', '1:1-Punkt']);
  // d und p brauchen die Erfassungszeile der Uebersicht.
  return triageInSheet() ? keys.filter(([k]) => k !== 'd' && k !== 'p') : keys;
}

function renderOverviewRow(entry, selected) {
  const glyph = TRIAGE_GLYPH[entry.tone] || '';
  const lead = entry.kind === 'signal'
    ? (entry.person ? personAvatar(entry.person, 'sm') : '<span class="ov-noavatar"></span>')
    : `<button class="ov-check" type="button" onclick="event.stopPropagation();toggleItem('${entry.item.id}')" title="Erledigt (e)">&#10003;</button>`;
  const chips = entry.kind !== 'signal' && entry.person
    ? `<span class="mt-chip">@${esc(entry.person.name.split(' ')[0])}</span>` : '';
  return `
    <div class="ov-row ${entry.tone ? 'is-' + entry.tone : ''}${selected ? ' is-sel' : ''}${entry.handled ? ' is-handled' : ''}" data-ref="${esc(entry.sourceRef)}"
      onclick="selectTriage(this.dataset.ref)" ondblclick="selectTriage(this.dataset.ref);triageAction('open')">
      <span class="ov-sig" title="${esc(TRIAGE_LABEL[entry.code] || '')}"><span class="ov-glyph">${glyph}</span><span class="ov-code">${esc(entry.code || '')}</span></span>
      ${lead}
      <div class="ov-main">
        <div class="ov-title">${esc(entry.title)}${entry.key ? `<span class="ny-key">${esc(entry.key)}</span>` : ''}${entry.subject ? `<span class="ov-subject">${esc(entry.subject)}</span>` : ''}${chips}</div>
        ${entry.meta || entry.handled ? `<div class="ov-meta">${entry.handled ? `<span class="ov-handled">${esc(entry.handled)}</span>` : ''}${esc(entry.meta || '')}</div>` : ''}
      </div>
      <span class="ov-right ${entry.rightTone ? 'is-' + entry.rightTone : ''}">${esc(entry.right || '')}</span>
      ${entry.item ? `<button class="ov-del" type="button" onclick="event.stopPropagation();deleteItemUndoable('${entry.item.id}')" title="Löschen (Entf)" aria-label="Löschen">&#x2715;</button>` : ''}
    </div>`;
}

function renderOverviewList() {
  const groups = overviewGroups();
  const flat = groups.flatMap(g => g.entries);
  if (!flat.some(e => e.sourceRef === triageSelRef)) triageSelRef = flat.length ? flat[0].sourceRef : null;
  const handledCount = triageSignals().filter(e => e.handled).length;
  const today = todayStr();
  const weekEnd = toISO(addDays(parseISO(today), 6));
  const open = data.items.filter(i => i.type === 'todo' && !i.deleted && i.status === 'todo');
  const thisWeek = open.filter(i => i.date > today && i.date <= weekEnd).length;
  const undated = open.filter(i => !i.date).length;
  return `
    <div class="card ov-inbox" id="overviewList">
      ${groups.map(g => {
        if (!g.entries.length && !g.empty) return '';
        const hot = g.entries.filter(e => e.tone === 'danger' && !e.handled).length;
        const count = g.total || g.entries.length;
        const side = g.id === 'signals'
          ? `${handledCount ? `<button class="ov-link" type="button" onclick="toggleTriageHandled()">${triageShowHandled ? 'gesehene ausblenden' : `${handledCount} gesehen`} <kbd>a</kbd></button>` : ''}
`
          : g.id === 'today'
            ? `<span class="ov-group-note">${thisWeek ? `diese Woche noch ${thisWeek}` : 'diese Woche sonst nichts'}${undated ? ` · ohne Datum ${undated}` : ''} · <button class="ov-link" type="button" onclick="navigate('overview')">alle Aufgaben →</button></span>`
            : '';
        return `
          <div class="ov-group">
            <div class="ov-group-head">
              <span class="ov-group-title">${esc(g.label)}${count ? ` <span class="ov-count ${hot ? 'is-hot' : ''}">${count}</span>` : ''}</span>
              <span class="ov-group-side">${side}</span>
            </div>
            ${g.entries.length ? g.entries.map(e => renderOverviewRow(e, e.sourceRef === triageSelRef)).join('') : `<div class="ov-empty">${esc(g.empty)}</div>`}
            ${g.hidden ? `<button type="button" class="ov-more" onclick="toggleTriageAllSignals()">+${g.hidden} weitere <kbd>+</kbd></button>`
              : g.id === 'signals' && triageShowAllSignals && g.entries.length > TRIAGE_TOP ? `<button type="button" class="ov-more" onclick="toggleTriageAllSignals()">nur die ersten ${TRIAGE_TOP} <kbd>+</kbd></button>` : ''}
          </div>`;
      }).join('')}
    </div>`;
}

// Signalpunkt pro Person: schlimmster offener Eintrag, mit Zeichen und Zahl.
function triagePersonLed(personId) {
  const mine = overviewEntries().filter(e => e.tone && !e.handled && e.person && e.person.id === personId);
  if (!mine.length) return '<span class="ov-led is-ok" title="Nichts offen">●</span>';
  const tone = mine.some(e => e.tone === 'danger') ? 'danger' : 'warn';
  const title = mine.map(e => `${TRIAGE_GLYPH[e.tone]} ${e.title}`).join('\n');
  return `<span class="ov-led is-${tone}" title="${esc(title)}">${TRIAGE_GLYPH[tone]} ${mine.length}</span>`;
}

// Nur die Liste neu zeichnen: schneller, und die Seite springt nicht.
function rerenderTriage({ groupJump = false, repeat = false } = {}) {
  const list = document.getElementById('overviewList');
  if (!list) return render();
  list.outerHTML = renderOverviewList();
  const status = document.getElementById('triageStatus');
  if (status) status.outerHTML = renderTriageStatus();
  const row = document.querySelector('#overviewList .ov-row.is-sel');
  if (!row) return;
  if (groupJump) {
    const heading = row.closest('.ov-group')?.querySelector('.ov-group-head');
    (heading || row).scrollIntoView({
      block: 'start',
      behavior: repeat || motionReduced() ? 'instant' : 'smooth',
    });
    return;
  }
  // Die klebende Tastenleiste kann bei schmalen Fenstern mehrzeilig sein.
  const bar = document.getElementById('triageStatus');
  row.style.scrollMarginBottom = `${(bar?.offsetHeight || 0) + 10}px`;
  row.scrollIntoView({ block: 'nearest', behavior: 'instant' });
}

// Gleiche Aktionen für Maus und Tastatur.
const TRIAGE_ACTION_KEYS = {
  '⏎': 'open', '⇧⏎': 'external', e: 'done', s: 'snooze', S: 'snoozePick',
  t: 'todo', d: 'handoff', b: 'resolve', n: 'urge', p: 'point',
};

function triageKeysHtml(entry) {
  return triageKeysFor(entry).map(([key, label]) => `<button type="button" class="ov-menu-item"
    onclick="triageAction('${TRIAGE_ACTION_KEYS[key]}')"><kbd>${esc(key)}</kbd>${esc(label)}</button>`).join('');
}

function triageStatusLabel(entry) {
  if (entry.kind === 'waiting') {
    if (entry.item.deadline && entry.tone === 'danger') return entry.item.date === todayStr() ? 'Frist heute' : 'Frist abgelaufen';
    return entry.tone === 'warn' ? 'Rückmeldung ausständig' : 'Warte auf Antwort';
  }
  const label = TRIAGE_LABEL[entry.code] || (entry.kind === 'todo' ? 'Todo' : 'Hinweis');
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function renderTriageStatus() {
  const entry = triageInSheet() ? null : overviewEntries().find(e => e.sourceRef === triageSelRef);
  return `<div class="ov-status" id="triageStatus">${entry
    ? `<span class="ov-status-what ${entry.tone ? 'is-' + entry.tone : ''}">${esc(triageStatusLabel(entry))}</span><span class="ov-status-acts">${triageKeysHtml(entry)}</span>`
    : '<span class="ov-status-acts"><span><kbd>j</kbd><kbd>k</kbd> wählen</span><span><kbd>?</kbd> alle Tasten</span></span>'}
    <span class="ov-status-sync">${renderMonthCloseAction()}${renderDashboardSyncButtons()}</span></div>`;
}

// Das Todo-Blatt (o) ist dieselbe Liste mit eigener Auswahl: alle Aktionen
// wirken dann dort.
let sheetSelRef = null;
function triageInSheet() {
  return typeof isSheetOpen === 'function' && isSheetOpen() && openSheetId === 'todos';
}
function triageList() {
  return triageInSheet() ? sheetTodoEntries() : overviewEntries();
}
function triageSel() {
  return triageInSheet() ? sheetSelRef : triageSelRef;
}
function setTriageSel(ref) {
  if (triageInSheet()) sheetSelRef = ref; else triageSelRef = ref;
}

function selectTriage(ref, options) {
  if (triageInSheet()) {
    sheetSelRef = ref;
    refreshOpenSheet();
    document.querySelector('.modal .ov-row.is-sel')?.scrollIntoView({ block: 'nearest' });
    return;
  }
  triageSelRef = ref;
  rerenderTriage(options);
}

function toggleTriageHandled() {
  triageShowHandled = !triageShowHandled;
  rerenderTriage();
}

// --- Aktionen ---------------------------------------------------------------
function triageSelected() {
  return triageList().find(e => e.sourceRef === triageSel()) || null;
}

function triageMoveGroup(delta, repeat = false) {
  const groups = overviewGroups().filter(g => g.entries.length);
  if (!groups.length) return;
  const index = groups.findIndex(g => g.entries.some(e => e.sourceRef === triageSelRef));
  const target = index < 0 ? 0 : (index + delta + groups.length) % groups.length;
  selectTriage(groups[target].entries[0].sourceRef, { groupJump: true, repeat });
}

function triageMove(delta) {
  const list = triageList();
  if (!list.length) return;
  const i = list.findIndex(e => e.sourceRef === triageSel());
  const next = delta === Infinity ? list.length - 1 : delta === -Infinity ? 0 : Math.max(0, Math.min(list.length - 1, i + delta));
  selectTriage(list[next].sourceRef);
}

// Nach einer Aktion steht die Auswahl auf dem naechsten Eintrag, wie in
// einem Mailprogramm.
function triageAdvanceFrom(ref) {
  const before = triageList().findIndex(e => e.sourceRef === ref);
  return () => {
    const after = triageList();
    const stays = after.find(e => e.sourceRef === ref);
    if (stays && !stays.handled) return;
    const rest = after.filter(e => e.sourceRef !== ref);
    const next = rest[Math.min(Math.max(before, 0), rest.length - 1)];
    setTriageSel(next ? next.sourceRef : null);
  };
}

// saveData tauscht die Objekte in data aus: Rueckgaengig merkt sich deshalb
// nur Ids und alte Feldwerte, keine Objekte.
function triageRemember(label, restore) {
  triageUndo = { label, restore, ref: triageSel() };
}

function triageRememberItem(label, item, fields) {
  const id = item.id;
  const prev = Object.fromEntries(fields.map(f => [f, item[f] ?? null]));
  triageRemember(label, () => {
    const current = data.items.find(i => i.id === id);
    if (current) Object.assign(current, prev);
  });
}

function triageRememberSetting(label, field, ref) {
  const prev = triageSetting()[field][ref];
  triageRemember(label, () => {
    const s = triageSetting();
    const next = { ...s[field] };
    if (prev === undefined) delete next[ref]; else next[ref] = prev;
    s[field] = next;
  });
}

function openExternal(href) {
  // Echter Link statt window.open: geht auch in eingebetteten Ansichten.
  const link = Object.assign(document.createElement('a'), { href, target: '_blank', rel: 'noopener' });
  document.body.appendChild(link);
  link.click();
  link.remove();
}

// Was Enter bei einem Signal in der App oeffnet (null = nur der Link).
function triageInnerTarget(entry) {
  if (entry.taken) return 'Todo';
  if (entry.radar) return 'Release-Radar';
  const pid = entry.person && entry.person.type !== 'kontakt' ? entry.person.id : null;
  if (!pid) return null;
  if (entry.key && findWorkItem(pid, entry.key)) return 'Details';
  if (entry.code === 'WIP') return 'Tickets';
  return null;
}

// Link eines Todos: erste URL in den Notizen, sonst ein Jira-Key im Text.
function triageItemLink(item) {
  if (!item) return null;
  const url = String(item.notes || '').match(/https?:\/\/\S+/);
  if (url) return url[0];
  const key = String(item.text || '').match(/\b[A-Z][A-Z0-9]+-\d+\b/);
  return key ? jiraUrl(key[0]) : null;
}

function triageAction(action) {
  if (action === 'undo') return triageUndoLast();
  const entry = triageSelected();
  if (!entry) return;
  const advance = triageAdvanceFrom(entry.sourceRef);
  const done = msg => { saveData(data); advance(); if (msg) toast(msg, 2400); render(); };
  const item = entry.item;

  switch (action) {
    // Enter oeffnet den Eintrag selbst (Notizen, Status), Shift+Enter den
    // Link nach draussen.
    case 'open': {
      if (triageInSheet()) overlayReturn = () => openSheet('todos');
      if (item) return openEditItem(item.id);
      const inner = triageInnerTarget(entry);
      const pid = entry.person && entry.person.id;
      if (inner === 'Todo') return openEditItem(entry.taken.id);
      if (inner === 'Release-Radar') return openSheet('release');
      if (inner === 'Details') return openWorkItemModal(pid, entry.key);
      if (inner === 'Tickets') { if (openOverviewPersonId !== pid) toggleOverviewPerson(pid); return; }
      if (entry.href) return openExternal(entry.href);
      return toast('Nichts zum Öffnen');
    }

    case 'external': {
      const href = entry.href || triageItemLink(item);
      if (href) return openExternal(href);
      return toast('Kein Link für diesen Eintrag');
    }

    case 'delete':
      if (!item) return toast('Nur Todos lassen sich löschen');
      return deleteItemUndoable(item.id, advance);

    case 'done':
      if (item) {
        triageRememberItem('erledigt', item, ['status']);
        item.status = 'done';
        return done('Erledigt · u macht es rückgängig');
      }
      triageRememberSetting('gesehen', 'seen', entry.sourceRef);
      triageSetting().seen = { ...triageSetting().seen, [entry.sourceRef]: { level: triageLevel(entry), at: todayStr() } };
      return done(triageWorseHint(entry));

    case 'snooze':
      return triageSnoozeTo(addWorkdaysISO(todayStr(), 1));

    case 'snoozePick':
      if (entry.kind === 'waiting') return toast('Wartet auf jemanden: u für urgiert');
      if (triageInSheet()) overlayReturn = () => openSheet('todos');
      return openTriageSnoozePicker(entry);

    case 'urge': {
      if (entry.kind !== 'waiting') return;
      triageRememberItem('urgiert', item, ['nudgedAt', 'notes', 'date', 'month']);
      const today = todayStr();
      item.nudgedAt = today;
      item.notes = [item.notes, `Urgiert ${formatDateShort(today)}`].filter(Boolean).join('\n');
      let next = '';
      if (item.deadline) {
        next = addWorkdaysISO(today, TRIAGE_RULES.urgeWorkdays);
        item.date = next; item.month = next.slice(0, 7);
      }
      return done(next ? `Urgiert · nächste Erinnerung ${dayLabel(next)}` : 'Urgiert · Wartezeit läuft neu');
    }

    case 'todo':
      if (entry.kind !== 'signal' || !entry.todoText || entry.taken) return;
      advance();
      addNeedsYouTodo(entry.sourceRef, entry);
      return;

    case 'resolve':
      if (entry.resolve) new Function(entry.resolve)();
      return;

    case 'handoff':
      if (item) return openQuickAdd('waiting', { text: `${item.text} `, editId: item.id });
      if (!entry.todoText || entry.taken) return;
      return openQuickAdd('waiting', {
        // Beim Blocker kann die blockierte Person meist nichts tun: dort keine Vorbelegung.
        text: `${entry.todoText} ${entry.person && entry.person.type !== 'kontakt' && entry.code !== 'BLK' ? `@${entry.person.name.split(' ')[0]} ` : ''}`,
        sourceRef: entry.sourceRef, link: [entry.title, entry.href].filter(Boolean).join(' · '),
      });

    case 'point':
      if (!entry.person || entry.person.type === 'kontakt') return openQuickAdd('point');
      return openQuickAdd('point', {
        text: `@${entry.person.name.split(' ')[0]} ${[entry.key, entry.subject || entry.title].filter(Boolean).join(' ')} `,
        link: entry.href || '',
      });
  }
}

// Zurueckstellen auf ein Datum: Todo wird verschoben, Signal ausgeblendet.
function triageSnoozeTo(until) {
  const entry = triageSelected();
  if (!entry || !until) return;
  if (entry.kind === 'waiting') return toast('Wartet auf jemanden: u für urgiert');
  const advance = triageAdvanceFrom(entry.sourceRef);
  const item = entry.item;
  if (item) {
    triageRememberItem('verschoben', item, ['date', 'month']);
    item.date = until; item.month = until.slice(0, 7);
  } else {
    triageRememberSetting('zurückgestellt', 'snoozed', entry.sourceRef);
    triageSetting().snoozed = { ...triageSetting().snoozed, [entry.sourceRef]: until };
  }
  saveData(data); advance();
  toast(`${item ? 'Verschoben auf' : 'Zurückgestellt bis'} ${dayLabel(until)} · u macht es rückgängig`, 2400);
  render();
}

function triageSnoozeOptions() {
  const today = todayStr();
  const plus = n => toISO(addDays(parseISO(today), n));
  return [
    ['morgen', addWorkdaysISO(today, 1)],
    ['Montag', nextMondayISO()],
    ['in 5 Tagen', plus(5)],
    ['in 7 Tagen', plus(7)],
    ['in 14 Tagen', plus(14)],
    ['in 30 Tagen', plus(30)],
  ];
}

function openTriageSnoozePicker(entry) {
  const opts = triageSnoozeOptions();
  document.getElementById('modal').innerHTML = `
    <div class="modal-header">
      <span class="modal-title">Zurückstellen bis …</span>
      <button class="modal-close" onclick="closeOverlay()">&#x2715;</button>
    </div>
    <div class="modal-body snooze-pick" id="snoozePick" tabindex="-1" onkeydown="onSnoozePickKey(event)">
      <div class="snooze-subject">${esc(entry.title || entry.item?.text || '')}</div>
      ${opts.map(([label, iso], i) => `
        <button type="button" class="snooze-opt" onclick="pickTriageSnooze('${iso}')">
          <kbd>${i + 1}</kbd><span class="snooze-label">${esc(label)}</span><span class="snooze-date">${esc(formatWeekdayShort(iso))} ${esc(formatDateShort(iso))}</span>
        </button>`).join('')}
      <label class="snooze-opt snooze-custom"><kbd>d</kbd><span class="snooze-label">Datum</span>
        <input type="date" class="form-input" id="snoozeDate" min="${toISO(addDays(parseISO(todayStr()), 1))}"
          onkeydown="if(event.key==='Enter'){event.preventDefault();event.stopPropagation();pickTriageSnooze(this.value)}"></label>
      <div class="one-on-one-point-hint">${entry.item ? 'Das Todo bekommt das neue Datum.' : 'Das Signal ist bis dahin ausgeblendet und kommt dann wieder, auch wenn sich nichts ändert.'}</div>
    </div>`;
  openOverlay();
  setTimeout(() => document.getElementById('snoozePick')?.focus(), 30);
}

function onSnoozePickKey(e) {
  if (e.target.id === 'snoozeDate') return;
  const opts = triageSnoozeOptions();
  const n = Number(e.key);
  // stopPropagation: sonst landet die Zahl nach dem Schliessen noch bei der
  // Team-Leiste (1-9).
  if (n >= 1 && n <= opts.length) { e.preventDefault(); e.stopPropagation(); pickTriageSnooze(opts[n - 1][1]); return; }
  if (e.key === 'd') { e.preventDefault(); e.stopPropagation(); document.getElementById('snoozeDate')?.focus(); }
}

function pickTriageSnooze(iso) {
  if (!iso) return;
  closeOverlay();
  triageSnoozeTo(iso);
}

// Loeschen ohne Rueckfrage: u holt das Todo zurueck (gleiche Id, der Sync
// ueberstimmt dann den Loeschvermerk).
function deleteItemUndoable(id, after) {
  const item = data.items.find(i => i.id === id);
  if (!item) return;
  const copy = JSON.parse(JSON.stringify(item));
  triageRemember('Löschen', () => {
    if (!data.items.some(i => i.id === copy.id)) data.items.push(copy);
  });
  data.items = data.items.filter(i => i.id !== id);
  saveData(data);
  if (after) after();
  toast('Gelöscht · u macht es rückgängig', 3000);
  render();
}

function triageUndoLast() {
  if (!triageUndo) return toast('Nichts rückgängig zu machen');
  const { label, restore, ref } = triageUndo;
  triageUndo = null;
  restore();
  setTriageSel(ref);
  saveData(data);
  toast(`${label} rückgängig gemacht`);
  render();
}

// --- Hilfe --------------------------------------------------------------------
function openTriageHelp() {
  const nav = [
    ['j / k   ↓ / ↑', 'nächster / vorheriger Eintrag'],
    ['J / K', 'Übersicht: nächste / vorherige Gruppe'],
    ['M', 'Übersicht: nächstes geplantes 1:1 öffnen'],
    ['g / G', 'erster / letzter Eintrag'],
    ['⏎', 'öffnen: Todo bzw. Auftrag mit Notizen und Verlauf'],
    ['⇧⏎', 'Jira bzw. GitLab im Browser'],
    ['1 – 9', 'Person im Team auf-/zuklappen (Tickets)'],
    ['v', 'Anwesenheit: wer ist wann da (␣ trägt ein, g heute)'],
    ['o', 'alle offenen Todos (ohne Seitenwechsel)'],
    ['q', 'Links: ⏎ bearbeiten, ⇧⏎ öffnen, J/K verschieben'],
    ['c', 'Team & Kontakte: tippen sucht, ⏎ legt an bzw. öffnet, ←/→ wechselt'],
    [',', 'Einstellungen: Theme, Backup, Import, Updates'],
    ['Tab', 'im Blatt: nächster Reiter'],
    ['m', 'Meetings: Liste, ⏎ öffnet, / sucht in allen'],
    ['r / i', 'Merge Requests / Impact & Focus'],
    ['z', 'Release-Radar: was vor dem Freeze noch offen ist, wer fehlt'],
    ['/', 'Suche (überall): ↑↓ wählen, ⏎ öffnen · im Blatt: diesen Reiter filtern'],
    ['?', 'diese Hilfe'],
  ];
  const act = [
    ['e', 'erledigt (Todo) · gesehen (Signal)'],
    ['s', 'auf morgen'],
    ['S', 'zurückstellen bis … (Montag, 5, 7, 14, 30 Tage, Datum)'],
    ['d', 'weitergeben: wird „Warte auf …“ mit Frist'],
    ['n', 'nachhaken (urgiert): Vermerk im Todo, neue Frist'],
    ['t', 'Auswahl (Signal) als eigenes Todo übernehmen'],
    ['p', 'Auswahl als 1:1-Punkt zur Person'],
    ['b', 'Blocker gelöst'],
    ['Entf / ⌫', 'Todo löschen (ohne Rückfrage, u holt es zurück)'],
    ['u', 'letzte Aktion rückgängig (undo)'],
    ['a', 'Ausgeblendetes zeigen (gesehene / zurückgestellte)'],
    ['+', '„Braucht dich“: alle statt der ersten 5'],
  ];
  const add = [
    ['␣', 'Leertaste startet jedes Erfassen, dann die Art:'],
    ...QA_MODES.map(m => [`␣ ${m.key}`, m.label]),
    ['␣ ␣', 'Todo (kurz)'],
    ['@lena', 'Person'], ['!fr  !12.12.  !+3', 'Datum'], ['!!fr', 'harte Frist'], ['w … !mi', 'Warte auf: Frist zum Nachhaken'],
    ['⇧⏎', 'speichern und Details (Notizen) erfassen'],
    ['Tab', 'im Feld: Art wechseln'], ['Strg+K', 'großes Erfassen wie bisher'],
  ];
  const tbl = rows => `<table class="ov-help">${rows.map(([k, t]) => `<tr><td><kbd>${esc(k)}</kbd></td><td>${esc(t)}</td></tr>`).join('')}</table>`;
  document.getElementById('modal').innerHTML = `
    <div class="modal-header">
      <span class="modal-title">Tastatur</span>
      <button class="modal-close" onclick="closeOverlay()">&#x2715;</button>
    </div>
    <div class="modal-body">
      <div class="one-on-one-point-hint" style="margin-bottom:12px">Jede Taste hat genau eine Bedeutung: Buchstaben wirken auf das Gewählte, Neues beginnt immer mit der <kbd>␣</kbd> Leertaste.</div>
      <div class="ov-help-cols">
        <div><div class="form-label">Bewegen</div>${tbl(nav)}<div class="form-label" style="margin-top:12px">Abarbeiten</div>${tbl(act)}</div>
        <div><div class="form-label">Weitere Reiter (Großbuchstaben)</div>${tbl([...PAGES.map(pg => [pg.key, (pg.title || pg.label) + (pg.full ? ' (ganze Seite)' : '')]), ['Esc', 'zurück zur Übersicht']])}
          <div class="form-label" style="margin-top:12px">Erfassen</div>${tbl(add)}
          <div class="form-label" style="margin-top:12px">Zeichen</div>
          <div class="ov-help-sigs"><span><b class="ov-glyph is-danger">‼</b> heute kümmern</span><span><b class="ov-glyph is-warn">!</b> im Blick</span>
          ${Object.entries(TRIAGE_LABEL).map(([c, l]) => `<span><b>${c}</b> ${esc(l)}</span>`).join('')}</div>
        </div>
      </div>
      <div class="one-on-one-point-hint" style="margin-top:12px">Schwellen: Ticket ${TRIAGE_RULES.stillDays} Tage ohne Bewegung · Auftrag ${TRIAGE_RULES.ageDays} Tage in Arbeit · „Warte auf“ ohne Frist ${TRIAGE_RULES.waitingDays} Tage · MR ${GITLAB_STALE_DAYS} Tage ohne Review · ab ${TB_WIP_LIMIT} Aufträgen parallel.</div>
    </div>`;
  openOverlay();
}

// --- Tastatur -----------------------------------------------------------------
const TRIAGE_SHEET_KEYS = ['j', 'k', 'g', 'G', 'ArrowDown', 'ArrowUp', 'Enter', 'e', 's', 'S', 'n', 'u', 'z', 'Delete', 'Backspace'];
document.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return;
  const inSheet = triageInSheet();
  if (inSheet) {
    if (!TRIAGE_SHEET_KEYS.includes(e.key)) return;
  } else if (currentView !== 'reviews' || isOverlayOpen()) return;
  // Erfassen laeuft ueber die Leertaste (quickadd.js): keine Taste hat zwei Bedeutungen.
  const map = {
    J: () => triageMoveGroup(1, e.repeat), K: () => triageMoveGroup(-1, e.repeat),
    M: openBriefMeeting,
    j: () => triageMove(1), ArrowDown: () => triageMove(1),
    k: () => triageMove(-1), ArrowUp: () => triageMove(-1),
    g: () => triageMove(-Infinity), G: () => triageMove(Infinity),
    u: () => triageAction('undo'),
    Delete: () => triageAction('delete'), Backspace: () => triageAction('delete'),
    a: () => toggleTriageHandled(),
    '+': () => toggleTriageAllSignals(),
    '?': () => openTriageHelp(),
  };
  if (/^[1-9]$/.test(e.key)) {
    const row = document.querySelectorAll('.ov-chip[data-person-id]')[Number(e.key) - 1];
    if (!row) return;
    e.preventDefault();
    toggleOverviewPerson(row.dataset.personId);
    return;
  }
  if ((e.key === 'Escape' || e.key === '0') && openOverviewPersonId) {
    e.preventDefault();
    toggleOverviewPerson(openOverviewPersonId);
    return;
  }
  if (e.key === 'Enter' && e.target.closest && e.target.closest('button, a')) return;
  const action = TRIAGE_ACTION_KEYS[e.key === 'Enter' ? (e.shiftKey ? '⇧⏎' : '⏎') : e.key];
  if (action) {
    e.preventDefault();
    if (action === 'point' && !triageSelected()) return toast('Nichts gewählt · neuer 1:1-Punkt: Leertaste, dann p');
    return triageAction(action);
  }
  if (!map[e.key] || (e.key.startsWith('Arrow') && !document.querySelector('.ov-row'))) return;
  e.preventDefault();
  map[e.key]();
});
