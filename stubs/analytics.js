// Nope: inert stand-in for Google Analytics (analytics.js / Universal Analytics).
// Nothing is sent, but hitCallback is still called so links and forms that
// wait for a tracking hit before navigating keep working.
(function () {
  'use strict';
  var w = window;
  var name = w.GoogleAnalyticsObject || 'ga';
  var old = w[name];
  var queue = old && Array.isArray(old.q) ? old.q.slice() : [];

  function callbacks(args) {
    for (var i = 0; i < args.length; i++) {
      var a = args[i];
      if (a && typeof a === 'object' && typeof a.hitCallback === 'function') {
        setTimeout(a.hitCallback, 1);
      }
    }
  }

  var tracker = {
    get: function () { return undefined; },
    set: function () {},
    send: function () { callbacks(arguments); },
    require: function () {},
  };

  function ga() {
    var args = arguments;
    if (typeof args[0] === 'function') {
      var fn = args[0];
      setTimeout(function () { try { fn(tracker); } catch (e) {} }, 1);
      return;
    }
    callbacks(args);
  }
  ga.create = function () { return tracker; };
  ga.getByName = function () { return tracker; };
  ga.getAll = function () { return [tracker]; };
  ga.remove = function () {};
  ga.loaded = true;
  ga.l = Date.now();

  w[name] = ga;
  queue.forEach(function (args) { ga.apply(null, args); });
})();
