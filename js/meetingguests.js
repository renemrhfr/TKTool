// ============================================================
// MEETING: PERSONEN UND TODOS DAZUHOLEN
// ============================================================
// Zwei Wege, ein Meeting (nicht 1:1, nicht Standup) mit dem zu fuellen,
// was schon offen ist:
//   @  Person dazuholen (Team oder Kontakt). Das Meeting zeigt dann alles,
//      was mit ihr offen ist: deine Todos und worauf du wartest. Beispiel:
//      das 1:1 mit dem eigenen Chef, der als Kontakt angelegt ist.
//      Nur im normalen Meeting; Team-Termine haben ihre Teilnehmer.
//   #  bestehende Todos anhaengen, fuer Themenbesprechungen. Das Todo
//      behaelt seine Herkunft (meetingId), das Meeting merkt sich nur den
//      Verweis (todoIds). Auch im Team-Termin, nicht im Standup.
// Beides gilt fuer die ganze Serie (gleicher Titel): ein neuer Termin
// uebernimmt Personen und offene Todos vom letzten, bis man ihn aendert.
// Im Picker: tippen filtert, ↑↓ waehlt, ⏎ holt dazu bzw. nimmt wieder raus.

function meetingAllowsPeople(m) {
  return !!m && meetingFormat(m) === 'meeting';
}

function meetingAllowsTodos(m) {
  return !!m && m.type !== 'oneOnOne' && meetingFormat(m) !== 'standup';
}

function seriesSource(m, field) {
  return earlierMeetingsInSeries(m).find(x => Array.isArray(x[field])) || null;
}

function meetingPeopleIds(m) {
  if (!m) return [];
  const ids = Array.isArray(m.peopleIds) ? m.peopleIds : (seriesSource(m, 'peopleIds')?.peopleIds || []);
  return ids.filter(id => data.persons.some(p => p.id === id));
}

function meetingPeople(m) {
  return meetingPeopleIds(m).map(id => data.persons.find(p => p.id === id)).filter(Boolean).sort(comparePersonsByName);
}

function meetingTodoIds(m) {
  if (!m) return [];
  if (Array.isArray(m.todoIds)) return m.todoIds.filter(id => data.items.some(i => i.id === id));
  const prev = seriesSource(m, 'todoIds');
  if (!prev) return [];
  return prev.todoIds.filter(id => { const i = data.items.find(x => x.id === id); return i && i.status !== 'done'; });
}

function meetingTodos(m) {
  return meetingTodoIds(m).map(id => data.items.find(i => i.id === id)).filter(Boolean)
    .sort((a, b) => (a.status === 'done') - (b.status === 'done') || compareByDueDate(a, b));
}

// Fuer die Erfassung: ist genau eine Person im Meeting, ist sie vorbelegt.
function meetingDefaultPersonId(m) {
  if (!m) return null;
  if (m.personId) return m.personId;
  const people = meetingAllowsPeople(m) ? meetingPeopleIds(m) : [];
  return people.length === 1 ? people[0] : null;
}

function personOpenItems(personId, exceptMeetingId) {
  return data.items
    .filter(i => i.personId === personId && i.type === 'todo' && !i.deleted
      && (i.status === 'todo' || i.status === 'waiting') && i.meetingId !== exceptMeetingId)
    .sort((a, b) => (a.status === 'waiting') - (b.status === 'waiting') || compareByDueDate(a, b));
}

function toggleMeetingPerson(meetingId, personId) {
  const m = data.meetings.find(x => x.id === meetingId);
  if (!m) return;
  const ids = meetingPeopleIds(m);
  const had = ids.includes(personId);
  m.peopleIds = had ? ids.filter(id => id !== personId) : [...ids, personId];
  saveData(data);
  return !had;
}

function toggleMeetingTodo(meetingId, itemId) {
  const m = data.meetings.find(x => x.id === meetingId);
  if (!m) return;
  const ids = meetingTodoIds(m);
  const had = ids.includes(itemId);
  m.todoIds = had ? ids.filter(id => id !== itemId) : [...ids, itemId];
  saveData(data);
  return !had;
}

function removeMeetingPerson(meetingId, personId) {
  toggleMeetingPerson(meetingId, personId);
  render();
}

function removeMeetingTodo(meetingId, itemId) {
  toggleMeetingTodo(meetingId, itemId);
  render();
}

// --- Anzeige im Meeting ----------------------------------------------------
function mgItemRow(item, meetingId) {
  const remove = `<button type="button" class="mg-remove" title="Aus dem Meeting nehmen" onclick="event.stopPropagation();removeMeetingTodo('${meetingId}','${item.id}')">&#x2715;</button>`;
  const row = mfTakeawayRow(item, item.status === 'waiting' ? 'WART' : item.status === 'done' ? 'OK' : 'TODO',
    item.status === 'waiting' ? 'warn' : item.status === 'done' ? 'ok' : 'muted', remove);
  return row;
}

function renderMeetingPeopleBox(m) {
  if (!meetingAllowsPeople(m)) return '';
  const people = meetingPeople(m);
  const inherited = !Array.isArray(m.peopleIds) && people.length;
  // Was schon unter "Todos zum Thema" haengt, steht nicht doppelt da.
  const attached = new Set(meetingAllowsTodos(m) ? meetingTodoIds(m) : []);
  const blocks = people.map(p => {
    const items = personOpenItems(p.id, m.id).filter(i => !attached.has(i.id));
    const mine = items.filter(i => i.status === 'todo').length;
    const waiting = items.length - mine;
    const count = [mine ? `${mine} von dir` : '', waiting ? `${waiting} wartest du` : ''].filter(Boolean).join(' · ');
    return `
      <div class="mg-person">
        <div class="mg-person-head">
          <button type="button" class="mg-person-name" onclick="openPersonById('${p.id}')" title="Öffnen">${personAvatar(p, 'sm')}<span>${esc(p.name)}</span></button>
          <span class="mg-kind">${p.type === 'kontakt' ? 'Kontakt' : 'Team'}</span>
          <span class="mf-section-note">${count || 'nichts offen'}</span>
          <button type="button" class="mg-remove" title="Aus dem Meeting nehmen" onclick="removeMeetingPerson('${m.id}','${p.id}')">&#x2715;</button>
        </div>
        ${items.map(i => mfTakeawayRow(i, i.status === 'waiting' ? 'WART' : 'TODO', i.status === 'waiting' ? 'warn' : 'muted')).join('')}
      </div>`;
  }).join('');
  return `
    <section class="mf-section mf-box mg-box">
      <div class="mf-section-head"><button type="button" class="mf-section-title mg-add" onclick="openMeetingPeoplePicker()"><kbd>@</kbd> Personen ${people.length ? `<span class="mf-count">${people.length}</span>` : ''}</button>
        <span class="mf-section-note">${inherited ? 'vom letzten Termin · ' : ''}alles Offene mit ihnen</span></div>
      ${blocks || `<div class="mf-muted mg-empty"><kbd>@</kbd> holt eine Person dazu, aus dem Team oder den Kontakten. Dann steht hier, was mit ihr offen ist: deine Todos und worauf du wartest.</div>`}
    </section>`;
}

function renderMeetingTodosBox(m) {
  if (!meetingAllowsTodos(m)) return '';
  const items = meetingTodos(m);
  const inherited = !Array.isArray(m.todoIds) && items.length;
  const open = items.filter(i => i.status !== 'done').length;
  return `
    <section class="mf-section mf-box mg-box">
      <div class="mf-section-head"><button type="button" class="mf-section-title mg-add" onclick="openMeetingTodoPicker()"><kbd>#</kbd> Todos zum Thema ${open ? `<span class="mf-count">${open}</span>` : ''}</button>
        <span class="mf-section-note">${inherited ? 'offen vom letzten Termin · ' : ''}${items.length ? `${items.length - open}/${items.length} erledigt` : 'bestehende Todos anhängen'}</span></div>
      ${items.length
        ? items.map(i => mgItemRow(i, m.id)).join('')
        : '<div class="mf-muted mg-empty"><kbd>#</kbd> hängt bestehende Todos an: tippen sucht, <kbd>⏎</kbd> hängt an. Das Todo bleibt, wo es war.</div>'}
    </section>`;
}

// --- Picker -------------------------------------------------------------------
const mgPicker = { kind: null, query: '', index: 0 };

function mgCandidates() {
  const m = mfMeeting();
  if (!m) return [];
  const words = qaNormalize(mgPicker.query).split(/\s+/).filter(Boolean);
  const hit = text => { const hay = qaNormalize(text || ''); return words.every(w => hay.includes(w)); };
  if (mgPicker.kind === 'people') {
    const on = new Set(meetingPeopleIds(m));
    const list = data.persons.filter(p => !p.deleted && hit(p.name))
      .sort((a, b) => on.has(b.id) - on.has(a.id) || (a.type === 'kontakt') - (b.type === 'kontakt') || comparePersonsByName(a, b))
      .map(p => ({ kind: 'person', id: p.id, on: on.has(p.id), person: p }));
    const name = mgPicker.query.trim();
    if (name && !data.persons.some(p => qaNormalize(p.name) === qaNormalize(name))) list.push({ kind: 'new', name });
    return list;
  }
  const on = new Set(meetingTodoIds(m));
  return data.items
    .filter(i => i.type === 'todo' && !i.deleted && (on.has(i.id) || (i.status !== 'done' && i.meetingId !== m.id)))
    .filter(i => hit(`${i.text} ${i.personId ? personName(i.personId) : ''}`))
    .sort((a, b) => on.has(b.id) - on.has(a.id) || compareByDueDate(a, b))
    .map(i => ({ kind: 'todo', id: i.id, on: on.has(i.id), item: i }));
}

function mgRowHtml(c, idx) {
  const sel = idx === mgPicker.index ? 'is-sel' : '';
  const today = todayStr();
  if (c.kind === 'new') {
    return `<button type="button" class="mg-pick-row ${sel}" data-idx="${idx}" onclick="mgPick(${idx})"><span class="mg-pick-check">+</span>
      <span class="mg-pick-text">„${esc(c.name)}“ als Kontakt anlegen und dazuholen</span><span></span></button>`;
  }
  if (c.kind === 'person') {
    const open = personOpenItems(c.id, null).length;
    return `<button type="button" class="mg-pick-row ${sel} ${c.on ? 'is-on' : ''}" data-idx="${idx}" onclick="mgPick(${idx})"><span class="mg-pick-check">${c.on ? '&#10003;' : ''}</span>
      <span class="mg-pick-text">${personAvatar(c.person, 'sm')} ${esc(c.person.name)} <span class="mg-kind">${c.person.type === 'kontakt' ? 'Kontakt' : 'Team'}</span></span>
      <span class="mf-right">${open ? `${open} offen` : ''}</span></button>`;
  }
  const i = c.item;
  const date = i.date ? (i.date < today && i.status !== 'done' ? `überfällig ${formatDateShort(i.date)}` : formatDateShort(i.date)) : '';
  return `<button type="button" class="mg-pick-row ${sel} ${c.on ? 'is-on' : ''}" data-idx="${idx}" onclick="mgPick(${idx})"><span class="mg-pick-check">${c.on ? '&#10003;' : ''}</span>
    <span class="mg-pick-text">${esc(i.text)}${i.personId ? ` <span class="mg-kind">@${esc(personName(i.personId))}</span>` : ''}${i.status === 'waiting' ? ' <span class="mf-tag">wartet</span>' : ''}${i.status === 'done' ? ' <span class="mf-tag">erledigt</span>' : ''}</span>
    <span class="mf-right">${esc(date)}</span></button>`;
}

function mgRenderRows() {
  const list = mgCandidates();
  if (mgPicker.index >= list.length) mgPicker.index = Math.max(0, list.length - 1);
  const el = document.getElementById('mgRows');
  if (!el) return;
  el.innerHTML = list.length
    ? list.map(mgRowHtml).join('')
    : `<div class="mf-muted mg-empty">${mgPicker.kind === 'people' ? 'Namen tippen: ⏎ legt einen neuen Kontakt an.' : 'Keine offenen Todos gefunden.'}</div>`;
  el.querySelector('.is-sel')?.scrollIntoView({ block: 'nearest' });
}

function openMeetingPicker(kind) {
  const m = mfMeeting();
  if (!m) return;
  if (kind === 'people' && !meetingAllowsPeople(m)) { toast(m.type === 'oneOnOne' ? 'Im 1:1 ist die Person schon gesetzt' : 'Personen holst du im normalen Meeting dazu, im Team-Termin über die Teilnehmer', 2800); return; }
  if (kind === 'todos' && !meetingAllowsTodos(m)) { toast('Todos anhängen geht im Meeting und im Team-Termin', 2500); return; }
  Object.assign(mgPicker, { kind, query: '', index: 0 });
  const people = kind === 'people';
  document.getElementById('modal').innerHTML = `
    <div class="modal-header"><span class="modal-title"><kbd>${people ? '@' : '#'}</kbd> ${people ? 'Person dazuholen' : 'Todos anhängen'}</span><button class="modal-close" onclick="closeOverlay()">&#x2715;</button></div>
    <div class="modal-body mg-picker">
      <input id="mgInput" class="contact-input" autocomplete="off" spellcheck="false"
        placeholder="${people ? 'Name aus Team oder Kontakten …' : 'Todo oder Person suchen …'}"
        oninput="mgPicker.query=this.value;mgPicker.index=0;mgRenderRows()" onkeydown="onMeetingPickerKey(event)">
      <div class="mg-pick-rows" id="mgRows"></div>
      <div class="sheet-foot"><span class="mf-muted">tippen sucht · <kbd>↑</kbd><kbd>↓</kbd> wählen · <kbd>⏎</kbd> ${people ? 'dazuholen' : 'anhängen'} / wieder raus · <kbd>Esc</kbd> fertig</span></div>
    </div>`;
  openOverlay();
  mgRenderRows();
  setTimeout(() => document.getElementById('mgInput')?.focus(), 30);
}

function openMeetingPeoplePicker() { openMeetingPicker('people'); }
function openMeetingTodoPicker() { openMeetingPicker('todos'); }

function mgPick(idx) {
  const m = mfMeeting();
  const c = mgCandidates()[idx];
  if (!m || !c) return;
  mgPicker.index = idx;
  if (c.kind === 'new') {
    const person = { id: uid(), name: c.name, type: 'kontakt', pushDirection: '' };
    data.persons.push(person);
    toggleMeetingPerson(m.id, person.id);
    toast(`Kontakt „${c.name}“ angelegt und dazugeholt`);
    mgPicker.query = '';
    const input = document.getElementById('mgInput');
    if (input) input.value = '';
  } else if (c.kind === 'person') {
    const added = toggleMeetingPerson(m.id, c.id);
    toast(added ? `${c.person.name} dazugeholt` : `${c.person.name} rausgenommen`, 1500);
  } else {
    const added = toggleMeetingTodo(m.id, c.id);
    toast(added ? 'Todo angehängt' : 'Todo rausgenommen', 1500);
  }
  render();
  mgRenderRows();
  document.getElementById('mgInput')?.focus();
}

function onMeetingPickerKey(e) {
  const n = mgCandidates().length;
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    if (mgPicker.query) { e.target.value = ''; mgPicker.query = ''; mgPicker.index = 0; mgRenderRows(); } else closeOverlay();
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (n) mgPicker.index = (mgPicker.index + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
    mgRenderRows();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    e.stopPropagation();
    if (n) mgPick(mgPicker.index);
  }
}

// @ und # liegen je nach Tastatur auf AltGr/Option: darum vor der
// Modifier-Pruefung, aber nur im offenen Meeting und nicht beim Tippen.
document.addEventListener('keydown', e => {
  if (e.key !== '@' && e.key !== '#') return;
  if (e.metaKey || !String(currentView).startsWith('meetings:detail')) return;
  if (isOverlayOpen() || isTypingTarget(e.target) || !mfMeeting()) return;
  e.preventDefault();
  openMeetingPicker(e.key === '@' ? 'people' : 'todos');
});
