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
      .box {
        position: fixed; pointer-events: none; display: none;
        border: 2px dashed #111113; border-radius: 8px;
        background: rgba(17, 17, 19, 0.03);
        box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.95);
        transition: top .06s, left .06s, width .06s, height .06s, box-shadow .2s;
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
      .bar {
        position: fixed; left: 50%; bottom: 20px; transform: translateX(-50%);
        pointer-events: auto; display: flex; align-items: center; gap: 12px;
        max-width: calc(100vw - 32px); padding: 10px 10px 10px 14px;
        font: 500 13px/1.35 -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
        color: #f4f4f5; background: rgba(17, 17, 19, 0.94);
        -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px);
        border: 1px solid rgba(255,255,255,.09); border-radius: 14px;
        box-shadow: 0 18px 50px rgba(0,0,0,.45), 0 2px 6px rgba(0,0,0,.3);
        animation: rise .18s ease-out;
      }
      @keyframes rise { from { opacity: 0; transform: translate(-50%, 8px); } }
      .logo { width: 22px; height: 22px; flex: none; border-radius: 7px;
        background: #f4f4f5; display: grid; place-items: center; }
      .logo svg { width: 10px; height: 10px; }
      .text { display: flex; flex-direction: column; min-width: 0; }
      .msg { white-space: nowrap; }
      .sel { font: 11.5px/1.3 ui-monospace, SFMono-Regular, Menlo, monospace; color: #a1a1aa;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 380px; }
      .sel:empty { display: none; }
      .btns { display: flex; gap: 6px; flex: none; }
      button {
        all: unset; cursor: pointer; padding: 7px 11px; border-radius: 9px;
        font: 600 12.5px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
        color: #f4f4f5; background: rgba(255,255,255,.08); transition: background .12s, opacity .12s;
      }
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

  function draw() {
    const el = selected();
    if (!el || !el.isConnected) {
      box.style.display = 'none';
      return;
    }
    const r = el.getBoundingClientRect();
    box.style.display = 'block';
    box.style.top = `${r.top}px`;
    box.style.left = `${r.left}px`;
    box.style.width = `${r.width}px`;
    box.style.height = `${r.height}px`;
    box.classList.toggle('locked', state.locked);
    box.classList.toggle('flip', r.top < 32);
    tag.textContent = describe(el);
  }

  function updateBar() {
    const locked = state.locked;
    btn('parent').hidden = !locked;
    btn('child').hidden = !locked;
    btn('hide').hidden = !locked;
    if (!locked) {
      msg.innerHTML = 'Click the ad or element you want to hide &nbsp;<kbd>Esc</kbd> to cancel';
      selOut.textContent = '';
      return;
    }
    btn('parent').disabled = state.level >= state.chain.length - 1;
    btn('child').disabled = state.level === 0;
    const sel = buildSelector(selected());
    const n = doc.querySelectorAll(sel).length;
    msg.innerHTML = `Hide ${n === 1 ? 'this element' : `<b>${n}</b> matching elements`}? &nbsp;<kbd>↑</kbd> <kbd>↓</kbd> adjust`;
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
    updateBar();
  }

  function move(delta) {
    if (!state.locked) return;
    state.level = Math.min(Math.max(state.level + delta, 0), state.chain.length - 1);
    draw();
    updateBar();
  }

  async function hide() {
    const el = selected();
    if (!el) return;
    const selector = buildSelector(el);
    el.style.setProperty('display', 'none', 'important');
    state.done = true;
    box.style.display = 'none';
    shadow.querySelector('.btns').hidden = true;
    selOut.textContent = '';
    try {
      const res = await chrome.runtime.sendMessage({ type: 'addCustomRule', selector });
      if (!res || !res.ok) throw new Error(res?.error);
      msg.textContent = 'Hidden on this site. Undo it any time in Nope settings.';
    } catch {
      msg.textContent = 'Hidden for now, but it could not be saved.';
    }
    setTimeout(teardown, 1800);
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
    const keys = { Escape: teardown, ArrowUp: () => move(1), ArrowDown: () => move(-1), Enter: () => state.locked && hide() };
    const fn = keys[e.key];
    if (!fn) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    fn();
  }

  const swallowed = ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'dblclick', 'auxclick', 'contextmenu', 'submit'];
  const onScroll = () => draw();

  function teardown() {
    window.removeEventListener('mousemove', onMove, true);
    window.removeEventListener('click', onClick, true);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', onScroll, true);
    swallowed.forEach((t) => window.removeEventListener(t, swallow, true));
    host.remove();
    delete window.__nopePicker;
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
