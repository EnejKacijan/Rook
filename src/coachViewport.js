import { bindSheetVisibleViewport } from './sheetVisibleViewport.js';

// Coach opts into the existing visible-viewport owner; it does not install a
// second keyboard/gesture manager. CSS keeps its document/ancestors non-scrolling.
export function bindCoachViewport(screen) {
  const compact = window.matchMedia('(max-width: 500px)');
  const keyboardAttribute = 'data-coach-keyboard-open';
  const priorKeyboard = screen.getAttribute(keyboardAttribute);
  let releaseViewport = () => {};
  let restoreComposer = () => {};
  const mobileWebKit = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const handleComposerFocus = ({ target }) => {
    if (!compact.matches || !window.visualViewport || window.visualViewport.scale !== 1 ||
        screen.hasAttribute(keyboardAttribute) || !target.matches('.coach-input textarea')) return;
    restoreComposer();

    // WebKit tries to pan the page to reveal a newly focused field before the
    // keyboard resize arrives. Clip only the field for the focus frame so the
    // viewport can shrink in place. Native focus and caret handling still run.
    const previous = target.style.getPropertyValue('translate');
    const priority = target.style.getPropertyPriority('translate');
    const lift = target.getBoundingClientRect().bottom - window.visualViewport.offsetTop;
    if (lift <= 0) return;
    target.style.setProperty('translate', `0 ${-lift}px`);
    const frame = requestAnimationFrame(() => restoreComposer());
    restoreComposer = () => {
      cancelAnimationFrame(frame);
      if (previous) target.style.setProperty('translate', previous, priority);
      else target.style.removeProperty('translate');
      restoreComposer = () => {};
    };
  };
  const viewportChanged = ({ keyboardOpen }) => {
    // Focus may change before the keyboard closes (or remain after it closes).
    // The viewport owner replaces the full nav + safe-area footprint atomically.
    screen.toggleAttribute(keyboardAttribute, keyboardOpen);
  };
  // The transcript's single scroll owner observes the resulting geometry.
  // Keyboard focus/resize must never decide whether a reader follows latest.
  const refresh = () => {
    releaseViewport();
    screen.removeAttribute(keyboardAttribute);
    releaseViewport = compact.matches
      ? bindSheetVisibleViewport(screen, viewportChanged, { fullPage: true })
      : () => {};
  };
  compact.addEventListener('change', refresh);
  if (mobileWebKit) screen.addEventListener('focus', handleComposerFocus, true);
  refresh();
  return () => {
    releaseViewport();
    restoreComposer();
    if (mobileWebKit) screen.removeEventListener('focus', handleComposerFocus, true);
    if (priorKeyboard === null) screen.removeAttribute(keyboardAttribute);
    else screen.setAttribute(keyboardAttribute, priorKeyboard);
    compact.removeEventListener('change', refresh);
  };
}
