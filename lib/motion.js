// Small animation helpers for Nope's own pages (popup, settings), built on the Web
// Animations API. They only animate when a value actually changes, because the popup
// re-renders every second. Like the website, short, user-started motion plays even when the
// system asks for reduced motion; nothing here loops.

import { LEAD_SPRING, SpringValue } from './springs.js';

export const EASE = 'cubic-bezier(0.22, 0.8, 0.24, 1)';

const TEXT_EASE = 'cubic-bezier(0.4, 0, 0.2, 1)';

/** Wraps an element's content in its first text layer (see lib/motion.css). */
function layerize(el) {
  if (el._layers) return el._layers;
  const inline = getComputedStyle(el).display.startsWith('inline');
  el.classList.add('at');
  el.style.display = inline ? 'inline-grid' : 'grid';
  const first = document.createElement('span');
  first.className = 'at-layer';
  first.append(...el.childNodes);
  el.append(first);
  el._layers = { active: first, exiting: 0, resizing: false, keep: false };
  return el._layers;
}

/** At rest, turns the element back into plain text, so nothing else has to know. */
function flatten(el) {
  const layers = el._layers;
  if (!layers || layers.exiting || layers.resizing || layers.keep) return;
  el.replaceChildren(...layers.active.childNodes);
  el.classList.remove('at');
  el.style.display = '';
  el._layers = null;
}

/**
 * The ui project's AnimatedText for plain DOM: the outgoing content fades out into a blur
 * while the incoming content fades in from one, stacked in the same place. `fill` fills the
 * new layer. With `resize`, the element's width springs from the old content to the new, so
 * what's around it moves smoothly (clip it with overflow: hidden inside a pill). `keep`
 * leaves the layers in place at rest; `instant` swaps without animating. `blur` (px) and
 * `duration` (ms) suit the text's size: a big blur on small text reads as a smudge. The old
 * text leaves faster than the new arrives, so the two never blur into one blob. Returns the
 * new layer.
 */
export function swapLayer(
  el,
  fill,
  { resize = false, keep = false, instant = false, blur = 8, duration = 500 } = {},
) {
  const BLUR = `blur(${blur}px)`;
  const layers = layerize(el);
  layers.keep = keep;
  const from = resize ? el.getBoundingClientRect().width : 0;

  const incoming = document.createElement('span');
  incoming.className = resize ? 'at-layer at-fit' : 'at-layer';
  fill(incoming);
  const outgoing = layers.active;
  layers.active = incoming;
  el.append(incoming);

  if (instant) {
    outgoing.remove();
    return incoming;
  }

  // The old layer leaves from wherever it is, even if it was still arriving.
  const style = getComputedStyle(outgoing);
  const start = { opacity: style.opacity, filter: style.filter === 'none' ? 'blur(0px)' : style.filter };
  outgoing._enter?.cancel();
  outgoing.setAttribute('aria-hidden', 'true');
  outgoing.dataset.state = 'exiting';
  layers.exiting++;
  const out = outgoing.animate([start, { opacity: 0, filter: BLUR }], {
    duration: duration * 0.6,
    easing: 'ease-out',
    fill: 'forwards',
  });
  out.onfinish = () => {
    outgoing.remove();
    layers.exiting--;
    flatten(el);
  };
  incoming._enter = incoming.animate(
    [
      { opacity: 0, filter: BLUR },
      { opacity: 1, filter: 'blur(0px)' },
    ],
    { duration, easing: TEXT_EASE },
  );

  if (resize) {
    const to = incoming.getBoundingClientRect().width;
    if (Math.abs(to - from) > 0.5) {
      layers.resizing = true;
      // Mid-resize, it carries on from its current width and speed.
      el._width ??= new SpringValue(from, (w) => (el.style.width = `${w}px`));
      if (!el._width.frame) el._width.jump(from);
      el._width.to(to, LEAD_SPRING).then(() => {
        if (el._width.target !== to) return; // retargeted since
        el.style.width = '';
        layers.resizing = false;
        flatten(el);
      });
    }
  }
  return incoming;
}

/**
 * Crossfades an element to new text. The first call just sets it, without animating. Tuned
 * for small interface text (see swapLayer for big text).
 */
export function swapText(el, text, { resize = false, blur = 3, duration = 320 } = {}) {
  if (!el || el.dataset.text === text) return;
  const first = el.dataset.text === undefined;
  el.dataset.text = text;
  if (first) {
    el.textContent = text;
    return;
  }
  swapLayer(
    el,
    (layer) => {
      layer.textContent = text;
    },
    { resize, blur, duration },
  );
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

/**
 * Brings a container's children in line with `items`, matching them by key, without
 * rebuilding the ones that stay. New children are created and played in with `enter`;
 * children whose item is gone play `exit` and remove themselves. With `animate` off (a page's
 * first render), changes are made at once.
 */
export function syncList(container, items, { key, create, update, enter, exit, animate = true }) {
  const existing = new Map();
  for (const el of container.children) if (!el._leaving) existing.set(el.dataset.key, el);
  const wanted = new Set(items.map(key));
  for (const [k, el] of existing) {
    if (wanted.has(k)) continue;
    el._leaving = true;
    if (animate && exit) exit(el);
    else el.remove();
  }
  let cursor = container.firstElementChild;
  for (const item of items) {
    while (cursor?._leaving) cursor = cursor.nextElementSibling;
    const k = key(item);
    let el = existing.get(k);
    const isNew = !el;
    if (isNew) {
      el = create(item);
      el.dataset.key = k;
    }
    update?.(el, item);
    if (el === cursor) cursor = cursor.nextElementSibling;
    else container.insertBefore(el, cursor);
    // Children of a brand-new parent arrive with it, so only the parent animates.
    if (isNew && animate && enter && container.isConnected) enter(el);
  }
}
