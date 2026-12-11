/* Proof: photo proof that you locked up, switched off and unplugged.
   Everything is stored on the device (IndexedDB). Works in a browser and inside the Android app. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const A = window.AndroidBridge || null;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const buzz = ms => { try { A ? A.vibrate(ms) : navigator.vibrate && navigator.vibrate(ms); } catch {} };
  let toastT;
  const toast = m => { $('toast').textContent = m; $('toast').classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.add('hidden'), 2600); };

  /* ---------- settings & routines ---------- */
  const DEFAULT_ROUTINES = [
    { id: 'leave', name: 'Leaving home', emoji: '🏠', items: [
      { e: '🔒', n: 'Front door locked' }, { e: '🔥', n: 'Gas knobs off' }, { e: '👔', n: 'Iron unplugged' },
      { e: '🚿', n: 'Geyser switched off' }, { e: '🪟', n: 'Windows shut' }] },
    { id: 'bed', name: 'Before bed', emoji: '🌙', items: [
      { e: '🔒', n: 'Main door locked' }, { e: '🔥', n: 'Gas cylinder valve closed' }, { e: '🚪', n: 'Balcony door shut' }] },
    { id: 'park', name: 'Where I parked', emoji: '🅿️', items: [
      { e: '🚗', n: 'Car locked' }, { e: '🪧', n: 'Pillar or level sign' }] },
  ];
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
  const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  let routines = load('proof-routines', DEFAULT_ROUTINES);
  let settings = load('proof-settings', { keep: 7, nudge: '', stamp: true });

  /* ---------- storage (IndexedDB, memory fallback) ---------- */
  const db = (() => {
    let mem = [], dbp = null;
    try {
      dbp = new Promise((res, rej) => {
        const r = indexedDB.open('proof', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('checks', { keyPath: 'id' });
        r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
      }).catch(() => null);
    } catch { dbp = Promise.resolve(null); }
    const tx = async (mode, fn) => {
      const d = await dbp; if (!d) return fn(null);
      return new Promise((res, rej) => { const t = d.transaction('checks', mode); const st = t.objectStore('checks'); const out = fn(st); t.oncomplete = () => res(out && out.result !== undefined ? out.result : out); t.onerror = () => rej(t.error); });
    };
    return {
      all: async () => { const d = await dbp; if (!d) return mem.slice(); return new Promise(res => { const q = d.transaction('checks').objectStore('checks').getAll(); q.onsuccess = () => res(q.result || []); q.onerror = () => res([]); }); },
      put: async c => { const d = await dbp; if (!d) { mem = mem.filter(x => x.id !== c.id).concat(c); return; } await tx('readwrite', st => st.put(c)); },
      del: async id => { const d = await dbp; if (!d) { mem = mem.filter(x => x.id !== id); return; } await tx('readwrite', st => st.delete(id)); },
    };
  })();

  /* ---------- time helpers ---------- */
  const fmtTime = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const dayName = t => {
    const d = new Date(t), now = new Date(), y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === now.toDateString()) return 'Today';
    if (d.toDateString() === y.toDateString()) return 'Yesterday';
    return d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' });
  };
  const ago = t => {
    const m = Math.round((Date.now() - t) / 60000);
    if (m < 1) return 'just now'; if (m < 60) return m + ' min ago';
    const h = Math.round(m / 60); if (h < 24) return h + (h === 1 ? ' hour ago' : ' hours ago');
    const d = Math.round(h / 24); return d + (d === 1 ? ' day ago' : ' days ago');
  };
  const urls = new Map();
  const photoUrl = item => { if (!item.photo) return ''; if (!urls.has(item.photo)) urls.set(item.photo, URL.createObjectURL(item.photo)); return urls.get(item.photo); };

  /* ---------- navigation ---------- */
  const SCREENS = ['home', 'shoot', 'done', 'view', 'all', 'settings'];
  let stack = ['home'];
  function go(id, push = true) {
    SCREENS.forEach(s => $(s).classList.toggle('hidden', s !== id));
    if (push && stack[stack.length - 1] !== id) { stack.push(id); if (!A) history.pushState({ s: id }, ''); }
    window.scrollTo(0, 0);
  }
  function back() {
    if (!$('lightbox').classList.contains('hidden')) { $('lightbox').classList.add('hidden'); return true; }
    if (stack[stack.length - 1] === 'shoot') { stopShoot(true); return true; }
    if (stack.length <= 1) return false;
    stack.pop(); const to = stack[stack.length - 1];
    if (to === 'home') renderHome();
    go(to, false); return true;
  }
  window.onAndroidBack = back;
  const uiBack = () => { if (!A && stack.length > 1) history.back(); else back(); };
  document.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', uiBack));
  addEventListener('popstate', () => back());

  /* ---------- home ---------- */
  async function renderHome() {
    await prune();
    const checks = (await db.all()).sort((a, b) => b.at - a.at);
    $('keepDays').textContent = settings.keep ? settings.keep : 'never';
    const last = checks[0];
    const card = $('lastCard');
    if (!last) {
      card.className = 'last none';
      card.innerHTML = `<p class="k">No checks yet</p><h1>Next time you leave, snap the lock.</h1><p>Then when the doubt hits on the way, look at your phone instead of going back.</p>`;
      card.onclick = null;
    } else {
      const ok = last.items.filter(i => i.photo).length, n = last.items.length;
      card.className = 'last';
      card.innerHTML = `<span class="ago">${ago(last.at)}</span><p class="k">Last check · ${esc(last.name)}</p>
        <h1>${ok === n ? 'All ' + n + ' done' : ok + ' of ' + n + ' done'} at ${fmtTime(last.at)}</h1>
        <p>${dayName(last.at)}. Tap to see the photos.</p>
        <div class="thumbs">${last.items.map(i => i.photo ? `<span style="background-image:url(${photoUrl(i)})"><i>✓</i></span>` : `<span class="skip">skipped</span>`).join('')}</div>`;
      card.onclick = () => openCheck(last.id);
    }
    $('routines').innerHTML = routines.map((r, i) => `<button class="routine${i === 0 ? ' first' : ''}" data-r="${r.id}">
      <span class="em">${esc(r.emoji)}</span><span><b>${esc(r.name)}</b><small>${r.items.length} thing${r.items.length === 1 ? '' : 's'} to snap · about ${Math.max(10, r.items.length * 5)} sec</small></span>
      <span class="go"><svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg></span></button>`).join('');
    const recent = checks.slice(1, 5);
    $('recent').innerHTML = recent.length ? recent.map(rowHtml).join('') : '<li class="empty">Your earlier checks will show up here.</li>';
    $('seeAll').classList.toggle('hidden', checks.length < 3);
  }
  function rowHtml(c) {
    const ok = c.items.filter(i => i.photo).length, first = c.items.find(i => i.photo);
    return `<li data-c="${c.id}"><span class="ph" style="${first ? `background-image:url(${photoUrl(first)})` : ''}"></span>
      <span><b>${esc(c.name)}</b><small>${dayName(c.at)}, ${fmtTime(c.at)}</small></span>
      <span class="cnt${ok < c.items.length ? ' part' : ''}">${ok}/${c.items.length}</span></li>`;
  }
  $('routines').addEventListener('click', e => { const b = e.target.closest('[data-r]'); if (b) startShoot(routines.find(r => r.id === b.dataset.r)); });
  const openFromList = e => { const li = e.target.closest('[data-c]'); if (li) openCheck(li.dataset.c); };
  $('recent').addEventListener('click', openFromList);
  $('allList').addEventListener('click', openFromList);
  $('seeAll').addEventListener('click', async () => {
    const checks = (await db.all()).sort((a, b) => b.at - a.at); let html = '', lastDay = '';
    checks.forEach(c => { const d = dayName(c.at); if (d !== lastDay) { html += `<li class="day">${d}</li>`; lastDay = d; } html += rowHtml(c); });
    $('allList').innerHTML = html || '<li class="empty">No checks saved.</li>';
    $('allCount').textContent = checks.length + ' saved'; go('all');
  });

  async function prune() {
    if (!settings.keep) return;
    const cutoff = Date.now() - settings.keep * 864e5;
    for (const c of await db.all()) if (c.at < cutoff) await db.del(c.id);
  }

  /* ---------- a check: view ---------- */
  let viewing = null;
  async function openCheck(id) {
    const c = (await db.all()).find(x => x.id === id); if (!c) return;
    viewing = c;
    $('vTitle').textContent = c.name; $('vWhen').textContent = `${dayName(c.at)}, ${fmtTime(c.at)}`;
    $('proofs').innerHTML = c.items.map((i, k) => `<li class="proof${i.photo ? '' : ' skipped'}">
      ${i.photo ? `<img src="${photoUrl(i)}" alt="${esc(i.n)}" data-k="${k}">` : '<div class="nophoto">No photo: this one was skipped</div>'}
      <div class="cap"><b>${esc(i.e)} ${esc(i.n)}</b><span>${i.photo ? '✓ ' + fmtTime(i.at) : 'skipped'}</span></div></li>`).join('');
    go('view');
  }
  $('proofs').addEventListener('click', e => {
    const img = e.target.closest('img'); if (!img) return;
    const it = viewing.items[+img.dataset.k];
    $('lbImg').src = img.src; $('lbCap').textContent = `${it.n} · ${dayName(it.at)}, ${fmtTime(it.at)}`;
    $('lightbox').classList.remove('hidden');
  });
  $('lightbox').addEventListener('click', () => $('lightbox').classList.add('hidden'));
  $('delCheck').addEventListener('click', async () => {
    if (!viewing || !confirm('Delete this check and its photos?')) return;
    await db.del(viewing.id); toast('Deleted'); back();
  });

  /* ---------- the camera flow ---------- */
  let run = null, stream = null, facing = 'environment';
  async function startCamera() {
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
      $('video').srcObject = stream; await $('video').play().catch(() => {});
      $('noCam').classList.add('hidden'); $('shutter').classList.remove('hidden');
    } catch (e) {
      $('noCam').classList.remove('hidden'); $('shutter').classList.add('hidden');
    }
  }
  function startShoot(r) {
    if (!r || !r.items.length) { toast('Add something to this checklist first'); return; }
    run = { id: 'c' + Date.now(), name: r.name, emoji: r.emoji, at: Date.now(), items: r.items.map(i => ({ e: i.e, n: i.n, photo: null, at: 0 })), i: 0 };
    go('shoot'); startCamera(); showStep();
  }
  function showStep() {
    const it = run.items[run.i];
    $('pEmoji').textContent = it.e; $('pName').textContent = it.n;
    $('pHint').textContent = run.i === 0 ? 'Point at it and tap the button' : `${run.items.length - run.i} to go`;
    $('steps').innerHTML = run.items.map((x, k) => `<i class="${k < run.i ? (x.photo ? 'ok' : 'sk') : k === run.i ? 'now' : ''}"></i>`).join('');
  }
  async function capture(source) {
    const cv = $('grab'), g = cv.getContext('2d');
    const sw = source.videoWidth || source.naturalWidth, sh = source.videoHeight || source.naturalHeight;
    if (!sw) { toast('The camera is still starting'); return; }
    const scale = Math.min(1, 1100 / Math.max(sw, sh));
    cv.width = Math.round(sw * scale); cv.height = Math.round(sh * scale);
    g.drawImage(source, 0, 0, cv.width, cv.height);
    const now = Date.now(), it = run.items[run.i];
    if (settings.stamp) {
      const txt = `${it.n} · ${new Date(now).toLocaleDateString([], { day: 'numeric', month: 'short' })} ${fmtTime(now)}`;
      const fs = Math.round(cv.width / 26);
      g.font = `700 ${fs}px system-ui, sans-serif`;
      const w = g.measureText(txt).width + fs * 1.2;
      g.fillStyle = 'rgba(15,20,18,.72)'; g.fillRect(fs * 0.6, cv.height - fs * 2.4, w, fs * 1.7);
      g.fillStyle = '#c7f464'; g.fillText(txt, fs * 1.2, cv.height - fs * 1.15);
    }
    const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.72));
    it.photo = blob; it.at = now;
    $('flash').classList.remove('go'); void $('flash').offsetWidth; $('flash').classList.add('go');
    $('stampTime').textContent = fmtTime(now); $('stamp').classList.remove('hidden');
    buzz(35);
    await new Promise(r => setTimeout(r, 650));
    $('stamp').classList.add('hidden');
    next();
  }
  function next() {
    run.i++;
    if (run.i >= run.items.length) finish(); else showStep();
  }
  async function finish() {
    const c = { id: run.id, name: run.name, emoji: run.emoji, at: Date.now(), items: run.items.map(({ e, n, photo, at }) => ({ e, n, photo, at })) };
    await db.put(c);
    stopShoot(false);
    const ok = c.items.filter(i => i.photo).length;
    $('doneTitle').textContent = ok === c.items.length ? `All ${ok} checked.` : `${ok} of ${c.items.length} checked.`;
    $('doneSub').textContent = `Saved at ${fmtTime(c.at)}. ${ok === c.items.length ? 'Off you go. No need to come back.' : 'The skipped ones are marked.'}`;
    $('doneStrip').innerHTML = c.items.map(i => i.photo ? `<span style="background-image:url(${photoUrl(i)})"></span>` : '<span class="skip">skipped</span>').join('');
    stack = ['home']; go('done'); buzz(60);
  }
  function stopShoot(goHome) {
    if (stream) stream.getTracks().forEach(t => t.stop()); stream = null;
    if (goHome) { run = null; stack = ['home']; renderHome(); go('home', false); }
  }
  $('shutter').addEventListener('click', () => capture($('video')));
  $('skipBtn').addEventListener('click', () => { buzz(15); next(); });
  $('flipBtn').addEventListener('click', () => { facing = facing === 'environment' ? 'user' : 'environment'; startCamera(); });
  $('quitShoot').addEventListener('click', () => {
    const done = run && run.items.some(i => i.photo);
    if (done && confirm('Save the photos taken so far?')) { run.items.length = run.i; finish(); return; }
    stopShoot(true);
  });
  $('fileCam').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    const img = new Image(); img.src = URL.createObjectURL(f); await img.decode().catch(() => {});
    capture(img); e.target.value = '';
  });
  $('doneBtn').addEventListener('click', () => { renderHome(); go('home', false); });

  /* ---------- settings ---------- */
  function renderEditors() {
    $('editors').innerHTML = routines.map((r, ri) => `<div class="editor" data-ri="${ri}">
      <div class="editor-h"><input class="emj" value="${esc(r.emoji)}" data-f="emoji" maxlength="4" aria-label="Emoji"><input value="${esc(r.name)}" data-f="name" aria-label="Checklist name"></div>
      <ul class="items">${r.items.map((it, ii) => `<li data-ii="${ii}"><input class="e" value="${esc(it.e)}" data-f="e" maxlength="4" aria-label="Emoji"><input value="${esc(it.n)}" data-f="n" aria-label="What to check">
        <button data-a="up" aria-label="Move up">↑</button><button data-a="rm" aria-label="Remove">✕</button></li>`).join('')}</ul>
      <div class="mini"><button data-a="add">+ Add a thing to check</button><button class="del" data-a="delr">Delete list</button></div></div>`).join('');
    $('keepSel').value = String(settings.keep);
    $('nudgeTime').value = settings.nudge || '';
    $('stampToggle').setAttribute('aria-checked', settings.stamp);
  }
  $('editors').addEventListener('input', e => {
    const ed = e.target.closest('[data-ri]'); if (!ed) return; const r = routines[+ed.dataset.ri], li = e.target.closest('[data-ii]');
    if (li) r.items[+li.dataset.ii][e.target.dataset.f] = e.target.value; else r[e.target.dataset.f] = e.target.value;
    save('proof-routines', routines);
  });
  $('editors').addEventListener('click', e => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const ed = b.closest('[data-ri]'), r = routines[+ed.dataset.ri], li = b.closest('[data-ii]'), a = b.dataset.a;
    if (a === 'add') r.items.push({ e: '✅', n: 'New thing to check' });
    if (a === 'rm') r.items.splice(+li.dataset.ii, 1);
    if (a === 'up' && +li.dataset.ii > 0) { const k = +li.dataset.ii; [r.items[k - 1], r.items[k]] = [r.items[k], r.items[k - 1]]; }
    if (a === 'delr') { if (!confirm(`Delete "${r.name}"?`)) return; routines.splice(+ed.dataset.ri, 1); }
    save('proof-routines', routines); renderEditors();
    if (a === 'add') { const ins = $('editors').querySelectorAll(`[data-ri="${ed.dataset.ri}"] .items input[data-f="n"]`); const last = ins[ins.length - 1]; last && (last.focus(), last.select()); }
  });
  $('addRoutine').addEventListener('click', () => { routines.push({ id: 'r' + Date.now(), name: 'New checklist', emoji: '📋', items: [{ e: '✅', n: 'First thing to check' }] }); save('proof-routines', routines); renderEditors(); });
  $('keepSel').addEventListener('change', e => { settings.keep = +e.target.value; save('proof-settings', settings); });
  $('stampToggle').addEventListener('click', () => { settings.stamp = !settings.stamp; save('proof-settings', settings); renderEditors(); });
  $('nudgeTime').addEventListener('change', e => { settings.nudge = e.target.value; save('proof-settings', settings); armNudge(true); });
  $('nudgeOff').addEventListener('click', () => { settings.nudge = ''; save('proof-settings', settings); $('nudgeTime').value = ''; armNudge(true); });
  $('openSettings').addEventListener('click', () => { renderEditors(); go('settings'); });

  function armNudge(announce) {
    if (!A) { if (announce && settings.nudge) toast('Nudges work in the Android app'); return; }
    for (let d = 0; d < 7; d++) A.cancel(9100 + d);
    if (!settings.nudge) { if (announce) toast('Nightly nudge off'); return; }
    if (!A.canNotify()) A.askNotify();
    const [h, m] = settings.nudge.split(':').map(Number);
    for (let d = 0; d < 7; d++) {
      const t = new Date(); t.setDate(t.getDate() + d); t.setHours(h, m, 0, 0);
      if (t.getTime() > Date.now()) A.schedule(9100 + d, t.getTime(), 'Locked up for the night?', 'Open Proof and snap the door and the gas. Takes 10 seconds.');
    }
    if (announce) toast('Nudge set for ' + fmtTime(new Date().setHours(h, m)));
  }

  /* ---------- start ---------- */
  if ('serviceWorker' in navigator && !A && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  renderHome(); armNudge(false);
  if (location.hash === '#leave') startShoot(routines[0]);
})();

/* In a phone browser, offer the Android app. Hidden inside the app itself. */
(() => {
  if (window.AndroidBridge || !/Android/i.test(navigator.userAgent) || sessionStorage.getItem('getapp-x')) return;
  const a = document.createElement('div');
  a.className = 'getapp';
  a.innerHTML = '<a href="proof.apk" download>📲 Get the Android app <small>nightly nudges and works offline</small></a><button aria-label="Hide">✕</button>';
  a.style.cssText = 'position:fixed;left:12px;right:12px;top:calc(env(safe-area-inset-top) + 8px);z-index:50;display:flex;align-items:center;gap:6px;background:#c7f464;color:#1a2410;border-radius:16px;padding:10px 8px 10px 14px;box-shadow:0 10px 30px rgba(0,0,0,.3);font-weight:800;max-width:540px;margin:0 auto';
  a.querySelector('a').style.cssText = 'flex:1;color:inherit;text-decoration:none;line-height:1.2';
  a.querySelector('small').style.cssText = 'display:block;font-weight:500;opacity:.75;font-size:.8rem';
  a.querySelector('button').style.cssText = 'border:0;background:none;color:inherit;width:36px;height:36px;font-size:1rem';
  a.querySelector('button').onclick = () => { sessionStorage.setItem('getapp-x', 1); a.remove(); };
  document.body.appendChild(a);
})();
