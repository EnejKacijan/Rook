import React, {forwardRef, useCallback, useLayoutEffect, useRef} from 'react';
import './scrollBoundary.css';

const sheetScrollOwner = 'data-rook-sheet-scroll';
const overflowAttribute = 'data-rook-overflow-scroll';
const sheetScrollBody = [
  '.sheet-scroll', '[data-exercise-search-scroll]', '[data-sheet-form-scroll]',
  '.profile-setting-scroll', '.plan-workout-actions-body', '.plan-start-content',
  '.queue-exercise-preview', '.import-decision-scroll', '.workout-recovery-content',
].join(', ');

// Optional inner scrollers must hand a gesture to their parent while they fit.
// Once they overflow, stop at their own edge without a local rubber-band effect.
// No touch interception, scroll-position writes or viewport/zoom restrictions.
export function bindOverflowScrollBoundary(element) {
  const attribute = overflowAttribute;
  const previous = element.getAttribute(attribute);
  const view = element.ownerDocument.defaultView;
  const measure = () => {
    const overflowing = element.clientHeight > 0 && element.scrollHeight > element.clientHeight + 1;
    if (overflowing && !element.hasAttribute(attribute)) element.setAttribute(attribute, '');
    else if (!overflowing && element.hasAttribute(attribute)) element.removeAttribute(attribute);
  };
  const sizes = view.ResizeObserver ? new view.ResizeObserver(measure) : null;
  const children = new Set();
  const observeChildren = () => {
    for (const child of children) if (child.parentElement !== element) {
      sizes?.unobserve?.(child); children.delete(child);
    }
    for (const child of element.children) if (!children.has(child)) {
      children.add(child); sizes?.observe(child);
    }
  };
  sizes?.observe(element);
  observeChildren();
  const mutations = new view.MutationObserver(() => { observeChildren(); measure(); });
  mutations.observe(element, {childList:true, subtree:true, characterData:true});
  element.addEventListener('load', measure, true);
  view.addEventListener('resize', measure);
  measure();
  return () => {
    sizes?.disconnect(); mutations.disconnect();
    element.removeEventListener('load', measure, true);
    view.removeEventListener('resize', measure);
    if (previous === null) element.removeAttribute(attribute);
    else element.setAttribute(attribute, previous);
  };
}

// A sheet can scroll at its root or delegate scrolling to an inner body.
// Keep both paths live when a sheet replaces content without closing.
export function bindSheetScrollBoundaries(panel) {
  const bodies = new Map();
  const bind = element => {
    const release = bindOverflowScrollBoundary(element);
    element.setAttribute(sheetScrollOwner, '');
    return () => { element.removeAttribute(sheetScrollOwner); release(); };
  };
  const updateBodies = () => {
    for (const [body, release] of bodies) {
      if (!panel.contains(body) || !body.matches(sheetScrollBody)) {
        release();
        bodies.delete(body);
      }
    }
    for (const body of panel.querySelectorAll(sheetScrollBody)) {
      if (!bodies.has(body) && body.closest('.modal-layer') === panel.parentElement)
        bodies.set(body, bind(body));
    }
  };
  const releasePanel = bind(panel);
  updateBodies();
  const mutations = new MutationObserver(updateBodies);
  mutations.observe(panel, { childList: true, subtree: true });
  return () => {
    mutations.disconnect();
    for (const release of bodies.values()) release();
    releasePanel();
  };
}

export function isFittingSheet(panel) {
  return panel.hasAttribute(sheetScrollOwner) && !panel.hasAttribute(overflowAttribute) &&
    !panel.querySelector(`[${sheetScrollOwner}][${overflowAttribute}]`);
}

export const ScrollBoundary = forwardRef(function ScrollBoundary({as:Tag = 'div', ...props}, forwardedRef) {
  const element = useRef(null);
  const attach = useCallback(node => {
    element.current = node;
    if (typeof forwardedRef === 'function') forwardedRef(node);
    else if (forwardedRef) forwardedRef.current = node;
  }, [forwardedRef]);
  useLayoutEffect(() => bindOverflowScrollBoundary(element.current), [Tag]);
  return <Tag {...props} ref={attach}/>;
});
