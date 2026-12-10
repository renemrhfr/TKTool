// ============================================================
// BEWEGUNG — visionOS-artige Übergänge, ohne je Eingaben zu bremsen.
// Regeln: der echte Zustand wechselt immer sofort. Was verschwindet, blendet
// als inerte Kopie aus (ghostLeave); die gewählte Zeile bekommt einen
// Lichtfleck, der von der alten Position hinübergleitet (Auswahl-Gleiter).
// prefers-reduced-motion schaltet alles ab. Kurven/Keyframes in styles.css.
// ============================================================

function motionReduced() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

// Kopie eines Elements, die ausblendet und sich dann selbst entfernt. Ids
// werden entfernt, damit getElementById/querySelector nur das Echte finden.
function ghostLeave(nodes) {
  if (motionReduced()) return;
  nodes.filter(Boolean).forEach(node => {
    const ghost = node.cloneNode(true);
    ghost.removeAttribute('id');
    ghost.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
    ghost.classList.remove('is-rising');
    ghost.classList.add('motion-ghost');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.inert = true;
    document.body.appendChild(ghost);
    const modal = node.matches('.modal') ? node : node.querySelector(':scope > .modal');
    const modalGhost = ghost.matches('.modal') ? ghost : ghost.querySelector(':scope > .modal');
    if (modal && modalGhost) modalGhost.scrollTop = modal.scrollTop;
    const done = () => ghost.remove();
    ghost.addEventListener('animationend', e => { if (e.target === ghost || e.target === modalGhost) done(); });
    setTimeout(done, 320);
  });
}

// Overlay (Blatt, Dialog, Suche) schliesst: Kopie fällt sanft zurück.
let overlayCloseInstant = false;
function ghostOverlay() {
  const overlay = document.getElementById('overlay');
  if (overlayCloseInstant) { overlayCloseInstant = false; return; }
  if (!overlay?.classList.contains('open')) return;
  ghostLeave([overlay]);
}

// Seitenblatt (Team-Person, Notizen …) schliesst.
function ghostPageSheet() {
  ghostLeave([document.querySelector('#app .ps-scrim'), document.querySelector('#app .ps-card')]);
}

// Reiterwechsel: nur der Inhalt gleitet in Richtung des Wechsels herein.
function animateTabIn(el, dir) {
  if (!el || motionReduced()) return;
  el.classList.remove('is-tab-in-r', 'is-tab-in-l');
  void el.offsetWidth;
  el.classList.add(dir < 0 ? 'is-tab-in-l' : 'is-tab-in-r');
  el.addEventListener('animationend', () => el.classList.remove('is-tab-in-r', 'is-tab-in-l'), { once: true });
}

// ------------------------------------------------------------
// Auswahl-Gleiter: beobachtet die DOM-Änderungen und vergleicht pro Frame,
// wo die Auswahl jetzt steht. Neu gezeichnete Listen (gleiche Zeile, neuer
// Knoten) erkennt er an der gleichen Position und lässt sie in Ruhe.
// ------------------------------------------------------------
const SEL_GLIDE_SEL = '#app .ov-row.is-sel, #modal .ov-row.is-sel, #modal .spot-row.is-sel, #modal.modal-sheet .is-kbd-sel';
let selGlideLast = null;
let selGlideEl = null;
let selGlideAnim = null;
let selGlideFrame = 0;

function selScrollSig(el) {
  let sig = window.scrollY;
  for (let p = el.parentElement; p; p = p.parentElement) sig += p.scrollTop;
  return sig;
}

function selContext(el) {
  const modal = el.closest('#modal');
  if (!modal) return 'app|' + (typeof currentView !== 'undefined' ? currentView : '');
  const sheet = typeof openSheetId !== 'undefined' ? openSheetId : '';
  return 'modal|' + modal.className + '|' + sheet;
}

function selGlideCheck() {
  selGlideFrame = 0;
  const overlayOpen = document.getElementById('overlay')?.classList.contains('open');
  // Unter einem offenen Blatt bewegt sich nichts sichtbar.
  const el = [...document.querySelectorAll(SEL_GLIDE_SEL)].find(e => !e.closest('.motion-ghost') && (!overlayOpen || e.closest('#modal')));
  if (!el) { selGlideLast = null; selGlideStop(); return; }
  const r = el.getBoundingClientRect();
  const now = { ctx: selContext(el), sig: selScrollSig(el), x: r.left, y: r.top, w: r.width, h: r.height, radius: getComputedStyle(el).borderRadius };
  const prev = selGlideLast;
  selGlideLast = now;
  if (!prev || prev.ctx !== now.ctx) { selGlideStop(); return; }
  if (motionReduced() || !r.width) return;
  // Gleiche Zeile nach Neuzeichnen oder nur gescrollt: nichts tun.
  const fromY = prev.y - (now.sig - prev.sig);
  if (Math.abs(fromY - now.y) < 2 && Math.abs(prev.x - now.x) < 2) return;
  // Grosse Spruenge (g/G, andere Spalte weit weg) einfach setzen.
  if (Math.hypot(prev.x - now.x, fromY - now.y) > 420) return;
  selGlide({ x: prev.x, y: fromY, w: prev.w, h: prev.h }, now);
}

function selGlideStop() {
  if (selGlideAnim) { selGlideAnim.cancel(); selGlideAnim = null; }
  if (selGlideEl) selGlideEl.style.opacity = '0';
}

function selGlide(from, to) {
  if (!selGlideEl || !selGlideEl.isConnected) {
    selGlideEl = document.createElement('div');
    selGlideEl.className = 'sel-glide';
    selGlideEl.setAttribute('aria-hidden', 'true');
    document.body.appendChild(selGlideEl);
  }
  // Schnelles j/j/j: vom aktuellen Punkt des Flecks weiter, nicht neu ansetzen.
  if (selGlideAnim && selGlideAnim.playState === 'running') {
    const cur = selGlideEl.getBoundingClientRect();
    if (cur.width) from = { x: cur.left, y: cur.top, w: cur.width, h: cur.height };
  }
  selGlideAnim?.cancel();
  selGlideEl.style.opacity = '';
  selGlideEl.style.borderRadius = to.radius && to.radius !== '0px' ? to.radius : '10px';
  const frame = (b, opacity) => ({ transform: `translate(${b.x}px, ${b.y}px)`, width: `${b.w}px`, height: `${b.h}px`, opacity });
  const spring = getComputedStyle(document.documentElement).getPropertyValue('--ease-spring').trim() || 'cubic-bezier(.2,.8,.2,1)';
  selGlideAnim = selGlideEl.animate([frame(from, 1), frame(to, 1)], { duration: 300, easing: spring, fill: 'forwards' });
  const anim = selGlideAnim;
  anim.finished.then(() => {
    if (selGlideAnim !== anim) return;
    selGlideAnim = selGlideEl.animate([frame(to, 1), frame(to, 0)], { duration: 220, easing: 'ease-out', fill: 'forwards' });
  }).catch(() => {});
}

function startSelGlide() {
  const schedule = () => { if (!selGlideFrame) selGlideFrame = requestAnimationFrame(selGlideCheck); };
  new MutationObserver(schedule).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  // Scrollen verschiebt die Zeile; Position nachziehen, ohne zu gleiten.
  window.addEventListener('scroll', schedule, { capture: true, passive: true });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startSelGlide);
else startSelGlide();
