// ============================================================
// RELEASE-RADAR (z) — was vor dem Freeze noch offen ist
// ============================================================
// Alles, was es dafuer braucht, liegt schon vor: Fix Versions aus Jira,
// Freeze/Release als Marker, MRs ueber den Jira-Key im Titel/Branch,
// Abwesenheiten. Der Radar fuehrt es pro Version zusammen und sortiert die
// Auftraege nach Risiko:
//   BLK  blockiert                                   rot
//   NEU  noch nicht begonnen, Freeze in <= 5 WT      rot (<= 10 WT gelb)
//   CI   MR mit roter Pipeline                       gelb
//   MR   MR ohne Approval (Draft zaehlt mit)         gelb
//   WEG  jemand am Auftrag ist vor dem Freeze weg    gelb
//   REL  Freeze/Release vorbei, Auftrag offen        rot
// Gespeichert wird nichts, der Radar rechnet beim Zeichnen.

const RR_NEW_DANGER_WD = 5;
const RR_NEW_WARN_WD = 10;
// Hinweis in "Braucht dich" ab so vielen Werktagen vor dem Freeze.
const RR_SIGNAL_WD = 5;
const RR_LABEL = {
  BLK: 'blockiert', NEU: 'noch nicht begonnen', CI: 'Pipeline rot', MR: 'MR ohne Approval',
  WEG: 'jemand fehlt vor dem Freeze', REL: 'Termin vorbei, noch offen', OK: 'auf Kurs',
};

// Werktage bis zu einem Datum: 0 = heute, 1 = naechster Werktag.
function rrWorkdaysUntil(iso) {
  const today = todayStr();
  if (!iso || iso <= today) return 0;
  return Math.max(0, workdaysBetween(today, iso) - 1);
}

// Alle offenen Auftraege des Teams, ueber Personen zusammengefuehrt: an
// einem Auftrag koennen zwei Leute Subtasks haben.
function rrTeamAuftraege() {
  const byKey = new Map();
  for (const person of data.persons.filter(p => p.type !== 'kontakt')) {
    const work = personWorkItems(person);
    if (!work) continue;
    for (const item of [...work.active, ...work.waiting, ...work.next]) {
      let a = byKey.get(item.key);
      if (!a) byKey.set(item.key, a = { key: item.key, title: item.title, status: item.status, fixVersions: item.fixVersions, items: [] });
      a.items.push(item);
    }
  }
  for (const a of byKey.values()) {
    a.persons = a.items.map(i => data.persons.find(p => p.id === i.personId)).filter(Boolean);
    a.state = a.items.some(i => i.state === 'active') ? 'active' : a.items.every(i => i.state === 'waiting') ? 'waiting' : 'next';
    a.blocked = a.items.find(i => i.blockedSince) || null;
    a.since = a.items.map(i => i.since).filter(Boolean).sort()[0] || '';
    const seen = new Set();
    a.mrs = a.items.flatMap(i => workItemMrs(i)).filter(mr => !seen.has(mr.url) && seen.add(mr.url));
    a.lastUpdate = a.items.map(i => i.lastUpdate).filter(Boolean).sort((x, y) => (x.date || '').localeCompare(y.date || '')).pop() || null;
  }
  return [...byKey.values()];
}

// Kommende Versionen: Freeze oder Release heute oder spaeter, dazu
// vergangene, an denen noch etwas offen ist und die nicht released sind.
function rrVersions() {
  const today = todayStr();
  const auftraege = rrTeamAuftraege();
  const jira = new Map(jiraKnownVersions().map(v => [v.name, v]));
  const names = new Set([...jira.keys(), ...(data.markers || []).filter(m => m.version).map(m => m.version)]);
  const versions = [];
  for (const name of names) {
    const v = jira.get(name) || { name };
    if (v.released) continue;
    const dates = versionDates(name);
    const cutoff = dates.freeze || dates.release;
    if (!cutoff) continue;
    const open = auftraege.filter(a => a.fixVersions.some(f => f.name === name));
    const last = [dates.freeze, dates.release].filter(Boolean).sort().pop();
    if (last < today && !open.length) continue;
    versions.push({ name, freeze: dates.freeze, release: dates.release, cutoff, last, auftraege: open });
  }
  versions.sort((a, b) => a.cutoff.localeCompare(b.cutoff) || a.name.localeCompare(b.name, 'de', { numeric: true }));
  versions.forEach(v => { v.rows = v.auftraege.map(a => rrAssess(a, v)).sort(rrCompare); });
  return versions;
}

// Abwesenheiten einer Person, die in [von, bis] fallen.
function rrAbsences(personId, from, to) {
  return (data.blocks || []).filter(b => isAbsenceBlock(b) && b.personId === personId && b.start <= to && b.end >= from)
    .sort((a, b) => a.start.localeCompare(b.start));
}

function rrRange(start, end) {
  if (!start) return '';
  if (start === end || !end) return dayLabel(start);
  return `${formatWeekdayShort(start)} ${formatDateShort(start)}–${formatDateShort(end)}`;
}

function rrAssess(a, v) {
  const today = todayStr();
  const wd = rrWorkdaysUntil(v.cutoff);
  const flags = [];
  const add = (code, tone, text) => flags.push({ code, tone, text });
  if (v.cutoff < today) add('REL', 'danger', `${v.freeze ? 'Freeze' : 'Release'} war ${formatDateShort(v.cutoff)}`);
  if (a.blocked) add('BLK', 'danger', `⛔ seit ${formatDateShort(a.blocked.blockedSince)}`);
  if (a.state === 'next' && v.cutoff >= today && wd <= RR_NEW_WARN_WD) {
    add('NEU', wd <= RR_NEW_DANGER_WD ? 'danger' : 'warn', '');
  }
  // MRs und Abwesenheiten zaehlen erst, wenn der Freeze nah ist: sechs
  // Wochen vorher ist ein offener MR normal.
  const near = v.cutoff >= today && wd <= RR_NEW_WARN_WD;
  const red = near ? a.mrs.filter(mr => mr.pipeline === 'failed') : [];
  if (red.length) add('CI', 'warn', `Pipeline rot (${red.map(mr => '!' + mr.iid).join(', ')})`);
  const unapproved = near ? a.mrs.filter(mr => !gitlabApprovalCount(mr)) : [];
  if (unapproved.length) add('MR', 'warn', unapproved.map(mr => `!${mr.iid} ${mr.draft ? 'Draft' : 'ohne Approval'}`).join(', '));
  if (near) {
    for (const p of a.persons) {
      const away = rrAbsences(p.id, today, v.cutoff)[0];
      if (away) add('WEG', 'warn', `${p.name.split(' ')[0]} ${absenceShort(away.label) === 'U' ? 'Urlaub' : (away.label || 'weg')} ${rrRange(away.start, away.end)}`);
    }
  }
  const tone = flags.some(f => f.tone === 'danger') ? 'danger' : flags.length ? 'warn' : '';
  const code = (flags.find(f => f.tone === 'danger') || flags[0] || { code: 'OK' }).code;
  const state = a.blocked ? '' : a.state === 'active' ? `in Arbeit${a.since ? ' seit ' + formatDateShort(a.since) : ''}`
    : a.state === 'waiting' ? `wartet · ${a.items[0].waitingStatus}` : `noch nicht begonnen${a.status ? ` (${a.status})` : ''}`;
  return { ...a, flags, tone, code, stateText: state };
}

function rrCompare(x, y) {
  const r = t => (t === 'danger' ? 2 : t === 'warn' ? 1 : 0);
  return (r(y.tone) - r(x.tone)) || (y.flags.length - x.flags.length) || x.key.localeCompare(y.key, 'de', { numeric: true });
}

// Wer zwischen heute und dem letzten Release fehlt, mit Grund, und ob es
// in die Zeit zwischen Freeze und Release faellt.
function rrAbsenceRows(versions) {
  const today = todayStr();
  const upcoming = versions.filter(v => v.last >= today);
  const until = upcoming.map(v => v.last).sort().pop();
  if (!until) return [];
  const rows = [];
  for (const p of data.persons.filter(x => x.type !== 'kontakt').sort(comparePersonsByName)) {
    for (const b of rrAbsences(p.id, today, until)) {
      // Die erste Version, in deren Zeitraum die Abwesenheit faellt.
      const v = upcoming.find(x => b.start <= x.last);
      if (!v) continue;
      const phase = v.freeze && b.start <= v.freeze ? 'vor dem Freeze'
        : v.freeze ? 'zwischen Freeze und Release' : 'vor dem Release';
      const open = v.auftraege.filter(a => a.persons.some(x => x.id === p.id)).length;
      rows.push({ person: p, block: b, version: v, phase, open, near: rrWorkdaysUntil(v.cutoff) <= RR_NEW_WARN_WD });
    }
  }
  return rows.sort((a, b) => a.block.start.localeCompare(b.block.start));
}

// --- Darstellung --------------------------------------------------------
function rrWhen(iso) {
  const today = todayStr();
  if (iso < today) { const d = Math.max(1, daysBetween(iso, today) - 1); return d === 1 ? 'gestern' : `vor ${d} Tagen`; }
  return markerWhen(iso);
}

function renderRrDate(label, iso, color) {
  if (!iso) return `<span class="rr-date is-missing"><span class="release-line-pill" style="background:${color}">${label}</span> nicht eingetragen</span>`;
  return `<span class="rr-date"><span class="release-line-pill" style="background:${color}">${label}</span><b>${formatWeekdayShort(iso)} ${formatDateShort(iso)}</b><span class="rr-when">${esc(rrWhen(iso))}</span></span>`;
}

function renderRrRow(r, v) {
  const glyph = TRIAGE_GLYPH[r.tone] || '';
  const pid = r.items[0].personId;
  const who = r.persons.map(p => p.name.split(' ')[0]).join(', ');
  const meta = [r.stateText, ...r.flags.map(f => f.text)].filter(Boolean);
  return `<div class="rr-row ${r.tone ? 'is-' + r.tone : ''}" role="button" tabindex="-1" data-dialog="1" data-key="${esc(r.key)}"
      onclick="openRrItem('${pid}','${esc(r.key)}')" title="${esc(r.flags.map(f => RR_LABEL[f.code]).join(' · ') || RR_LABEL.OK)}">
      <span class="ov-sig"><span class="ov-glyph">${glyph}</span><span class="ov-code">${esc(r.code)}</span></span>
      <span class="rr-avatars">${r.persons.slice(0, 2).map(p => personAvatar(p, 'sm')).join('')}</span>
      <div class="rr-main">
        <div class="rr-title"><span class="ny-key">${esc(r.key)}</span>${esc(r.title)}<span class="rr-who">${esc(who)}</span></div>
        <div class="rr-meta">${meta.map(esc).join(' · ')}</div>
      </div>
      <span class="rr-mrs">${r.mrs.map(mr => renderMrChip(mr, { mini: true })).join('')}</span>
    </div>`;
}

function renderRrVersion(v) {
  const today = todayStr();
  const hot = v.rows.filter(r => r.tone);
  const calm = v.rows.filter(r => !r.tone);
  const group = (label, rows, empty) => `
    <div class="ov-group">
      <div class="ov-group-head"><span class="ov-group-title">${esc(label)}${rows.length ? ` <span class="ov-count">${rows.length}</span>` : ''}</span></div>
      ${rows.length ? rows.map(r => renderRrRow(r, v)).join('') : empty ? `<div class="ov-empty">${esc(empty)}</div>` : ''}
    </div>`;
  const wd = rrWorkdaysUntil(v.cutoff);
  const near = v.cutoff >= today && wd <= RR_NEW_WARN_WD;
  const verdict = v.cutoff < today
    ? `${v.freeze ? 'Freeze' : 'Release'} ist vorbei, ${v.auftraege.length} ${v.auftraege.length === 1 ? 'Auftrag ist' : 'Aufträge sind'} noch offen.`
    : !v.auftraege.length ? 'Nichts mehr offen.'
    : !near && !hot.length ? `${v.freeze ? 'Bis zum Freeze' : 'Bis zum Release'} ${rrWhen(v.cutoff)}, ${v.auftraege.length} ${v.auftraege.length === 1 ? 'Auftrag' : 'Aufträge'} offen. MRs und Abwesenheiten zählen ab ${RR_NEW_WARN_WD} Werktagen davor.`
    : `${v.freeze ? 'Bis zum Freeze' : 'Bis zum Release'} ${wd === 0 ? 'ist heute' : wd === 1 ? 'bleibt 1 Werktag' : `bleiben ${wd} Werktage`}: ${hot.length ? `${hot.length} von ${v.auftraege.length} ${v.auftraege.length === 1 ? 'Auftrag braucht' : 'Aufträgen brauchen'} dich` : `alle ${v.auftraege.length} auf Kurs`}.`;
  return `
    <div class="card rr-version rr-col">
      <div class="rr-head">
        <span class="rr-name">${esc(v.name)}</span>
        ${renderRrDate('Freeze', v.freeze, MARKER_KINDS[0].color)}
        ${renderRrDate('Release', v.release, MARKER_KINDS[1].color)}
        ${v.freeze || v.last < today ? '' : `<button class="ov-link" type="button" onclick="overlayReturn=()=>openSheet('release');openMarkerFormForVersion('${esc(v.name)}')">+ Freeze eintragen</button>`}
      </div>
      <div class="rr-verdict ${v.cutoff < today || hot.some(r => r.tone === 'danger') ? 'is-danger' : hot.length ? 'is-warn' : ''}">${esc(verdict)}</div>
      ${hot.length ? group('Braucht Aufmerksamkeit', hot, '') : ''}
      ${calm.length || !hot.length ? group(near ? 'Auf Kurs' : 'Offen', calm, 'Keine offenen Aufträge mit dieser Fix Version.') : ''}
    </div>`;
}

function renderRrSide(versions) {
  const absences = rrAbsenceRows(versions);
  const today = todayStr();
  const months = [...new Set(versions.flatMap(v => [v.freeze, v.release]).filter(d => d && d >= today).map(d => d.slice(0, 7)))];
  const support = months.map(m => ({ m, people: data.persons.filter(p => p.type !== 'kontakt' && personSupportInMonth(p, m)) })).filter(x => x.people.length);
  return `
    <div class="card rr-side rr-col">
      <div class="card-header"><span class="card-title">Abwesend bis Release</span></div>
      ${absences.length ? absences.map(x => `
        <div class="rr-away ${x.open && x.near && x.phase !== 'zwischen Freeze und Release' ? 'is-warn' : ''}" role="button" tabindex="-1" onclick="openTeamPerson('${x.person.id}')" title="Person öffnen (⏎)">
          ${personAvatar(x.person, 'sm')}
          <span class="rr-away-main"><b>${esc(x.person.name.split(' ')[0])}</b> ${esc(x.block.label || 'abwesend')}
            <span class="rr-away-meta">${esc(rrRange(x.block.start, x.block.end))} · ${esc(x.phase)} ${esc(x.version.name)}${x.open ? ` · ${x.open} ${x.open === 1 ? 'Auftrag' : 'Aufträge'} offen` : ''}</span></span>
        </div>`).join('') : '<div class="ov-empty">Alle da bis zum Release.</div>'}
      ${support.length ? `<div class="rr-support mf-muted">${support.map(s => `Support ${esc(monthLabelShort(s.m))}: ${s.people.map(p => esc(p.name.split(' ')[0])).join(', ')}`).join(' · ')}</div>` : ''}
    </div>`;
}

function monthLabelShort(month) {
  return new Date(`${month}-01T00:00:00`).toLocaleDateString('de-AT', { month: 'long' });
}

function renderReleaseRadar() {
  const versions = rrVersions();
  const foot = `<div class="sheet-foot"><span class="mf-muted"><kbd>j</kbd><kbd>k</kbd> wählen · <kbd>h</kbd><kbd>l</kbd> Spalte · <kbd>⏎</kbd> Auftrag · <kbd>⇧⏎</kbd> Jira · <kbd>/</kbd> filtern</span>
    <button class="ov-link" type="button" onclick="overlayReturn=()=>openSheet('release');openMarkerForm(null)">+ Freeze/Release eintragen</button></div>`;
  if (!versions.length) {
    return `<div class="card rr-empty">
        <div class="ov-empty">Kein Release in Sicht.</div>
        <p class="mf-muted">Der Radar braucht eine Fix Version mit Datum: entweder das Release-Datum aus Jira (kommt mit dem Import) oder einen Code Freeze bzw. ein Release als Event mit „Fix Version“.</p>
      </div>${foot}`;
  }
  return `<div class="rr-cols"><div class="rr-list">${versions.map(renderRrVersion).join('')}</div>${renderRrSide(versions)}</div>${foot}`;
}

function openMarkerFormForVersion(name) {
  openMarkerForm(null);
  const input = document.getElementById('markerVersion');
  if (input) input.value = name;
}

function openRrItem(personId, key) {
  overlayReturn = () => openSheet('release');
  openWorkItemModal(personId, key);
}

// ⇧⏎ in der Liste: Ticket in Jira.
function rrSelectedKey() {
  const row = typeof sheetRows === 'function' ? sheetRows()[sheetRowIndex] : null;
  return row && row.classList.contains('rr-row') ? row.dataset.key : '';
}

// --- Fuer "Braucht dich" und die Befehlszeile -----------------------------
// Ein Signal pro Version, sobald der Freeze naeher als RR_SIGNAL_WD
// Werktage ist und etwas wackelt. level = Zahl der wackelnden Auftraege:
// "gesehen" haelt, bis es mehr werden.
function releaseRadarSignals() {
  const today = todayStr();
  return rrVersions().filter(v => v.cutoff >= today && rrWorkdaysUntil(v.cutoff) <= RR_SIGNAL_WD).map(v => {
    const hot = v.rows.filter(r => r.tone);
    if (!hot.length) return null;
    const count = code => v.rows.filter(r => r.flags.some(f => f.code === code)).length;
    const parts = [
      count('BLK') && `${count('BLK')} blockiert`,
      count('NEU') && `${count('NEU')} nicht begonnen`,
      count('MR') && `${count('MR')} MR ohne Approval`,
      count('CI') && `${count('CI')} Pipeline rot`,
      count('WEG') && `${count('WEG')} mit Abwesenheit`,
    ].filter(Boolean);
    const wd = rrWorkdaysUntil(v.cutoff);
    return {
      tone: 'warn', code: 'FRZ', person: null, sourceRef: `freeze:${v.name}`, level: hot.length,
      title: `${v.freeze ? 'Freeze' : 'Release'} ${v.name} ${wd === 0 ? 'heute' : wd === 1 ? 'morgen' : `in ${wd} Werktagen`}`,
      subject: `${hot.length} von ${v.auftraege.length} ${v.auftraege.length === 1 ? 'Auftrag wackelt' : 'Aufträgen wackeln'}`,
      meta: parts.join(' · '), since: '',
      todoText: `Release ${v.name}: offene Aufträge vor dem ${v.freeze ? 'Freeze' : 'Release'} durchgehen`,
      radar: true,
    };
  }).filter(Boolean);
}

// Notiz in der Befehlszeile: Werktage bis zum naechsten Freeze.
function releaseRadarMenuNote() {
  const today = todayStr();
  const v = rrVersions().find(x => x.cutoff >= today);
  if (!v) return '';
  const wd = rrWorkdaysUntil(v.cutoff);
  return wd === 0 ? 'heute' : wd <= RR_SIGNAL_WD ? `${wd} WT` : '';
}
