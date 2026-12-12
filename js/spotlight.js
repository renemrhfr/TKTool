// ============================================================
// SUCHE ALS OVERLAY — "/" auf jeder Seite
// ============================================================
// Feld oben, Hintergrund abgedunkelt, Treffer beim Tippen als Liste im
// Stil des Posteingangs. Durchsucht auch Jira-Tickets und MRs aus dem
// letzten Import. ↑↓ (oder Strg+J/K) waehlen, Enter oeffnet,
// Shift+Enter zeigt alle Treffer statt der ersten je Gruppe, Esc schliesst.

const SPOT_LIMIT = 6;
const spotState = { query: '', index: 0, all: false, originalTheme: null };

function spotResults(raw) {
  const query = raw.trim().toLocaleLowerCase('de-AT');
  if (!query) return [];
  const today = todayStr();
  const groups = [];
  const limit = spotState.all ? Infinity : SPOT_LIMIT;
  const add = (label, rows, max = limit) => { if (rows.length) groups.push({ label, rows: rows.slice(0, max), more: Math.max(0, rows.length - max) }); };

  // Wie Raycast: Seiten und Blaetter per Name, mit ihrer Taste daneben.
  const places = [
    ...PAGES.map(pg => ({ code: pg.key, title: pg.title || pg.label, meta: `Taste ${pg.key}`, open: () => navigate(pg.view) })),
    ...Object.entries(SHEETS).map(([k, sh]) => ({ code: k, title: sh.label, meta: `Taste ${k}`, open: () => openSheet(sh.id) })),
  ];
  add('Gehe zu', places.filter(pl => pl.title.toLocaleLowerCase('de-AT').includes(query)));

  if (query.length >= 3) {
    add('Farbschema', THEMES.filter(id => ('theme ' + THEME_LABELS[id]).includes(query))
      .map(id => ({ code: 'UI', theme: id, title: THEME_LABELS[id], meta: 'Vorschau · Enter übernimmt · Esc verwirft', open: () => setTheme(id) })), THEMES.length);
  }

  add('Personen', data.persons.filter(p => personMatchesQuery(p, query))
    .sort((a, b) => a.name.localeCompare(b.name, 'de-AT'))
    .map(p => ({
      code: p.type === 'kontakt' ? 'KON' : 'TEAM', person: p, title: p.name, meta: p.role || '',
      open: () => openPersonById(p.id),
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

  // Jira: Auftraege und Subtasks aus dem letzten Import. Enter oeffnet den
  // Auftrag in TKTool (Status, Notiz, Verlauf), sonst Jira.
  if (jiraSyncData) {
    const seen = new Map();
    for (const person of data.persons.filter(p => p.type !== 'kontakt')) {
      for (const t of jiraTicketsForPerson(person) || []) {
        const entries = [[t.key, t.summary, t.status, t.parentKey ? `${t.parentKey} ${t.parentSummary || ''}` : '']];
        if (t.parentKey) entries.push([t.parentKey, t.parentSummary, t.parentStatus, '']);
        for (const [key, summary, status, parent] of entries) {
          if (!key || seen.has(key)) continue;
          if (![key, summary, parent].some(v => includesQuery(v, query))) continue;
          const pid = person.id;
          const work = findWorkItem(pid, key) || (t.parentKey && findWorkItem(pid, t.parentKey));
          seen.set(key, {
            code: 'JIRA', person, title: `${key} ${summary || ''}`.trim(),
            meta: [status, parent].filter(Boolean).join(' · '),
            open: () => (work ? openWorkItemModal(pid, work.key) : openExternal(jiraUrl(key))),
          });
        }
      }
    }
    add('Jira', [...seen.values()]);
  }

  if (gitlabSyncData) {
    const mrs = [...gitlabOpenVisible().map(mr => ({ mr, merged: false })), ...gitlabMergedRecently().map(mr => ({ mr, merged: true }))];
    add('Merge Requests', mrs
      .filter(({ mr }) => [mr.title, mr.project, `${mr.project}!${mr.iid}`, mr.sourceBranch, mr.author && mr.author.name].some(v => includesQuery(v, query)))
      .map(({ mr, merged }) => ({
        code: merged ? 'MRG' : mr.draft ? 'DRFT' : 'MR', person: gitlabPerson(mr.author),
        title: `${mr.project}!${mr.iid} ${mr.title}`, meta: [mr.author ? `@${mr.author.name}` : '', mr.sourceBranch].filter(Boolean).join(' · '),
        right: merged ? `gemerged ${formatDateShort(String(mr.mergedAt).slice(0, 10))}` : '',
        open: () => openExternal(mr.url),
      })));
  }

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
  if (!spotState.query.trim()) return '<div class="spot-empty">Personen, Todos, Jira-Tickets, Merge Requests, Meetings, Notizen, Focus …</div>';
  if (!groups.length) return '<div class="spot-empty">Keine Treffer.</div>';
  const total = groups.reduce((n, g) => n + g.rows.length, 0);
  spotState.index = Math.max(0, Math.min(spotState.index, total - 1));
  let i = 0;
  return groups.map(g => `
    <div class="spot-group">
      <div class="spot-group-head">${esc(g.label)}${g.more ? `<button type="button" class="spot-more" onmousedown="event.preventDefault()" onclick="spotShowAll()">+${g.more} weitere · alle zeigen <kbd>⇧⏎</kbd></button>` : ''}</div>
      ${g.rows.map(r => {
        const idx = i++;
        return `
        <div class="ov-row spot-row${idx === spotState.index ? ' is-sel' : ''}${r.tone ? ' is-' + r.tone : ''}${r.done ? ' is-handled' : ''}" data-idx="${idx}"
          ${r.theme ? `data-spot-theme="${r.theme}"` : ''} onmousemove="spotHover(${idx})" onclick="spotOpen(${idx})">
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
  spotState.all = false;
  const modal = document.getElementById('modal');
  modal.innerHTML = `
    <div class="spot-head">
      <svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
      <input id="spotInput" class="spot-input" autocomplete="off" spellcheck="false" placeholder="Suchen …" value="${esc(prefill)}"
        oninput="spotState.query=this.value;spotState.index=0;spotRefresh()" onkeydown="onSpotKey(event)">
      <kbd>Esc</kbd>
    </div>
    <div class="spot-results" id="spotResults">${renderSpotResults()}</div>
    <div class="spot-foot"><span><kbd>↑</kbd><kbd>↓</kbd> wählen</span><span><kbd>⏎</kbd> öffnen</span><button type="button" class="spot-foot-btn" onmousedown="event.preventDefault()" onclick="spotShowAll()"><kbd>⇧⏎</kbd> alle Treffer zeigen</button></div>`;
  openOverlay();
  modal.classList.add('modal-spot');
  previewSpotTheme();
  setTimeout(() => document.getElementById('spotInput')?.focus(), 0);
}

function isSpotlightOpen() {
  return isOverlayOpen() && document.getElementById('modal').classList.contains('modal-spot');
}

// Das tatsächlich sichtbare Theme merken, auch wenn localStorage gesperrt ist.
function previewSpotTheme() {
  const theme = document.querySelector('#spotResults .spot-row.is-sel')?.dataset.spotTheme;
  if (!theme) return restoreSpotTheme();
  spotState.originalTheme ??= document.body.getAttribute('data-theme');
  displayTheme(theme);
}

function restoreSpotTheme() {
  if (!spotState.originalTheme) return;
  displayTheme(spotState.originalTheme);
  spotState.originalTheme = null;
}

function spotRefresh() {
  const el = document.getElementById('spotResults');
  if (el) el.innerHTML = renderSpotResults();
  previewSpotTheme();
  document.querySelector('#spotResults .spot-row.is-sel')?.scrollIntoView({ block: 'nearest' });
}

function spotShowAll() {
  spotState.all = true;
  spotRefresh();
  document.getElementById('spotInput')?.focus();
}

function spotHover(idx) {
  if (spotState.index === idx) return;
  spotState.index = idx;
  document.querySelectorAll('.spot-row').forEach(r => r.classList.toggle('is-sel', Number(r.dataset.idx) === idx));
  previewSpotTheme();
}

function spotOpen(idx) {
  const row = spotFlat()[idx];
  if (!row) return;
  if (row.theme) spotState.originalTheme = null;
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
    if (e.shiftKey) return spotShowAll();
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
