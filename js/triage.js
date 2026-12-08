// ============================================================
// TRIAGE — "Braucht dich" als Posteingang, abzuarbeiten per Tastatur
// ============================================================
// Die Uebersicht zeigt oben alles, was gerade Aufmerksamkeit braucht, als
// eine Liste, sortiert nach Dringlichkeit. Signale entstehen beim Rendern
// aus den Daten (Jira-/GitLab-Snapshot, Todos, Blocker) — es gibt keinen
// Hintergrund-Push. Jeder Eintrag hat Farbe UND Zeichen (‼ / !) plus ein
// Kuerzel, Farbe allein reicht nicht.
//
// Abarbeiten:
//   - echte Todos (Frist, wartet) werden erledigt, verschoben, weitergegeben
//     oder urgiert — das aendert das Todo selbst. Ein weitergegebenes Todo
//     ("Warte auf ...") hat eine Frist; laeuft sie ab, steht es hier, man
//     erinnert die Person und drueckt u: Vermerk im Todo, neue Frist.
//   - Signale aus Jira/GitLab kann man nicht erledigen, nur ansehen:
//     "gesehen" blendet sie aus, bis sie schaerfer werden; "zurueckstellen"
//     bis zu einem Tag. Beides liegt in data.settings (id 'triage'), damit es
//     auf allen Geraeten gilt.

// Schwellen an einer Stelle. Tage sind Kalendertage, wie im Rest der Uebersicht.
const TRIAGE_RULES = {
  stillDays: 5,              // Ticket in Arbeit ohne Bewegung (Jira "updated")
  ageDays: 10,               // Auftrag so lange in Arbeit -> gelb (wie TB_AGE_WARN_DAYS im Teamboard)
  waitingDays: 5,            // Todo "Warte auf ..." ohne Frist: so lange ohne Rueckmeldung
  handoffWorkdays: 2,        // Weitergeben: Frist standardmaessig in x Werktagen
  urgeWorkdays: 2,           // Urgiert: naechste Erinnerung in x Werktagen
};

const TRIAGE_SETTING_ID = 'triage';
const TRIAGE_GLYPH = { danger: '‼', warn: '!' };
const TRIAGE_LABEL = {
  BLK: 'blockiert', WIP: 'parallel', REL: 'Release', MR: 'Review', CI: 'Pipeline',
  UNA: 'Approval', ALT: 'lange in Arbeit', STL: 'still', FRI: 'Frist', WRT: 'wartet',
};

let triageSelRef = null;
let triageShowHandled = false;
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

// Wie "scharf" ein Eintrag gerade ist. Gesehen bleibt gesehen, bis dieser
// Wert steigt: rot statt gelb, oder ein vierter Auftrag parallel.
function triageLevel(entry) {
  return (entry.tone === 'danger' ? 1000 : 0) + (entry.level || 0);
}

// Warum ein Eintrag gerade nicht im Posteingang steht, oder ''.
function triageHandledReason(entry) {
  if (entry.todoItem) return '';
  if (entry.taken) return entry.taken.status === 'waiting' ? `weitergegeben an ${personName(entry.taken.personId).split(' ')[0] || '…'}` : 'du kümmerst dich';
  const s = triageReadSetting();
  const until = s.snoozed && s.snoozed[entry.sourceRef];
  if (until && until > todayStr()) return `zurück ${formatWeekdayShort(until)} ${formatDateShort(until)}`;
  const seen = s.seen && s.seen[entry.sourceRef];
  if (seen && seen.level >= triageLevel(entry)) return 'gesehen';
  return '';
}

// --- Eintraege --------------------------------------------------------------
function waitingSince(item) {
  // Mit Frist ist das Datum die Frist, nicht der Beginn des Wartens.
  return [itemFieldChangedAt(item, 'status'), item.deadline ? '' : item.date, item.nudgedAt].filter(Boolean).sort().pop() || '';
}

function triageEntries() {
  const today = todayStr();
  const entries = needsYouEntries().map(e => ({ ...e }));
  const byRef = new Map(entries.map(e => [e.sourceRef, e]));

  // Jira: Auftraege lange in Arbeit, Tickets ohne Bewegung. Ein Eintrag pro
  // Auftrag und Person, damit sich nichts doppelt.
  for (const person of data.persons.filter(p => p.type !== 'kontakt').sort(comparePersonsByName)) {
    const work = personWorkItems(person);
    if (!work) continue;
    const first = person.name.split(' ')[0];
    for (const item of [...work.active, ...work.waiting]) {
      if (item.blockedSince) continue; // steht schon als Blocker drin
      const still = item.tickets
        .filter(t => t.statusCategory !== 'done' && t.updated)
        .map(t => ({ t, days: Math.max(0, daysBetween(String(t.updated).slice(0, 10), today) - 1) }))
        .filter(x => x.days >= TRIAGE_RULES.stillDays)
        .sort((a, b) => b.days - a.days);
      const old = item.state === 'active' && item.days >= TRIAGE_RULES.ageDays;
      if (!old && !still.length) continue;
      const stillText = still.map(x => `${x.t.key} ${x.days} T ohne Bewegung (${x.t.status})`).join(' · ');
      entries.push({
        tone: 'warn', code: old ? 'ALT' : 'STL', person, key: item.key, subject: item.title,
        sourceRef: `work:${person.id}:${item.key}`,
        title: old ? `${first}: seit ${item.days} Tagen in Arbeit` : `${first}: ${still[0].t.key} seit ${still[0].days} Tagen ohne Bewegung`,
        meta: [old ? `${item.status} · Schwelle ${TRIAGE_RULES.ageDays} Tage` : '', stillText, item.lastUpdate ? `„${item.lastUpdate.text}“` : ''].filter(Boolean).join(' · '),
        since: old ? item.since : String(still[0].t.updated).slice(0, 10),
        todoText: `${item.key}: mit ${first} schauen, wo es hängt`,
        href: jiraUrl(item.key), hrefTitle: 'In Jira öffnen',
      });
    }
  }

  // GitLab: rote Pipeline (an den Review-Eintrag haengen, wenn es den gibt),
  // gemerged ohne Approval.
  if (typeof gitlabOpenVisible === 'function' && gitlabSyncData) {
    for (const mr of gitlabOpenVisible().filter(m => !m.draft && m.pipeline === 'failed')) {
      const existing = byRef.get(`mr:${mr.url}`);
      if (existing) { existing.meta = [existing.meta, 'Pipeline rot'].filter(Boolean).join(' · '); continue; }
      const author = mr.author ? (data.persons.find(p => personGitlabUsername(p) === mr.author.username) || null) : null;
      entries.push({
        tone: 'warn', code: 'CI', person: author, sourceRef: `ci:${mr.url}`,
        title: 'Pipeline rot', key: `${mr.project}!${mr.iid}`, subject: mr.title,
        meta: mr.author ? `@${mr.author.name}` : '', since: mr.createdAt,
        todoText: `${mr.project}!${mr.iid}: rote Pipeline ansprechen (${mr.title})`,
        href: mr.url, hrefTitle: 'In GitLab öffnen',
      });
    }
    for (const mr of gitlabMergedRecently().filter(m => !gitlabApprovalCount(m))) {
      const author = mr.author ? (data.persons.find(p => personGitlabUsername(p) === mr.author.username) || null) : null;
      entries.push({
        tone: 'warn', code: 'UNA', person: author, sourceRef: `una:${mr.url}`,
        title: 'Gemerged ohne Approval', key: `${mr.project}!${mr.iid}`, subject: mr.title,
        meta: `${mr.mergedBy ? `gemerged von @${mr.mergedBy.name}` : ''}${mr.targetBranch ? ` nach ${mr.targetBranch}` : ''}`,
        since: mr.mergedAt,
        todoText: `${mr.project}!${mr.iid} ohne Approval gemerged — mit ${mr.author ? mr.author.name.split(' ')[0] : 'Autor'} klären`,
        href: mr.url, hrefTitle: 'In GitLab öffnen',
      });
    }
  }

  // Eigene Todos: harte Frist erreicht, oder zu lange auf jemanden gewartet.
  for (const item of data.items.filter(i => i.type === 'todo' && !i.deleted)) {
    const person = item.personId ? data.persons.find(p => p.id === item.personId) || null : null;
    if (item.status === 'todo' && item.deadline && item.date && item.date <= today) {
      entries.push({
        tone: 'danger', code: 'FRI', person, todoItem: item, sourceRef: `todo:${item.id}`,
        title: item.date === today ? 'Frist heute' : `Frist war ${formatWeekdayShort(item.date)} ${formatDateShort(item.date)}`,
        subject: item.text, meta: [person ? `@${person.name}` : '', previewText(item.notes)].filter(Boolean).join(' · '),
        since: item.date,
      });
    }
    if (item.status === 'waiting') {
      const who = person ? person.name.split(' ')[0] : '';
      const since = waitingSince(item);
      if (item.deadline && item.date) {
        // Mit Frist: erst wenn sie da ist.
        if (item.date > today) continue;
        entries.push({
          tone: 'danger', code: 'WRT', person, todoItem: item, sourceRef: `wait:${item.id}`,
          title: item.date === today ? `Läuft heute ab${who ? ` · liegt bei ${who}` : ''}` : `Abgelaufen ${formatWeekdayShort(item.date)} ${formatDateShort(item.date)}${who ? ` · liegt bei ${who}` : ''}`,
          subject: item.text, meta: previewText(item.notes), since,
        });
        continue;
      }
      const days = since ? Math.max(0, daysBetween(since, today) - 1) : 0;
      if (days < TRIAGE_RULES.waitingDays) continue;
      entries.push({
        tone: 'warn', code: 'WRT', person, todoItem: item, sourceRef: `wait:${item.id}`,
        title: `Wartest seit ${days} Tagen${who ? ` auf ${who}` : ''}`,
        subject: item.text, meta: previewText(item.notes), since,
      });
    }
  }

  // Codes fuer die Eintraege aus needsYouEntries nachtragen.
  const codeOf = ref => ({ blocked: 'BLK', wip: 'WIP', release: 'REL', mr: 'MR' }[ref.split(':')[0]] || '');
  for (const e of entries) {
    e.code = e.code || codeOf(e.sourceRef);
    e.taken = e.todoItem ? null : needsYouOpenTodo(e.sourceRef);
    e.handled = triageHandledReason(e);
    e.age = e.since ? Math.max(0, daysBetween(String(e.since).slice(0, 10), today) - 1) : null;
  }
  const rank = { danger: 2, warn: 1 };
  return entries.sort((a, b) => (rank[b.tone] - rank[a.tone]) || ((b.age ?? -1) - (a.age ?? -1)) || a.sourceRef.localeCompare(b.sourceRef));
}

function triageVisible(entries) {
  return entries.filter(e => triageShowHandled || !e.handled);
}

// --- Darstellung ------------------------------------------------------------
function triageAgeLabel(days) {
  if (days == null) return '';
  if (days === 0) return 'heute';
  if (days === 1) return '1 Tag';
  return `${days} Tage`;
}

// Was mit dem gewaehlten Eintrag geht, als Tasten-Hinweise.
function triageKeysFor(entry) {
  const keys = [['⏎', entry.todoItem ? 'öffnen' : entry.hrefTitle || 'öffnen']];
  if (entry.todoItem) {
    keys.push(['e', 'erledigt']);
    if (entry.code === 'WRT') keys.push(['u', 'urgiert']);
    else keys.push(['s', 'morgen']);
    keys.push(['d', 'weitergeben']);
  } else {
    keys.push(['e', 'gesehen'], ['s', 'morgen']);
    if (entry.todoText && !entry.taken) keys.push(['t', 'als Todo'], ['d', 'weitergeben']);
    if (entry.resolve) keys.push(['b', 'Blocker gelöst']);
  }
  if (entry.person && entry.person.type !== 'kontakt') keys.push(['n', '1:1-Punkt']);
  return keys;
}

function renderTriageRow(entry, selected) {
  const glyph = TRIAGE_GLYPH[entry.tone] || '·';
  const hints = selected
    ? `<div class="tg-hints">${triageKeysFor(entry).map(([k, t]) => `<span><kbd>${esc(k)}</kbd> ${esc(t)}</span>`).join('')}</div>`
    : '';
  return `
    <div class="tg-row is-${entry.tone}${selected ? ' is-sel' : ''}${entry.handled ? ' is-handled' : ''}" data-ref="${esc(entry.sourceRef)}"
      onclick="selectTriage(this.dataset.ref)" ondblclick="triageAction('open')">
      <span class="tg-sig" title="${esc(TRIAGE_LABEL[entry.code] || '')}"><span class="tg-glyph">${glyph}</span>${esc(entry.code)}</span>
      ${entry.person ? personAvatar(entry.person, 'sm') : '<span class="tg-noavatar"></span>'}
      <div class="tg-main">
        <div class="tg-title">${esc(entry.title)}${entry.key ? `<span class="ny-key">${esc(entry.key)}</span>` : ''}${entry.subject ? `<span class="tg-subject">${esc(entry.subject)}</span>` : ''}</div>
        ${entry.meta || entry.handled ? `<div class="tg-meta">${entry.handled ? `<span class="tg-handled">${esc(entry.handled)}</span>` : ''}${esc(entry.meta || '')}</div>` : ''}
        ${hints}
      </div>
      <span class="tg-age">${esc(triageAgeLabel(entry.age))}</span>
    </div>`;
}

function renderTriageCard() {
  const all = triageEntries();
  const open = all.filter(e => !e.handled);
  const visible = triageVisible(all);
  if (!visible.some(e => e.sourceRef === triageSelRef)) triageSelRef = visible.length ? visible[0].sourceRef : null;
  const handledCount = all.length - open.length;
  return `
    <div class="card tg-card" id="triageCard">
      <div class="card-header">
        <span class="card-title">Braucht dich${open.length ? ` <span class="review-due-section-count">${open.length}</span>` : ''}</span>
        <span class="tg-head-side">
          ${handledCount ? `<button class="tg-link" type="button" onclick="toggleTriageHandled()">${triageShowHandled ? 'erledigte ausblenden' : `${handledCount} erledigt`} <kbd>a</kbd></button>` : ''}
          <button class="tg-link" type="button" onclick="openTriageHelp()" title="Alle Tastenkürzel">Tastatur <kbd>?</kbd></button>
        </span>
      </div>
      ${visible.length
        ? `<div class="tg-list">${visible.map(e => renderTriageRow(e, e.sourceRef === triageSelRef)).join('')}</div>`
        : '<div class="tg-calm">Nichts braucht dich gerade.</div>'}
    </div>`;
}

// LED pro Person fuer den Teamfokus: schlimmster offener Eintrag, mit Zeichen.
function triagePersonLed(personId) {
  const mine = triageEntries().filter(e => !e.handled && e.person && e.person.id === personId);
  if (!mine.length) return '<span class="tg-led is-ok" title="Nichts offen">·</span>';
  const tone = mine.some(e => e.tone === 'danger') ? 'danger' : 'warn';
  const title = mine.map(e => `${TRIAGE_GLYPH[e.tone]} ${e.title}`).join('\n');
  return `<span class="tg-led is-${tone}" title="${esc(title)}">${TRIAGE_GLYPH[tone]} ${mine.length}</span>`;
}

// Nur den Posteingang neu zeichnen: schneller, und die Seite springt nicht.
function rerenderTriage() {
  const card = document.getElementById('triageCard');
  if (!card) return render();
  card.outerHTML = renderTriageCard();
  document.querySelector('.tg-row.is-sel')?.scrollIntoView({ block: 'nearest' });
}

function selectTriage(ref) {
  triageSelRef = ref;
  rerenderTriage();
}

function toggleTriageHandled() {
  triageShowHandled = !triageShowHandled;
  rerenderTriage();
}

// --- Aktionen ---------------------------------------------------------------
function triageSelected() {
  return triageVisible(triageEntries()).find(e => e.sourceRef === triageSelRef) || null;
}

function triageMove(delta) {
  const list = triageVisible(triageEntries());
  if (!list.length) return;
  const i = list.findIndex(e => e.sourceRef === triageSelRef);
  const next = delta === Infinity ? list.length - 1 : delta === -Infinity ? 0 : Math.max(0, Math.min(list.length - 1, i + delta));
  selectTriage(list[next].sourceRef);
}

// Nach einer Aktion steht die Auswahl auf dem naechsten Eintrag, wie in
// einem Mailprogramm.
function triageAdvanceFrom(ref) {
  const list = triageVisible(triageEntries());
  const before = list.findIndex(e => e.sourceRef === ref);
  return () => {
    const after = triageVisible(triageEntries());
    if (after.some(e => e.sourceRef === ref)) return;
    const next = after[Math.min(Math.max(before, 0), after.length - 1)];
    triageSelRef = next ? next.sourceRef : null;
  };
}

// saveData tauscht die Objekte in data aus: Rueckgaengig darf sich deshalb
// keine Objekte merken, nur Ids und die alten Feldwerte.
function triageRemember(label, restore) {
  triageUndo = { label, restore, ref: triageSelRef };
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

function triageAction(action) {
  const entry = triageSelected();
  if (!entry && action !== 'undo') return;
  const advance = entry ? triageAdvanceFrom(entry.sourceRef) : () => {};
  const done = msg => { advance(); saveData(data); if (msg) toast(msg); render(); };

  switch (action) {
    case 'open':
      if (entry.todoItem) return openEditItem(entry.todoItem.id);
      if (entry.href) {
        // Echter Link statt window.open: geht auch in eingebetteten Ansichten.
        const link = Object.assign(document.createElement('a'), { href: entry.href, target: '_blank', rel: 'noopener' });
        document.body.appendChild(link); link.click(); link.remove();
        return;
      }
      return toast('Kein Link für diesen Eintrag');

    case 'done': {
      if (entry.todoItem) {
        const item = entry.todoItem;
        triageRememberItem('erledigt', item, ['status']);
        item.status = 'done';
        return done('Erledigt · z macht es rückgängig');
      }
      const s = triageSetting();
      triageRememberSetting('gesehen', 'seen', entry.sourceRef);
      s.seen = { ...s.seen, [entry.sourceRef]: { level: triageLevel(entry), at: todayStr() } };
      return done('Gesehen · kommt wieder, wenn es schlimmer wird');
    }

    case 'snooze':
    case 'snoozeWeek': {
      const until = action === 'snoozeWeek' ? nextMondayISO() : nextWorkdayOnOrAfter(toISO(addDays(parseISO(todayStr()), 1)));
      if (entry.todoItem) {
        if (entry.code === 'WRT') return toast('Wartet auf jemanden: u für urgiert');
        const item = entry.todoItem;
        triageRememberItem('verschoben', item, ['date', 'month']);
        item.date = until; item.month = until.slice(0, 7);
        return done(`Auf ${formatWeekdayShort(until)} ${formatDateShort(until)} verschoben`);
      }
      const s = triageSetting();
      triageRememberSetting('zurückgestellt', 'snoozed', entry.sourceRef);
      s.snoozed = { ...s.snoozed, [entry.sourceRef]: until };
      return done(`Zurückgestellt bis ${formatWeekdayShort(until)} ${formatDateShort(until)}`);
    }

    case 'urge': {
      if (entry.code !== 'WRT') return;
      const item = entry.todoItem;
      triageRememberItem('urgiert', item, ['nudgedAt', 'notes', 'date', 'month']);
      const today = todayStr();
      item.nudgedAt = today;
      item.notes = [item.notes, `Urgiert ${formatDateShort(today)}`].filter(Boolean).join('\n');
      let next = '';
      if (item.deadline) {
        next = addWorkdaysISO(today, TRIAGE_RULES.urgeWorkdays);
        item.date = next; item.month = next.slice(0, 7);
      }
      return done(next ? `Urgiert · nächste Erinnerung ${formatWeekdayShort(next)} ${formatDateShort(next)}` : 'Urgiert · Wartezeit läuft neu');
    }

    case 'todo':
      if (!entry.todoText || entry.taken || entry.todoItem) return;
      addNeedsYouTodo(entry.sourceRef);
      advance(); render();
      return;

    case 'resolve':
      if (!entry.resolve) return;
      // Die Funktion steht als Aufruf-String am Eintrag (wie am Knopf).
      new Function(entry.resolve)();
      return;

    case 'handoff':
      return openTriageHandoff(entry);

    case 'note':
      if (!entry.person || entry.person.type === 'kontakt') return;
      openOneOnOnePointForm(entry.person.id);
      setTimeout(() => {
        const text = document.getElementById('oneOnOnePointText');
        if (text && !text.value) text.value = [entry.title, entry.key, entry.subject].filter(Boolean).join(' ');
        const link = document.getElementById('oneOnOnePointLink');
        if (link && entry.href) link.value = entry.href;
      }, 0);
      return;

    case 'undo': {
      if (!triageUndo) return toast('Nichts rückgängig zu machen');
      const { label, restore, ref } = triageUndo;
      triageUndo = null;
      restore();
      triageSelRef = ref;
      saveData(data);
      toast(`${label} rückgängig gemacht`);
      render();
      return;
    }
  }
}

// --- Weitergeben: Todo "Warte auf …" fuer eine Person ----------------------
// Bei einem eigenen Todo wird genau dieses Todo umgehaengt. Bei einem
// Signal entsteht ein neues Todo mit Bezug (sourceRef), damit der Eintrag
// im Posteingang als "weitergegeben an …" erledigt ist.
function openTriageHandoff(entry) {
  const item = entry.todoItem;
  if (!item && (!entry.todoText || entry.taken)) return;
  const people = data.persons.slice().sort((a, b) => (a.type === 'kontakt') - (b.type === 'kontakt') || comparePersonsByName(a, b));
  const preselect = item ? '' : (entry.person ? entry.person.id : '');
  document.getElementById('modal').innerHTML = `
    <div class="modal-header">
      <span class="modal-title">Weitergeben</span>
      <button class="modal-close" onclick="closeOverlay()">&#x2715;</button>
    </div>
    <div class="modal-body" onkeydown="if(event.key==='Enter'&&event.target.tagName!=='TEXTAREA'){event.preventDefault();saveTriageHandoff(${JSON.stringify(entry.sourceRef).replace(/"/g, '&quot;')})}">
      <div class="form-group">
        <label class="form-label" for="handoffPerson">An wen?</label>
        <select class="form-select" id="handoffPerson">
          <option value="">Person wählen…</option>
          ${people.map(p => `<option value="${p.id}" ${p.id === preselect ? 'selected' : ''}>${esc(p.name)}${p.type === 'kontakt' ? ' (Kontakt)' : ''}</option>`).join('')}
        </select>
      </div>
      <div class="form-group">
        <label class="form-label" for="handoffText">Was soll passieren?</label>
        <input class="form-input" id="handoffText" value="${esc(item ? item.text : entry.todoText)}">
      </div>
      <div class="form-group">
        <label class="form-label" for="handoffDate">Bis wann?</label>
        <input type="date" class="form-input" id="handoffDate" value="${addWorkdaysISO(todayStr(), TRIAGE_RULES.handoffWorkdays)}">
      </div>
      <div class="one-on-one-point-hint">Landet in „Meine Todos“ unter „Warte auf andere“. Läuft die Frist ab, steht es hier wieder — dann erinnern und <kbd>u</kbd> für urgiert.</div>
      <button class="btn btn-primary" style="width:100%" onclick="saveTriageHandoff(${JSON.stringify(entry.sourceRef).replace(/"/g, '&quot;')})">Weitergeben <kbd>⏎</kbd></button>
    </div>`;
  openOverlay();
  setTimeout(() => document.getElementById('handoffPerson')?.focus(), 0);
}

function saveTriageHandoff(sourceRef) {
  const entry = triageEntries().find(e => e.sourceRef === sourceRef);
  const personId = document.getElementById('handoffPerson').value;
  const text = document.getElementById('handoffText').value.trim();
  const due = document.getElementById('handoffDate').value || '';
  if (!entry) return closeOverlay();
  if (!personId) { toast('Person wählen'); document.getElementById('handoffPerson').focus(); return; }
  if (!text) { document.getElementById('handoffText').focus(); return; }
  const advance = triageAdvanceFrom(sourceRef);
  const today = todayStr();
  const who = personName(personId).split(' ')[0];
  if (entry.todoItem) {
    const item = entry.todoItem;
    triageRememberItem('weitergegeben', item, ['status', 'personId', 'text', 'date', 'month', 'nudgedAt', 'deadline']);
    Object.assign(item, { status: 'waiting', personId, text, date: due || today, month: (due || today).slice(0, 7), deadline: !!due, nudgedAt: today });
  } else {
    const item = {
      id: uid(), type: 'todo', status: 'waiting', text, personId, meetingId: null,
      date: due || today, month: (due || today).slice(0, 7), deadline: !!due, nudgedAt: today,
      notes: [entry.title, entry.href].filter(Boolean).join(' · ') || null, sourceRef,
    };
    data.items.push(item);
    triageRemember('weitergegeben', () => { data.items = data.items.filter(i => i.id !== item.id); });
  }
  advance();
  saveData(data);
  closeOverlay();
  toast(`An ${who} weitergegeben${due ? ` · Frist ${formatWeekdayShort(due)} ${formatDateShort(due)}` : ''}`);
  render();
}

// --- Hilfe --------------------------------------------------------------------
function openTriageHelp() {
  const rows = [
    ['j / k  oder  ↓ / ↑', 'nächster / vorheriger Eintrag'],
    ['g / G', 'erster / letzter Eintrag'],
    ['⏎', 'öffnen: Jira, GitLab oder das Todo'],
    ['e', 'erledigt (Todo) bzw. gesehen (Signal, kommt wieder wenn es schlimmer wird)'],
    ['s / S', 'auf morgen / nächsten Montag zurückstellen'],
    ['d', 'weitergeben: Todo „Warte auf …“ für eine Person'],
    ['t', 'als eigenes Todo für heute übernehmen'],
    ['u', 'urgiert (bei „wartet“): Vermerk im Todo, neue Frist'],
    ['n', 'Punkt fürs nächste 1:1 mit der Person'],
    ['b', 'Blocker als gelöst markieren'],
    ['z', 'letzte Aktion rückgängig'],
    ['a', 'erledigte und zurückgestellte einblenden'],
    ['1 – 9', 'Teamfokus: Arbeit der Person auf-/zuklappen'],
    ['Strg+K', 'Erfassen (wie bisher)'],
  ];
  const signals = Object.entries(TRIAGE_LABEL).map(([code, label]) => `<span class="tg-help-sig"><b>${code}</b> ${esc(label)}</span>`).join('');
  document.getElementById('modal').innerHTML = `
    <div class="modal-header">
      <span class="modal-title">Tastatur auf der Übersicht</span>
      <button class="modal-close" onclick="closeOverlay()">&#x2715;</button>
    </div>
    <div class="modal-body">
      <table class="tg-help">${rows.map(([k, t]) => `<tr><td><kbd>${esc(k)}</kbd></td><td>${esc(t)}</td></tr>`).join('')}</table>
      <div class="form-label" style="margin-top:14px">Zeichen</div>
      <div class="tg-help-sigs"><span class="tg-help-sig"><b class="tg-glyph is-danger">‼</b> heute kümmern</span><span class="tg-help-sig"><b class="tg-glyph is-warn">!</b> im Blick behalten</span>${signals}</div>
      <div class="one-on-one-point-hint" style="margin-top:12px">Schwellen: Ticket ${TRIAGE_RULES.stillDays} Tage ohne Bewegung, Auftrag ${TRIAGE_RULES.ageDays} Tage in Arbeit, Todo ${TRIAGE_RULES.waitingDays} Tage wartend, MR ${GITLAB_STALE_DAYS} Tage ohne Review, ab ${TB_WIP_LIMIT} Aufträgen parallel.</div>
    </div>`;
  openOverlay();
}

// --- Tastatur -----------------------------------------------------------------
function teamFocusPersonIds() {
  return [...document.querySelectorAll('.tf-card[data-person-id]')].map(c => c.dataset.personId);
}

document.addEventListener('keydown', e => {
  if (currentView !== 'reviews' || e.ctrlKey || e.metaKey || e.altKey) return;
  if (isTypingTarget(e.target) || isOverlayOpen()) return;
  const map = {
    j: () => triageMove(1), ArrowDown: () => triageMove(1),
    k: () => triageMove(-1), ArrowUp: () => triageMove(-1),
    g: () => triageMove(-Infinity), G: () => triageMove(Infinity),
    Enter: () => triageAction('open'),
    e: () => triageAction('done'),
    s: () => triageAction('snooze'), S: () => triageAction('snoozeWeek'),
    d: () => triageAction('handoff'),
    t: () => triageAction('todo'),
    u: () => triageAction('urge'),
    n: () => triageAction('note'),
    b: () => triageAction('resolve'),
    z: () => triageAction('undo'),
    a: () => toggleTriageHandled(),
    '?': () => openTriageHelp(),
  };
  if (/^[1-9]$/.test(e.key)) {
    const id = teamFocusPersonIds()[Number(e.key) - 1];
    if (!id) return;
    e.preventDefault();
    toggleTeamFocusCard(id);
    document.querySelector(`.tf-card[data-person-id="${id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    return;
  }
  // Pfeiltasten nur abfangen, wenn es einen Posteingang gibt — sonst scrollt die Seite.
  if (!map[e.key] || (e.key.startsWith('Arrow') && !document.querySelector('.tg-row'))) return;
  // Enter auf einem fokussierten Knopf gehoert dem Knopf.
  if (e.key === 'Enter' && e.target.closest && e.target.closest('button, a')) return;
  e.preventDefault();
  map[e.key]();
});
