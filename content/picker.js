// Nope element picker. Injected on demand (popup button or right-click menu).
// Hover to highlight, click to select, widen/narrow with the arrow keys, then
// "Hide" saves a CSS selector for this site.

(() => {
  'use strict';
  if (window.__nopePicker) return;

  const doc = document;
  const state = { hovered: null, chain: [], level: 0, locked: false, done: false };

  // ---- UI (closed shadow root, so page CSS can't touch it) -------------------
  const host = doc.createElement('nope-picker');
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
  const shadow = host.attachShadow({ mode: 'closed' });
  shadow.innerHTML = `
    <style>
      :host { all: initial; }
      * { box-sizing: border-box; }
      /* Monochrome like the rest of Nope: an ink outline inside a white ring reads on any page,
         so the page itself is never dimmed. Hovering shows it dashed; a chosen element gets it
         solid, with a lift. */
      /* The box glides between elements (transform, not top/left, so it stays smooth) and
         jumps instantly while the page scrolls, so it never lags behind its element. */
      .box {
        position: fixed; top: 0; left: 0; pointer-events: none; display: none;
        border: 2px dashed #111113; border-radius: 8px;
        background: rgba(17, 17, 19, 0.03);
        box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.95);
        transition: transform .14s var(--ease), width .14s var(--ease), height .14s var(--ease),
          box-shadow .25s ease, background .25s ease;
        will-change: transform, width, height;
      }
      .box.instant { transition: box-shadow .25s ease, background .25s ease; }
      /* A ring ripples out from the box when an element is chosen, or the choice widens. */
      .box::after {
        content: ''; position: absolute; inset: -2px; border-radius: 10px;
        border: 2px solid #111113; opacity: 0; pointer-events: none;
      }
      .box.pulse::after { animation: pulse .55s var(--ease); }
      @keyframes pulse {
        from { opacity: .55; inset: -2px; }
        to { opacity: 0; inset: -14px; border-radius: 20px; }
      }
      .box.locked {
        border-style: solid;
        background: transparent;
        box-shadow: 0 0 0 3px #fff, 0 0 0 4px rgba(17, 17, 19, 0.18),
          0 18px 44px -14px rgba(10, 10, 14, 0.5);
      }
      .tag {
        position: absolute; left: -2px; bottom: 100%; margin-bottom: 8px;
        font: 600 11px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
        color: #fff; background: #111113; padding: 6px 8px; border-radius: 7px; white-space: nowrap;
        max-width: 60vw; overflow: hidden; text-overflow: ellipsis;
        box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.9), 0 6px 18px -6px rgba(0, 0, 0, 0.45);
      }
      .box.flip .tag { bottom: auto; top: 100%; margin: 6px 0 0; }
      :host { --ease: cubic-bezier(0.22, 0.8, 0.24, 1); }
      .bar {
        position: fixed; left: 50%; bottom: 20px; transform: translateX(-50%);
        pointer-events: auto; display: flex; align-items: center; gap: 12px;
        max-width: calc(100vw - 32px); padding: 10px 10px 10px 14px;
        font: 500 13px/1.35 -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
        color: #f4f4f5; background: rgba(17, 17, 19, 0.94);
        -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px);
        border: 1px solid rgba(255,255,255,.09); border-radius: 14px;
        box-shadow: 0 18px 50px rgba(0,0,0,.45), 0 2px 6px rgba(0,0,0,.3);
        animation: rise .34s var(--ease);
      }
      @keyframes rise { from { opacity: 0; transform: translate(-50%, 14px) scale(.96); } }
      .logo { width: 22px; height: 22px; flex: none; border-radius: 7px;
        background: #f4f4f5; display: grid; place-items: center; }
      .logo svg { width: 10px; height: 10px; }
      .text { display: flex; flex-direction: column; min-width: 0; overflow: hidden; }
      .msg { white-space: nowrap; }
      .sel { font: 11.5px/1.3 ui-monospace, SFMono-Regular, Menlo, monospace; color: #a1a1aa;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 380px; }
      .sel:empty { display: none; }
      .btns { display: flex; gap: 6px; flex: none; }
      button {
        all: unset; cursor: pointer; padding: 7px 11px; border-radius: 9px;
        font: 600 12.5px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
        color: #f4f4f5; background: rgba(255,255,255,.08);
        transition: background .12s, opacity .12s, transform .12s ease;
      }
      button:active:not([disabled]) { transform: scale(.95); }
      button:hover { background: rgba(255,255,255,.15); }
      button:focus-visible { outline: 2px solid #f4f4f5; outline-offset: 2px; }
      button[disabled] { opacity: .35; cursor: default; }
      button.primary { background: #f4f4f5; color: #111113; }
      button.primary:hover { background: #f4f4f5; opacity: .88; }
      kbd { font: 600 10.5px/1 ui-monospace, monospace; padding: 2px 4px; border-radius: 4px;
        background: rgba(255,255,255,.1); color: #d4d4d8; }
      [hidden] { display: none !important; }
    </style>
    <div class="box"><span class="tag"></span></div>
    <div class="bar" role="dialog" aria-label="Nope element picker">
      <div class="logo"><svg viewBox="0 0 16 16" fill="none"><path d="m3 3 10 10m0-10L3 13" stroke="#111113" stroke-width="3" stroke-linecap="round"/></svg></div>
      <div class="text">
        <div class="msg"></div>
        <div class="sel"></div>
      </div>
      <div class="btns">
        <button data-act="parent" title="Select the surrounding element (↑)" hidden>Wider</button>
        <button data-act="child" title="Back to the inner element (↓)" hidden>Narrower</button>
        <button data-act="hide" class="primary" hidden>Hide</button>
        <button data-act="cancel" title="Esc">Cancel</button>
      </div>
    </div>`;

  const box = shadow.querySelector('.box');
  const tag = shadow.querySelector('.tag');
  const msg = shadow.querySelector('.msg');
  const selOut = shadow.querySelector('.sel');
  const btn = (act) => shadow.querySelector(`[data-act="${act}"]`);

  // ---- Selector generation ------------------------------------------------
  // Skip ids/classes that look auto-generated (hashes, counters), because they
  // change on every page load and would make the rule useless.
  function stable(token) {
    if (!token || token.length > 48) return false;
    if (/\d{4,}/.test(token)) return false;
    if (/^(?:css|sc|jsx|svelte|emotion)-/.test(token)) return false;
    if (/(?:^|[_-])(?=[A-Za-z0-9]*\d)(?=[A-Za-z0-9]*[a-z])(?=[A-Za-z0-9]*[A-Z])[A-Za-z0-9]{5,}$/.test(token)) return false;
    return true;
  }

  function segment(el) {
    if (el.id && stable(el.id)) {
      const idSel = '#' + CSS.escape(el.id);
      if (doc.querySelectorAll(idSel).length === 1) return { sel: idSel, anchor: true };
    }
    let sel = el.localName;
    const classes = [...el.classList].filter(stable).slice(0, 2);
    sel += classes.map((c) => '.' + CSS.escape(c)).join('');
    const parent = el.parentElement;
    if (parent) {
      const siblings = [...parent.children].filter((c) => c.localName === el.localName);
      if (siblings.length > 1 && [...parent.children].filter((c) => c.matches(sel)).length > 1) {
        sel += `:nth-of-type(${siblings.indexOf(el) + 1})`;
      }
    }
    return { sel, anchor: false };
  }

  function buildSelector(el) {
    const parts = [];
    for (let node = el; node && node !== doc.body && node !== doc.documentElement; node = node.parentElement) {
      const seg = segment(node);
      parts.unshift(seg.sel);
      const sel = parts.join(' > ');
      if (seg.anchor || doc.querySelectorAll(sel).length === 1) return sel;
    }
    return parts.join(' > ');
  }

  // ---- Highlight -----------------------------------------------------------
  const isOurs = (e) => e.composedPath().includes(host);
  const selected = () => (state.locked ? state.chain[state.level] : state.hovered);

  function describe(el) {
    const r = el.getBoundingClientRect();
    let label = el.localName;
    if (el.id) label += '#' + el.id;
    else if (el.classList.length) label += '.' + [...el.classList].slice(0, 2).join('.');
    return `${label}  ${Math.round(r.width)}×${Math.round(r.height)}`;
  }

  const EASE = 'cubic-bezier(0.22, 0.8, 0.24, 1)';

  /** Restarts a one-shot CSS animation class. */
  function replay(el, cls) {
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  }

  function draw(instant = false) {
    const el = selected();
    if (!el || !el.isConnected) {
      box.style.display = 'none';
      return;
    }
    const r = el.getBoundingClientRect();
    const appearing = box.style.display !== 'block';
    if (instant || appearing) box.classList.add('instant');
    box.style.display = 'block';
    box.style.transform = `translate(${r.left}px, ${r.top}px)`;
    box.style.width = `${r.width}px`;
    box.style.height = `${r.height}px`;
    if (instant || appearing) {
      void box.offsetWidth; // land there now, then glide again from the next move
      box.classList.remove('instant');
    }
    if (appearing) box.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 140, easing: 'ease-out' });
    box.classList.toggle('locked', state.locked);
    box.classList.toggle('flip', r.top < 32);
    tag.textContent = describe(el);
  }

  const bar = shadow.querySelector('.bar');
  const textBox = shadow.querySelector('.text');

  /** Applies a change to the bar, easing its width (it is centred, so it grows both ways). */
  function morph(change) {
    const before = bar.getBoundingClientRect().width;
    change();
    const after = bar.getBoundingClientRect().width;
    textBox.animate(
      [
        { opacity: 0, transform: 'translateY(3px)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 200, easing: EASE },
    );
    if (Math.abs(after - before) > 1) {
      bar.animate([{ width: `${before}px`, overflow: 'hidden' }, { width: `${after}px`, overflow: 'hidden' }], {
        duration: 280,
        easing: EASE,
      });
    }
  }

  let barFilled = false;

  function updateBar() {
    // The first fill rides in with the bar itself; later ones morph.
    if (barFilled) morph(fillBar);
    else fillBar();
    barFilled = true;
  }

  function fillBar() {
    const locked = state.locked;
    const appearing = locked && btn('hide').hidden;
    btn('parent').hidden = !locked;
    btn('child').hidden = !locked;
    btn('hide').hidden = !locked;
    if (!locked) {
      msg.innerHTML = 'Click the ad or element you want to hide &nbsp;<kbd>Esc</kbd> to cancel';
      selOut.textContent = '';
      return;
    }
    if (appearing) {
      ['parent', 'child', 'hide'].forEach((act, i) =>
        btn(act).animate(
          [
            { opacity: 0, transform: 'scale(.85)' },
            { opacity: 1, transform: 'none' },
          ],
          { duration: 240, delay: 60 + i * 40, easing: EASE, fill: 'backwards' },
        ),
      );
    }
    btn('parent').disabled = state.level >= state.chain.length - 1;
    btn('child').disabled = state.level === 0;
    const sel = buildSelector(selected());
    const n = doc.querySelectorAll(sel).length;
    const tag = (name, text) => Object.assign(doc.createElement(name), { textContent: text });
    msg.replaceChildren(
      'Hide ',
      ...(n === 1 ? ['this element'] : [tag('b', String(n)), ' matching elements']),
      '? \u00a0',
      tag('kbd', '↑'),
      ' ',
      tag('kbd', '↓'),
      ' adjust',
    );
    selOut.textContent = sel;
  }

  function lock(el) {
    const chain = [];
    for (let n = el; n && n !== doc.body && n !== doc.documentElement; n = n.parentElement) chain.push(n);
    if (!chain.length) return;
    state.chain = chain;
    state.level = 0;
    state.locked = true;
    draw();
    replay(box, 'pulse');
    updateBar();
  }

  function move(delta) {
    if (!state.locked) return;
    const level = Math.min(Math.max(state.level + delta, 0), state.chain.length - 1);
    if (level === state.level) return;
    state.level = level;
    draw();
    replay(box, 'pulse');
    updateBar();
  }

  const KINDS = {
    img: 'Image', picture: 'Image', svg: 'Graphic', canvas: 'Graphic', video: 'Video', audio: 'Audio',
    iframe: 'Embedded frame', a: 'Link', button: 'Button', h1: 'Heading', h2: 'Heading', h3: 'Heading',
    h4: 'Heading', h5: 'Heading', h6: 'Heading', p: 'Paragraph', aside: 'Sidebar', nav: 'Menu',
    header: 'Header', footer: 'Footer', section: 'Section', article: 'Article', ul: 'List', ol: 'List',
    li: 'List item', form: 'Form', ins: 'Ad slot', table: 'Table', figure: 'Figure', dialog: 'Pop-up',
  };

  /** A few words about the element, so a person can recognise it later (the popup's list). */
  function describeForPeople(el) {
    const kind = KINDS[el.localName] || 'Box';
    const raw =
      el.getAttribute('aria-label') || el.getAttribute('alt') || el.getAttribute('title') || el.innerText || '';
    const text = raw.replace(/\s+/g, ' ').trim();
    if (!text) return kind;
    return `${kind} “${text.length > 40 ? `${text.slice(0, 39).trimEnd()}…` : text}”`;
  }

  async function hide() {
    const el = selected();
    if (!el || state.done) return; // done: a second click while the element folds away
    const selector = buildSelector(el);
    const label = describeForPeople(el);
    // Marked, so the element can come back if the rule is removed while this page is open.
    el.dataset.nopePicked = selector;
    state.done = true;
    const gone = vanish(el);
    box
      .animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: 'ease-out', fill: 'forwards' })
      .finished.then(() => {
        box.style.display = 'none';
      }, () => {});
    // Saved once the element has folded away: the saved rule hides it instantly on its own.
    await gone;
    let saved = true;
    try {
      const res = await chrome.runtime.sendMessage({ type: 'addCustomRule', selector, label });
      if (!res || !res.ok) throw new Error(res?.error);
    } catch {
      saved = false;
    }
    morph(() => {
      shadow.querySelector('.btns').hidden = true;
      selOut.textContent = '';
      msg.textContent = saved
        ? 'Hidden on this site. Bring it back any time from Nope’s popup.'
        : 'Hidden for now, but it could not be saved.';
    });
    setTimeout(teardown, 1800);
  }

  const FOLDED = {
    height: '0px',
    'min-height': '0px',
    'padding-top': '0px',
    'padding-bottom': '0px',
    'margin-top': '0px',
    'margin-bottom': '0px',
    'border-top-width': '0px',
    'border-bottom-width': '0px',
    overflow: 'hidden',
  };

  /**
   * How far the bottom margin must go (usually negative) for the folded element to leave the
   * page exactly as `display: none` will, margins collapsing and all, so the end doesn't jump.
   * Measured by trying both states for a moment, before anything is painted.
   */
  function foldOffset(el) {
    const next = el.nextElementSibling;
    const read = () => (next ? next.getBoundingClientRect().top : el.parentElement.getBoundingClientRect().bottom);
    const original = el.getAttribute('style');
    const restore = () => (original === null ? el.removeAttribute('style') : el.setAttribute('style', original));
    el.style.setProperty('display', 'none', 'important');
    const gone = read();
    restore();
    for (const [k, v] of Object.entries(FOLDED)) el.style.setProperty(k, v, 'important');
    const folded = read();
    restore();
    return gone - folded;
  }

  /**
   * Fades the element out and folds the space it took, so the page closes the gap smoothly
   * instead of jumping. Elements that don't stack vertically (inline, in a row, positioned)
   * just fade. Resolves once it is gone.
   */
  function vanish(el) {
    const cs = getComputedStyle(el);
    const parent = el.parentElement;
    const pcs = parent && getComputedStyle(parent);
    const inRow = pcs && ((/flex/.test(pcs.display) && !/column/.test(pcs.flexDirection)) || /grid/.test(pcs.display));
    const inFlow =
      parent &&
      !inRow &&
      /^(block|flex|grid|flow-root|list-item|table)$/.test(cs.display) &&
      !/^(absolute|fixed|sticky)$/.test(cs.position) &&
      cs.float === 'none';
    const gone = () => el.style.setProperty('display', 'none', 'important');
    let frames = [{ opacity: 1 }, { opacity: 0 }];
    if (inFlow) {
      const full = {
        height: cs.height,
        minHeight: cs.minHeight,
        paddingTop: cs.paddingTop,
        paddingBottom: cs.paddingBottom,
        marginTop: cs.marginTop,
        marginBottom: cs.marginBottom,
        borderTopWidth: cs.borderTopWidth,
        borderBottomWidth: cs.borderBottomWidth,
        overflow: 'hidden',
      };
      const folded = {
        height: '0px',
        minHeight: '0px',
        paddingTop: '0px',
        paddingBottom: '0px',
        marginTop: '0px',
        marginBottom: `${foldOffset(el)}px`,
        borderTopWidth: '0px',
        borderBottomWidth: '0px',
        overflow: 'hidden',
      };
      // Fades first, then folds.
      frames = [
        { ...full, opacity: 1 },
        { ...full, opacity: 0, offset: 0.4 },
        { ...folded, opacity: 0 },
      ];
    }
    try {
      const anim = el.animate(frames, { duration: inFlow ? 460 : 220, easing: EASE, fill: 'forwards' });
      return anim.finished.then(
        () => {
          gone();
          anim.cancel();
        },
        gone,
      );
    } catch {
      gone();
      return Promise.resolve();
    }
  }

  // ---- Events --------------------------------------------------------------
  function onMove(e) {
    if (state.locked || state.done || isOurs(e)) return;
    const el = e.target;
    if (el instanceof Element && el !== state.hovered && el !== doc.documentElement && el !== doc.body) {
      state.hovered = el;
      draw();
    }
  }

  function swallow(e) {
    if (isOurs(e) || state.done) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  function onClick(e) {
    if (isOurs(e) || state.done) return;
    swallow(e);
    const el = e.target;
    if (el instanceof Element && el !== doc.documentElement && el !== doc.body) lock(el);
  }

  function onKey(e) {
    if (state.done) return;
    if (e.key === 'Enter' && isOurs(e)) return; // the focused button does its own thing
    const keys = { Escape: teardown, ArrowUp: () => move(1), ArrowDown: () => move(-1), Enter: () => state.locked && hide() };
    const fn = keys[e.key];
    if (!fn) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    fn();
  }

  const swallowed = ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'dblclick', 'auxclick', 'contextmenu', 'submit'];
  const onScroll = () => draw(true);

  function teardown() {
    window.removeEventListener('mousemove', onMove, true);
    window.removeEventListener('click', onClick, true);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', onScroll, true);
    swallowed.forEach((t) => window.removeEventListener(t, swallow, true));
    delete window.__nopePicker;
    state.done = true;
    const fade = { duration: 220, easing: EASE, fill: 'forwards' };
    box.animate([{ opacity: getComputedStyle(box).opacity }, { opacity: 0 }], fade);
    bar
      .animate(
        [
          { opacity: 1, transform: 'translate(-50%, 0)' },
          { opacity: 0, transform: 'translate(-50%, 14px) scale(.96)' },
        ],
        fade,
      )
      .finished.then(
        () => host.remove(),
        () => host.remove(),
      );
  }

  shadow.addEventListener('click', (e) => {
    const act = e.target.closest?.('button')?.dataset.act;
    if (act === 'cancel') teardown();
    else if (act === 'hide') hide();
    else if (act === 'parent') move(1);
    else if (act === 'child') move(-1);
  });

  window.addEventListener('mousemove', onMove, true);
  window.addEventListener('click', onClick, true);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('scroll', onScroll, { capture: true, passive: true });
  window.addEventListener('resize', onScroll, true);
  swallowed.forEach((t) => window.addEventListener(t, swallow, true));

  (doc.body || doc.documentElement).appendChild(host);
  window.__nopePicker = { teardown };

  // Opened from the right-click menu: start with that element selected.
  const ctx = window.__nopeContextTarget;
  window.__nopeContextTarget = null;
  if (ctx instanceof Element && ctx.isConnected && ctx !== doc.body && ctx !== doc.documentElement) lock(ctx);
  else updateBar();
})();
