// Nope: inert stand-in for AdSense (adsbygoogle.js).
// Marks every ad slot as "unfilled" — the state AdSense itself uses for empty
// slots — so sites that hide unfilled slots collapse them.
(function () {
  'use strict';
  var w = window;
  var pending = Array.isArray(w.adsbygoogle) ? w.adsbygoogle.slice() : [];

  function markSlots() {
    var slots = document.querySelectorAll('ins.adsbygoogle:not([data-adsbygoogle-status])');
    for (var i = 0; i < slots.length; i++) {
      slots[i].setAttribute('data-adsbygoogle-status', 'done');
      slots[i].setAttribute('data-ad-status', 'unfilled');
    }
  }

  var api = {
    loaded: true,
    push: function (item) {
      markSlots();
      if (item && item.params && typeof item.params.google_ad_loaded_callback === 'function') {
        try { item.params.google_ad_loaded_callback(); } catch (e) {}
      }
      return 0;
    },
  };
  w.adsbygoogle = api;
  pending.forEach(function (item) { api.push(item); });
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', markSlots, { once: true });
  } else {
    markSlots();
  }
})();
