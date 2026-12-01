/*
 * Jellyfin auth fix for Lampa (wrapper around pavelpikta/jellyfin.js)
 *
 * Why: the original plugin sends the API key as ?api_key=... which newer
 * Jellyfin servers reject with 401. This wrapper
 *   1) moves the key into the "Authorization: MediaBrowser Token=..." header
 *      for every request that goes to your Jellyfin server;
 *   2) loads the original plugin and renames api_key= to ApiKey= in the URLs
 *      it builds for images, video and subtitles.
 *
 * Add THIS file to Lampa (Settings -> Extensions), not the original one.
 */
(function () {
  'use strict';

  if (window.__jellyfinAuthFix) return;
  window.__jellyfinAuthFix = true;

  var ORIGINAL_PLUGIN =
    'https://lampaplugins.github.io/store/pavelpikta/jellyfin.js';

  function serverBase() {
    var v = '';
    try { v = String(Lampa.Storage.get('jellyfinUrl', '') || '').trim(); } catch (e) { }
    v = v.replace(/\/+$/, '');
    if (v && !/^https?:\/\//i.test(v)) v = 'https://' + v;
    return v;
  }

  function serverKey() {
    try { return String(Lampa.Storage.get('jellyfinKey', '') || '').trim(); } catch (e) { }
    return '';
  }

  // Returns { url, params } with the key moved into a header,
  // or null if the URL is not a request to the configured Jellyfin server.
  function fixRequest(url, params) {
    var base = serverBase();
    var key = serverKey();
    if (!base || !key || typeof url !== 'string' || url.indexOf(base) !== 0) return null;

    var clean = url.replace(
      /([?&])(?:api_key|ApiKey)=[^&]*(&|$)/gi,
      function (m, lead, tail) { return tail === '&' ? lead : ''; }
    );

    var p = {};
    var k;
    if (params) for (k in params) p[k] = params[k];
    var headers = {};
    if (p.headers) for (k in p.headers) headers[k] = p.headers[k];
    headers.Authorization = 'MediaBrowser Token="' + key + '"';
    p.headers = headers;

    return { url: clean, params: p };
  }

  function wrapSilent(obj) {
    if (!obj || typeof obj.silent !== 'function' || obj.__jfWrapped) return;
    var original = obj.silent;
    obj.silent = function (url, ok, fail, post, params) {
      var fixed = fixRequest(url, params);
      if (fixed) return original.call(this, fixed.url, ok, fail, post, fixed.params);
      return original.call(this, url, ok, fail, post, params);
    };
    obj.__jfWrapped = true;
  }

  function installNetworkHooks() {
    // Every `new Lampa.Reguest()` created after this point gets the fix.
    if (Lampa.Reguest && !Lampa.Reguest.__jfWrapped) {
      var OriginalReguest = Lampa.Reguest;
      var Wrapped = function () {
        var inst = new OriginalReguest();
        wrapSilent(inst);
        return inst;
      };
      Wrapped.prototype = OriginalReguest.prototype;
      Wrapped.__jfWrapped = true;
      Lampa.Reguest = Wrapped;
    }

    if (Lampa.Network) wrapSilent(Lampa.Network);

    // Requests made directly through jQuery (play reports, watched marks).
    if (window.$ && $.ajaxPrefilter) {
      $.ajaxPrefilter(function (options, originalOptions, jqXHR) {
        var fixed = fixRequest(options.url, { headers: options.headers });
        if (!fixed) return;
        options.url = fixed.url;
        if (!(options.headers && options.headers.Authorization)) {
          jqXHR.setRequestHeader('Authorization', fixed.params.headers.Authorization);
        }
      });
    }
  }

  function inject(code) {
    var s = document.createElement('script');
    s.textContent = code;
    document.head.appendChild(s);
  }

  function loadOriginalPlain() {
    var s = document.createElement('script');
    s.src = ORIGINAL_PLUGIN;
    document.head.appendChild(s);
  }

  function loadOriginalPatched() {
    fetch(ORIGINAL_PLUGIN)
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.text();
      })
      .then(function (text) {
        inject(text.replace(/api_key=/g, 'ApiKey='));
      })
      .catch(function () {
        // Could not fetch/patch the source: load it as-is.
        // API requests are still fixed by the hooks above.
        loadOriginalPlain();
      });
  }

  function start() {
    installNetworkHooks();
    loadOriginalPatched();
  }

  if (window.Lampa) start();
  else {
    var timer = setInterval(function () {
      if (window.Lampa) {
        clearInterval(timer);
        start();
      }
    }, 100);
  }
})();
