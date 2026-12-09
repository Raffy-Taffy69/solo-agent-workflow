// Live plan — only in the installed Claude desktop app on a Windows PC with WSL.
// Reads plan/project-plan.html directly from WSL and swaps the content as soon as `plan/build-plan.py`
// writes the file again. Web, phone, Mac and Linux: `desktop.fs` is missing or the platform does not match, the script does nothing.
// Read only: no writing, no deleting. A command (`wsl.exe … stat|cat`) runs only as a fallback
// when Windows cannot read the WSL path directly. The build fills in DISTRO and PATH.
// ADJUST: nothing — if you do not use WSL, you may empty this file; the plan then runs without live swapping.
const DISTRO = __DISTRO__;
const PATH = __PATH__;
const TICK_MS = 5000;

const wsl = (root) => root + DISTRO + PATH.replace(/\//g, '\\');
const CANDIDATES = [wsl('\\\\wsl.localhost\\'), wsl('\\\\wsl$\\'), '//wsl.localhost/' + DISTRO + PATH];

let d = null;
try { d = window.claude && window.claude.use ? await window.claude.use('desktop') : null; } catch (e) { d = null; }

let platform = '';
try { platform = d && d.os ? await d.os.platform() : ''; } catch (e) { platform = ''; }

if (d && d.fs && d.permissions && platform === 'win32') {
  // Indicator bottom right: button "Go live" or status "Live · 15:31"
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'plan-live-btn';
  button.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:50;font:600 12px/1 var(--sans,system-ui);' +
    'padding:8px 12px;border-radius:999px;border:1px solid var(--line,#ccc);background:var(--surface,#fff);' +
    'color:var(--ink,#222);box-shadow:var(--shadow,0 1px 3px rgba(0,0,0,.15));cursor:pointer;max-width:70vw;text-align:left';
  const show = (text, title) => { button.textContent = text; button.title = title || ''; if (!button.isConnected) document.body.appendChild(button); };

  let route = null;        // {kind:'fs', path} or {kind:'wsl'}
  let lastTime = null;     // mtime of the file read last
  let busy = false;

  const currentBuild = () => document.querySelector('meta[name="plan-build"]')?.content || '';
  const clock = () => new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

  async function findRoute() {
    const errors = [];
    for (const p of CANDIDATES) {
      try { const st = await d.fs.stat(p); if (st.isFile) return { kind: 'fs', path: p }; }
      catch (e) { errors.push(String(e && e.message || e).split(':')[0]); if (String(e && e.message).startsWith('EPERM')) throw e; }
    }
    try {
      const r = await d.childProcess.exec('wsl.exe -d ' + DISTRO + ' -e stat -c %Y ' + PATH, { timeout: 15000 });
      if (r.code === 0 && /^\d+/.test(r.stdout.trim())) return { kind: 'wsl' };
      errors.push('wsl ' + r.code);
    } catch (e) { errors.push('wsl ' + String(e && e.message || e).split(':')[0]); }
    throw new Error('ENOENT: ' + errors.join(' · '));
  }

  async function readTime() {
    if (route.kind === 'fs') return (await d.fs.stat(route.path)).mtimeMs;
    const r = await d.childProcess.exec('wsl.exe -d ' + DISTRO + ' -e stat -c %Y ' + PATH, { timeout: 15000 });
    return Number(r.stdout.trim()) * 1000;
  }

  async function readFile() {
    if (route.kind === 'fs') return d.fs.readFile(route.path, 'utf8');
    const r = await d.childProcess.exec('wsl.exe -d ' + DISTRO + ' -e cat ' + PATH, { timeout: 30000 });
    if (r.truncated || r.code !== 0) throw new Error('EIO: output truncated or error ' + r.code);
    return r.stdout;
  }

  // Swaps only the shell #plan-body and the marked styles; the manifest, this script and everything
  // Claude itself puts into the page (comments) stay. Tab (#…), selected card and filters live in
  // the address and localStorage and restore themselves when the plan script runs again.
  function swap(text) {
    const fresh = new DOMParser().parseFromString(text, 'text/html');
    const build = fresh.querySelector('meta[name="plan-build"]')?.content || '';
    const body = fresh.getElementById('plan-body');
    const old = document.getElementById('plan-body');
    if (!body || !old) throw new Error('EINVAL: shell #plan-body missing');
    if (build && build === currentBuild()) return false;
    const y = window.scrollY;
    const oldStyles = [...document.querySelectorAll('style[data-plan]')];
    for (const st of fresh.querySelectorAll('style[data-plan]')) oldStyles[0]?.before(document.importNode(st, true));
    oldStyles.forEach(st => st.remove());
    const m = document.querySelector('meta[name="plan-build"]');
    if (m) m.content = build;
    const replacement = document.importNode(body, true);
    old.replaceWith(replacement);
    // Scripts inserted via the DOM do not run by themselves: create the plan script anew
    for (const s of replacement.querySelectorAll('script:not([type])')) {
      const n = document.createElement('script');
      n.textContent = s.textContent;
      s.replaceWith(n);
    }
    window.scrollTo(0, y);
    return true;
  }

  async function round() {
    if (busy || document.visibilityState !== 'visible') return;
    busy = true;
    try {
      const time = await readTime();
      if (time !== lastTime) {
        const swapped = swap(await readFile());
        lastTime = time;
        if (swapped) show('Live · new at ' + clock(), 'Plan read directly from ' + (route.path || 'WSL'));
        else show('Live · ' + clock(), 'Plan read directly from ' + (route.path || 'WSL'));
      }
    } catch (e) {
      show('Live disrupted · ' + String(e && e.message || e).slice(0, 60), 'Click to try again');
      route = null;
    } finally { busy = false; }
  }

  async function start() {
    try {
      route = await findRoute();
      show('Live · ' + clock(), 'Plan read directly from ' + (route.path || 'WSL via wsl.exe'));
      await round();
    } catch (e) {
      const msg = String(e && e.message || e);
      show(msg.startsWith('EPERM') ? 'Live: access not allowed' : 'Live: file not reachable · ' + msg.slice(0, 80),
           'Click to try again');
    }
  }

  setInterval(() => { if (route) round(); }, TICK_MS);
  document.addEventListener('visibilitychange', () => { if (route) round(); });
  button.addEventListener('click', () => { if (!route || button.textContent.startsWith('Live disrupted') || button.textContent.startsWith('Live:')) start(); });

  // Never ask for permission on load: only start if "full access" was already granted for this version.
  let state = 'unavailable';
  try { state = await d.permissions.state('full-access'); } catch (e) { state = 'unavailable'; }
  if (state === 'granted') start();
  else if (state === 'denied') show('Live off · full access denied', 'Allow it again in the app settings');
  else show('Go live', 'Reads the plan directly from the PC (asks once per version for full access)');
}
