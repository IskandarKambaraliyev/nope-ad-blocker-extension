// Nope: stand-in for the Google IMA SDK (ima3.js), the ad library most web video players use.
// Players create an AdsLoader and request ads; this version answers every request with the
// standard "no ads" error (VAST empty response, code 1009), which every IMA integration
// already handles by starting the video. Nothing is downloaded and no ad is shown.
(function () {
  'use strict';
  var w = window;
  if (w.google && w.google.ima && w.google.ima.__nope) return;

  function noop() {}

  /** An object whose unknown methods do nothing, for the many optional IMA setters. */
  function lenient(base) {
    return new Proxy(base, {
      get: function (target, prop) {
        if (prop in target) return target[prop];
        if (typeof prop === 'symbol' || prop === 'then') return undefined;
        return noop;
      },
    });
  }

  function Emitter() {
    this._listeners = {};
  }
  Emitter.prototype.addEventListener = function (type, fn, _capture, scope) {
    var types = Array.isArray(type) ? type : [type];
    for (var i = 0; i < types.length; i++) {
      (this._listeners[types[i]] = this._listeners[types[i]] || []).push({ fn: fn, scope: scope });
    }
  };
  Emitter.prototype.removeEventListener = function (type, fn) {
    var types = Array.isArray(type) ? type : [type];
    for (var i = 0; i < types.length; i++) {
      this._listeners[types[i]] = (this._listeners[types[i]] || []).filter(function (l) {
        return l.fn !== fn;
      });
    }
  };
  Emitter.prototype._dispatch = function (type, event) {
    var list = (this._listeners[type] || []).slice();
    for (var i = 0; i < list.length; i++) {
      try {
        if (typeof list[i].fn === 'function') list[i].fn.call(list[i].scope || this, event);
        else if (list[i].fn && typeof list[i].fn.handleEvent === 'function') list[i].fn.handleEvent(event);
      } catch (e) {
        setTimeout(function () {
          throw e;
        });
      }
    }
  };

  var ErrorCode = {
    VAST_EMPTY_RESPONSE: 1009,
    VAST_LOAD_TIMEOUT: 301,
    UNKNOWN_ERROR: 900,
    FAILED_TO_REQUEST_ADS: 1005,
  };

  function AdError(message, code, type) {
    this._message = message;
    this._code = code;
    this._type = type;
  }
  AdError.prototype.getErrorCode = function () {
    return this._code;
  };
  AdError.prototype.getVastErrorCode = function () {
    return 303; // "No ads VAST response after one or more wrappers"
  };
  AdError.prototype.getMessage = function () {
    return this._message;
  };
  AdError.prototype.getType = function () {
    return this._type;
  };
  AdError.prototype.getInnerError = function () {
    return null;
  };
  AdError.prototype.toString = function () {
    return 'AdError ' + this._code + ': ' + this._message;
  };
  AdError.ErrorCode = ErrorCode;
  AdError.Type = { AD_LOAD: 'adLoadError', AD_PLAY: 'adPlayError' };

  function AdErrorEvent(error, context) {
    this._error = error;
    this._context = context;
    this.type = AdErrorEvent.Type.AD_ERROR;
  }
  AdErrorEvent.prototype.getError = function () {
    return this._error;
  };
  AdErrorEvent.prototype.getUserRequestContext = function () {
    return this._context || null;
  };
  AdErrorEvent.Type = { AD_ERROR: 'adError' };

  var settings = lenient({
    getLocale: function () {
      return 'en';
    },
    getNumRedirects: function () {
      return 4;
    },
    getPlayerType: function () {
      return '';
    },
    getPlayerVersion: function () {
      return '';
    },
    getDisableCustomPlaybackForIOS10Plus: function () {
      return false;
    },
    getFeatureFlags: function () {
      return {};
    },
    getCompanionBackfill: function () {
      return 'always';
    },
    isCookiesEnabled: function () {
      return false;
    },
  });

  function AdDisplayContainer() {}
  AdDisplayContainer.prototype.initialize = noop;
  AdDisplayContainer.prototype.destroy = noop;

  function AdsLoader() {
    Emitter.call(this);
  }
  AdsLoader.prototype = Object.create(Emitter.prototype);
  AdsLoader.prototype.constructor = AdsLoader;
  AdsLoader.prototype.requestAds = function (_request, userContext) {
    var self = this;
    setTimeout(function () {
      var error = new AdError('No ads available (blocked by Nope)', ErrorCode.VAST_EMPTY_RESPONSE, AdError.Type.AD_LOAD);
      self._dispatch(AdErrorEvent.Type.AD_ERROR, new AdErrorEvent(error, userContext));
    }, 0);
  };
  AdsLoader.prototype.contentComplete = noop;
  AdsLoader.prototype.destroy = noop;
  AdsLoader.prototype.getSettings = function () {
    return settings;
  };
  AdsLoader.prototype.getVersion = function () {
    return ima.VERSION;
  };

  function AdsRequest() {
    this.adTagUrl = '';
    this.adsResponse = '';
  }
  AdsRequest.prototype.setAdWillAutoPlay = noop;
  AdsRequest.prototype.setAdWillPlayMuted = noop;
  AdsRequest.prototype.setContinuousPlayback = noop;

  function AdsRenderingSettings() {
    this.enablePreloading = false;
    this.restoreCustomPlaybackStateOnAdBreakComplete = false;
    this.uiElements = null;
  }

  function AdsManagerLoadedEvent() {}
  AdsManagerLoadedEvent.Type = { ADS_MANAGER_LOADED: 'adsManagerLoaded' };
  AdsManagerLoadedEvent.prototype.getAdsManager = function () {
    return null;
  };
  AdsManagerLoadedEvent.prototype.getUserRequestContext = function () {
    return null;
  };

  function AdEvent() {}
  AdEvent.Type = {
    AD_BREAK_READY: 'adBreakReady',
    AD_BUFFERING: 'adBuffering',
    AD_CAN_PLAY: 'adCanPlay',
    AD_METADATA: 'adMetadata',
    AD_PROGRESS: 'adProgress',
    ALL_ADS_COMPLETED: 'allAdsCompleted',
    CLICK: 'click',
    COMPLETE: 'complete',
    CONTENT_PAUSE_REQUESTED: 'contentPauseRequested',
    CONTENT_RESUME_REQUESTED: 'contentResumeRequested',
    DURATION_CHANGE: 'durationChange',
    FIRST_QUARTILE: 'firstQuartile',
    IMPRESSION: 'impression',
    INTERACTION: 'interaction',
    LINEAR_CHANGED: 'linearChanged',
    LOADED: 'loaded',
    LOG: 'log',
    MIDPOINT: 'midpoint',
    PAUSED: 'pause',
    RESUMED: 'resume',
    SKIPPABLE_STATE_CHANGED: 'skippableStateChanged',
    SKIPPED: 'skip',
    STARTED: 'start',
    THIRD_QUARTILE: 'thirdQuartile',
    USER_CLOSE: 'userClose',
    VIDEO_CLICKED: 'videoClicked',
    VIDEO_ICON_CLICKED: 'videoIconClicked',
    VOLUME_CHANGED: 'volumeChange',
    VOLUME_MUTED: 'mute',
  };

  var ima = {
    __nope: true,
    VERSION: '3.0.0',
    settings: settings,
    ImaSdkSettings: function () {
      return settings;
    },
    AdDisplayContainer: AdDisplayContainer,
    AdsLoader: AdsLoader,
    AdsRequest: AdsRequest,
    AdsRenderingSettings: AdsRenderingSettings,
    AdError: AdError,
    AdErrorEvent: AdErrorEvent,
    AdsManagerLoadedEvent: AdsManagerLoadedEvent,
    AdEvent: AdEvent,
    ViewMode: { NORMAL: 'normal', FULLSCREEN: 'fullscreen' },
    UiElements: { AD_ATTRIBUTION: 'adAttribution', COUNTDOWN: 'countdown' },
    CompanionAdSelectionSettings: function () {},
    OmidAccessMode: { LIMITED: 'limited', DOMAIN: 'domain', FULL: 'full' },
    OmidVerificationVendor: {},
  };
  ima.ImaSdkSettings.VpaidMode = { DISABLED: 0, ENABLED: 1, INSECURE: 2 };
  ima.ImaSdkSettings.CompanionBackfillMode = { ALWAYS: 'always', ON_MASTER_AD: 'on_master_ad' };
  ima.CompanionAdSelectionSettings.CreativeType = { ALL: 'All', FLASH: 'Flash', IMAGE: 'Image' };
  ima.CompanionAdSelectionSettings.ResourceType = { ALL: 'All', HTML: 'Html', IFRAME: 'IFrame', STATIC: 'Static' };
  ima.CompanionAdSelectionSettings.SizeCriteria = { IGNORE: 'IgnoreSize', SELECT_EXACT_MATCH: 'SelectExactMatch', SELECT_NEAR_MATCH: 'SelectNearMatch' };

  w.google = w.google || {};
  w.google.ima = ima;
})();
