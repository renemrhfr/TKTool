// ============================================================
// JIRA TICKETS (Snapshot jira-tickets.json)
// ============================================================
// Der Stempel ist zugleich der Sync-Button: Klick oeffnet das Import-Menue.
// Der Browser kann die Tickets unter file:// nicht selbst holen (CORS), also
// oeffnet man die Jira-Abfrage in einem Tab und fuegt die Antwort hier ein.
function jiraSyncStamp() {
  const age = jiraSyncAgeLabel();
  return `<button class="jira-sync-stamp" type="button" onclick="event.stopPropagation(); openJiraImport()" title="Jira-Abfrage öffnen und Antwort einspielen">stand: ${age || 'unbekannt'} &#8635;</button>`;
}

// ============================================================
// JIRA IMPORT (Copy-Paste aus dem angemeldeten Browser)
// ============================================================
function openJiraImport() {
  const url = jiraQueryUrl();
  const base = getJiraBaseUrl();
  const mapped = data.persons.filter(p => p.type !== 'kontakt' && p.jiraAccountId).length;

  let intro;
  if (!base) {
    intro = `<div class="team-empty-copy">Keine Jira Base-URL gesetzt &mdash; im Theme-Menü unter &bdquo;Jira-URL&ldquo; nachtragen.</div>`;
  } else if (!url) {
    intro = `<div class="team-empty-copy">Noch keine Person mit Jira Account-ID und kein geplanter Block mit Ticket-Referenz &mdash; es gäbe nichts abzufragen.</div>`;
  } else {
    intro = `
      <a class="btn btn-primary" style="display:block;text-align:center" href="${esc(url)}" target="_blank" rel="noopener">1 &middot; Abfrage in Jira öffnen</a>
      <div class="form-hint">Öffnet einen Tab mit der JSON-Antwort (${mapped} ${mapped === 1 ? 'Person' : 'Personen'} verknüpft). Dort alles markieren und kopieren.</div>
    `;
  }

  document.getElementById('modal').innerHTML = `
    <div class="modal-header">
      <span class="modal-title">Jira-Tickets einspielen</span>
      <button class="modal-close" onclick="closeOverlay()">&#x2715;</button>
    </div>
    <div class="modal-body">
      <div class="form-group">${intro}</div>
      ${renderJiraStatusFilter()}
      ${renderJiraHandoverFilter()}
      ${renderJiraWorkFilter()}
      <div class="form-group">
        <label class="form-label">2 &middot; Antwort hier einfügen</label>
        <textarea class="form-textarea" id="jiraImportText" rows="8" placeholder='{"issues":[...]}' autofocus></textarea>
      </div>
      <button class="btn btn-primary" style="width:100%" onclick="submitJiraImport()">3 &middot; Einspielen</button>
      <div class="form-hint" style="margin-top:10px;text-align:center">
        Von einem anderen Gerät eingespielt?
        <a href="#" onclick="event.preventDefault(); closeOverlay(); refreshJiraSync()">Datei neu einlesen</a>
      </div>
    </div>
  `;
  openOverlay();
}

// Welche Status zaehlen. Aktive Chips = zaehlt, durchgestrichen = ignoriert.
// Die Liste sind alle je gesehenen Status, damit ein ausgeschlossener nicht
// verschwindet, sobald ihn die JQL nicht mehr mitliefert.
function renderJiraStatusFilter() {
  const known = jiraKnownStatuses();
  if (!known.length) {
    return `
      <div class="form-group">
        <label class="form-label">Status</label>
        <div class="form-hint">Nach dem ersten Einspielen lässt sich hier wählen, welche Status zählen.</div>
      </div>
    `;
  }
  const excluded = jiraExcludedStatuses().length;
  return `
    <div class="form-group">
      <label class="form-label">Status &mdash; welche zählen</label>
      <div class="jira-status-filter">
        ${known.map(status => `
          <button type="button" class="jira-status-chip ${isJiraStatusExcluded(status) ? 'off' : 'on'}"
            onclick="toggleJiraStatusFilter(${JSON.stringify(status).replace(/"/g, '&quot;')})">${esc(status)}</button>
        `).join('')}
      </div>
      <div class="form-hint">
        ${excluded ? `${excluded} Status ${excluded === 1 ? 'wird' : 'werden'} ignoriert — wirkt sofort, auch auf den aktuellen Stand.` : 'Alle Status zählen. Klick blendet einen Status aus (z.B. Storniert, Geschlossen).'}
      </div>
    </div>
  `;
}

function toggleJiraStatusFilter(status) {
  toggleJiraStatusExcluded(status);
  reopenJiraImportKeepingDraft();
}

// Welche Status bedeuten "liegt nicht mehr beim Entwickler" (QA, Review,
// Abnahme). Solche Bloecke bekommen in der Planung einen Marker: die Person
// ist fast frei, aber noch nicht ganz.
function renderJiraHandoverFilter() {
  const known = jiraKnownStatuses().filter(s => !isJiraStatusExcluded(s));
  if (!known.length) return '';
  const picked = jiraHandoverStatuses().length;
  return `
    <div class="form-group">
      <label class="form-label">Status &mdash; wartet woanders</label>
      <div class="jira-status-filter">
        ${known.map(status => `
          <button type="button" class="jira-status-chip ${isJiraHandoverStatus(status) ? 'handover' : ''}"
            onclick="toggleJiraHandoverFilter(${JSON.stringify(status).replace(/"/g, '&quot;')})">${esc(status)}</button>
        `).join('')}
      </div>
      <div class="form-hint">
        ${picked
          ? `${picked} Status ${picked === 1 ? 'gilt' : 'gelten'} als Übergabe — Blöcke dazu werden in der Planung markiert.`
          : 'Keiner gewählt. Markiere die Status, bei denen das Ticket beim Entwickler weg ist (z.B. QA, Review) — dann zeigt die Planung, wer eigentlich frei ist.'}
      </div>
    </div>
  `;
}

// Ab welchem Status ein Auftrag "in Arbeit" ist (z.B. In Umsetzung).
// Davor gilt er im Teamboard als "Als Naechstes".
function renderJiraWorkFilter() {
  const known = jiraKnownStatuses().filter(s => !isJiraStatusExcluded(s) && !isJiraHandoverStatus(s));
  if (!known.length) return '';
  const picked = jiraWorkStatuses().length;
  return `
    <div class="form-group">
      <label class="form-label">Status &mdash; Auftrag in Arbeit</label>
      <div class="jira-status-filter">
        ${known.map(status => `
          <button type="button" class="jira-status-chip ${isJiraWorkStatus(status) ? 'work' : ''}"
            onclick="toggleJiraWorkFilter(${JSON.stringify(status).replace(/"/g, '&quot;')})">${esc(status)}</button>
        `).join('')}
      </div>
      <div class="form-hint">
        ${picked
          ? `Ein Auftrag in ${picked === 1 ? 'diesem Status' : 'diesen Status'} zählt im Teamboard als „in Arbeit“, ab da läuft „seit X Tagen“. Zugewiesen, aber davor: „Als Nächstes“.`
          : 'Keiner gewählt — dann gilt Jiras Kategorie „in Arbeit“. Markiere den Status des Auftrags, ab dem wirklich umgesetzt wird (z.B. In Umsetzung).'}
      </div>
    </div>
  `;
}

function toggleJiraWorkFilter(status) {
  toggleJiraWorkStatus(status);
  reopenJiraImportKeepingDraft();
}

function toggleJiraHandoverFilter(status) {
  toggleJiraHandoverStatus(status);
  reopenJiraImportKeepingDraft();
}

// Nach einer Status-Auswahl das Menue neu bauen, ohne den eingefuegten
// JSON-Text zu verlieren.
function reopenJiraImportKeepingDraft() {
  const field = document.getElementById('jiraImportText');
  const draft = field ? field.value : '';
  render();
  openJiraImport();
  const restored = document.getElementById('jiraImportText');
  if (restored && draft) restored.value = draft;
}

async function submitJiraImport() {
  const field = document.getElementById('jiraImportText');
  const text = (field ? field.value : '').trim();
  if (!text) return;
  try {
    const snapshot = await importJiraJson(text);
    const count = Object.values(snapshot.assignees || {}).reduce((sum, list) => sum + list.length, 0);
    closeOverlay();
    render();
    const d = snapshot.diff || {};
    const parts = [];
    if (d.added) parts.push(`${d.added} neu`);
    if (d.retitled) parts.push(`${d.retitled} umbenannt`);
    if (d.restatused) parts.push(`${d.restatused} Status`);
    if (d.gone) parts.push(`${d.gone} weg`);
    const summary = d.first
      ? `${count} Tickets eingespielt`
      : parts.length
        ? `${parts.join(', ')} (${count} Tickets)`
        : `Keine Änderungen (${count} Tickets)`;
    toast(snapshot.truncated ? `${summary} — Jira hat mehr, als in eine Antwort passt` : summary);
  } catch (error) {
    toast(error.message || 'Einspielen fehlgeschlagen');
  }
}

function renderPersonJiraBlock(person) {
  if (!jiraSyncData) {
    return `
      <div class="team-section-block">
        <div class="card-header">
          <span class="card-title">jira tickets</span>
          <button class="jira-sync-stamp" type="button" onclick="event.stopPropagation(); openJiraImport()">einspielen &#8635;</button>
        </div>
        <div class="team-empty-copy">Noch keine Tickets eingespielt.</div>
      </div>
    `;
  }
  const tickets = jiraTicketsForPerson(person);
  if (tickets === null) {
    return `
      <div class="team-section-block">
        <div class="card-header">
          <span class="card-title">jira tickets</span>
          ${jiraSyncStamp()}
        </div>
        <div class="team-empty-copy">Keine Jira Account-ID hinterlegt &mdash; im Profil unter &bdquo;Bearbeiten&ldquo; ergänzen.</div>
      </div>
    `;
  }
  return `
    <div class="team-section-block">
      <div class="card-header">
        <span class="card-title">jira tickets (${tickets.length})</span>
        ${jiraSyncStamp()}
      </div>
      ${tickets.length ? `
        <div class="jira-ticket-list">
          ${tickets.map(t => {
            const url = jiraUrl(t.key);
            const keyEl = url
              ? `<a class="jira-ticket-key" href="${esc(url)}" target="_blank" rel="noopener">${esc(t.key)}</a>`
              : `<span class="jira-ticket-key">${esc(t.key)}</span>`;
            return `
              <div class="jira-ticket-row">
                ${keyEl}
                <span class="jira-ticket-summary" title="${esc(t.summary || '')}">${esc(t.summary || '')}</span>
                <span class="jira-status-chip jira-status-${esc(t.statusCategory || 'new')}">${esc((t.status || '').toLowerCase())}</span>
              </div>
            `;
          }).join('')}
        </div>
      ` : '<div class="team-empty-copy">Keine offenen Tickets assigned</div>'}
    </div>
  `;
}

// Woran die Person laut Planung gerade sitzt: alle Bloecke, deren Spanne
// heute umfasst — auch die, die auf QA/Review warten, denn "offen" heisst
// hier "noch nicht erledigt", nicht "bindet die Person". Darunter die
// naechsten kommenden, damit man sieht, was danach anliegt.
const TEAM_UPCOMING_BLOCKS = 3;

function personOpenPlanBlocks(personId, date = todayStr()) {
  return (data.blocks || [])
    .filter(b => b.personId === personId && !isAbsenceBlock(b) && !isBlockParked(b))
    .map(blockView)
    .filter(b => b.state !== 'done' && b.start <= date && b.end >= date)
    .sort((a, b) => a.end.localeCompare(b.end));
}

function renderPersonPlanBlocks(person) {
  return `
    <div class="team-section-block team-section-planung">
      <div class="tf-blocks-head">
        <h3 style="margin:0">Arbeit laut Jira</h3>
        <button class="tf-blocks-link" type="button" onclick="navigate('planung')">Im Teamboard zeigen &rarr;</button>
      </div>
      ${renderPersonWorkPanel(person, { withMrs: true })}
    </div>`;
}

function renderTeam() {
  const sudo = isSudoMode();
  const teamPersons = data.persons
    .filter(p => p.type !== 'kontakt')
    .slice()
    .sort(comparePersonsByName);
  const selectedId = teamPersons.some(person => person.id === viewState.personId)
    ? viewState.personId
    : (teamPersons[0]?.id || null);
  const selectedPerson = selectedId ? data.persons.find(person => person.id === selectedId) : null;
  const selectedItems = selectedPerson ? data.items.filter(item => item.personId === selectedPerson.id) : [];
  const selectedOpenItems = selectedItems.filter(item => item.status !== 'done' && !isGrowthEntry(item)).sort(compareByDueDate);
  const selectedGrowth = selectedItems
    .filter(isGrowthEntry)
    .sort(compareItemsByDateDesc);
  const growthFilter = viewState.teamGrowthFilter || 'all';
  const selectedGrowthItems = growthFilter === 'all'
    ? selectedGrowth
    : selectedGrowth.filter(item => item.type === growthFilter);
  const selectedGrowthSignal = selectedPerson ? personGrowthSignal(selectedPerson.id, 30) : { highlights: 0, concerns: 0 };
  const selectedMeetings = selectedPerson
    ? data.meetings
      .filter(meeting => meetingParticipantIds(meeting).includes(selectedPerson.id))
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    : [];
  return `
    <div class="section-header">
      ${renderPeopleTabs(false)}
    </div>
    ${teamPersons.length ? `
      <div class="team-layout">
        <aside class="team-sidebar card">
          <div class="card-header">
            <span class="card-title">Team (${teamPersons.length})</span>
          </div>
        ${teamPersons.map(p => {
          const itemCount = data.items.filter(i => i.personId === p.id && i.status !== 'done' && !isGrowthEntry(i)).length;
          const isActive = p.id === selectedId;
          return `
            <div class="team-list-row ${isActive ? 'active' : ''}" onclick="navigate('team', {personId:'${p.id}'})" role="button" tabindex="0" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();navigate('team', {personId:'${p.id}'})}">
              <div class="team-list-main">
                ${personAvatar(p, 'md')}
                <div class="team-list-copy">
	                  <div class="team-list-head">
	                    <div class="team-list-name">
	                      ${esc(p.name)}
	                    </div>
	                  </div>
	                  ${sudo ? `<div class="team-list-push">${p.pushDirection ? esc(p.pushDirection) : '&nbsp;'}</div>` : ''}
	                  <div class="team-list-meta">
	                    <span>${itemCount} offen</span>

                  </div>
                </div>
              </div>
            </div>
          `;
        }).join('')}
        </aside>
        <section class="team-detail-panel card">
          ${selectedPerson ? `
            <div class="team-detail-header">
              <div class="team-detail-topline">
                <div class="team-detail-identity">
                  ${personAvatar(selectedPerson, 'lg')}
                  <div class="team-detail-copy">
	                    <div class="team-detail-name">
	                      ${esc(selectedPerson.name)}
	                    </div>
	                    ${sudo ? `<div class="team-detail-focus-line">
	                      <span class="team-detail-meta-label">Fokus</span>
	                      <strong class="team-detail-focus-value">${selectedPerson.pushDirection ? esc(selectedPerson.pushDirection) : 'Kein Fokus hinterlegt'}</strong>
	                    </div>` : `<div class="team-detail-focus-line">${sudoLockedPlaceholder('Fokus')}</div>`}
                    <div class="team-detail-links">
                      ${renderMemberLinkBar(selectedPerson)}
                    </div>
                  </div>
                </div>
                <div class="team-detail-actions">
                  <button class="btn btn-secondary btn-sm" onclick="openMeetingForm('oneOnOne', '${selectedPerson.id}')">+ 1:1</button>
                  <button class="btn btn-secondary btn-sm" onclick="openPersonDossierExport('${selectedPerson.id}')">Dossier .md</button>
                  <button class="btn btn-secondary btn-sm" onclick="openPersonForm('${selectedPerson.id}')">Bearbeiten</button>
                </div>
              </div>
            </div>

            ${renderPersonPlanBlocks(selectedPerson)}

            <div class="team-detail-grid">
              <div class="team-section-block">
                <div class="card-header">
                  <span class="card-title">Offene Aufgaben (${selectedOpenItems.length})</span>
                </div>
                ${selectedOpenItems.length ? `
                  <ul class="item-list">
                    ${selectedOpenItems.map(item => renderItem(item, false, { compact: true })).join('')}
                  </ul>
                ` : '<div class="team-empty-copy">Keine offenen Aufgaben</div>'}
              </div>
              <div class="team-section-block">
                <div class="card-header">
                  <span class="card-title">Meetings (${selectedMeetings.length})</span>
                </div>
                ${selectedMeetings.length ? `
                  <div class="team-meeting-list team-meeting-list-scroll">
                    ${selectedMeetings.map(meeting => `
                      <button class="team-meeting-row" onclick="navigate('meetings:detail', {meetingId:'${meeting.id}'})">
                        <span class="team-meeting-title">${meetingDisplayTitle(meeting)}</span>
                        <span class="team-meeting-date">${formatDate(meeting.date)}</span>
                      </button>
                    `).join('')}
                  </div>
                ` : '<div class="team-empty-copy">Noch keine Meetings</div>'}
              </div>
            </div>

            ${renderPersonSupportYears(selectedPerson)}

	            ${sudo ? `<div class="team-section-block">
                <div class="card-header">
                  <span class="card-title">Growth Journal</span>
                  <span style="color:var(--text-muted);font-size:12px">30 Tage · +${selectedGrowthSignal.highlights} / -${selectedGrowthSignal.concerns}</span>
                </div>
                <div class="filters">
                  <button class="filter-btn ${growthFilter === 'all' ? 'active' : ''}" onclick="viewState.teamGrowthFilter='all';render()">Alle</button>
                  <button class="filter-btn ${growthFilter === 'highlight' ? 'active' : ''}" onclick="viewState.teamGrowthFilter='highlight';render()">Highlights</button>
                  <button class="filter-btn ${growthFilter === 'concern' ? 'active' : ''}" onclick="viewState.teamGrowthFilter='concern';render()">Concerns</button>
                </div>
	                ${selectedGrowthItems.length ? `
	                  <div class="growth-list">
	                    ${selectedGrowthItems.map(item => `
                      <div class="growth-entry growth-${item.type}" onclick="openEditItem('${item.id}')">
                        <span class="growth-date">${formatDateShort(item.date) || '&ndash;'}</span>
                        <span class="badge badge-${item.type}">${itemTypeLabel(item.type)}</span>
                        <span class="growth-text">${esc(item.text)}</span>
                      </div>
                    `).join('')}
	                  </div>
	                ` : `<div class="team-empty-copy">Noch keine Highlights oder Concerns f&uuml;r ${esc(selectedPerson.name)}.</div>`}
	            </div>` : `<div class="team-section-block">${sudoLockedPlaceholder('growth journal')}</div>`}

	            ${sudo ? `<div class="meeting-detail-section team-section-block">
	              <h3>Notizen</h3>
	              <textarea class="form-textarea" rows="5" placeholder="Interne Notizen..."
	                oninput="updatePersonFieldDebounced('${selectedPerson.id}','notes',this.value)">${esc(selectedPerson.notes || '')}</textarea>
	            </div>` : `<div class="meeting-detail-section team-section-block">${sudoLockedPlaceholder('Notizen')}</div>`}
          ` : `
            <div class="empty-state">
              <div class="empty-state-icon">&#128101;</div>
              <div class="empty-state-text">Teammitglied wählen</div>
            </div>
          `}
        </section>
      </div>
    ` : `
      <div class="empty-state">
        <div class="empty-state-icon">&#128101;</div>
        <div class="empty-state-text">Noch keine Teammitglieder angelegt</div>
      </div>
    `}
  `;
}

// Support-Rotation auf einen Blick: pro Jahr eine Zeile mit 12 Monaten.
// Klick auf einen Monat schaltet ihn um, dieselben Daten wie im Planungs-Editor.
function renderPersonSupportYears(person) {
  const months = (person.supportMonate || []).slice().sort();
  const currentMonth = todayStr().slice(0, 7);
  const currentYear = Number(currentMonth.slice(0, 4));
  const years = months.map(m => Number(m.slice(0, 4)));
  const firstYear = Math.min(currentYear - 1, ...years);
  const lastYear = Math.max(currentYear, ...years);
  const labels = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
  const past = months.filter(m => m <= currentMonth);
  const summary = months.length
    ? `${months.length} ${months.length === 1 ? 'Monat' : 'Monate'}${past.length ? ` · zuletzt ${formatMonthName(past[past.length - 1])}` : ''}`
    : 'Noch nie eingeteilt';

  const rows = [];
  for (let y = lastYear; y >= firstYear; y--) {
    rows.push(`
      <div class="support-year-row">
        <span class="support-year-label">${y}</span>
        ${labels.map((label, i) => {
          const month = `${y}-${String(i + 1).padStart(2, '0')}`;
          const active = months.includes(month);
          const action = active ? 'removeSupportMonth' : 'addSupportMonth';
          const classes = ['support-year-cell', active ? 'is-active' : '', month === currentMonth ? 'is-current' : ''].filter(Boolean).join(' ');
          return `<button type="button" class="${classes}" onclick="${action}('${person.id}','${month}')" title="${esc(formatMonthName(month))}${active ? ' · Support (Klick entfernt)' : ' · Klick trägt ein'}" aria-pressed="${active}">${label}</button>`;
        }).join('')}
      </div>`);
  }

  return `
    <div class="team-section-block">
      <div class="card-header">
        <span class="card-title">Support-Rotation</span>
        <span class="support-year-summary">${summary}</span>
      </div>
      <div class="support-years">${rows.join('')}</div>
    </div>`;
}

// ============================================================
// PERSON DETAIL
// ============================================================
function renderPersonDetail() { return renderTeam(); }

// ============================================================
// KONTAKTE VIEW
// ============================================================
function renderKontakte() {
  const kontakte = data.persons
    .filter(p => p.type === 'kontakt')
    .slice()
    .sort(comparePersonsByName);
  const selectedId = kontakte.some(person => person.id === viewState.personId)
    ? viewState.personId
    : (kontakte[0]?.id || null);
  const selectedPerson = selectedId ? data.persons.find(person => person.id === selectedId) : null;
  const selectedItems = selectedPerson ? data.items.filter(item => item.personId === selectedPerson.id) : [];
  const selectedOpenItems = selectedItems.filter(item => item.status !== 'done' && !isGrowthEntry(item)).sort(compareByDueDate);
  return `
    <div class="section-header">
      ${renderPeopleTabs(true)}
    </div>
    ${kontakte.length ? `
      <div class="team-layout">
        <aside class="team-sidebar card">
          <div class="card-header">
            <span class="card-title">Kontakte (${kontakte.length})</span>
          </div>
          ${kontakte.map(p => {
            const itemCount = data.items.filter(i => i.personId === p.id && i.status !== 'done' && !isGrowthEntry(i)).length;
            const isActive = p.id === selectedId;
            const openLevel = Math.min(4, itemCount);
            return `
              <div class="team-list-row ${isActive ? 'active' : ''}" onclick="navigate('kontakte', {personId:'${p.id}'})" role="button" tabindex="0" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();navigate('kontakte', {personId:'${p.id}'})}">
              <div class="team-list-main">
                ${personAvatar(p, 'md')}
                <div class="team-list-copy">
                  <div class="team-list-name">${esc(p.name)}</div>
                  <div class="contact-open-indicator" aria-label="${itemCount} offene Items" title="${itemCount} offene Items">
                    ${Array.from({ length: 4 }, (_, idx) => `<span class="contact-open-dot ${idx < openLevel ? 'active' : ''}"></span>`).join('')}
                  </div>
                </div>
              </div>
              </div>
            `;
          }).join('')}
        </aside>
        <section class="team-detail-panel card">
          ${selectedPerson ? `
            <div class="team-detail-header">
              <div class="team-detail-identity">
                ${personAvatar(selectedPerson, 'lg')}
                <div class="team-detail-copy" style="flex:1;min-width:0">
                  <div class="team-detail-topline">
                    <div class="team-detail-name">${esc(selectedPerson.name)}</div>
                    <div class="team-detail-actions">
                      <button class="btn btn-secondary btn-sm" onclick="openPersonForm('${selectedPerson.id}')">Bearbeiten</button>
                    </div>
                  </div>
                  <div class="team-detail-push">Kontakt</div>
                </div>
              </div>
            </div>

	            <div>
	              <div>
	                <div class="card-header">
                  <span class="card-title">Offene Aufgaben (${selectedOpenItems.length})</span>
                </div>
                ${selectedOpenItems.length
                  ? `<ul class="item-list">${selectedOpenItems.slice(0, 10).map(item => renderItem(item, false, { compact: true })).join('')}</ul>`
                  : '<div class="team-empty-copy">Keine offenen Aufgaben</div>'}
              </div>
	            </div>
          ` : `
            <div class="empty-state">
              <div class="empty-state-icon">&#128101;</div>
              <div class="empty-state-text">Kontakt wählen</div>
            </div>
          `}
        </section>
      </div>
    ` : `
      <div class="empty-state">
        <div class="empty-state-icon">&#128101;</div>
        <div class="empty-state-text">Noch keine Kontakte angelegt</div>
      </div>
    `}
  `;
}

// ============================================================
// KONTAKT DETAIL
// ============================================================
function renderKontaktDetail() {
  const p = data.persons.find(p => p.id === viewState.personId);
  if (!p) return '<div>Kontakt nicht gefunden</div>';
  const items = data.items.filter(i => i.personId === p.id);
  const openItems = items.filter(i => i.status !== 'done');

  return `
    <button class="back-btn" onclick="navigate('kontakte')">&#8592; Zurück</button>

    <div class="person-detail-header">
      <div class="person-avatar">${p.name.charAt(0).toUpperCase()}</div>
      <div>
        <div style="font-size:22px;font-weight:700">${esc(p.name)}</div>
        <div style="color:var(--text-muted);font-size:12px">Kontakt</div>
      </div>
      <div style="margin-left:auto;display:flex;gap:8px">
        <button class="btn btn-secondary btn-sm" onclick="openPersonForm('${p.id}')">Bearbeiten</button>
      </div>
    </div>

    <div class="card">
      <div class="card-header"><span class="card-title">Offene Aufgaben (${openItems.length})</span></div>
      ${openItems.length ? '<ul class="item-list">' + openItems.map(i => renderItem(i)).join('') + '</ul>' : '<div style="color:var(--text-muted);font-size:14px">Keine offenen Aufgaben</div>'}
    </div>
	  `;
}

function renderPeopleTabs(contacts) {
  return `<div class="filters" aria-label="Personenbereich">
    <button class="filter-btn ${!contacts ? 'active' : ''}" onclick="navigate('team')">Team</button>
    <button class="filter-btn ${contacts ? 'active' : ''}" onclick="navigate('kontakte')">Kontakte</button>
  </div>`;
}
