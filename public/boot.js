// Just after a deploy, a server can have the new page but not yet its new script
// or styles. Then this reloads the page, once, and after that only says so.
// Its own file, so the CSP needs no inline code, and its name has no hash, so
// servers with the version before have it too. It has to work with the page and
// the main.js of other versions: keep the names of the two events.
(() => {
  const KEY = 'diego.reloaded', WAIT = 8000; // servers differ for about 10 s
  let failed = false;

  // Only what this page cannot start without, not what an extension adds.
  const needed = (e) => (e.tagName === 'SCRIPT' ? e.src : e.tagName === 'LINK' && e.rel === 'stylesheet' ? e.href : '').startsWith(`${location.origin}/assets/`);
  const onError = (e) => { if (e.target instanceof Element && needed(e.target)) fail(); };
  const onFailed = (e) => { e.preventDefault(); fail(); }; // main.js: the rest of the app did not load

  // The app has started: from here on nothing may reload the page, there can be edits.
  function onStarted() {
    removeEventListener('error', onError, true);
    removeEventListener('diego:failed', onFailed);
    try { sessionStorage.removeItem(KEY); } catch { /* storage blocked */ }
  }

  function fail() {
    if (failed) return;
    failed = true;
    document.documentElement.dataset.failed = ''; // start.js: then the app does not start, so there is nothing to lose
    let again = false;
    try { again = !sessionStorage.getItem(KEY); } catch { /* storage blocked */ }
    if (!again) { stop(); return; }
    show('Diego Studio did not load completely. Trying again in a few seconds.');
    setTimeout(() => {
      // Without a note that lasts, the next page would reload too, and so on.
      try {
        sessionStorage.setItem(KEY, '1');
        again = sessionStorage.getItem(KEY) === '1';
      } catch { again = false; }
      if (again) location.reload(); else stop();
    }, WAIT);
  }

  const stop = () => show('Diego Studio could not load. It may be in the middle of an update. Wait a moment, then try again.', true);

  // The style sheet can be what is missing. The CSP allows styles set one by one.
  function show(text, button) {
    const app = document.getElementById('app');
    if (!app) { addEventListener('DOMContentLoaded', () => show(text, button), { once: true }); return; }
    const box = document.createElement('div'), p = document.createElement('p');
    box.setAttribute('role', button ? 'alert' : 'status');
    Object.assign(box.style, { boxSizing: 'border-box', minHeight: '100vh', padding: '4rem 1.25rem', background: 'var(--paper, #f3f2ee)', color: 'var(--ink, #111110)', textAlign: 'center' });
    Object.assign(p.style, { maxWidth: '26rem', margin: '0 auto 1.5rem', font: "1.6rem/1.25 var(--serif, 'Iowan Old Style', Georgia, serif)" });
    document.body.style.margin = '0';
    p.textContent = text;
    box.append(p);
    if (button) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = 'Try again';
      Object.assign(b.style, { padding: '0.6rem 1.4rem', border: '1px solid var(--ink, #111110)', borderRadius: '999px', background: 'var(--ink, #111110)', color: 'var(--paper, #f3f2ee)', font: '0.95rem/1.4 var(--sans, -apple-system, Helvetica, Arial, sans-serif)', cursor: 'pointer' });
      b.addEventListener('click', () => location.reload());
      box.append(b);
    }
    app.replaceChildren(box);
  }

  addEventListener('error', onError, true); // for a file, this event does not bubble
  addEventListener('diego:failed', onFailed);
  addEventListener('diego:started', onStarted, { once: true });
})();
