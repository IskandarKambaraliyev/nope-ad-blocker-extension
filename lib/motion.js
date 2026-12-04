// Small animation helpers for Nope's own pages (popup, settings), built on the Web
// Animations API. They only animate when a value actually changes, because the popup
// re-renders every second. Like the website, short, user-started motion plays even when the
// system asks for reduced motion; nothing here loops.

export const EASE = 'cubic-bezier(0.22, 0.8, 0.24, 1)';

/**
 * Fades an element out, runs `apply` (which changes it), and fades it back in. Changes that
 * arrive while it is fading out join the same fade, so none is lost and nothing flickers.
 */
export function crossfade(el, apply) {
  if (el._nopeQueue) {
    el._nopeQueue.push(apply);
    return;
  }
  // Start from wherever a previous fade-in had got to, instead of jumping back to opaque.
  const opacity = Number(getComputedStyle(el).opacity);
  el._nopeFade?.cancel();
  el._nopeQueue = [apply];
  const out = el.animate(
    [
      { opacity, transform: 'translateY(0)' },
      { opacity: 0, transform: 'translateY(-3px)' },
    ],
    { duration: 120 * opacity, easing: 'ease-in', fill: 'forwards' },
  );
  el._nopeFade = out;
  out.onfinish = () => {
    const queue = el._nopeQueue;
    el._nopeQueue = null;
    queue.forEach((fn) => fn());
    out.cancel();
    el._nopeFade = el.animate(
      [
        { opacity: 0, transform: 'translateY(3px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      { duration: 180, easing: EASE },
    );
  };
}

/** Crossfades an element to new text. The first call just sets it, without animating. */
export function swapText(el, text) {
  if (!el || el.dataset.text === text) return;
  const first = el.dataset.text === undefined;
  el.dataset.text = text;
  if (first) {
    el.textContent = text;
    return;
  }
  crossfade(el, () => {
    el.textContent = el.dataset.text;
  });
}

/** Counts a number up or down to `to`, formatting every frame. */
export function tweenNumber(el, to, format, { from, duration = 600 } = {}) {
  if (!el) return;
  const target = Number(to) || 0;
  const current = el._nopeShown ?? from ?? target;
  el._nopeTarget = target;
  cancelAnimationFrame(el._nopeFrame);
  if (current === target) {
    el._nopeShown = target;
    el.textContent = format(target);
    return;
  }
  const start = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - (1 - t) ** 3;
    // Remembers what is on screen, so a new target mid-count carries on from there.
    el._nopeShown = Math.round(current + (target - current) * eased);
    el.textContent = format(el._nopeShown);
    if (t < 1) el._nopeFrame = requestAnimationFrame(step);
  };
  el._nopeFrame = requestAnimationFrame(step);
}

/** Forgets a counter's value, so the next tween starts from `from` again. */
export function resetNumber(el) {
  cancelAnimationFrame(el._nopeFrame);
  el._nopeShown = undefined;
  el._nopeTarget = undefined;
}

const timers = new WeakMap();

/** Restarts a one-shot CSS animation class on an element, and removes it after `ms`. */
export function play(el, className, ms = 900) {
  if (!el) return;
  el.classList.remove(className);
  void el.getBoundingClientRect(); // reflow, so the animation starts again
  el.classList.add(className);
  const pending = timers.get(el) || {};
  clearTimeout(pending[className]);
  pending[className] = setTimeout(() => el.classList.remove(className), ms);
  timers.set(el, pending);
}

/** Collapsed keyframe for expand/collapse. `gap` cancels the parent's flex or grid gap. */
function folded(gap) {
  return {
    height: '0px',
    paddingTop: '0px',
    paddingBottom: '0px',
    marginTop: `${-gap}px`,
    opacity: 0,
    overflow: 'hidden',
  };
}

function unfolded(el) {
  const cs = getComputedStyle(el);
  return {
    height: `${el.getBoundingClientRect().height}px`,
    paddingTop: cs.paddingTop,
    paddingBottom: cs.paddingBottom,
    marginTop: cs.marginTop,
    opacity: 1,
    overflow: 'hidden',
  };
}

/** Shows a hidden element by growing it from nothing, so what follows slides down. */
export function expand(el, { gap = 0, duration = 260 } = {}) {
  if (!el || !el.hidden) return;
  el._nopeFold?.cancel();
  el.hidden = false;
  el._nopeFold = el.animate([folded(gap), unfolded(el)], { duration, easing: EASE });
}

/** Hides an element by shrinking it to nothing, then sets `hidden` (or removes it). */
export function collapse(el, { gap = 0, duration = 220, remove = false } = {}) {
  if (!el || el.hidden || el._nopeClosing) return Promise.resolve();
  el._nopeFold?.cancel();
  el._nopeClosing = true;
  const anim = el.animate([unfolded(el), folded(gap)], { duration, easing: EASE, fill: 'forwards' });
  el._nopeFold = anim;
  return anim.finished
    .catch(() => {})
    .then(() => {
      el._nopeClosing = false;
      if (remove) el.remove();
      else el.hidden = true;
      anim.cancel();
    });
}

/** Lets elements rise into place one after another, e.g. when a page opens. */
export function rise(elements, { step = 35, distance = 6, duration = 320 } = {}) {
  [...elements].forEach((el, i) =>
    el.animate(
      [
        { opacity: 0, transform: `translateY(${distance}px)` },
        { opacity: 1, transform: 'none' },
      ],
      { duration, delay: i * step, easing: EASE, fill: 'backwards' },
    ),
  );
}

/** Pops a newly added element in. */
export function pop(el, { duration = 240 } = {}) {
  el?.animate(
    [
      { opacity: 0, transform: 'scale(0.9)' },
      { opacity: 1, transform: 'none' },
    ],
    { duration, easing: EASE },
  );
}
