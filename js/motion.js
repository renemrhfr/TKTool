// ============================================================
// BEWEGUNG — visionOS-artige Übergänge, ohne je Eingaben zu bremsen.
// Regeln: der echte Zustand wechselt immer sofort. Was verschwindet, blendet
// als inerte Kopie aus (ghostLeave). Die Auswahl selbst animiert bewusst
// nicht (Rene: farbiges Aufleuchten ist zu viel).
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
