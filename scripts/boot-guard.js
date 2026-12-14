// Inlined at the top of www/index.html by scripts/build-www.mjs (app build only).
// If a script fails while the app starts, show the error on screen instead of a blank page,
// so it can be reported. Only active for the first 15 seconds.
(function () {
  var active = true;
  setTimeout(function () { active = false; }, 15000);
  function show(msg) {
    if (!active) return;
    try {
      var el = document.getElementById('kms-boot-error');
      if (!el) {
        el = document.createElement('pre');
        el.id = 'kms-boot-error';
        el.style.cssText = 'position:fixed;left:8px;right:8px;bottom:8px;z-index:2147483647;max-height:45vh;overflow:auto;margin:0;padding:12px;border-radius:10px;background:#7f1d1d;color:#fff;font:12px/1.4 ui-monospace,Menlo,monospace;white-space:pre-wrap';
        (document.body || document.documentElement).appendChild(el);
        el.textContent = 'The app hit an error while starting. Please send a screenshot of this box.\n';
      }
      el.textContent += '\n' + msg;
    } catch (_) {}
  }
  window.kmsShowBootError = show;
  window.addEventListener('error', function (e) {
    var t = e.target;
    if (t && t !== window && t.tagName) {
      if (/^(SCRIPT|LINK)$/.test(t.tagName)) show('Could not load: ' + (t.src || t.href));
      return;
    }
    show((e.message || 'Error') + (e.filename ? '\n  at ' + e.filename.split('/').pop() + ':' + e.lineno + ':' + e.colno : ''));
  }, true);
  window.addEventListener('unhandledrejection', function (e) {
    var r = e.reason;
    show('Unhandled: ' + ((r && (r.stack || r.message)) || r));
  });
})();
