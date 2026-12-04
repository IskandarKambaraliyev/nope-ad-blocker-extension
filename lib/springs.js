// Springs for Nope's own pages, ported from the ui project (src/lib/springs.ts) without
// framer-motion: the same stiffness and damping, integrated here frame by frame. Values keep
// their velocity, so a change midway reverses smoothly instead of restarting.

/** How far a pressed thumb grows, as a fraction of its thickness. */
export const PRESS_STRETCH = 0.25;

export const PRESS_SPRING = { stiffness: 500, damping: 30 };
// While sliding, the leading edge springs ahead and the softer trailing edge is pulled along
// behind it, so the shape stretches mid-slide and shrinks back as it lands. The leading edge
// is critically damped so it lands without bouncing back.
export const LEAD_SPRING = { stiffness: 800, damping: 57 };
export const TRAIL_SPRING = { stiffness: 200, damping: 28 };

const STEP = 1 / 240; // seconds per integration step, small enough for these stiffnesses

/** A number that springs toward its targets and reports every change. */
export class SpringValue {
  constructor(value, onChange, { restDelta = 0.01, restSpeed = 0.05 } = {}) {
    this.value = value;
    this.velocity = 0;
    this.onChange = onChange;
    this.rest = { restDelta, restSpeed };
    this.frame = 0;
  }

  get() {
    return this.value;
  }

  /** Places the value at once, without animating. */
  jump(value) {
    this.stop();
    this.velocity = 0;
    this.value = value;
    this.onChange?.(value);
  }

  stop() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  /** Springs to `target`; resolves when it settles. */
  to(target, { stiffness, damping }) {
    this.stop();
    this.target = target;
    return new Promise((resolve) => {
      let last = performance.now();
      const tick = (now) => {
        // A backgrounded page can skip frames: catch up, but at most a tenth of a second.
        let elapsed = Math.min((now - last) / 1000, 0.1);
        last = now;
        while (elapsed > 0) {
          const dt = Math.min(STEP, elapsed);
          const force = -stiffness * (this.value - target) - damping * this.velocity;
          this.velocity += force * dt;
          this.value += this.velocity * dt;
          elapsed -= dt;
        }
        const settled =
          Math.abs(this.value - target) < this.rest.restDelta && Math.abs(this.velocity) < this.rest.restSpeed;
        if (settled) {
          this.value = target;
          this.velocity = 0;
        }
        this.onChange?.(this.value);
        if (settled) {
          this.frame = 0;
          resolve();
        } else {
          this.frame = requestAnimationFrame(tick);
        }
      };
      this.frame = requestAnimationFrame(tick);
    });
  }
}

/**
 * Moves a shape's two edges to `start` and `end`. `slide` stretches the shape: the edge in
 * the direction of travel leads and the other trails behind. `press` eases both edges with a
 * bouncier spring, and `jump` places them at once.
 */
export function animateEdges(edges, start, end, motion) {
  if (motion === 'jump') {
    edges.start.jump(start);
    edges.end.jump(end);
    return;
  }
  // Compare centres, so a slide reversed midway leads with the correct edge.
  const forward = start + end > edges.start.get() + edges.end.get();
  const [startSpring, endSpring] =
    motion === 'press' ? [PRESS_SPRING, PRESS_SPRING] : forward ? [TRAIL_SPRING, LEAD_SPRING] : [LEAD_SPRING, TRAIL_SPRING];
  edges.start.to(start, startSpring);
  edges.end.to(end, endSpring);
}
