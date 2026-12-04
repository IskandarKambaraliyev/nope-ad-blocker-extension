// Nope: inert stand-in for Google Tag Manager (gtm.js) and gtag.js.
// No tags load, but `eventCallback` (GTM) and `event_callback` (gtag) are
// still called, because many sites wait for them before following a link
// or submitting a form.
(function () {
  'use strict';
  var w = window;
  var names = { dataLayer: true };
  try {
    var src = document.currentScript && document.currentScript.src;
    var custom = src && new URL(src).searchParams.get('l');
    if (custom) names[custom] = true;
  } catch (e) {}

  function later(fn) {
    setTimeout(function () { try { fn(); } catch (e) {} }, 1);
  }

  function handle(item) {
    if (!item || typeof item !== 'object') return;
    if (typeof item.eventCallback === 'function') later(item.eventCallback);
    // gtag('event', name, { event_callback })
    if (item[0] === 'event' && item[2] && typeof item[2].event_callback === 'function') {
      later(item[2].event_callback);
    }
  }

  Object.keys(names).forEach(function (n) {
    var layer = Array.isArray(w[n]) ? w[n] : (w[n] = []);
    if (layer.__nope) return;
    layer.forEach(handle);
    var push = layer.push;
    layer.push = function () {
      Array.prototype.forEach.call(arguments, handle);
      return push.apply(this, arguments);
    };
    try { Object.defineProperty(layer, '__nope', { value: true }); } catch (e) {}
  });

  w.google_tag_manager = w.google_tag_manager || {};
  w.google_tag_data = w.google_tag_data || {};
})();
