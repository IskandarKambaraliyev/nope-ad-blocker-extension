// Nope: inert stand-in for Google Publisher Tag (gpt.js).
// Pages keep calling googletag.* without errors, and every slot reports
// itself as empty so layouts can collapse the space.
(function () {
  'use strict';
  var w = window;
  var slots = [];
  var listeners = {};

  function chainable(base) {
    var proxy = new Proxy(base, {
      get: function (target, prop) {
        if (prop in target) return target[prop];
        if (typeof prop === 'symbol' || prop === 'then') return undefined;
        return function () { return proxy; };
      },
    });
    return proxy;
  }

  function fire(name, slot) {
    (listeners[name] || []).slice().forEach(function (fn) {
      try {
        fn({ slot: slot, isEmpty: true, size: null, serviceName: 'publisher_ads' });
      } catch (e) {}
    });
  }

  function render(list) {
    setTimeout(function () {
      list.forEach(function (slot) {
        fire('slotRequested', slot);
        fire('slotResponseReceived', slot);
        fire('slotRenderEnded', slot);
      });
    }, 0);
  }

  function makeSlot(adUnitPath, elementId) {
    var targeting = {};
    var slot = chainable({
      getAdUnitPath: function () { return adUnitPath || ''; },
      getSlotElementId: function () { return elementId || ''; },
      getSlotId: function () {
        return chainable({
          getId: function () { return (adUnitPath || '') + '_0'; },
          getName: function () { return adUnitPath || ''; },
          getDomId: function () { return elementId || ''; },
          getAdUnitPath: function () { return adUnitPath || ''; },
        });
      },
      setTargeting: function (k, v) { targeting[k] = [].concat(v); return slot; },
      getTargeting: function (k) { return targeting[k] || []; },
      getTargetingKeys: function () { return Object.keys(targeting); },
      clearTargeting: function () { targeting = {}; return slot; },
      getSizes: function () { return []; },
      getResponseInformation: function () { return null; },
      getHtml: function () { return ''; },
      getCategoryExclusions: function () { return []; },
      getAttribute: function () { return null; },
      getAttributeKeys: function () { return []; },
      getOutOfPage: function () { return false; },
    });
    slots.push(slot);
    return slot;
  }

  var pubads = chainable({
    addEventListener: function (name, fn) {
      (listeners[name] = listeners[name] || []).push(fn);
      return pubads;
    },
    removeEventListener: function (name, fn) {
      listeners[name] = (listeners[name] || []).filter(function (f) { return f !== fn; });
      return true;
    },
    getSlots: function () { return slots.slice(); },
    getTargeting: function () { return []; },
    getTargetingKeys: function () { return []; },
    isInitialLoadDisabled: function () { return false; },
    isSRA: function () { return false; },
    refresh: function (list) { render(list || slots); },
    clear: function () { return true; },
    display: function () {},
  });

  var queued = w.googletag && Array.isArray(w.googletag.cmd) ? w.googletag.cmd.slice() : [];
  var googletag = w.googletag && typeof w.googletag === 'object' ? w.googletag : {};

  function run(fn) {
    try { if (typeof fn === 'function') fn.call(w); } catch (e) {}
  }

  googletag.apiReady = true;
  googletag.pubadsReady = true;
  googletag.cmd = { push: function () { Array.prototype.forEach.call(arguments, run); return 0; } };
  googletag.pubads = function () { return pubads; };
  googletag.companionAds = function () { return chainable({}); };
  googletag.content = function () { return chainable({}); };
  googletag.sizeMapping = function () {
    var b = chainable({ build: function () { return []; } });
    return b;
  };
  googletag.defineSlot = function (path, size, id) { return makeSlot(path, id); };
  googletag.defineOutOfPageSlot = function (path, id) { return makeSlot(path, typeof id === 'string' ? id : ''); };
  googletag.destroySlots = function () { return true; };
  googletag.display = function (idOrSlot) {
    var match = slots.filter(function (s) {
      return s === idOrSlot || s.getSlotElementId() === idOrSlot;
    });
    render(match);
  };
  googletag.enableServices = function () {};
  googletag.disablePublisherConsole = function () {};
  googletag.openConsole = function () {};
  googletag.setAdIframeTitle = function () {};
  googletag.setConfig = function () {};
  googletag.getConfig = function () { return {}; };
  googletag.getVersion = function () { return ''; };
  googletag.secureSignalProviders = googletag.secureSignalProviders || { push: function () {} };
  googletag.enums = googletag.enums || {
    OutOfPageFormat: { BOTTOM_ANCHOR: 3, INTERSTITIAL: 5, REWARDED: 4, TOP_ANCHOR: 2, LEFT_SIDE_RAIL: 6, RIGHT_SIDE_RAIL: 7 },
    TrafficSource: { ORGANIC: 0, PURCHASED: 1 },
  };

  w.googletag = googletag;
  queued.forEach(run);
})();
