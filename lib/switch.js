// The switch from the ui project (src/components/Switch.tsx), ported to plain DOM for Nope's
// popup and settings. Markup stays native, for keyboard and screen readers:
//
//   <label> … <input type="checkbox" role="switch"> <span class="switch"></span> </label>
//
// The .switch span becomes the track: an indicator fades the checked colour in over it, and
// an SVG thumb slides across with its two edges on separate springs, so it stretches
// mid-slide and lands softly. Pressing the row stretches the thumb toward the other side.

import { LEAD_SPRING, PRESS_STRETCH, SpringValue, animateEdges } from './springs.js';

const SVG = 'http://www.w3.org/2000/svg';
const switches = new Map();

/** Turns the .switch after `input` into an animated switch. Safe to call again. */
export function enhanceSwitch(input) {
  if (switches.has(input)) return switches.get(input);
  const track = input.nextElementSibling;
  if (!track?.classList.contains('switch')) return null;

  const indicator = document.createElement('span');
  indicator.className = 'switch-indicator';
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'switch-thumb');
  svg.setAttribute('aria-hidden', 'true');
  const rect = document.createElementNS(SVG, 'rect');
  svg.append(rect);
  track.replaceChildren(indicator, svg);

  const s = { input, checked: input.checked, pressed: false, box: null };

  // Drawn as SVG so both edges move by subpixels on their own; an HTML box would snap its
  // width to whole pixels.
  const draw = () => {
    const left = s.left.get();
    rect.setAttribute('x', left);
    rect.setAttribute('width', Math.max(0, s.right.get() - left));
  };
  s.left = new SpringValue(0, draw);
  s.right = new SpringValue(0, draw);
  // A spring rather than a CSS transition, so rapid toggles reverse the colour smoothly and it
  // stays in step with the thumb's leading edge.
  s.progress = new SpringValue(s.checked ? 1 : 0, (v) => (indicator.style.opacity = v), {
    restDelta: 0.001,
    restSpeed: 0.01,
  });
  indicator.style.opacity = s.checked ? 1 : 0;

  // The thumb fills the track's content-box height and travels the rest of its width. While
  // pressed, it grows toward the track's centre and keeps its outer edge in place.
  const place = (motion) => {
    if (!s.box) return;
    const thumb = s.box.height;
    const travel = s.box.width - thumb;
    const stretch = s.pressed ? thumb * PRESS_STRETCH : 0;
    rect.setAttribute('height', thumb);
    rect.setAttribute('rx', thumb / 2);
    animateEdges(
      { start: s.left, end: s.right },
      s.checked ? travel - stretch : 0,
      s.checked ? travel + thumb : thumb + stretch,
      motion,
    );
  };

  // A new size (first layout, a font loading) places the thumb without animating. Resize
  // observers report after layout and before paint, so the thumb never shows misplaced.
  const measure = (width, height) => {
    if (!width || !height || (s.box?.width === width && s.box?.height === height)) return;
    s.box = { width, height };
    place('jump');
  };
  new ResizeObserver(([entry]) => measure(entry.contentRect.width, entry.contentRect.height)).observe(svg);
  if (svg.isConnected) {
    const box = svg.getBoundingClientRect();
    measure(box.width, box.height);
  }

  /** Follows the checkbox, whether the visitor flipped it or the page set it. */
  s.update = () => {
    if (input.checked === s.checked) return;
    s.checked = input.checked;
    s.progress.to(s.checked ? 1 : 0, LEAD_SPRING);
    place('slide');
  };
  input.addEventListener('change', s.update);

  // Pressing anywhere on the row stretches the thumb, like a native toggle.
  const row = input.closest('label') || track;
  row.addEventListener('pointerdown', () => {
    if (input.disabled) return;
    s.pressed = true;
    place('press');
    const controller = new AbortController();
    const release = () => {
      s.pressed = false;
      place('press');
      controller.abort();
    };
    window.addEventListener('pointerup', release, { signal: controller.signal });
    window.addEventListener('pointercancel', release, { signal: controller.signal });
  });

  switches.set(input, s);
  return s;
}

/** Brings every switch in line with its checkbox, after the page set `.checked` itself. */
export function updateSwitches() {
  for (const [input, s] of switches) {
    if (input.isConnected) s.update();
    else switches.delete(input);
  }
}
