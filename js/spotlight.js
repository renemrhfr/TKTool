// ============================================================
// SUCHE ALS OVERLAY — "/" auf jeder Seite
// ============================================================
// Feld oben, Hintergrund abgedunkelt, Treffer beim Tippen als Liste im
// Stil des Posteingangs. ↑↓ (oder Strg+J/K) waehlen, Enter oeffnet,
// Shift+Enter zeigt alle Treffer als Seite, Esc schliesst.

const SPOT_LIMIT = 6;
const spotState = { query: '', index: 0 };

function spotResults(raw) {
  const query = raw.trim().toLocaleLowerCase('de-AT');
  if (!query) return [];
  const today = todayStr();
  const groups = [];
  const add = (label, rows) => { if (rows.length) groups.push({ label, rows: rows.slice(0, SPOT_LIMIT), more: Math.max(0, rows.length - SPOT_LIMIT) }); };

  add('Personen', data.persons.filter(p => personMatchesQuery(p, query))
    .sort((a, b) => a.name.localeCompare(b.name, 'de-AT'))
    .map(p => ({
      code: p.type === 'kontakt' ? 'KON' : 'TEAM', person: p, title: p.name, meta: p.role || '',
      open: () => navigate(p.type === 'kontakt' ? 'kontakte:detail' : 'team:detail', { personId: p.id }),
    })));

  const items = data.items.filter(i => itemMatchesQuery(i, query))
    .sort((a, b) => (a.status === 'done') - (b.status === 'done') || (b.date || '').localeCompare(a.date || ''));
  add('Todos & Einträge', items.map(i => {
    const code = i.type !== 'todo' ? { highlight: 'WIN', concern: 'CON' }[i.type] || i.type.toUpperCase().slice(0, 4)
      : i.status === 'waiting' ? 'WRT' : i.status === 'done' ? 'ERL' : i.status === 'backlog' ? 'BKL' : 'TODO';
    const meeting = i.meetingId && data.meetings.find(m => m.id === i.meetingId);
    return {
      code, tone: i.status !== 'done' && i.deadline && i.date && i.date <= today ? 'danger' : '',
      person: i.personId ? data.persons.find(p => p.id === i.personId) : null,
      title: i.text, meta: [meeting ? meetingTitleText(meeting) : '', previewText(i.notes)].filter(Boolean).join(' · '),
      right: i.date ? formatDateShort(i.date) : '', done: i.status === 'done',
      open: () => openEditItem(i.id),
    };
  }));

  add('Meetings', data.meetings.filter(m => meetingMatchesQuery(m, query))
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    .map(m => ({
      code: m.type === 'oneOnOne' ? '1:1' : meetingFormatLabel(m).toUpperCase(),
      person: m.personId ? data.persons.find(p => p.id === m.personId) : null,
      title: meetingTitleText(m), meta: previewText(m.notes || ''), right: m.date ? formatDateShort(m.date) : 'ohne Datum',
      open: () => openMeetingDetail(m.id),
    })));

  if (isSudoMode()) add('Notizen', (data.notes || []).filter(n => [n.title, n.text].some(v => includesQuery(v, query)))
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
    .map(n => ({
      code: 'NOT', title: n.title || 'Notiz', meta: previewText(n.text, 120),
      open: () => navigate('notizen', { focusNoteId: n.id }),
    })));

  add('Focus', data.focuses.filter(f => focusMatchesQuery(f, query))
    .sort((a, b) => (b.month || '').localeCompare(a.month || ''))
    .map(f => ({
      code: 'FOC', title: f.title, meta: previewText(f.description || ''), right: formatMonth(f.month),
      open: () => navigate('overview', { month: f.month }),
    })));
  return groups;
}

function spotFlat() {
  return spotResults(spotState.query).flatMap(g => g.rows);
}

function renderSpotResults() {
  const groups = spotResults(spotState.query);
  if (!spotState.query.trim()) return '<div class="spot-empty">Personen, Todos, Meetings, Notizen, Focus …</div>';
  if (!groups.length) return '<div class="spot-empty">Keine Treffer.</div>';
  const total = groups.reduce((n, g) => n + g.rows.length, 0);
  spotState.index = Math.max(0, Math.min(spotState.index, total - 1));
  let i = 0;
  return groups.map(g => `
    <div class="spot-group">
      <div class="spot-group-head">${esc(g.label)}${g.more ? `<span class="spot-more">+${g.more} weitere · ⇧⏎ alle</span>` : ''}</div>
      ${g.rows.map(r => {
        const idx = i++;
        return `
        <div class="ov-row spot-row${idx === spotState.index ? ' is-sel' : ''}${r.tone ? ' is-' + r.tone : ''}${r.done ? ' is-handled' : ''}" data-idx="${idx}"
          onmousemove="spotHover(${idx})" onclick="spotOpen(${idx})">
          <span class="ov-sig">${esc(r.code)}</span>
          ${r.person ? personAvatar(r.person, 'sm') : '<span class="ov-noavatar"></span>'}
          <div class="ov-main">
            <div class="ov-title">${esc(r.title)}</div>
            ${r.meta ? `<div class="ov-meta">${esc(r.meta)}</div>` : ''}
          </div>
          <span class="ov-right">${esc(r.right || '')}</span>
        </div>`;
      }).join('')}
    </div>`).join('');
}

function openSpotlight(prefill = '') {
  spotState.query = prefill;
  spotState.index = 0;
  const modal = document.getElementById('modal');
  modal.innerHTML = `
    <div class="spot-head">
      <svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
      <input id="spotInput" class="spot-input" autocomplete="off" spellcheck="false" placeholder="Suchen …" value="${esc(prefill)}"
        oninput="spotState.query=this.value;spotState.index=0;spotRefresh()" onkeydown="onSpotKey(event)">
      <kbd>Esc</kbd>
    </div>
    <div class="spot-results" id="spotResults">${renderSpotResults()}</div>
    <div class="spot-foot"><span><kbd>↑</kbd><kbd>↓</kbd> wählen</span><span><kbd>⏎</kbd> öffnen</span><span><kbd>⇧⏎</kbd> alle Treffer</span></div>`;
  openOverlay();
  modal.classList.add('modal-spot');
  setTimeout(() => document.getElementById('spotInput')?.focus(), 0);
}

function isSpotlightOpen() {
  return isOverlayOpen() && document.getElementById('modal').classList.contains('modal-spot');
}

function spotRefresh() {
  const el = document.getElementById('spotResults');
  if (el) el.innerHTML = renderSpotResults();
  document.querySelector('.spot-row.is-sel')?.scrollIntoView({ block: 'nearest' });
}

function spotHover(idx) {
  if (spotState.index === idx) return;
  spotState.index = idx;
  document.querySelectorAll('.spot-row').forEach(r => r.classList.toggle('is-sel', Number(r.dataset.idx) === idx));
}

function spotOpen(idx) {
  const row = spotFlat()[idx];
  if (!row) return;
  closeOverlay();
  row.open();
}

function onSpotKey(e) {
  const down = e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'j');
  const up = e.key === 'ArrowUp' || (e.ctrlKey && e.key === 'k');
  if (down || up) {
    e.preventDefault();
    const n = spotFlat().length;
    if (n) spotState.index = (spotState.index + (down ? 1 : -1) + n) % n;
    spotRefresh();
    return;
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    if (e.shiftKey) {
      const q = spotState.query.trim();
      closeOverlay();
      if (q) openGlobalSearch(q);
      return;
    }
    spotOpen(spotState.index);
    return;
  }
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    closeOverlay();
  }
}

document.addEventListener('keydown', e => {
  if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target) || isOverlayOpen()) return;
  e.preventDefault();
  openSpotlight();
});
