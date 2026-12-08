// ============================================================
// ANWESENHEIT — wer ist wann da (Taste v, ueberall)
// ============================================================
// Raster: eine Zeile pro Person, eine Spalte pro Werktag, drei Wochen ab
// dieser. Abwesend = Feld in Personenfarbe mit Kuerzel des Grundes, oben
// Freeze/Release, unten wie viele da sind. Eintragen geht in derselben
// Ansicht mit einer Zeile: "@lena 22.12.-2.1. Urlaub".
//
// Gespeichert wird wie im Teamboard: als Block typ 'abwesenheit'.

const PRESENCE_WEEKS = 3;
let presenceOffsetWeeks = 0;
let presenceDraft = '';

function presenceMonday(offsetWeeks = presenceOffsetWeeks) {
  const d = parseISO(todayStr());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + offsetWeeks * 7);
  return toISO(d);
}

function presenceDays() {
  const days = [];
  let d = parseISO(presenceMonday());
  while (days.length < PRESENCE_WEEKS * 5) {
    if (d.getDay() !== 0 && d.getDay() !== 6) days.push(toISO(d));
    d = addDays(d, 1);
  }
  return days;
}

function presenceTeam() {
  return data.persons.filter(p => p.type !== 'kontakt' && !p.deleted).sort(comparePersonsByName);
}

// Kurzzeichen fuer den Grund: U Urlaub, K Krank, F Fortbildung, sonst der
// erste Buchstabe.
function absenceShort(label) {
  const l = qaNormalize(label);
  if (/urlaub/.test(l)) return 'U';
  if (/krank/.test(l)) return 'K';
  if (/fortbild|schulung|training|konferenz/.test(l)) return 'F';
  if (/zeitausgleich|za\b/.test(l)) return 'ZA';
  return (String(label || 'A').trim()[0] || 'A').toUpperCase();
}

function isPresenceOpen() {
  return isOverlayOpen() && document.getElementById('modal').classList.contains('modal-presence');
}

function renderPresence() {
  const days = presenceDays();
  const team = presenceTeam();
  const today = todayStr();
  const markers = (data.markers || []).filter(m => m.date && m.date >= days[0] && m.date <= days[days.length - 1]);
  const head = days.map((iso, i) => {
    const d = parseISO(iso);
    const monday = d.getDay() === 1;
    const mk = markers.filter(m => m.date === iso);
    return `<div class="pr-day ${iso === today ? 'is-today' : ''} ${monday && i ? 'is-week' : ''}">
      ${monday ? `<span class="pr-kw">KW ${isoWeekNumber(iso)}</span>` : '<span class="pr-kw"></span>'}
      <span class="pr-wd">${esc(formatWeekdayShort(iso))}</span><span class="pr-date">${d.getDate()}.${d.getMonth() + 1}.</span>
      ${mk.map(m => `<span class="pr-marker" style="--mc:${esc(m.color || 'var(--accent)')}" title="${esc(m.label)} · ${esc(formatDate(m.date))}">${esc(m.kind === 'release' ? 'Release' : m.kind === 'freeze' ? 'Freeze' : (m.label || '').slice(0, 8))}</span>`).join('')}
    </div>`;
  }).join('');
  const rows = team.map((p, idx) => {
    const sup = personSupportInMonth(p, today.slice(0, 7));
    const cells = days.map((iso, i) => {
      const b = personAbsenceOnDate(p.id, iso);
      const cls = `pr-cell ${iso === today ? 'is-today' : ''} ${parseISO(iso).getDay() === 1 && i ? 'is-week' : ''}`;
      if (!b) return `<div class="${cls}"></div>`;
      const first = iso === b.start || i === 0 || !personAbsenceOnDate(p.id, days[i - 1]) || personAbsenceOnDate(p.id, days[i - 1]).id !== b.id;
      return `<button type="button" class="${cls} is-away ${first ? 'is-first' : ''}" style="--pc:${personAccentColor(p)}"
        onclick="openBlockForm('${b.id}')" title="${esc(`${p.name}: ${b.label || 'Abwesend'} · ${formatDate(b.start)} – ${formatDate(b.end)}`)}">${first ? esc(absenceShort(b.label)) : ''}</button>`;
    }).join('');
    const awayToday = personAbsenceOnDate(p.id, today);
    return `<div class="pr-row">
      <button type="button" class="pr-name ${awayToday ? 'is-away' : ''}" onclick="openAbsenceForm('${p.id}')" title="Abwesenheit für ${esc(p.name)} im Formular eintragen">
        <i class="tbs-pdot" style="background:${personAccentColor(p)}"></i>${esc(p.name.split(' ')[0])}${sup ? ' <span class="tl-sup-badge">sup</span>' : ''}
      </button>${cells}</div>`;
  }).join('');
  const counts = days.map((iso, i) => {
    const away = team.filter(p => personAbsenceOnDate(p.id, iso)).length;
    const here = team.length - away;
    const tone = staffingTone(away, team.length);
    return `<div class="pr-count ${tone} ${iso === today ? 'is-today' : ''} ${parseISO(iso).getDay() === 1 && i ? 'is-week' : ''}" title="${here} von ${team.length} da">${here}</div>`;
  }).join('');
  const from = days[0], to = days[days.length - 1];
  return `
    <div class="modal-header">
      <span class="modal-title">Wer ist da · ${esc(formatDateShort(from))} – ${esc(formatDateShort(to))}</span>
      <span class="pr-nav">
        <button type="button" class="btn btn-secondary btn-sm" onclick="presenceShift(-1)" title="Woche zurück">← <kbd>h</kbd></button>
        <button type="button" class="btn btn-secondary btn-sm" onclick="presenceShift(0)" title="Diese Woche"><kbd>t</kbd> heute</button>
        <button type="button" class="btn btn-secondary btn-sm" onclick="presenceShift(1)" title="Woche vor"><kbd>l</kbd> →</button>
        <button class="modal-close" onclick="closeOverlay()" title="Schließen (Esc / v)">&#x2715;</button>
      </span>
    </div>
    <div class="modal-body">
      <div class="pr-grid" style="--days:${days.length}">
        <div class="pr-row pr-head"><div class="pr-name"></div>${head}</div>
        ${rows || '<div class="ov-empty">Keine Teammitglieder.</div>'}
        <div class="pr-row pr-foot"><div class="pr-name">da</div>${counts}</div>
      </div>
      <div class="qa pr-add">
        <input class="qa-input" id="presenceInput" autocomplete="off" spellcheck="false" value="${esc(presenceDraft)}"
          placeholder="Abwesenheit eintragen: @lena 22.12.-2.1. Urlaub   (Taste n)"
          oninput="presenceDraft=this.value;updatePresencePreview()" onkeydown="onPresenceInputKey(event)">
        <div class="qa-preview" id="presencePreview">${presencePreviewHtml()}</div>
      </div>
    </div>`;
}

function openPresence() {
  presenceOffsetWeeks = 0;
  const modal = document.getElementById('modal');
  modal.innerHTML = renderPresence();
  openOverlay();
  modal.classList.add('modal-presence');
}

function rerenderPresence(keepFocus = false) {
  if (!isPresenceOpen()) return;
  document.getElementById('modal').innerHTML = renderPresence();
  if (keepFocus) {
    const input = document.getElementById('presenceInput');
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }
}

function presenceShift(delta) {
  presenceOffsetWeeks = delta === 0 ? 0 : presenceOffsetWeeks + delta;
  rerenderPresence();
}

// --- Eintragen: "@lena 22.12.-2.1. Urlaub" -------------------------------
function parseAbsence(raw) {
  const out = { person: null, start: '', end: '', label: '', errors: [] };
  const rest = [];
  for (const word of String(raw || '').split(/\s+/).filter(Boolean)) {
    if (word[0] === '@' && word.length > 1 && !out.person) {
      const found = qaFindPerson(word.slice(1), { teamOnly: true });
      if (found.person) out.person = found.person;
      else out.errors.push(found.matches.length > 1 ? `@${word.slice(1)}: mehrdeutig` : `@${word.slice(1)} unbekannt`);
      continue;
    }
    if (!out.start) {
      const range = word.match(/^(.+?)[-–](.+)$/);
      const a = range ? qaParseDate(range[1]) : qaParseDate(word);
      const b = range ? qaParseDate(range[2]) : a;
      if (a && b) {
        out.start = a < b ? a : b;
        out.end = a < b ? b : a;
        // "fr-mo": Ende liegt vor dem Start -> naechste Woche gemeint.
        if (range && b < a && !/\d/.test(range[2])) { out.start = a; out.end = toISO(addDays(parseISO(b), 7)); }
        continue;
      }
    }
    rest.push(word);
  }
  out.label = rest.join(' ').trim() || 'Urlaub';
  if (!out.person && !out.errors.length) out.errors.push('@Person fehlt');
  if (!out.start) out.errors.push('Zeitraum fehlt (z. B. 22.12.-2.1., morgen, fr)');
  return out;
}

function presencePreviewHtml() {
  if (!presenceDraft.trim()) return '@Person · Zeitraum (22.12.-2.1., mo-fr, morgen, +3) · Grund (Standard Urlaub) · ⏎ speichert · Esc';
  const p = parseAbsence(presenceDraft);
  const chips = [];
  if (p.person) chips.push(`<span class="qa-chip">@${esc(p.person.name)}</span>`);
  if (p.start) chips.push(`<span class="qa-chip">${esc(dayLabel(p.start))}${p.end !== p.start ? ` – ${esc(dayLabel(p.end))}` : ''}</span>`);
  chips.push(`<span class="qa-chip">${esc(p.label)}</span>`);
  return chips.join('') + p.errors.map(e => `<span class="qa-err">${esc(e)}</span>`).join('')
    + (p.errors.length ? '' : '<span class="qa-enter"><kbd>⏎</kbd> eintragen</span>');
}

function updatePresencePreview() {
  const el = document.getElementById('presencePreview');
  if (el) el.innerHTML = presencePreviewHtml();
}

function saveAbsenceLine(raw) {
  const p = parseAbsence(raw);
  if (p.errors.length) { toast(p.errors[0], 2500, 'error'); return null; }
  const block = {
    id: uid(), personId: p.person.id, typ: 'abwesenheit', label: p.label,
    start: p.start, end: p.end, done: false, jiraRef: null, jiraSummary: null, notiz: null,
  };
  data.blocks.push(block);
  triageRemember('Abwesenheit', () => { data.blocks = data.blocks.filter(b => b.id !== block.id); });
  saveData(data);
  toast(`${p.person.name.split(' ')[0]}: ${p.label} ${dayLabel(p.start)}${p.end !== p.start ? ` – ${dayLabel(p.end)}` : ''} · z macht es rückgängig`, 2600);
  return block;
}

function onPresenceInputKey(e) {
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    if (presenceDraft) { presenceDraft = ''; rerenderPresence(true); } else e.target.blur();
    return;
  }
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const block = saveAbsenceLine(presenceDraft);
  if (!block) return;
  presenceDraft = '';
  // Zur Woche springen, in der die neue Abwesenheit beginnt.
  const weeks = Math.floor((parseISO(block.start) - parseISO(presenceMonday(0))) / (7 * 86400000));
  if (weeks < presenceOffsetWeeks || weeks >= presenceOffsetWeeks + PRESENCE_WEEKS) presenceOffsetWeeks = Math.max(0, weeks);
  render();
  rerenderPresence(true);
}

// --- Tasten ---------------------------------------------------------------
// v oeffnet von ueberall (ausser beim Tippen). In der Ansicht: h/l bzw.
// ←/→ blaettern, t heute, n eintragen, z rueckgaengig, v/Esc schliesst.
document.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return;
  if (isPresenceOpen()) {
    const map = {
      h: () => presenceShift(-1), ArrowLeft: () => presenceShift(-1),
      l: () => presenceShift(1), ArrowRight: () => presenceShift(1),
      t: () => presenceShift(0),
      n: () => document.getElementById('presenceInput')?.focus(),
      z: () => { triageUndoLast(); rerenderPresence(); },
      v: () => closeOverlay(),
    };
    if (map[e.key]) { e.preventDefault(); e.stopImmediatePropagation(); map[e.key](); }
    return;
  }
  if (e.key === 'v' && !isOverlayOpen()) { e.preventDefault(); openPresence(); }
}, true);
