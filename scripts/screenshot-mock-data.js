// Erzeugt erfundene Daten fuer Screenshots: tktool-data.json und
// jira-tickets.json, relativ zu einem festen "heute" (TODAY). Personen,
// Tickets und Texte sind ausgedacht.
//
//   node scripts/screenshot-mock-data.js [zielordner]
//
// buildMockData(TODAY) laeuft auch im Browser: die Demo (scripts/build-demo.js)
// bettet die Funktion ein und erzeugt die Daten relativ zum echten Heute.
function buildMockData(TODAY) {
  const iso = d => d.toISOString().slice(0, 10);
  const base = new Date(TODAY + 'T12:00:00Z');
  const day = n => { const d = new Date(base); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
  const isWeekend = s => { const w = new Date(s + 'T12:00:00Z').getUTCDay(); return w === 0 || w === 6; };
  // n-ter Werktag ab heute (0 = heute bzw. naechster Werktag)
  const wd = n => {
    let d = 0, left = Math.abs(n), step = n < 0 ? -1 : 1;
    while (isWeekend(day(d))) d += step;
    while (left > 0) { d += step; if (!isWeekend(day(d))) left--; }
    return day(d);
  };
  const month = s => s.slice(0, 7);
  let seq = 0;
  const id = p => `${p}${(++seq).toString(36).padStart(4, '0')}`;

  // --- Personen -------------------------------------------------------
  const team = [
    ['lena', 'Lena Hofer', 'Architektur-Ownership für die Schaden-API übernehmen'],
    ['jonas', 'Jonas Berger', 'Mehr Sichtbarkeit: Ergebnisse selbst im Review präsentieren'],
    ['miriam', 'Miriam Novak', 'Vom Umsetzen zum Zerlegen: Stories selbst schneiden'],
    ['david', 'David Steiner', 'Testabdeckung im Tarifrechner als Thema treiben'],
    ['sophie', 'Sophie Wagner', 'Onboarding abschließen, erste eigene Stories end-to-end'],
    ['felix', 'Felix Gruber', 'Ops-Wissen ins Team tragen, Runbooks schreiben'],
  ];
  const persons = team.map(([key, name, push]) => ({
    id: 'p_' + key, name, type: 'team', pushDirection: push,
    jiraUrl: 'https://jira.example.com/issues/?filter=assignee-' + key,
    jiraAccountId: 'acc-' + key,
    gitlabMrUrl: 'https://gitlab.example.com/dashboard/merge_requests?assignee_username=' + key,
    supportMonate: [],
  }));
  const P = Object.fromEntries(persons.map(p => [p.id.slice(2), p.id]));
  persons.find(p => p.id === P.felix).supportMonate = [month(day(-20)), month(day(0)), month(day(95))];
  persons.find(p => p.id === P.david).supportMonate = [month(day(-50)), month(day(35))];
  persons.find(p => p.id === P.lena).supportMonate = [month(day(-80)), month(day(65))];
  persons.push(
    { id: 'p_andrea', name: 'Andrea Huber', type: 'kontakt', pushDirection: '' },
    { id: 'p_markus', name: 'Markus Lang', type: 'kontakt', pushDirection: '' },
    { id: 'p_thomas', name: 'Thomas Berger', type: 'kontakt', pushDirection: '' },
  );

  // --- Jira ----------------------------------------------------------
  // Auftraege mit Subtasks; jeder Subtask gehoert einer Person.
  const auftraege = [
    ['POL-412', 'Schadensmeldung: Fotos direkt aus der App hochladen', [
      ['POL-418', 'Upload-Endpoint mit Virenscan', 'lena', 'Development'],
      ['POL-419', 'Thumbnails im Sachbearbeiter-Frontend', 'sophie', 'Development'],
      ['POL-420', 'Größenlimit und Fehlermeldungen', 'sophie', 'Offen'],
    ]],
    ['POL-388', 'Tarifrechner: neue Selbstbehaltsstufen 2027', [
      ['POL-391', 'Tarifmatrix aus Excel importieren', 'david', 'Code Review'],
      ['POL-392', 'Regressionstests gegen Tarif 2026', 'david', 'Development'],
    ]],
    ['POL-430', 'Kündigungsstrecke barrierefrei machen', [
      ['POL-431', 'Formular-Labels und Fokusreihenfolge', 'miriam', 'Development'],
      ['POL-432', 'Screenreader-Test mit NVDA', 'miriam', 'Offen'],
    ]],
    ['POL-401', 'Partnerportal: SSO über Azure AD', [
      ['POL-403', 'OIDC-Flow und Token-Refresh', 'jonas', 'Development'],
      ['POL-404', 'Rollen-Mapping aus AD-Gruppen', 'jonas', 'Offen'],
      ['POL-405', 'Logout über alle Tabs', 'jonas', 'Offen'],
    ]],
    ['POL-377', 'Polizzen-PDF: Rendering auf neuen Service umstellen', [
      ['POL-379', 'Templates migrieren', 'lena', 'QA'],
    ]],
    ['OPS-77', 'Monitoring: Alerts für Batch-Läufe nachziehen', [
      ['OPS-78', 'Dashboard für Nachtlauf', 'felix', 'Development'],
      ['OPS-79', 'Runbook: Wiederanlauf Inkasso-Batch', 'felix', 'Offen'],
    ]],
    ['POL-440', 'Vertragsübersicht: Filter nach Sparte', [
      ['POL-441', 'Backend-Query und Index', 'miriam', 'Offen'],
    ]],
    // Liegt in QA -> im Standup ausgegraut
    ['POL-425', 'Kundenportal: Dokumente nach Polizze gruppieren', [
      ['POL-426', 'Gruppierung im Frontend', 'miriam', 'QA'],
    ]],
    // Ohne Block in der Planung -> landet im Posteingang
    ['POL-445', 'Adressänderung: Validierung gegen Post-API', [
      ['POL-446', 'API-Client mit Retry', 'david', 'Offen'],
    ]],
    ['OPS-81', 'Zertifikatsrotation automatisieren', [
      ['OPS-82', 'Renewal-Job in der Pipeline', 'felix', 'Offen'],
    ]],
    ['POL-460', 'Partnerportal: Audit-Logging', [
      ['POL-462', 'Login-Events ins Audit-Log', 'jonas', 'Development'],
    ]],
  ];
  // Status des Auftrags: "In Umsetzung" = in Arbeit, "Aufgaben" = zugewiesen,
  // noch nicht begonnen. Fix Versions mit Release-Datum wie aus Jira.
  const notStarted = new Set(['POL-440', 'POL-445', 'OPS-81']);
  const v264 = { name: '26.04.00.0', releaseDate: wd(10), released: false };
  const v265 = { name: '26.05.00.0', releaseDate: wd(32), released: false };
  const versionsOf = { 'POL-412': [v264], 'POL-388': [v264], 'POL-430': [v264], 'POL-401': [v265], 'POL-440': [v265], 'POL-460': [v265], 'POL-445': [v265] };
  const workSince = { 'POL-412': wd(-6), 'POL-388': wd(-11), 'POL-430': wd(-4), 'POL-401': wd(-12), 'OPS-77': wd(-8), 'POL-460': wd(-3), 'POL-450': wd(-1), 'POL-455': wd(-2), 'POL-377': wd(-9), 'POL-425': wd(-7) };
  const cat = s => (s === 'Offen' ? 'new' : 'indeterminate');
  // Tickets, an denen sich laenger nichts tut (Jira "updated").
  const stillSince = { 'POL-431': -7, 'POL-379': -6 };
  const assignees = Object.fromEntries(team.map(([k]) => ['acc-' + k, []]));
  const refs = {};
  for (const [key, summary, subs] of auftraege) {
    for (const [skey, ssum, who, status] of subs) {
      assignees['acc-' + who].push({
        key: skey, summary: ssum, status, statusCategory: cat(status),
        priority: 'Medium', type: 'Sub-task', updated: day(stillSince[skey] || -1) + 'T09:12:00.000+0200',
        parentKey: key, subtask: true, parentSummary: summary,
        parentStatus: notStarted.has(key) ? 'Aufgaben' : 'In Umsetzung',
        parentStatusCategory: notStarted.has(key) ? 'new' : 'indeterminate',
        fixVersions: [],
      });
    }
    const lead = subs[0][2];
    refs[key] = { status: notStarted.has(key) ? 'Aufgaben' : 'In Umsetzung',
      statusCategory: notStarted.has(key) ? 'new' : 'indeterminate', assignee: 'acc-' + lead,
      summary, parentKey: 'POL-300', subtask: false, parentSummary: '', fixVersions: versionsOf[key] || [] };
  }
  // Direkt zugewiesene Tickets ohne Subtasks
  assignees['acc-jonas'].push({ key: 'POL-450', summary: 'Hotfix: Prämienrundung bei Ratenzahlung', status: 'In Umsetzung',
    statusCategory: 'indeterminate', priority: 'High', type: 'Bug', updated: day(0) + 'T08:40:00.000+0200',
    parentKey: '', subtask: false, parentSummary: '' });
  refs['POL-450'] = { status: 'In Umsetzung', statusCategory: 'indeterminate', assignee: 'acc-jonas', fixVersions: [{ name: '26.03.01.0', releaseDate: wd(-1), released: false }],
    summary: 'Hotfix: Prämienrundung bei Ratenzahlung', parentKey: '', subtask: false, parentSummary: '' };
  // Umgehaengt: Block steht noch bei Jonas, das Ticket liegt jetzt bei Felix
  assignees['acc-felix'].push({ key: 'POL-455', summary: 'Bonus-Malus-Stufe im Angebot anzeigen', status: 'In Umsetzung',
    statusCategory: 'indeterminate', priority: 'Medium', type: 'Story', updated: day(-1) + 'T14:05:00.000+0200',
    parentKey: '', subtask: false, parentSummary: '' });
  refs['POL-455'] = { status: 'In Umsetzung', statusCategory: 'indeterminate', assignee: 'acc-felix', fixVersions: [v265],
    summary: 'Bonus-Malus-Stufe im Angebot anzeigen', parentKey: '', subtask: false, parentSummary: '' };
  // Erledigt
  refs['POL-360'] = { status: 'Erledigt', statusCategory: 'done', assignee: 'acc-miriam',
    summary: 'Zahlungsverzug: Mahnstufen im Kundenportal anzeigen', parentKey: '', subtask: false, parentSummary: '' };
  refs['POL-365'] = { status: 'Erledigt', statusCategory: 'done', assignee: 'acc-lena',
    summary: 'Schaden-API: Pagination für Belege', parentKey: '', subtask: false, parentSummary: '' };
  const resolved = [
    { key: 'POL-360', summary: 'Zahlungsverzug: Mahnstufen im Kundenportal anzeigen', accountId: 'acc-miriam', type: 'Story', resolvedAt: wd(-2) + 'T15:20:00.000+0200' },
    { key: 'POL-365', summary: 'Schaden-API: Pagination für Belege', accountId: 'acc-lena', type: 'Story', resolvedAt: wd(-1) + 'T11:05:00.000+0200' },
    { key: 'OPS-70', summary: 'Log-Retention auf 30 Tage', accountId: 'acc-felix', type: 'Task', resolvedAt: wd(-3) + 'T10:00:00.000+0200' },
  ];
  const jira = {
    generatedAt: day(0) + 'T06:15:00.000Z',
    source: 'https://jira.example.com',
    assignees, refs, resolved, workSince, truncated: false,
    changes: [
      { key: 'POL-391', summary: 'Tarifmatrix aus Excel importieren', from: 'Development', to: 'Code Review', kind: 'waiting' },
      { key: 'POL-365', summary: 'Schaden-API: Pagination für Belege', from: 'QA', to: 'Erledigt', kind: 'done' },
    ],
  };

  // --- Planung -------------------------------------------------------
  const blocks = [];
  const block = (who, ref, start, end, extra = {}) => blocks.push({
    id: id('b'), personId: P[who], typ: 'ticket', label: refs[ref]?.summary || ref, start, end, done: false,
    jiraRef: ref, jiraSummary: refs[ref]?.summary || null, notiz: null, ...extra,
  });
  const away = (who, label, start, end) => blocks.push({
    id: id('b'), personId: P[who], typ: 'abwesenheit', label, start, end, done: false,
    jiraRef: null, jiraSummary: null, notiz: null,
  });
  block('lena', 'POL-365', wd(-14), wd(-1), { done: true });
  block('lena', 'POL-412', wd(-3), wd(8), { updates: [
    { id: id('u'), date: wd(-1), text: 'Virenscan läuft, fehlt noch Quarantäne-Bucket', meetingId: null },
  ] });
  block('lena', 'POL-377', wd(9), wd(16));
  away('lena', 'Urlaub', wd(17), wd(21));
  block('sophie', 'POL-412', wd(-5), wd(6));
  block('david', 'POL-388', wd(-12), wd(-2), { blockedSince: wd(-3), updates: [
    { id: id('u'), date: wd(-3), text: 'hängt an finaler Tarifmatrix von Aktuariat', meetingId: null },
  ] });
  away('david', 'Fortbildung', wd(3), wd(4));
  block('miriam', 'POL-360', wd(-15), wd(-2), { done: true });
  block('miriam', 'POL-430', wd(-1), wd(9));
  block('miriam', 'POL-440', wd(10), wd(16));
  block('jonas', 'POL-401', wd(-8), wd(12));
  block('jonas', 'POL-450', wd(-1), wd(1));
  block('jonas', 'POL-455', wd(-3), wd(6));
  block('miriam', 'POL-425', wd(-6), wd(1));
  away('felix', 'Zeitausgleich', wd(1), wd(1));
  block('felix', 'OPS-77', wd(-6), wd(5));
  // Abgelaufen: tritt in der Planung zurueck
  block('felix', 'OPS-70', wd(-10), wd(-2), { label: 'Log-Retention auf 30 Tage' });
  block('sophie', 'POL-430', wd(7), wd(14));
  away('sophie', 'Urlaub', wd(22), wd(26));
  away('jonas', 'Urlaub', wd(19), wd(25));
  away('miriam', 'Urlaub', wd(31), wd(35));

  const markers = [
    { id: id('m'), label: 'Release 26.04.00.0', date: wd(10), color: '#ef4444', kind: 'release', version: '26.04.00.0' },
    { id: id('m'), label: 'Code Freeze 26.04.00.0', date: wd(7), color: '#3b82f6', kind: 'freeze', version: '26.04.00.0' },
  ];

  // --- Items ---------------------------------------------------------
  const items = [];
  const item = (type, status, text, extra = {}) => {
    const date = extra.date ?? day(0);
    const x = { id: id('i'), type, status, text, personId: null, meetingId: null,
      date, month: date ? month(date) : month(day(0)), notes: null, ...extra };
    items.push(x);
    return x;
  };
  item('todo', 'todo', 'Kapazitätsplanung Q4 an Bereichsleitung schicken', { date: day(0), deadline: true });
  item('todo', 'todo', 'Feedback zu Lenas Architektur-Proposal (Schaden-API v2)', { date: day(-1), personId: P.lena });
  item('todo', 'todo', 'Onboarding-Checkliste für Sophie aktualisieren', { date: day(3), personId: P.sophie });
  item('todo', 'todo', 'Recruiting: zwei Lebensläufe Backend sichten', { date: day(4) });
  item('todo', 'waiting', 'Freigabe Budget Fortbildung (Davids Kubernetes-Kurs)', { date: day(-9), personId: P.david, notes: 'liegt bei HR' });
  item('todo', 'waiting', 'Rückmeldung Aktuariat zur Tarifmatrix', { date: day(-4), personId: 'p_andrea' });
  // Weitergegeben mit Frist: laeuft heute ab
  item('todo', 'waiting', 'Review für Davids Tarifmatrix-MR machen', { date: day(0), deadline: true, personId: P.jonas });
  item('todo', 'todo', 'Runbook-Review mit Felix', { date: day(5), personId: P.felix });
  item('todo', 'backlog', 'Team-Retro-Format mal umstellen (Sailboat?)', { date: '' });
  item('todo', 'backlog', 'Pairing-Rotation für Q1 überlegen', { date: '' });
  item('todo', 'done', 'Jahresgespräch-Termine fixieren', { date: day(-2) });
  item('todo', 'done', 'Release-Notes 26.3 abgenommen', { date: day(-3) });
  item('win', 'done', 'Schadensmeldung mobil: 30 % weniger Rückfragen im Callcenter', { date: day(-4) });
  item('win', 'done', 'Inkasso-Batch läuft seit drei Wochen ohne manuellen Eingriff', { date: day(-15) });

  const growth = [
    ['lena', 'highlight', 'Architektur-Review souverän moderiert, gute Trade-off-Diskussion', -3],
    ['lena', 'highlight', 'Pagination-Lösung sauber dokumentiert, von anderem Team übernommen', -11],
    ['jonas', 'highlight', 'Hotfix Prämienrundung schnell eingegrenzt', -1],
    ['jonas', 'concern', 'PR für SSO zu groß, Review hat drei Tage gedauert', -6],
    ['miriam', 'highlight', 'Mahnstufen-Story selbst in vier Teile geschnitten', -8],
    ['david', 'concern', 'Blocker zur Tarifmatrix erst im Standup erwähnt, nicht vorher eskaliert', -3],
    ['david', 'concern', 'Regressionstests wieder hinten angestellt', -16],
    ['david', 'concern', 'Schätzung um Faktor zwei daneben, ohne Bescheid zu geben', -24],
    ['sophie', 'highlight', 'Erste Story ohne Hilfe bis in Produktion gebracht', -5],
    ['felix', 'highlight', 'Nachtlauf-Alarm um 3 Uhr ruhig und sauber abgearbeitet', -13],
  ];
  for (const [who, type, text, d] of growth) item(type, 'done', text, { personId: P[who], date: day(d) });

  // --- Meetings ------------------------------------------------------
  const meetings = [];
  const meet = m => { const x = { id: id('mt'), title: '', personId: null, participants: [],
    isTeamMeeting: false, prep: '', notes: '', ...m }; meetings.push(x); return x; };
  const prevDavid = meet({ type: 'oneOnOne', date: day(-15), personId: P.david,
    notes: 'Will mehr Richtung Testautomatisierung. Kurs angefragt.\nWirkt gestresst wegen Tarif-Deadline.' });
  item('todo', 'todo', 'Teststrategie für Tarifrechner skizzieren', { date: day(-8), personId: P.david, meetingId: prevDavid.id });
  item('todo', 'todo', 'Klären, wer Tarif-Rückfragen an Aktuariat stellt', { date: day(-10), personId: P.david, meetingId: prevDavid.id });
  meet({ type: 'oneOnOne', date: day(0), personId: P.david,
    prep: '- Blocker Tarifmatrix: warum erst im Standup? (notiert 29.09.)\n- Kurs-Freigabe: Stand HR\n- [x] Feedback zu Schätzungen' });
  meet({ type: 'oneOnOne', date: day(3), personId: P.lena, prep: '- Architektur-Proposal Schaden-API v2\n- Urlaubsübergabe PDF-Service' });
  meet({ type: 'oneOnOne', date: day(-12), personId: P.lena, notes: 'Möchte Ownership für Schaden-API. Proposal bis Ende Monat.' });
  meet({ type: 'oneOnOne', date: day(6), personId: P.sophie, prep: '- Wie läuft das Pairing mit Lena?' });
  meet({ type: 'oneOnOne', date: day(-6), personId: P.jonas, notes: 'SSO-PR kleiner schneiden, Feature-Flag verwenden.' });
  meet({ type: 'oneOnOne', date: day(-20), personId: P.miriam, notes: 'Story-Schnitt klappt gut, nächster Schritt: Refinement moderieren.' });
  meet({ type: 'oneOnOne', date: day(-9), personId: P.felix, notes: 'Support-Monat läuft ruhig. Will Runbooks im Team verankern.' });
  meet({ type: 'oneOnOne', date: '', personId: P.felix, prep: '- Runbooks: wo sollen die liegen? (notiert 30.09.)' });
  const standup = meet({ type: 'meeting', title: 'Standup', date: day(0), isTeamMeeting: true, isStandup: true,
    participants: [P.lena, P.jonas, P.miriam, P.david, P.sophie],
    standup: { [P.sophie]: 'Pairing mit Lena am Upload' } });
  for (const b of blocks) {
    if (b.jiraRef === 'POL-412' && b.personId === P.lena) b.updates.push({ id: id('u'), date: day(0), text: 'Quarantäne-Bucket da, heute Integrationstest', meetingId: standup.id });
  }
  meet({ type: 'meeting', title: 'Refinement Schadensmeldung', date: day(-2), isTeamMeeting: true,
    participants: [P.lena, P.sophie, P.miriam, 'p_andrea'], notes: 'Größenlimit 20 MB, mehr braucht das Callcenter nicht.' });
  // Normales Meeting mit Personen (@) und angehängten Todos (#).
  item('todo', 'todo', 'Headcount-Antrag 2027 vorbereiten', { date: day(2), personId: 'p_thomas' });
  item('todo', 'todo', 'Eskalation Ops-Bereitschaft klären', { date: day(-1), personId: 'p_thomas' });
  item('todo', 'waiting', 'Entscheidung Teamschnitt Ops/Dev', { date: day(1), personId: 'p_thomas' });
  meet({ type: 'meeting', title: '1:1 mit Thomas', date: day(1), peopleIds: ['p_thomas'],
    prep: '- Kapazität Q1\n- Felix entlasten?' });
  const rbk = item('todo', 'todo', 'Rollback-Skript für Release testen', { date: wd(1), personId: P.felix });
  meet({ type: 'meeting', title: 'Abstimmung Release 26.04.00.0 mit Ops', date: wd(2), personId: null,
    peopleIds: ['p_markus', P.felix], todoIds: [rbk.id, items.find(i => /Kapazitätsplanung/.test(i.text)).id], prep: '- Wartungsfenster\n- Rollback-Plan' });
  meet({ type: 'meeting', title: 'Team-Workshop: Teststrategie', date: day(7), isTeamMeeting: true,
    participants: [P.lena, P.jonas, P.miriam, P.david, P.sophie, P.felix] });

  // --- Sonstiges -----------------------------------------------------
  const focuses = [
    { id: id('f'), month: month(day(0)), title: 'Blocker früh sichtbar machen', description: 'Was hängt, wird am selben Tag gesagt, nicht im nächsten Standup.' },
  ];
  const notes = [
    { id: id('n'), title: 'Gedanken Teamschnitt 2027', text: 'Ops-Anteil wächst. Felix entlasten?', createdAt: day(-7), updatedAt: day(-2) },
  ];
  const dashboardLinks = [
    { id: id('l'), title: 'Jira Board', url: 'https://jira.example.com/board/12', kind: 'link', label: '' },
    { id: id('l'), title: 'GitLab MRs', url: 'https://gitlab.example.com/merge_requests', kind: 'link', label: '' },
    { id: id('l'), title: 'Confluence Team', url: 'https://wiki.example.com/team', kind: 'link', label: '' },
  ];
  const monthReviews = [
    { id: id('r'), month: month(day(-31)), summary: 'Mahnstufen live, Schadensmeldung angefangen. David überlastet, Thema fürs 1:1.', createdAt: day(-30), updatedAt: day(-30) },
  ];
  const settings = [
    { id: 'jira-status', excluded: ['Storniert'], seen: ['Offen', 'Development', 'Code Review', 'QA', 'Erledigt', 'Storniert', 'Aufgaben', 'In Umsetzung'], handover: ['Code Review', 'QA'], work: ['In Umsetzung'] },
  ];

  // --- GitLab --------------------------------------------------------
  // Offene MRs und was zuletzt gemerged wurde; zwei davon ohne Approval.
  const at = (n, time) => `${day(n)}T${time}:00.000Z`;
  // In GitLab heissen alle anders als in Jira; zugeordnet ueber gitlabUsername.
  const glUser = { lena: 'lhofer', david: 'dsteiner', sophie: 'swagner', felix: 'fgruber', jonas: 'jberger', miriam: 'mnovak' };
  const colors = { lena: '#14b8a6', david: '#3b82f6', sophie: '#ec4899', felix: '#f97316', jonas: '#8b5cf6', miriam: '#22c55e' };
  persons.forEach(p => { if (colors[p.id.slice(2)]) p.color = colors[p.id.slice(2)]; });
  persons.forEach(p => { if (glUser[p.id.slice(2)]) p.gitlabUsername = glUser[p.id.slice(2)]; });
  const gl = user => user === 'dependabot'
    ? { username: 'dependabot', name: 'dependabot' }
    : { username: glUser[user], name: persons.find(p => p.id === 'p_' + user).name };
  const mr = (project, iid, title, author, createdAt, extra = {}) => ({
    iid: String(iid), project, title, url: `https://gitlab.example.com/tk/${project}/-/merge_requests/${iid}`,
    draft: false, targetBranch: 'develop', createdAt, mergedAt: '', author: gl(author), mergedBy: null,
    approvedBy: [], pipeline: 'success', ...extra,
  });
  const merged = (project, iid, title, author, mergedAt, by, approvedBy) =>
    mr(project, iid, title, author, mergedAt, { mergedAt, mergedBy: gl(by), approvedBy, pipeline: '' });
  const gitlab = {
    generatedAt: day(0) + 'T06:20:00.000Z',
    source: 'https://gitlab.example.com/tk',
    open: [
      mr('schaden-api', 214, 'Upload-Endpoint mit Virenscan (POL-418)', 'lena', at(-6, '09:12'), { sourceBranch: 'feature/POL-418-upload', pipeline: 'failed' }),
      mr('tarifrechner', 88, 'Tarifmatrix 2027 aus Excel importieren', 'david', at(-3, '14:40'), { approvedBy: ['lhofer'], sourceBranch: 'feature/POL-388-tarifmatrix' }),
      mr('tarifrechner', 91, 'Regressionstests gegen Tarif 2026', 'david', at(-1, '10:05'), { pipeline: 'failed', sourceBranch: 'test/tarif-2026' }),
      mr('kundenportal', 57, 'Kündigungsstrecke: Fokus-Reihenfolge und ARIA-Labels', 'miriam', at(0, '05:30'), { draft: true, pipeline: 'running', sourceBranch: 'feature/pol-430-aria' }),
      mr('partnerportal', 31, 'SSO: Azure-AD-Login mit Rollenmapping', 'jonas', at(-7, '11:20'), { sourceBranch: 'feature/POL-401-sso' }),
    ],
    merged: [
      merged('schaden-api', 212, 'Hotfix: Timeout beim PDF-Export erhöht', 'felix', at(-1, '16:10'), 'felix', []),
      merged('tarifrechner', 86, 'Selbstbehalt-Stufen als Enum statt Magic Numbers', 'david', at(-1, '09:30'), 'lena', ['lhofer']),
      merged('kundenportal', 55, 'Spring Boot 3.5.6', 'dependabot', at(-2, '11:00'), 'jonas', ['jberger']),
      merged('kundenportal', 54, 'Logging: PII aus Request-Bodies maskieren', 'jonas', at(-3, '15:45'), 'jonas', []),
      merged('schaden-api', 209, 'OpenAPI-Spec auf 3.1 gehoben', 'lena', at(-4, '13:20'), 'lena', ['dsteiner', 'fgruber']),
      // Release-Merge ohne Approval: wird nur mit passendem Ziel-Branch-Filter gezeigt.
      { ...merged('kundenportal', 53, 'Release 4.12 vorbereiten', 'jonas', at(-2, '08:40'), 'jonas', []), targetBranch: 'release/1.0' },
    ],
    truncated: false,
  };

  const store = { items, persons, meetings, notes, focuses, dashboardLinks, monthReviews, blocks, markers, settings };
  return { store, jira, gitlab };
}

if (typeof module !== 'undefined' && require.main === module) {
  const fs = require('fs');
  const path = require('path');
  const TODAY = process.env.MOCK_TODAY || '2026-10-02';
  const outDir = path.resolve(process.argv[2] || path.join(__dirname, '..', 'mock-data'));
  const { store, jira, gitlab } = buildMockData(TODAY);
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'tktool-data.json'), JSON.stringify(store, null, 2));
  fs.writeFileSync(path.join(outDir, 'jira-tickets.json'), JSON.stringify(jira, null, 2));
  fs.writeFileSync(path.join(outDir, 'gitlab-mrs.json'), JSON.stringify(gitlab, null, 2));
  console.log(`Mock-Daten fuer ${TODAY} nach ${path.relative(process.cwd(), outDir) || '.'} geschrieben`);
}

if (typeof module !== 'undefined') module.exports = { buildMockData };
