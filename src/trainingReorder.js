import {flushSync} from 'react-dom';
import {registerTrainingRowGesture} from './trainingRowGesture.js';
import {moveReorderPreview} from './reorderPresentation.js';
import {interactionFeedback} from './interactionFeedback.js';

// Shared editor/active-queue mechanics. Callers own identity, eligibility and mutations.
export function bindTrainingReorder(root, {
  reorderGestureRef, reorderFrameRef, reorderPreviewRef, cancelReorderRef,
  suppressReorderClickUntil, commitReorderRef, setReorderView,
  getCandidate, beforeStart, getScroller, getViewport, feedback=interactionFeedback, selectionFeedback=true, fixedSlots=false,
}) {
  let settles=[];
  const clearSettles=()=>{settles.forEach(animation=>animation?.cancel());settles=[];};
  const clearFrame = () => {
    if (reorderFrameRef.current !== null)
      cancelAnimationFrame(reorderFrameRef.current);
    reorderFrameRef.current = null;
  };
  const resetDisplacement = (gesture) => {
    if (!gesture?.sourceUnit) return;
    gesture.dropMarker?.node.classList.remove(gesture.dropMarker.className);
    for (const element of gesture.sourceUnit.elements) element.classList.remove("reorder-live-source");
    for (const unit of gesture.remainingUnits) {
      if (!unit.offset) continue;
      for (const element of unit.elements) element.style.removeProperty("transform");
    }
  };
  const clearCandidate = () => {
    const gesture = reorderGestureRef.current;
    // Release ownership before DOM restoration or lostpointercapture can
    // dispatch another event. No move blocker or auto-scroll survives idle.
    reorderGestureRef.current = null;
    clearFrame();
    if (gesture?.holdTimer) clearTimeout(gesture.holdTimer);
    gesture?.releaseListeners?.();
    if (gesture) gesture.active = false;
    if (gesture?.pointerId != null && gesture.activator.hasPointerCapture?.(gesture.pointerId))
      gesture.activator.releasePointerCapture(gesture.pointerId);
    resetDisplacement(gesture);
    root.querySelectorAll('[data-row-pressed]').forEach(node=>node.removeAttribute('data-row-pressed'));
    root.classList.remove("is-reordering", "is-week-reordering");
    if (gesture?.compactStyle) {
      root.style.paddingTop = gesture.compactStyle.paddingTop;
      root.style.minHeight = gesture.compactStyle.minHeight;
      gesture.scroller.scrollTop = gesture.compactStyle.scrollTop;
      gesture.scroller.style.overflowAnchor = gesture.compactStyle.overflowAnchor;
    }
    setReorderView(null);
  };
  const activatorFor = (target) => {
    const activator = target.closest?.("[data-reorder-kind]");
    if (!activator || !root.contains(activator) || root.closest("[inert]") || activator.disabled || document.querySelector("[data-edge-back-active]")) return null;
    const blocked = target.closest?.(
      "input, textarea, select, a, [contenteditable='true'], [data-no-reorder]",
    );
    return blocked ? null : activator;
  };
  const scrollContainerFor = (element) => {
    let current = element.parentElement;
    while (current && current !== document.body) {
      const overflow = getComputedStyle(current).overflowY;
      if (/(auto|scroll)/.test(overflow) && !current.matches('.app-shell, #root'))
        return current;
      current = current.parentElement;
    }
    return root;
  };
  // Standalone import/review pages may otherwise use document scrolling. Give
  // that editor its own bounded viewport; never auto-scroll the app/document.
  const scopedFallback = !getScroller && scrollContainerFor(root) === root;
  if (scopedFallback) root.classList.add('is-reorder-scroll-scope');
  const measureUnits = (gesture) => {
    let groups;
    if (gesture.kind === "workout") {
      groups = Array.from(
        root.querySelectorAll("[data-reorder-workout-section]"),
      ).map((element) => ({
        index: Number(element.dataset.reorderIndex),
        elements: [element],
      }));
    } else {
      const cards = Array.from(
        root.querySelectorAll("[data-reorder-block-index]"),
      ).filter(
        (card) =>
          card.closest("[data-day-id]")?.dataset.dayId === gesture.dayId,
      );
      const grouped = new Map();
      cards.forEach((card) => {
        const index = Number(card.dataset.reorderBlockIndex);
        const entry = grouped.get(index) || { index, elements: [] };
        entry.elements.push(card);
        grouped.set(index, entry);
      });
      groups = [...grouped.values()];
    }
    const units = groups
      .sort((first, second) => first.index - second.index)
      .map((unit) => {
        const rects = unit.elements.map((element) =>
          element.getBoundingClientRect(),
        );
        const top = Math.min(...rects.map((rect) => rect.top));
        const bottom = Math.max(...rects.map((rect) => rect.bottom));
        const left = Math.min(...rects.map((rect) => rect.left));
        const right = Math.max(...rects.map((rect) => rect.right));
        return {
          ...unit,
          top,
          left,
          width: right - left,
          offset: 0,
          height: bottom - top,
          center: (top + bottom) / 2,
        };
      });
    const sourceUnit = units.find((unit) => unit.index === gesture.sourceIndex);
    if (!sourceUnit) return null;
    const parent = sourceUnit.elements[0]?.parentElement;
    const parentStyle = parent ? getComputedStyle(parent) : null;
    const gap = Number.parseFloat(parentStyle?.rowGap || parentStyle?.gap || "0") || 0;
    return { units, sourceUnit, sourceSpan: sourceUnit.height + gap };
  };
  const targetForPosition = (gesture, scrollTop) => {
    const center = gesture.sourceUnit.center + gesture.clientY - gesture.startY + scrollTop - gesture.scrollTopAtActivation;
    const remaining = gesture.remainingUnits;
    const target = remaining.reduce((index, unit) => index + Number(center >= unit.center), 0);
    const previous = gesture.targetIndex;
    const hysteresis = gesture.pointerType === "mouse" ? 3 : 6;
    if (target > previous && center < remaining[target - 1].center + hysteresis) return previous;
    if (target < previous && remaining[target] && center > remaining[target].center - hysteresis) return previous;
    return target;
  };
  const applyDisplacement = (gesture, target) => {
    const source = gesture.sourceIndex;
    const remaining = gesture.remainingUnits;
    const before = remaining[target]?.elements[0];
    const after = !before ? remaining.at(-1)?.elements.at(-1) : null;
    const marker = before || after;
    const markerClass = before ? "reorder-drop-before" : "reorder-drop-after";
    gesture.dropMarker?.node.classList.remove(gesture.dropMarker.className);
    marker?.classList.add(markerClass);
    gesture.dropMarker = marker ? { node: marker, className: markerClass } : null;

    for (const unit of remaining) {
      let offset = 0;
      if (target > source && unit.index > source && unit.index <= target) {
        offset = fixedSlots ? gesture.units[unit.index - 1].top - unit.top : -gesture.sourceSpan;
      } else if (target < source && unit.index >= target && unit.index < source) {
        offset = fixedSlots ? gesture.units[unit.index + 1].top - unit.top : gesture.sourceSpan;
      }
      if (offset === unit.offset) continue;
      unit.offset = offset;
      for (const element of unit.elements) {
        element.style.transform = offset ? "translate3d(0, " + offset + "px, 0)" : "";
      }
    }
  };
  const publish = (gesture, scrollTop) => {
    const target = targetForPosition(gesture, scrollTop);
    if (!gesture.viewPublished || target !== gesture.targetIndex) {
      if (selectionFeedback && target !== gesture.targetIndex) feedback.selection();
      applyDisplacement(gesture, target);
      gesture.targetIndex = target;
    }
    if (!gesture.viewPublished) {
      gesture.viewPublished = true;
      const { left, width, top, height } = gesture.sourceUnit;
      setReorderView({
        kind: gesture.kind,
        dayId: gesture.dayId,
        exerciseId: gesture.exerciseId,
        sourceIndex: gesture.sourceIndex,
        targetIndex: target,
        label: gesture.label,
        meta: gesture.meta,
        left, width, top, height,
      });
    }
    const distance = gesture.clientY - gesture.startY;
    if (distance !== gesture.previewDistance) {
      gesture.previewDistance = distance;
      moveReorderPreview(reorderPreviewRef.current, "--reorder-drag-y", distance);
    }
  };
  const viewportFor = (scroller) => {
    const viewport = getViewport?.(scroller);
    if (viewport) return viewport;
    const bounds = scroller.getBoundingClientRect();
    return { top: Math.max(0, bounds.top), bottom: Math.min(window.innerHeight, bounds.bottom) };
  };
  const scheduleFrame = () => {
    if (reorderFrameRef.current === null) reorderFrameRef.current = requestAnimationFrame(drawFrame);
  };
  const drawFrame = (time) => {
    reorderFrameRef.current = null;
    const gesture = reorderGestureRef.current;
    if (!gesture?.active) return;
    const { scroller, viewport, clientY, units } = gesture;
    const zone = 56;
    let scrollTop = scroller.scrollTop;
    const above = viewport.top + zone - clientY;
    const below = clientY - (viewport.bottom - zone - 16);
    const direction = above > 0 ? -1 : below > 0 ? 1 : 0;
    let scrolling = false;
    if (direction) {
      const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      scrolling = direction < 0 ? scrollTop > 0 : scrollTop < max;
      if (scrolling && gesture.kind === "workout") {
        const edgeUnit = direction < 0 ? units[0] : units.at(-1);
        const edge = edgeUnit.elements[0].getBoundingClientRect();
        scrolling = direction < 0 ? edge.top < viewport.top + 16 : edge.bottom > viewport.bottom - 16;
      }
      if (scrolling) {
        const elapsed = Math.min(32, time - (gesture.frameTime ?? time));
        const depth = Math.min(1, (direction < 0 ? above : below) / zone);
        const distance = direction * (120 + 400 * depth) * elapsed / 1000;
        if (distance) {
          scroller.scrollTop = Math.max(0, Math.min(max, scrollTop + distance));
          scrollTop = scroller.scrollTop;
        }
      }
    }
    gesture.frameTime = scrolling ? time : null;
    publish(gesture, scrollTop);
    if (scrolling) scheduleFrame();
  };
  const activate = (gesture) => {
    if (!gesture || reorderGestureRef.current !== gesture) return;
    // Measure the final collapsed geometry, not the old expanded card height.
    if (beforeStart?.(gesture) === false) { clearCandidate(); return; }
    root.dispatchEvent(new Event("rook-reorder-start",{bubbles:true}));
    gesture.active = true;
    gesture.holdTimer = null;
    gesture.scroller = getScroller?.(gesture.activator) || scrollContainerFor(gesture.activator);
    root.classList.add("is-reordering");
    if (gesture.kind === "workout") {
      const section = gesture.activator.closest('[data-reorder-workout-section]');
      const oldTop = section.getBoundingClientRect().top;
      const padding = parseFloat(getComputedStyle(root).paddingTop) || 0;
      gesture.compactStyle = { paddingTop: root.style.paddingTop, minHeight: root.style.minHeight, scrollTop: gesture.scroller.scrollTop, overflowAnchor: gesture.scroller.style.overflowAnchor };
      gesture.scroller.style.overflowAnchor = "none";
      // Keep the source under the pointer and prevent scroll clamping while
      // display:none takes all expanded exercise content out of layout.
      root.style.minHeight = `${root.getBoundingClientRect().height}px`;
      root.classList.add("is-week-reordering");
      root.style.paddingTop = `${padding + Math.max(0, oldTop - section.getBoundingClientRect().top)}px`;
      gesture.scroller.scrollTop = gesture.compactStyle.scrollTop;
    }
    const measured = measureUnits(gesture);
    if (!measured) {
      clearCandidate();
      return;
    }
    gesture.units = measured.units;
    gesture.remainingUnits = measured.units.filter(unit => unit !== measured.sourceUnit);
    gesture.sourceUnit = measured.sourceUnit;
    gesture.sourceSpan = measured.sourceSpan;
    // A long press may leave transient row feedback armed while the touch is
    // held still. The lifted preview now owns the visual; clear source paint.
    for (const element of gesture.sourceUnit.elements) {
      element.querySelectorAll('[data-row-pressed]').forEach(node => node.removeAttribute('data-row-pressed'));
      element.classList.add("reorder-live-source");
    }
    gesture.viewport = viewportFor(gesture.scroller);
    gesture.scrollTopAtActivation = gesture.scroller.scrollTop;
    feedback.pickup();
    publish(gesture, gesture.scrollTopAtActivation);
    scheduleFrame();
  };
  const buildCandidate = (activator, clientY, pointerType) => {
    const kind = activator.dataset.reorderKind;
    const dayId = activator.dataset.dayId;
    const exerciseId = activator.dataset.exerciseId || null;
    const sourceIndex = Number(
      kind === "workout"
        ? activator.closest("[data-reorder-workout-section]")?.dataset.reorderIndex
        : activator.closest("[data-reorder-block-index]")?.dataset.reorderBlockIndex,
    );
    const candidate = getCandidate({kind,dayId,exerciseId,sourceIndex});
    if(!candidate)return null;
    return {
      ...candidate,kind,dayId,exerciseId,sourceIndex,
      pointerType,
      activator,
      startY: clientY,
      clientY,
      targetIndex: sourceIndex,
      active: false,
    };
  };
  const finish = (commit = true) => {
    const gesture = reorderGestureRef.current;
    if (!gesture) return;
    const wasActive = gesture.active;
    const animateSettle = wasActive && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const visual = new Map();
    if (animateSettle) for (const unit of gesture.units) for (const element of unit.elements) {
      const box=element.getBoundingClientRect();
      visual.set(element,unit===gesture.sourceUnit?{top:box.top+gesture.clientY-gesture.startY+gesture.scroller.scrollTop-gesture.scrollTopAtActivation,left:box.left}:box);
    }
    let applied=false;
    // A sibling gesture can cancel during React cleanup. Only a drop needs
    // the new row order rendered synchronously before measuring its position.
    if (commit) {
      flushSync(()=>{
        clearCandidate();
        if(wasActive&&gesture.targetIndex!==gesture.sourceIndex)applied=commitReorderRef.current?.(gesture);
      });
    } else clearCandidate();
    if (wasActive) {
      suppressReorderClickUntil.current = performance.now() + 500;
      if(applied)feedback.drop();
      for (const [element, before] of visual) {
        if(!element.isConnected)continue;
        const after=element.getBoundingClientRect(),dy=before.top-after.top;
        if(Math.abs(dy)>1)settles.push(element.animate?.([{transform:`translate3d(0,${dy}px,0)`},{transform:'translate3d(0,0,0)'}],{duration:180,easing:'cubic-bezier(.2,0,0,1)'}));
      }
    }
  };
  const releaseGesture=registerTrainingRowGesture(root,'reorder',{
    candidate(target,point,pointerType){
      const activator=activatorFor(target);
      return activator?buildCandidate(activator,point.clientY,pointerType):null;
    },
    begin(gesture){
      clearSettles();reorderGestureRef.current=gesture;activate(gesture);
      return gesture.active;
    },
    move(gesture,point){
      if(!gesture.active||reorderGestureRef.current!==gesture)return false;
      gesture.clientY = point.clientY;
      scheduleFrame();
    },
    end(gesture,commit,point){
      if(reorderGestureRef.current!==gesture)return;
      if (commit && gesture.active) {
        gesture.clientY = point.clientY;
        publish(gesture, gesture.scroller.scrollTop);
      }
      finish(commit);
    },
  });
  cancelReorderRef.current = releaseGesture.cancel;
  return () => {
    // Cleanup can run inside React's commit phase. Clear before unregistering
    // so the adapter never attempts flushSync from a lifecycle cleanup.
    clearCandidate();releaseGesture();clearSettles();
    if (scopedFallback) root.classList.remove('is-reorder-scroll-scope');
    cancelReorderRef.current = null;
  };
}
