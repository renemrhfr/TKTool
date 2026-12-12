// ============================================================
// THEME
// ============================================================
function getSavedTheme() {
  try {
    const t = localStorage.getItem(THEME_KEY);
    return THEMES.includes(t) ? t : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

function displayTheme(theme) {
  const next = THEMES.includes(theme) ? theme : DEFAULT_THEME;
  if (next === 'matrix') initMatrixRain();
  document.body.setAttribute('data-theme', next);
  updateThemeMenuSelection(next);
  return next;
}

function applyTheme(theme) {
  const next = displayTheme(theme);
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {}
}

// Bleibt offen: man sieht das Theme sofort und kann weiterblaettern.
function setTheme(theme) {
  applyTheme(theme);
}

// Einstellungen sind ein Reiter im Blatt (Taste „,“, js/sheets.js).
function isSettingsOpen() {
  return typeof isSheetOpen === 'function' && isSheetOpen() && openSheetId === 'settings';
}

function renderThemeMenu() {
  if (!isSettingsOpen()) return;
  const body = document.querySelector('#modal .sheet-body');
  if (body) body.innerHTML = renderSheetBody('settings');
  updateThemeMenuSelection(document.body.getAttribute('data-theme'));
  if (sheetRowIndex >= 0) markSheetRow();
}

function settingsMenuHtml() {
  const themeOptions = THEMES.map(theme => {
    const [bg, accent] = THEME_COLORS[theme] || THEME_COLORS[DEFAULT_THEME];
    const label = THEME_LABELS[theme] || theme;
    return `
      <button class="theme-option" type="button" role="menuitemradio" aria-checked="false" data-theme-option="${theme}" onclick="setTheme('${theme}')" style="--theme-swatch-bg:${bg};--theme-swatch-accent:${accent};">
        <span class="theme-option-swatch" aria-hidden="true"></span>
        <span class="theme-option-label">${label}</span>
      </button>
    `;
  }).join('');
  return `
    <div class="theme-menu-section" aria-label="Darstellung">
      <div class="theme-menu-label">Farbschema</div>
      ${themeOptions}
    </div>
    <div class="theme-menu-section" aria-label="Daten">
      <div class="theme-menu-label">Daten</div>
      <button class="theme-action" type="button" role="menuitem" onclick="exportBackup()">
        Backup erstellen
        ${backupAgeLabel() ? `<span class="theme-action-note">${backupAgeLabel()}</span>` : ''}
      </button>
      <button class="theme-action" type="button" role="menuitem"
        aria-pressed="${autoBackupEnabled() ? 'true' : 'false'}"
        title="Tägliche Sicherung beim Start – gilt für alle Geräte in diesem Datenordner"
        onclick="toggleAutoBackup()">
        Auto-Backup
        <span class="theme-action-toggle ${autoBackupEnabled() ? 'is-on' : ''}">${autoBackupEnabled() ? 'täglich' : 'aus'}</span>
      </button>
      <button class="theme-action" type="button" role="menuitem" onclick="importBackup()">Import</button>
      <button class="theme-action" type="button" role="menuitem" onclick="openCleanupDialog()">Aufräumen</button>
      <button class="theme-action" type="button" role="menuitem" onclick="closeThemeMenu(); openJiraImport(); openOverlay()">Jira-Import</button>
      <button class="theme-action" type="button" role="menuitem" onclick="closeThemeMenu(); openGitlabImport(); openOverlay()">GitLab-Import</button>
      <button class="theme-action" type="button" role="menuitem" onclick="configureJiraBase()">Jira-URL</button>
      ${renderDeviceList()}
    </div>
    <div class="theme-menu-section" aria-label="App">
      <div class="theme-menu-label">App</div>
      ${window.pendingUpdate ? `
        <button class="theme-action theme-action-update" type="button" role="menuitem" onclick="downloadUpdate()">
          <span class="theme-action-update-dot" aria-hidden="true"></span>
          Update herunterladen
          <span class="theme-action-update-version">v${APP_VERSION} → v${window.pendingUpdate.version}</span>
        </button>
      ` : ''}
      <button class="theme-action" type="button" role="menuitem" onclick="checkForUpdate({ silent: false })">Auf Updates prüfen</button>
      <div class="theme-menu-version">v${APP_VERSION}</div>
    </div>
  `;
}

// Menü bleibt offen: man will sehen, dass der Schalter umgesprungen ist.
async function toggleAutoBackup() {
  const enabled = await setAutoBackupEnabled(!autoBackupEnabled());
  renderThemeMenu();
  updateThemeMenuSelection(document.body.getAttribute('data-theme'));
  toast(enabled ? 'Auto-Backup an – täglich beim Start' : 'Auto-Backup aus');
  if (enabled) maybeAutoBackup();
}

// Wer teilt sich diesen Datenordner, und wann war das letzte Mal? Wenn etwas
// nicht ankommt, sieht man hier zuerst, ob die andere Seite ueberhaupt
// synchronisiert hat.
function renderDeviceList() {
  const devices = activeDevices();
  if (devices.length < 2) return '';
  const me = getDeviceId();
  const rows = devices
    .slice()
    .sort((a, b) => (b.lastSeenAt || '').localeCompare(a.lastSeenAt || ''))
    .map(device => `
      <div class="theme-menu-device ${device.id === me ? 'is-self' : ''}">
        <span class="theme-menu-device-name">${esc(device.label || device.id.slice(0, 4))}</span>
        <span class="theme-menu-device-seen">${device.id === me ? 'dieses gerät' : esc(agoLabel(device.lastSeenAt))}</span>
      </div>
    `).join('');
  return `<div class="theme-menu-devices" title="Geräte, die diesen Datenordner nutzen">${rows}</div>`;
}

function configureJiraBase() {
  const current = getJiraBaseUrl();
  const input = prompt('Jira Base-URL (z.B. https://jira.firma.at)\nLeer lassen zum Entfernen.', current);
  if (input === null) return;
  let val = input.trim().replace(/\/+$/, '');
  if (val && !/^https?:\/\//i.test(val)) val = 'https://' + val;
  try {
    if (val) localStorage.setItem(JIRA_BASE_KEY, val);
    else localStorage.removeItem(JIRA_BASE_KEY);
  } catch {}
  toast(val ? 'Jira-URL gespeichert' : 'Jira-URL entfernt');
  renderThemeMenu();
}

function updateThemeMenuSelection(theme) {
  document.querySelectorAll('[data-theme-option]').forEach(option => {
    const active = option.dataset.themeOption === theme;
    option.classList.toggle('active', active);
    option.setAttribute('aria-checked', active ? 'true' : 'false');
  });
}

// Ein Dialog aus den Einstellungen (Backup, Aufraeumen, GitLab) ersetzt das
// Blatt und fuehrt beim Schliessen dorthin zurueck.
function closeThemeMenu() {
  if (!isSettingsOpen()) return;
  overlayReturn = () => openSheet('settings');
  document.getElementById('modal').classList.remove('modal-sheet');
}

function initTheme() {
  initThemeEasterEggs();
  applyTheme(getSavedTheme());
}

// ============================================================
// THEME EASTER EGGS
// ============================================================
let themeEasterEggsReady = false;
let starfoxShotTimer = null;

function initThemeEasterEggs() {
  if (themeEasterEggsReady) return;
  themeEasterEggsReady = true;

  const scenery = document.createElement('div');
  scenery.className = 'theme-scenery';
  scenery.setAttribute('aria-hidden', 'true');
  scenery.innerHTML = `
    <div class="starfox-space">
      <span class="starfox-stars starfox-stars-far"></span>
      <span class="starfox-stars starfox-stars-near"></span>
      <span class="starfox-planet"></span>
    </div>
    <div class="matrix-rain"></div>
    <div class="starfox-target-burst" id="starfoxTargetBurst">
      <span class="starfox-target-ring"></span>
    </div>
  `;
  document.body.appendChild(scenery);

  document.addEventListener('click', triggerStarfoxTargetShot, true);
}

// Einmalig beim ersten Aufruf. CSS bewegt nur die Spalten am Rand.
function initMatrixRain() {
  const rain = document.querySelector('.matrix-rain');
  if (!rain || rain.childElementCount) return;
  const alphabet = Array.from('0123456789ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎABCDEF');
  for (let i = 0; i < 48; i++) {
    const column = document.createElement('span');
    const speed = 16 + (i * 7) % 17;
    const edge = i % 2 ? 'right' : 'left';
    column.style[edge] = (Math.floor(i / 2) * 17 + 3) + 'px';
    column.style.setProperty('--rest', (i * 37 % 105 - 35) + 'vh');
    column.style.animationDuration = speed + 's';
    column.style.animationDelay = -(i * .618 % 1) * speed + 's';
    column.style.opacity = String(.2 + (i * 11 % 7) * .075);
    column.textContent = Array.from({ length: 19 + i * 7 % 23 },
      () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('\n');
    rain.appendChild(column);
  }
}

function triggerStarfoxTargetShot(event) {
  if (document.body.getAttribute('data-theme') !== 'starfox') return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const button = event.target.closest('button');
  const burst = document.getElementById('starfoxTargetBurst');
  if (!button || button.disabled || !burst) return;

  const rect = button.getBoundingClientRect();
  const x = Number.isFinite(event.clientX) && event.clientX > 0 ? event.clientX : rect.left + rect.width / 2;
  const y = Number.isFinite(event.clientY) && event.clientY > 0 ? event.clientY : rect.top + rect.height / 2;
  burst.style.left = `${x}px`;
  burst.style.top = `${y}px`;
  burst.classList.remove('is-firing');
  void burst.offsetWidth;
  burst.classList.add('is-firing');
  clearTimeout(starfoxShotTimer);
  starfoxShotTimer = setTimeout(() => burst.classList.remove('is-firing'), 720);
}

// ============================================================
// KEYBOARD SHORTCUTS
// ============================================================
initTheme();

function isTypingTarget(el) {
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
}

document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 's') {
    e.preventDefault();
    toggleSudoMode();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (isSpotlightOpen()) closeOverlay();
    // Offenes Capture nicht neu aufbauen (Text waere weg), sondern Modus weiterschalten
    if (isCaptureOpen()) cycleCaptureMode();
    else openCapture(e.shiftKey ? { captureMode: 'teammate' } : {});
    return;
  }
  // Alt+1/2/3 im Capture: Todo / Teamentwicklung / Meeting. e.code statt e.key,
  // weil Option+Ziffer auf dem Mac Sonderzeichen liefert.
  if (e.altKey && !e.ctrlKey && !e.metaKey && isCaptureOpen()) {
    const mode = { Digit1: 'personal', Digit2: 'teammate', Digit3: 'meeting' }[e.code];
    if (mode) {
      e.preventDefault();
      switchCaptureMode(mode);
      return;
    }
  }
  if (e.key === 'Escape') closeOverlay();
});

// ============================================================
// INIT
// ============================================================
function showSetupScreen(mode = 'pick') {
  const setup = document.getElementById('setupScreen');
  const kicker = document.getElementById('setupKicker');
  const title = document.getElementById('setupTitle');
  const text = document.getElementById('setupText');
  const button = document.getElementById('setupButton');
  const altButton = document.getElementById('setupAltButton');
  const hint = document.getElementById('setupHint');
  const reconnect = mode === 'reconnect';

  if (kicker) kicker.textContent = reconnect ? 'start' : 'setup';
  if (title) title.textContent = reconnect ? 'Zugriff erlauben' : 'Speicherort wählen';
  if (text) {
    text.textContent = reconnect
      ? 'Chrome braucht kurz deine Freigabe, damit TKTool deine lokalen Daten laden kann.'
      : 'Wähle einen Ordner, in dem TKTool deine Daten speichern darf.';
  }
  if (button) button.textContent = reconnect ? 'Zugriff erlauben' : 'Datenordner auswählen';
  if (altButton) altButton.hidden = !reconnect;
  if (hint) {
    hint.textContent = reconnect
      ? 'Deine Daten bleiben lokal.'
      : 'Deine Daten bleiben lokal in deinem Ordner.';
  }
  if (setup) setup.style.display = 'flex';
}

async function finishStorageConnection(handle) {
  dirHandle = handle;
  // Load first: if it fails, the setup screen stays visible instead of
  // leaving a blank app behind.
  await loadData();
  document.getElementById('setupScreen').style.display = 'none';
  render();
  scheduleAutoBackup();
}

// Nicht awaiten: der erste Render darf darauf nicht warten, und Fehler
// melden sich selbst. Erst bestaetigen, dann sichern — so steht die
// Geraete-Bestaetigung schon im Backup.
function scheduleAutoBackup() {
  setTimeout(async () => {
    await ackAndPurgeGraves();
    await maybeAutoBackup();
  }, 1500);
}

async function connectStorage() {
  try {
    const handle = await getSavedDirHandle() || await pickDataDirectory();
    await finishStorageConnection(handle);
  } catch (err) {
    console.error('Directory pick cancelled or failed:', err);
    if (err?.name !== 'AbortError') reportUiError('Datenordner konnte nicht geöffnet werden', err);
  }
}

async function chooseStorageDirectory() {
  try {
    const handle = await pickDataDirectory();
    await finishStorageConnection(handle);
  } catch (err) {
    console.error('Directory pick cancelled or failed:', err);
    if (err?.name !== 'AbortError') reportUiError('Datenordner konnte nicht geöffnet werden', err);
  }
}

(async () => {
  const saved = await getStoredDirHandle();
  if (saved) {
    if (await hasHandlePermission(saved)) {
      dirHandle = saved;
      await loadData();
      render();
      scheduleAutoBackup();
    } else {
      render();
      showSetupScreen('reconnect');
    }
  } else {
    render();
    showSetupScreen('pick');
  }
})();
