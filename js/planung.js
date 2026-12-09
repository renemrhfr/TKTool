// ============================================================
// PLANUNG / BLOCKS / TIMELINE
// ============================================================

// Es gibt nur noch zwei Sorten: Arbeit an einem Jira-Auftrag und
// Abwesenheit. Alte Bloecke mit typ projekt/incident zaehlen als Ticket.
const BLOCK_TYPES = [
  { val: 'ticket', label: 'Ticket' },
  { val: 'abwesenheit', label: 'Abwesenheit' },
];
// --- Date helpers ---
function parseISO(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}
function toISO(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}
function addDays(d, n) {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
}
function daysBetween(a, b) {
  const ms = parseISO(b) - parseISO(a);
  return Math.round(ms / 86400000) + 1;
}
function isWeekendDate(d) {
  const w = d.getDay();
  return w === 0 || w === 6;
}
function workdaysBetween(startISO, endISO) {
  if (!startISO || !endISO || endISO < startISO) return 0;
  let n = 0;
  let d = parseISO(startISO);
  const end = parseISO(endISO);
  while (d <= end) {
    if (!isWeekendDate(d)) n++;
    d = addDays(d, 1);
  }
  return n;
}
function monthOfDate(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}
function monthStart(m) {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo - 1, 1);
}
function monthEnd(m) {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo, 0);
}
function startOfWeek(d) {
  const r = new Date(d);
  const w = r.getDay();
  const diff = (w + 6) % 7;
  r.setDate(r.getDate() - diff);
  return r;
}
function formatMonthName(m) {
  const months = ['Jänner','Februar','März','April','Mai','Juni','Juli','August','September','Oktober','November','Dezember'];
  const [y, mo] = m.split('-');
  return months[parseInt(mo) - 1] + ' ' + y;
}

function personSupportInMonth(p, month) {
  return (p.supportMonate || []).includes(month);
}

function addWorkdays(startISO, n) {
  let d = parseISO(startISO);
  let left = n;
  while (left > 0) {
    d = addDays(d, 1);
    if (!isWeekendDate(d)) left--;
  }
  return toISO(d);
}

function nextWorkdayOnOrAfter(iso) {
  let d = parseISO(iso);
  while (isWeekendDate(d)) d = addDays(d, 1);
  return toISO(d);
}

// ============================================================
// PLANUNGSMODELL
// ============================================================
// Geplant wird pro Person und Auftrag: "X arbeitet an Auftrag A, ungefaehr
// von-bis". Gespeichert sind nur Person, Auftrag (jiraRef), die geschaetzte
// Spanne und ein manuelles Erledigt. Titel, Subtasks, Warten und
// Jira-Erledigt werden aus dem Snapshot abgeleitet — kopierte Zustaende
// muesste man von Hand nachziehen, und genau das war die Arbeit.

// Altlast aus der Zeit vor dem Posteingang: Block ohne Datum.
function isBlockParked(b) {
  return !b.start || !b.end;
}

function isAbsenceBlock(b) {
  return !!b && b.typ === 'abwesenheit';
}

function blockAuftragKey(b) {
  return b && b.jiraRef && !isAbsenceBlock(b) ? jiraAuftragKey(b.jiraRef) : '';
}

// absence | done | waiting | active | planned
//   done     manuell erledigt, oder der Auftrag ist in Jira erledigt
//   active   die Person hat laut Jira offene Arbeit am Auftrag
//   waiting  alles Offene der Person liegt in einem Uebergabe-Status
//   planned  Jira sagt nichts: noch nichts zugewiesen, kein Sync, alter Block
// Manuelles Erledigt ist endgueltig. Kommt danach neue Arbeit, taucht der
// Auftrag wieder im Posteingang auf, statt den alten Block wiederzubeleben.
function blockState(b) {
  if (isAbsenceBlock(b)) return 'absence';
  if (b.done) return 'done';
  const key = blockAuftragKey(b);
  if (!key) return 'planned';
  const auftrag = jiraTicketInfo(key);
  if (auftrag && auftrag.statusCategory === 'done') return 'done';
  const person = data.persons.find(p => p.id === b.personId);
  const open = person ? jiraPersonAuftragTickets(person, key) : null;
  if (!open || !open.length) return 'planned';
  return open.every(t => isJiraHandoverStatus(t.status)) ? 'waiting' : 'active';
}

// Haelt der Block die Person fest? Wartendes und Erledigtes nicht.
function blockStateBinds(state) {
  return state === 'active' || state === 'planned' || state === 'absence';
}

// Block mit angezeigter Spanne. Laeuft ein Auftrag laut Jira noch, obwohl die
// Schaetzung vorbei ist, waechst der Balken bis heute mit: das Ueberziehen ist
// eine Information, keine Aufgabe. Gespeichert bleibt die Schaetzung, damit
// man nach einem verspaeteten Sync einfach zurueckziehen kann.
function blockView(b) {
  const state = blockState(b);
  const today = todayStr();
  const overrun = state === 'active' && !isBlockParked(b) && b.end < today;
  return { ...b, state, plannedEnd: b.end, end: overrun ? today : b.end, overrun };
}

function blockDisplayLabel(b) {
  if (isAbsenceBlock(b)) return b.label || 'Abwesenheit';
  const key = blockAuftragKey(b);
  return (key && jiraSummaryForKey(key)) || b.label || key || 'Ticket';
}

// Die Bloecke, die jemanden tatsaechlich binden, mit angezeigter Spanne.
function workingPlanBlocks() {
  return (data.blocks || []).map(blockView).filter(v => blockStateBinds(v.state));
}

// Ab wann kann die Person etwas Neues anfangen? Nach dem Ende der letzten
// Arbeit, die sie bindet. Luecken dazwischen zaehlen bewusst nicht: das
// naechste Thema wird hinten angestellt, nicht in eine Woche gequetscht.
// Eine Abwesenheit, die direkt anschliesst, schiebt mit.
function personFreeFrom(personId) {
  const today = todayStr();
  const plan = workingPlanBlocks().filter(b => b.personId === personId && !isBlockParked(b));
  const lastWork = plan.filter(b => !isAbsenceBlock(b)).reduce((max, b) => (b.end > max ? b.end : max), '');
  let iso = lastWork >= today ? toISO(addDays(parseISO(lastWork), 1)) : today;
  const absences = plan.filter(isAbsenceBlock);
  for (let i = 0; i < 400; i++) {
    iso = nextWorkdayOnOrAfter(iso);
    const away = absences.find(a => a.start <= iso && a.end >= iso);
    if (!away) return iso;
    iso = toISO(addDays(parseISO(away.end), 1));
  }
  return iso;
}

// ============================================================
// UPDATES UND BLOCKER AM BLOCK
// ============================================================
// Was im Standup gesagt wird, gehoert zur Arbeit, nicht zum Termin: am Block
// haengt ein datiertes Log (updates) und ein Blockiert-Seit. So steht der
// Stand in der Planung und beim naechsten Standup wieder da, und man sieht,
// wie lange etwas schon haengt. Blockiert ist eine Aussage der Person, nicht
// ableitbar — deshalb gespeichert.
function blockUpdates(b) {
  return Array.isArray(b && b.updates) ? b.updates : [];
}

function isBlockBlocked(b) {
  return !!(b && b.blockedSince);
}

function removeBlockUpdate(blockId, updateId) {
  const b = data.blocks.find(x => x.id === blockId);
  if (!b) return;
  b.updates = blockUpdates(b).filter(u => u.id !== updateId);
  saveData(data);
  render();
}

// ============================================================
// PLANUNG VIEW
// ============================================================
function planungExtraPastWeeks() {
  return Math.max(0, parseInt(viewState.planungExtraPastWeeks || 0, 10) || 0);
}

function planungExtraFutureWeeks() {
  if (viewState.planungExtraFutureWeeks != null) return Math.max(0, Number(viewState.planungExtraFutureWeeks) || 0);
  try { return [1, 2, 4].includes(Number(localStorage.getItem('tktool-planung-weeks'))) ? Number(localStorage.getItem('tktool-planung-weeks')) - 1 : 0; } catch { return 0; }
}

function planungWeekOffset() {
  return parseInt(viewState.planungWeekOffset || 0, 10) || 0;
}

function navigateToPlanungBlock(blockId) {
  const block = (data.blocks || []).find(candidate => candidate.id === blockId);
  if (!block || isBlockParked(block)) {
    navigate('planung');
    return;
  }

  const today = todayStr();
  const anchor = block.start > today ? block.start : block.end < today ? block.end : today;
  const currentWeek = startOfWeek(parseISO(today));
  const targetWeek = startOfWeek(parseISO(anchor));
  const weekOffset = Math.round((targetWeek - currentWeek) / (7 * 86400000));

  navigate('planung', {
    planungWeekOffset: weekOffset,
    planungHighlightBlockId: blockId,
    planungHideHandover: false,
  });
  setTimeout(() => highlightPlanungBlock(blockId), 0);
}

function highlightPlanungBlock(blockId) {
  const target = Array.from(document.querySelectorAll('#planung-timeline .tl-block'))
    .find(element => element.dataset.blockId === blockId);
  if (!target) return;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  target.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center', inline: 'nearest' });
  setTimeout(() => {
    target.classList.remove('tl-block-highlight');
    if (viewState.planungHighlightBlockId === blockId) delete viewState.planungHighlightBlockId;
  }, reducedMotion ? 1200 : 2200);
}

function planungWindow() {
  // Default window: current week, with optional extension controls
  const today = parseISO(todayStr());
  const baseStart = addDays(startOfWeek(today), planungWeekOffset() * 7);
  const start = addDays(baseStart, -7 * planungExtraPastWeeks());
  const end = addDays(baseStart, 6 + 7 * planungExtraFutureWeeks());
  return { start: toISO(start), end: toISO(end) };
}

function planungSupportMonth() {
  const { start, end } = planungWindow();
  const mid = addDays(parseISO(start), Math.floor(daysBetween(start, end) / 2));
  return monthOfDate(mid);
}

function planSpanFor(personId, weeks, fromISO) {
  const start = fromISO ? nextWorkdayOnOrAfter(fromISO) : personFreeFrom(personId);
  return { start, end: addWorkdays(start, Math.max(1, weeks * 5) - 1) };
}

function restorePlanungSearchFocus() {
  if (!pendingPlanungSearchSelection) return;
  const input = document.getElementById('planungSearchInput');
  if (!input) { pendingPlanungSearchSelection = null; return; }
  const selection = pendingPlanungSearchSelection;
  pendingPlanungSearchSelection = null;
  input.focus({ preventScroll: true });
  input.setSelectionRange(selection.start, selection.end);
}

function planungHideHandover() {
  if (typeof viewState.planungHideHandover === 'boolean') return viewState.planungHideHandover;
  try { return localStorage.getItem('tktool-planung-work-only') !== '0'; } catch { return true; }
}

function addSupportMonthFromInput(personId) {
  const input = document.getElementById(`supportMonthInput-${personId}`);
  if (!input || !input.value) return;
  addSupportMonth(personId, input.value);
}

function addSupportMonth(personId, month) {
  const p = data.persons.find(p => p.id === personId);
  if (!p) return;
  if (!p.supportMonate) p.supportMonate = [];
  if (!p.supportMonate.includes(month)) {
    p.supportMonate.push(month);
    p.supportMonate.sort();
    saveData(data);
    render();
  }
}

function removeSupportMonth(personId, month) {
  const p = data.persons.find(p => p.id === personId);
  if (!p || !p.supportMonate) return;
  p.supportMonate = p.supportMonate.filter(m => m !== month);
  saveData(data);
  render();
}

// ============================================================
// BLOCK CRUD
// ============================================================
function openBlockForm(blockId, prefillPersonId, prefillStart, prefillEnd) {
  document.getElementById('overlay').classList.toggle('overlay-drawer', currentView === 'planung');
  const b = blockId ? data.blocks.find(x => x.id === blockId) : null;
  const personId = b ? b.personId : (prefillPersonId || '');
  const personOpts = data.persons.filter(p => p.type !== 'kontakt')
    .map(p => `<option value="${p.id}" ${personId === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('');

  const typ = b && isAbsenceBlock(b) ? 'abwesenheit' : 'ticket';
  // Neu ohne Datum aus der Timeline: hinten anstellen, eine Woche.
  const suggested = !b && !prefillStart && personId ? planSpanFor(personId, 1) : null;
  const start = b ? (b.start || '') : (prefillStart || (suggested ? suggested.start : todayStr()));
  const end = b ? (b.end || '') : (prefillEnd || (suggested ? suggested.end : addWorkdays(start, 4)));
  const view = b ? blockView(b) : null;
  const jiraDone = !!(view && view.state === 'done' && !b.done);
  const auftragKey = b ? blockAuftragKey(b) : '';
  document.getElementById('modal').innerHTML = `
    <div class="modal-header">
      <span class="modal-title">${b ? 'Block bearbeiten' : 'Neuer Block'}</span>
      <button class="modal-close" onclick="closeOverlay()">&#x2715;</button>
    </div>
    <div class="modal-body" data-block-new="${b ? '' : '1'}" data-dates-touched="${b || prefillStart ? '1' : ''}">
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Person</label>
          <select class="form-select" id="blockPerson" onchange="onBlockPersonChange()">
            <option value="">Person wählen...</option>
            ${personOpts}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Typ</label>
          <select class="form-select" id="blockTyp" onchange="onBlockTypChange()">
            ${BLOCK_TYPES.map(t => `<option value="${t.val}" ${typ === t.val ? 'selected' : ''}>${t.label}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="form-group" id="blockTicketGroup" ${typ === 'abwesenheit' ? 'hidden' : ''}>
        <label class="form-label" style="display:flex;justify-content:space-between;align-items:baseline">
          Jira-Auftrag
          <a id="blockJiraLink" class="jira-link" target="_blank" rel="noopener" href="${auftragKey && jiraUrl(auftragKey) ? esc(jiraUrl(auftragKey)) : '#'}" ${auftragKey && jiraUrl(auftragKey) ? '' : 'hidden'}>öffnen ↗</a>
        </label>
        <input class="form-input" id="blockJira" list="blockJiraSuggest" autocomplete="off" autofocus
          value="${esc(auftragKey || (b && b.jiraRef) || '')}" placeholder="TK-1234 — ein Subtask-Key wird zu seinem Auftrag"
          oninput="onBlockJiraInput(this.value)">
        <datalist id="blockJiraSuggest">
          ${jiraAuftragPool().map(t => `<option value="${esc(t.key)}" label="${esc(t.summary)}">${esc(t.summary)}</option>`).join('')}
        </datalist>
        <div class="form-hint" id="blockJiraHint">${esc(blockJiraHintText(auftragKey || (b && b.jiraRef) || '', b))}</div>
      </div>
      <div class="form-group" id="blockLabelGroup" ${typ === 'abwesenheit' ? '' : 'hidden'}>
        <label class="form-label">Bezeichnung</label>
        <input class="form-input" id="blockLabel" value="${b && isAbsenceBlock(b) ? esc(b.label || '') : ''}" placeholder="z.B. Urlaub, Schulung">
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Start</label>
          <input type="date" class="form-input" id="blockStart" value="${start}" oninput="markBlockDatesTouched()">
        </div>
        <div class="form-group">
          <label class="form-label">Ende ${typ === 'abwesenheit' ? '' : '(geschätzt)'}</label>
          <input type="date" class="form-input" id="blockEnd" value="${end}" oninput="markBlockDatesTouched()">
        </div>
      </div>
      <div class="form-group block-duration">
        <span class="form-hint">Dauer ab Start:</span>
        ${[1, 2, 3, 4, 6].map(n => `<button type="button" class="filter-btn" onclick="setBlockDurationWeeks(${n})">${n} W</button>`).join('')}
      </div>
      ${view && view.overrun ? `<div class="form-hint">Läuft über: laut Jira noch offen (Stand: ${esc(jiraSyncAgeLabel() || 'unbekannt')}), der Balken reicht deshalb bis heute. Ist es in Wahrheit schon fertig, „Erledigt“ anhaken und das Ende aufs echte Datum setzen.</div>` : ''}
      <div class="form-row" id="blockDoneGroup" ${typ === 'abwesenheit' ? 'hidden' : ''}>
        <label class="form-label" style="display:flex;align-items:center;gap:8px">
          <input type="checkbox" id="blockDone" ${(b && b.done) || jiraDone ? 'checked' : ''} ${jiraDone ? 'disabled' : ''}>
          <span>Erledigt${jiraDone ? ' — laut Jira' : ''}</span>
        </label>
        <label class="form-label" style="display:flex;align-items:center;gap:8px">
          <input type="checkbox" id="blockBlocked" ${b && isBlockBlocked(b) ? 'checked' : ''}>
          <span>Blockiert${b && isBlockBlocked(b) ? ` seit ${formatDate(b.blockedSince)}` : ''}</span>
        </label>
      </div>
      ${b && blockUpdates(b).length ? `
        <div class="form-group">
          <label class="form-label">Updates</label>
          <div class="block-updates">
            ${blockUpdates(b).slice().reverse().map(u => `
              <div class="block-update"><span class="block-update-date">${formatDateShort(u.date)}</span><span>${esc(u.text)}</span></div>`).join('')}
          </div>
        </div>` : ''}
      <div class="form-group">
        <label class="form-label">Notiz</label>
        <textarea class="form-textarea" id="blockNotiz" rows="3">${b ? esc(b.notiz || '') : ''}</textarea>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-primary" style="flex:1;min-width:140px" onclick="saveBlock('${blockId || ''}')">Speichern</button>
        <button class="btn btn-secondary" onclick="closeOverlay()">Abbrechen</button>
        ${b ? `<button class="btn btn-danger" onclick="deleteBlock('${b.id}')">Löschen</button>` : ''}
      </div>
    </div>
  `;
  openOverlay();
}

// Was hinter der Eingabe steckt: Auftrag, Titel und ob schon geplant. Ein
// Subtask-Key wird hier sichtbar auf seinen Auftrag umgebogen.
function blockJiraHintText(val, block = null) {
  const raw = String(val || '').trim().toUpperCase();
  if (!raw) return jiraSyncData ? 'Aus der Liste wählen oder Key eintippen.' : 'Noch kein Jira-Stand — Key eintippen, Titel kommt mit dem nächsten Import.';
  const key = jiraAuftragKey(raw);
  const summary = jiraSummaryForKey(key);
  const parts = [];
  if (key !== raw) parts.push(`Subtask von ${key}`);
  parts.push(summary || (jiraSyncData ? 'nicht im Jira-Stand' : ''));
  const personId = document.getElementById('blockPerson')?.value || (block && block.personId);
  const other = personId && data.blocks.find(b => b.personId === personId && !b.done
    && (!block || b.id !== block.id) && blockAuftragKey(b) === key);
  if (other) parts.push(`hat schon einen Block (${formatDateShort(other.start || todayStr())}–${formatDateShort(other.end || todayStr())})`);
  return parts.filter(Boolean).join(' · ');
}

function onBlockTypChange() {
  const absence = document.getElementById('blockTyp').value === 'abwesenheit';
  document.getElementById('blockTicketGroup').hidden = absence;
  document.getElementById('blockLabelGroup').hidden = !absence;
  document.getElementById('blockDoneGroup').hidden = absence;
}

function markBlockDatesTouched() {
  const body = document.querySelector('#modal .modal-body');
  if (body) body.dataset.datesTouched = '1';
}

// Bei einem neuen Block ohne Datum aus der Timeline wandert der Vorschlag
// mit der Person mit — bis man selbst ein Datum anfasst.
function onBlockPersonChange() {
  const body = document.querySelector('#modal .modal-body');
  const personId = document.getElementById('blockPerson').value;
  if (body && body.dataset.blockNew && !body.dataset.datesTouched && personId) {
    const span = planSpanFor(personId, 1);
    document.getElementById('blockStart').value = span.start;
    document.getElementById('blockEnd').value = span.end;
  }
  const hint = document.getElementById('blockJiraHint');
  if (hint) hint.textContent = blockJiraHintText(document.getElementById('blockJira').value);
}

function setBlockDurationWeeks(weeks) {
  const startEl = document.getElementById('blockStart');
  const endEl = document.getElementById('blockEnd');
  const start = nextWorkdayOnOrAfter(startEl.value || todayStr());
  startEl.value = start;
  endEl.value = addWorkdays(start, weeks * 5 - 1);
  markBlockDatesTouched();
}

function updateBlockJiraLink(val) {
  const a = document.getElementById('blockJiraLink');
  if (!a) return;
  const href = jiraUrl(jiraAuftragKey(val));
  a.hidden = !href;
  if (href) a.href = href;
}

function onBlockJiraInput(val) {
  updateBlockJiraLink(val);
  const hint = document.getElementById('blockJiraHint');
  if (hint) hint.textContent = blockJiraHintText(val);
}

function saveBlock(id) {
  const existing = id ? data.blocks.find(x => x.id === id) : null;
  if (id && !existing) return;
  const personId = document.getElementById('blockPerson').value;
  const typ = document.getElementById('blockTyp').value === 'abwesenheit' ? 'abwesenheit' : 'ticket';
  let start = document.getElementById('blockStart').value;
  let end = document.getElementById('blockEnd').value;
  const notiz = document.getElementById('blockNotiz').value.trim();
  const doneEl = document.getElementById('blockDone');
  // Ein von Jira abgeleitetes Erledigt ist kein manuelles — nicht speichern.
  const done = typ === 'ticket' && !!(doneEl && doneEl.checked && !doneEl.disabled);
  const blockedEl = document.getElementById('blockBlocked');
  const blocked = typ === 'ticket' && !!(blockedEl && blockedEl.checked);

  if (!personId) { toast('Person nötig'); return; }
  if (!start && !end) { toast('Start und Ende nötig'); return; }
  if (!start) start = end;
  if (!end) end = start;
  if (end < start) { const tmp = start; start = end; end = tmp; }

  let fields;
  if (typ === 'abwesenheit') {
    const label = document.getElementById('blockLabel').value.trim() || 'Abwesenheit';
    fields = { personId, typ, label, start, end, done: false, jiraRef: null, jiraSummary: null, notiz: notiz || null };
  } else {
    const raw = document.getElementById('blockJira').value.trim();
    const key = jiraAuftragKey(raw);
    // Ohne Jira gibt es keine Tickets mehr. Nur alte Bloecke ohne Key duerfen
    // so bleiben, damit man sie noch abschliessen kann.
    if (!key && !(existing && !existing.jiraRef && !isAbsenceBlock(existing))) { toast('Jira-Auftrag nötig'); return; }
    if (key && !done) {
      const dup = data.blocks.find(b => b.personId === personId && !b.done && b.id !== id && blockAuftragKey(b) === key);
      if (dup) { toast(`${key} hat für diese Person schon einen Block — den bitte verlängern`); return; }
    }
    const summary = key ? jiraSummaryForKey(key) : '';
    fields = {
      personId, typ, start, end, done, notiz: notiz || null,
      blockedSince: blocked ? ((existing && existing.blockedSince) || todayStr()) : null,
      jiraRef: key || null,
      jiraSummary: summary || (existing && existing.jiraSummary) || null,
      // Gespeichert nur als Rueckfall fuer die Anzeige ohne Jira-Stand.
      label: summary || (existing && blockAuftragKey(existing) === key && existing.label) || key || (existing && existing.label) || '',
    };
  }

  if (existing) Object.assign(existing, fields);
  else data.blocks.push({ id: uid(), ...fields });
  saveData(data);
  closeOverlay();
  toast(existing ? 'Block aktualisiert' : 'Block angelegt');
  render();
}

function deleteBlock(id) {
  if (!confirm('Block löschen?')) return;
  data.blocks = data.blocks.filter(b => b.id !== id);
  saveData(data);
  closeOverlay();
  render();
}

// Marker sind Code Freeze oder Release und gehoeren zu einer Fix Version.
// Darueber weiss das Teamboard, gegen welches Datum ein Auftrag laeuft.
// Alte Marker ohne Typ werden beim Bearbeiten einem Typ zugeordnet.
function openMarkerForm(markerId, prefillDate = '') {
  const m = markerId ? (data.markers || []).find(x => x.id === markerId) : null;
  const date = m ? m.date : (prefillDate || todayStr());
  const kind = m ? (markerKind(m) || (/freeze/i.test(m.label || '') ? 'freeze' : 'release')) : 'freeze';
  const version = m ? (m.version || '') : '';
  const versions = jiraKnownVersions();
  document.getElementById('modal').innerHTML = `
    <div class="modal-header">
      <span class="modal-title">${m ? 'Marker bearbeiten' : 'Neuer Marker'}</span>
      <button class="modal-close" onclick="closeOverlay()">&#x2715;</button>
    </div>
    <div class="modal-body">
      <div class="form-group">
        <label class="form-label">Art</label>
        <div class="filters marker-kind-toggle">
          ${MARKER_KINDS.map(k => `<label class="filter-btn ${k.val === kind ? 'active' : ''}"><input type="radio" name="markerKind" value="${k.val}" ${k.val === kind ? 'checked' : ''} hidden onchange="document.querySelectorAll('.marker-kind-toggle .filter-btn').forEach(el => el.classList.toggle('active', el.contains(this)))">${k.label}</label>`).join('')}
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">Fix Version</label>
        <input class="form-input" id="markerVersion" list="markerVersionList" value="${esc(version)}" placeholder="z.B. 26.4" autocomplete="off" autofocus>
        <datalist id="markerVersionList">${versions.map(v => `<option value="${esc(v.name)}">${v.releaseDate ? `Release laut Jira ${formatDate(v.releaseDate)}` : ''}</option>`).join('')}</datalist>
        <div class="form-hint">Tickets mit dieser Fix Version werden gegen dieses Datum geprüft.${versions.length ? '' : ' Nach dem nächsten Jira-Import stehen die Versionen zur Auswahl.'}</div>
      </div>
      <div class="form-group">
        <label class="form-label">Datum</label>
        <input type="date" class="form-input" id="markerDate" value="${date}">
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-primary" style="flex:1;min-width:140px" onclick="saveMarker('${markerId || ''}')">Speichern</button>
        <button class="btn btn-secondary" onclick="closeOverlay()">Abbrechen</button>
        ${m ? `<button class="btn btn-danger" onclick="deleteMarker('${m.id}')">Löschen</button>` : ''}
      </div>
    </div>
  `;
  openOverlay();
}

function saveMarker(id) {
  const version = document.getElementById('markerVersion').value.trim();
  const date = document.getElementById('markerDate').value;
  const kindInput = document.querySelector('input[name="markerKind"]:checked');
  const kind = kindInput ? kindInput.value : 'freeze';
  if (!date) { toast('Datum nötig'); return; }
  if (!version) { toast('Fix Version nötig'); return; }
  const label = `${MARKER_KINDS.find(k => k.val === kind).label} ${version}`;
  const color = MARKER_KINDS.find(k => k.val === kind).color;
  if (!data.markers) data.markers = [];
  if (id) {
    const m = data.markers.find(x => x.id === id);
    if (!m) return;
    Object.assign(m, { label, date, color, kind, version });
  } else {
    data.markers.push({ id: uid(), label, date, color, kind, version });
  }
  saveData(data);
  closeOverlay();
  toast(id ? 'Marker aktualisiert' : 'Marker angelegt');
  render();
}

function deleteMarker(id) {
  if (!confirm('Marker löschen?')) return;
  data.markers = (data.markers || []).filter(m => m.id !== id);
  saveData(data);
  closeOverlay();
  render();
}

// ============================================================
// EXPORT EXTENSIONS
// ============================================================
function exportMonthBlocks(month) {
  const ms = toISO(monthStart(month));
  const me = toISO(monthEnd(month));
  const blocks = data.blocks.filter(b => b.end >= ms && b.start <= me);
  if (!blocks.length) return '';
  // Group by person
  const byPerson = {};
  blocks.forEach(b => {
    (byPerson[b.personId] = byPerson[b.personId] || []).push(b);
  });
  let md = `## Kapazitätsplanung\n\n`;
  Object.keys(byPerson).forEach(pid => {
    const p = data.persons.find(x => x.id === pid);
    const name = p ? p.name : '(unbekannt)';
    md += `### ${name}\n`;
    byPerson[pid].sort((a, b) => a.start.localeCompare(b.start));
    byPerson[pid].forEach(b => {
      md += `- ${blockDisplayLabel(b)} · ${isAbsenceBlock(b) ? 'abwesenheit' : 'ticket'}`;
      if (blockAuftragKey(b)) md += ` · ${jiraMd(blockAuftragKey(b))}`;
      md += '\n';
    });
    md += '\n';
  });
  return md;
}

function exportPersonBlocks(personId, from, to, matchingBlocks) {
  const blocks = matchingBlocks || data.blocks.filter(b =>
    b.personId === personId
    && (!from || (b.end && b.end >= from))
    && (!to || (b.start && b.start <= to))
  );
  let md = `## Planungsblöcke (${blocks.length})\n\n`;
  if (blocks.length) {
    blocks.slice().sort((a, b) => (b.start || '').localeCompare(a.start || '')).forEach(b => {
      md += `- ${b.start && b.end ? `${formatDate(b.start)}–${formatDate(b.end)}` : 'ohne Zeitraum'} · ${blockDisplayLabel(b)} · ${isAbsenceBlock(b) ? 'abwesenheit' : 'ticket'}`;
      if (blockState(b) === 'done') md += ` · erledigt`;
      if (blockAuftragKey(b)) md += ` · ${jiraMd(blockAuftragKey(b))}`;
      md += '\n';
      blockUpdates(b).forEach(u => { md += `  - ${formatDate(u.date)}: ${u.text}\n`; });
    });
  } else {
    md += `_Keine Planungsblöcke im gewählten Zeitraum._\n`;
  }
  md += '\n';

  const p = data.persons.find(x => x.id === personId);
  const sup = (p && p.supportMonate)
    ? p.supportMonate.filter(month => (!from || month >= from.slice(0, 7)) && (!to || month <= to.slice(0, 7))).slice().sort()
    : [];
  if (sup.length) {
    md += `## Support-Rotation\n\n`;
    sup.forEach(m => { md += `- ${formatMonthName(m)}\n`; });
    md += '\n';
  }
  return md;
}

function waitingStatusCounts(tickets) {
  const counts = new Map();
  for (const ticket of tickets) counts.set(ticket.status, (counts.get(ticket.status) || 0) + 1);
  return [...counts].map(([status, count]) => `${status} ${count}`).join(' · ');
}

// Warteschlange: alle Tickets im Handover-Status (Review, QA …), nach
// Status gruppiert. War frueher ein Abschnitt im Planner.
function openWaitingQueue() {
  const tickets = jiraWaitingTickets();
  const groups = new Map();
  for (const t of tickets) {
    if (!groups.has(t.status)) groups.set(t.status, []);
    groups.get(t.status).push(t);
  }
  document.getElementById('modal').innerHTML = `
    <div class="modal-header">
      <span class="modal-title">Warteschlange · ${tickets.length} Tickets</span>
      <button class="modal-close" onclick="closeOverlay()" aria-label="Schließen">&#x2715;</button>
    </div>
    <div class="modal-body">
      <p class="queue-help">Tickets im Wartestatus, teamweit · Jira ${esc(jiraSyncAgeLabel() || 'kein Import')}${jiraSyncData?.truncated ? ' · Jira-Antwort unvollständig' : ''}</p>
      ${[...groups].map(([status, rows]) => `<section class="queue-group"><h3>${esc(status)} <span>${rows.length}</span></h3>
        ${rows.map(t => `<div class="queue-ticket">${jiraKeyLink(t.key)}<span class="queue-ticket-title">${esc(t.summary || t.key)}</span><span>${esc(personName(t.personId))}</span></div>`).join('')}
      </section>`).join('') || '<p class="queue-notice">Keine wartenden Tickets.</p>'}
    </div>`;
  openOverlay();
}

const JIRA_CHANGE_LABELS = { waiting: 'In Wartestatus', returned: 'Wieder beim Team', done: 'Erledigt' };

function jiraChangeRows() {
  const changes = jiraSyncData?.changes || [];
  return changes.map(change => `<div class="queue-ticket">${jiraKeyLink(change.key)}
    <span class="queue-ticket-title">${esc(change.summary)}</span><strong>${JIRA_CHANGE_LABELS[change.kind] || 'Statuswechsel'}</strong>
    <span>${esc(change.from)} → ${esc(change.to)}</span></div>`).join('');
}

function renderJiraChangesChip() {
  const changes = jiraSyncData?.changes || [];
  if (!changes.length) return '';
  return `<button class="filter-btn planung-jira-changes-btn" onclick="openJiraChangesDrawer()"
    title="Statuswechsel seit dem letzten Jira-Import">${changes.length} statuswechsel</button>`;
}

function openJiraChangesDrawer() {
  const changes = jiraSyncData?.changes || [];
  if (!changes.length) return;
  document.getElementById('overlay').classList.add('overlay-drawer');
  document.getElementById('modal').innerHTML = `
    <div class="modal-header">
      <span class="modal-title">Seit letztem Jira-Import</span>
      <button class="modal-close" onclick="closeOverlay()" aria-label="Schließen">&#x2715;</button>
    </div>
    <div class="modal-body">
      <p class="queue-help">${changes.length} Statuswechsel · ${esc(jiraSyncAgeLabel() || 'kein Import')}</p>
      ${jiraChangeRows()}
    </div>`;
  openOverlay();
}

function openSupportEditor() {
  document.getElementById('modal').innerHTML = `<div class="modal-header"><span class="modal-title">Support-Rotation</span>
    <button class="modal-close" onclick="closeOverlay()" aria-label="Schließen">×</button></div>
    <div class="modal-body">${data.persons.filter(p => p.type !== 'kontakt').sort(comparePersonsByName).map(p => `
      <section class="support-editor"><strong>${esc(p.name)}</strong>
        <div class="support-months-list">${(p.supportMonate || []).map(month => `<span class="support-month-chip">${formatMonthName(month)}
          <button onclick="removeSupportMonth('${p.id}','${month}');openSupportEditor()" aria-label="${esc(formatMonthName(month))} entfernen">×</button></span>`).join('')}</div>
        <div class="support-add"><input type="month" class="form-input" id="supportMonthInput-${p.id}" value="${planungSupportMonth()}" aria-label="Supportmonat für ${esc(p.name)}">
          <button class="btn btn-secondary btn-sm" onclick="addSupportMonthFromInput('${p.id}');openSupportEditor()">+ Monat</button></div>
      </section>`).join('')}</div>`;
  openOverlay();
}
