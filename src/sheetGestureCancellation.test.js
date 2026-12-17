import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {bindScrollableSheetTouch} from './App.jsx';

let surface, button, release, dismiss, reset, action;
beforeEach(() => {
  surface = document.createElement('section'); button = document.createElement('button'); surface.append(button); document.body.append(surface);
  Object.defineProperty(surface, 'offsetHeight', {value:400});
  dismiss = vi.fn(); reset = vi.fn(() => { surface.style.transform = ''; }); action = vi.fn(); button.addEventListener('click', action);
  release = bindScrollableSheetTouch({surface, scroller:surface, onDismiss:dismiss, onReset:reset,
    setPosition:distance => { surface.style.transform = `translateY(${distance}px)`; }});
});
afterEach(() => { release(); surface.remove(); vi.useRealTimers(); });
function touch(type, y, count = 1, target = surface, cancelable = true) {
  const e = new Event(type, {bubbles:true, cancelable});
  Object.assign(e, {touches: /end|cancel/.test(type) ? [] : Array.from({length:count}, (_, identifier) => ({identifier, clientX:150, clientY:y}))});
  target.dispatchEvent(e); return e;
}
it.each(['resize', 'orientationchange', 'blur', 'pagehide', 'visibilitychange', 'touchcancel', 'multitouch'])('%s cancels a captured sheet drag without dismissing or leaving a transform', reason => {
  touch('touchstart', 100); touch('touchmove', 140); expect(surface.style.transform).toBe('translateY(40px)');
  if (reason === 'multitouch') touch('touchstart', 140, 2);
  else if (reason === 'touchcancel') touch(reason, 140);
  else (reason === 'visibilitychange' ? document : window).dispatchEvent(new Event(reason));
  expect(surface.style.transform).toBe(''); expect(surface.classList.contains('is-dragging')).toBe(false);
  touch('touchend', 140); expect(dismiss).not.toHaveBeenCalled(); expect(reset).toHaveBeenCalledOnce();
});
it('blocks the gesture release ghost click but accepts a fresh touch action immediately', () => {
  touch('touchstart', 100); touch('touchmove', 140); touch('touchcancel', 140);
  button.click(); expect(action).not.toHaveBeenCalled();
  touch('touchstart', 140, 1, button); touch('touchend', 140, 1, button); button.click();
  expect(action).toHaveBeenCalledOnce(); expect(dismiss).not.toHaveBeenCalled();
});
it('normal scrolling and horizontal intent do not capture sheet dismissal', () => {
  surface.scrollTop = 40; touch('touchstart', 100); const move = touch('touchmove', 60); touch('touchend', 60);
  expect(move.defaultPrevented).toBe(false); expect(surface.style.transform).toBe(''); expect(dismiss).not.toHaveBeenCalled();
});
it('a nested scroll body consumes the pull until it reaches its top edge', () => {
  const body = document.createElement('div');
  body.setAttribute('data-rook-overflow-scroll', '');
  surface.append(body);
  body.append(button);
  body.scrollTop = 55;
  touch('touchstart', 100, 1, button);
  expect(touch('touchmove', 140, 1, button).defaultPrevented).toBe(false);
  expect(surface.style.transform).toBe('');
  body.scrollTop = 0;
  touch('touchmove', 160, 1, button);
  expect(touch('touchmove', 200, 1, button).defaultPrevented).toBe(true);
  expect(surface.style.transform).toBe('translateY(40px)');
  touch('touchcancel', 200, 1, button);
  expect(dismiss).not.toHaveBeenCalled();
});
it('continues a slow native scroll at the top even after moves become non-cancelable', () => {
  vi.useFakeTimers();
  surface.scrollTop = 55;
  touch('touchstart', 100);
  const move = y => {
    vi.advanceTimersByTime(35);
    expect(touch('touchmove', y, 1, surface, false).defaultPrevented).toBe(false);
  };
  move(124);
  surface.scrollTop = 12;
  move(145);
  surface.scrollTop = 0.3;
  move(158);
  expect(surface.style.transform).toBe('');
  for (let d = 8; d <= 104; d += 4) {
    move(158 + d);
    expect(surface.style.transform).toBe(`translateY(${d}px)`);
  }
  touch('touchend', 262);
  expect(dismiss).toHaveBeenCalledOnce();
  expect(reset).not.toHaveBeenCalled();
});
it('abandons dismissal when native scrolling resumes on reversal', () => {
  touch('touchstart', 100);
  touch('touchmove', 220, 1, surface, false);
  surface.scrollTop = 4;
  touch('touchmove', 215, 1, surface, false);
  touch('touchend', 215);
  expect(reset).toHaveBeenCalledOnce();
  expect(dismiss).not.toHaveBeenCalled();
});
it.each(['pause', 'last pixel'])('a short drag with a %s does not count as a flick', scenario => {
  vi.useFakeTimers();
  touch('touchstart', 100);
  if (scenario === 'pause') {
    vi.advanceTimersByTime(50);
    touch('touchmove', 180);
    vi.advanceTimersByTime(150);
  } else {
    for (let d = 10; d <= 80; d += 10) {
      vi.advanceTimersByTime(50);
      touch('touchmove', 100 + d);
    }
    vi.advanceTimersByTime(1);
    touch('touchmove', 181);
  }
  touch('touchend', 181);
  expect(reset).toHaveBeenCalledOnce();
  expect(dismiss).not.toHaveBeenCalled();
});
