// Baut eine klickbare Demo mit erfundenen Daten als eine HTML-Datei.
//
//   node scripts/build-demo.js [ausgabe.html]   (Standard: TKTool-demo.html)
//
// Basis ist index.html wie beim normalen Packen. Davor kommt ein Skript,
// das den Datenordner durch einen In-Memory-Ordner ersetzt und die Daten aus
// scripts/screenshot-mock-data.js relativ zum echten Heute erzeugt. Was man
// in der Demo aendert, bleibt bis Tagesende im localStorage des Browsers;
// "Demo zuruecksetzen" wirft es weg.
const fs = require('fs');
const path = require('path');
const { buildMockData } = require('./screenshot-mock-data');
const { installFakeFs } = require('./mock-fs');

const root = path.resolve(__dirname, '..');
const outputPath = path.resolve(process.argv[2] || path.join(root, 'TKTool-demo.html'));

// Kennung dieses Builds: Version plus Zeitpunkt.
const demoBuild = `${(fs.readFileSync(path.join(root, 'js', 'data.js'), 'utf8').match(/APP_VERSION = '([^']+)'/) || [])[1] || ''}-${Date.now()}`;

const read = rel => fs.readFileSync(path.join(root, rel.replace(/^\.\//, '')), 'utf8');

function demoBoot() {
  const KEY = 'tktool-demo-files';
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const ls = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch {} },
    del(k) { try { localStorage.removeItem(k); } catch {} },
  };
  let files = null;
  try {
    const saved = JSON.parse(ls.get(KEY) || 'null');
    // Neuer Build = frische Daten: sonst haengt der Stand einer aelteren
    // Demo (z. B. alles "gesehen") im Browser und die neue sieht leer aus.
    if (saved && saved.today === today && saved.build === '__DEMO_BUILD__') files = saved.files;
  } catch {}
  if (!files) {
    const { store, jira, gitlab } = buildMockData(today);
    files = {
      'tktool-data.json': JSON.stringify(store, null, 2),
      'jira-tickets.json': JSON.stringify(jira, null, 2),
      'gitlab-mrs.json': JSON.stringify(gitlab, null, 2),
    };
  }
  installFakeFs(files);
  window.__mockOnWrite = dir => {
    if (dir !== window.__mockDir) return; // backups/ nicht mitspeichern
    ls.set(KEY, JSON.stringify({ today, build: '__DEMO_BUILD__', files: Object.fromEntries(dir.files) }));
  };
  window.resetDemo = () => { ls.del(KEY); location.reload(); };
  if (!ls.get('tktool-jira-base')) ls.set('tktool-jira-base', 'https://jira.example.com');
  if (!ls.get('tktool-gitlab-groups') && !ls.get('tktool-gitlab-group')) {
    ls.set('tktool-gitlab-groups', JSON.stringify(['https://gitlab.example.com/tk', 'https://gitlab.example.com/plattform']));
  }
  if (!ls.get('tktool-device-id')) ls.set('tktool-device-id', 'demo-device');
  // Die Demo laeuft oft in einem Sandbox-iframe ohne allow-modals: dort
  // liefert confirm() stillschweigend false, Loeschen & Co. taeten nichts.
  // In der Demo gilt jede Rueckfrage als bestaetigt; "zuruecksetzen" holt
  // alles zurueck. Hinweise landen in der Konsole statt in alert().
  window.confirm = () => true;
  window.alert = msg => console.info('[Demo]', msg);
  window.prompt = (msg, def = '') => def;
  // Kein Update-Check gegen GitHub aus der Demo heraus.
  const realFetch = window.fetch.bind(window);
  window.fetch = (url, opts) => String(url).includes('raw.githubusercontent.com')
    ? Promise.reject(new Error('Demo: kein Update-Check'))
    : realFetch(url, opts);
}

// Nach data.js: Ordner-Handle immer der In-Memory-Ordner, ohne IndexedDB,
// und kein Auto-Backup-Toast beim Start.
function demoHandles() {
  maybeAutoBackup = async () => null;
  // Kein IndexedDB-Cache: die Demo merkt sich ihren Stand im localStorage.
  // Der Cache wuerde sonst den Stand einer frueheren Demo (oder vor
  // "zuruecksetzen") wieder einmischen.
  getCachedData = async () => null;
  cacheData = async () => {};
  getStoredDirHandle = async () => window.__mockDir;
  getSavedDirHandle = async () => window.__mockDir;
  pickDataDirectory = async () => window.__mockDir;
}

// Lokale Antwort-Tabs für die Demo. Auch der Schnellimport durchläuft damit
// dieselben Parser und Schreibpfade wie der Import im Datenordner.
function demoQueries() {
  const jira = JSON.parse(window.__mockDir.files.get('jira-tickets.json'));
  const gitlab = JSON.parse(window.__mockDir.files.get('gitlab-mrs.json'));
  const tab = obj => URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: 'text/plain;charset=utf-8' }));
  const status = (name, key) => ({ name, statusCategory: { key } });
  const issues = new Map();
  function add(ticket, accountId) {
    const t = { ...jira.refs[ticket.key], ...ticket };
    issues.set(t.key, { key: t.key, fields: {
      summary: t.summary, updated: t.updated, assignee: { accountId },
      status: status(t.status, t.statusCategory), priority: { name: t.priority },
      issuetype: { name: t.type, subtask: !!t.subtask }, fixVersions: t.fixVersions,
      parent: t.parentKey ? { key: t.parentKey, fields: {
        summary: t.parentSummary, status: status(t.parentStatus, t.parentStatusCategory),
      } } : null,
    } });
  }
  for (const key of Object.keys(jira.refs)) add({ key }, null);
  for (const [id, tickets] of Object.entries(jira.assignees)) tickets.forEach(t => add(t, id));
  const list = rows => ({ nodes: rows.map(m => ({
    ...m, webUrl: m.url, project: { path: m.project }, mergeUser: m.mergedBy,
    headPipeline: { status: m.pipeline }, approvedBy: { nodes: m.approvedBy.map(username => ({ username })) },
  })) });
  const jiraTab = tab({ issues: [...issues.values()] });
  const gitlabTab = tab({ data: { g0: { open: list(gitlab.open), merged: list(gitlab.merged) } } });
  jiraQueryUrl = () => jiraTab;
  gitlabQueryUrl = () => gitlabTab;
}

const banner = `
<style>
  #demoBanner { display:flex; flex-wrap:wrap; gap:8px; align-items:center; justify-content:center;
    padding:6px 12px; font:12px/1.4 system-ui,sans-serif; background:var(--bg); color:var(--text-secondary);
    border-bottom:1px solid var(--border); }
  #demoBanner button { font:inherit; color:inherit; background:none; border:1px solid var(--border);
    border-radius:6px; padding:3px 9px; cursor:pointer; }
  #demoBanner button:hover, #demoBanner button.active { background:var(--accent-light); color:var(--accent); }
</style>
<div id="demoBanner">
  <span>Demo-Daten</span>
  <button type="button" data-theme-option="hyrule" onclick="setTheme('hyrule')">Hyrule</button>
  <button type="button" data-theme-option="starfox" onclick="setTheme('starfox')">Starfox</button>
  <button type="button" data-theme-option="matrix" onclick="setTheme('matrix')">Matrix</button>
  <button type="button" data-theme-option="mica" onclick="setTheme('mica')">Mica</button>
  <button type="button" data-theme-option="glass-fjord" onclick="setTheme('glass-fjord')">Glas Fjord</button>
  <button type="button" data-theme-option="glass-dune" onclick="setTheme('glass-dune')">Glas Düne</button>
  <span>J / K Gruppen wechseln</span>
  <button type="button" onclick="resetDemo()">Zurücksetzen</button>
</div>
`;

let html = read('index.html');
html = html.replace(/<link\s+rel=["']stylesheet["']\s+href=["']([^"']+)["']\s*>/g,
  (_, href) => `<style data-source="${href}">\n${read(href)}\n</style>`);

let first = true;
html = html.replace(/<script\s+src=["']([^"']+)["']>\s*<\/script>/g, (_, src) => {
  let out = '';
  if (first) {
    first = false;
    out += `<script data-source="demo">\n${buildMockData}\n${installFakeFs}\n(${String(demoBoot).replace(/__DEMO_BUILD__/g, demoBuild)})();\n</script>\n`;
  }
  out += `<script data-source="${src}">\n${read(src)}\n</script>`;
  if (/js\/data\.js$/.test(src)) out += `\n<script data-source="demo">(${demoHandles})();</script>`;
  if (src.endsWith('/sheets.js')) out += `\n<script data-source="demo">(${demoQueries})();</script>`;
  return out;
});
html = html.replace('<title>TKTool</title>', '<title>TKTool Demo</title>').replace('<main class="main"', `${banner}\n<main class="main"`);

fs.writeFileSync(outputPath, html);
console.log(`Demo nach ${path.relative(process.cwd(), outputPath)} geschrieben`);
