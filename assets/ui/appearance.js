// The local cache is only a first-paint hint. /api/prefs owns the saved appearance.
const panelGlass = (() => {
  'use strict';
  const root = document.documentElement;
  const system = matchMedia('(prefers-color-scheme: dark)');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const quiet = matchMedia('(prefers-reduced-motion: reduce), (prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)');
  const byId = id => document.getElementById(id);
  const groups = ['header nav','#configList','#aboutList','#trendRange','#appearance','#segMode'];
  const mounted = new Map();
  let frame = 0;
  let mode = 'light', finish = 'minimal';
  const normalizeFinish = value => value === 'liquid' || value === 'silver' ? 'liquid' : 'minimal';
  const isDark = () => mode === 'auto' ? system.matches : mode === 'dark';
  try {
    mode = localStorage.getItem('theme') || mode;
    finish = normalizeFinish(localStorage.getItem('finish'));
  } catch {}
  root.classList.toggle('dark',isDark());

  function mountGroup(group) {
    const buttons = [...group.querySelectorAll(':scope > button')];
    const originalRole = group.getAttribute('role');
    let active, travel;
    // A single live CSS surface stays below the labels throughout the slide.
    // A WebGL canvas can't sample DWM acrylic and used to paint a dark disc.
    const highlight = document.createElement('span');
    highlight.className = 'lg-hl';
    highlight.setAttribute('aria-hidden','true');
    group.append(highlight);
    function position(animate = false) {
      if (!active || !active.offsetWidth || !active.offsetHeight) return;
      const x = active.offsetLeft, y = active.offsetTop;
      const w = active.offsetWidth, h = active.offsetHeight;
      const target = x+'px '+y+'px';
      if (highlight.style.translate === target && highlight.style.width === w+'px' &&
          highlight.style.height === h+'px') return;
      const from = animate && highlight.style.width && highlight.getBoundingClientRect();
      travel?.cancel();
      Object.assign(highlight.style,{translate:target,width:w+'px',height:h+'px',
        borderRadius:getComputedStyle(active).borderTopLeftRadius});
      if (!from || !from.width || !highlight.animate || quiet.matches) return;
      const to = highlight.getBoundingClientRect();
      const dx = from.left-to.left, dy = from.top-to.top;
      const stretch = Math.min(15, Math.hypot(dx,dy)*.1);
      const horizontal = Math.abs(dx) >= Math.abs(dy);
      const key = (offset,left,extra=0) => {
        const sx = (from.width-to.width)*left + (horizontal ? extra : 0);
        const sy = (from.height-to.height)*left + (horizontal ? 0 : extra);
        return {offset,transform:'translate('+((dx+(from.width-to.width)/2)*left)+'px,'+((dy+(from.height-to.height)/2)*left)+'px) scale('+
          (1+sx/w)+','+(1+sy/h)+')'};
      };
      // The translation accounts for the centre origin only when resizing.
      travel = highlight.animate([key(0,1),key(.16,.82,stretch*.62),key(.38,.30,stretch),
        key(.65,.035,stretch*.32),key(.8,-.008),key(1,0)],{duration:380});
    }
    const resize = new ResizeObserver(()=>position());
    resize.observe(group);
    for (const b of buttons) resize.observe(b);
    group.classList.add('has-glass-lens');
    group.setAttribute('data-glass-host','');
    group.setAttribute('role','tablist');
    function navigate(event) {
      if (event.altKey || event.metaKey || event.ctrlKey) return;
      const index = buttons.indexOf(event.target);
      if (index < 0) return;
      const vertical = buttons[0].offsetTop !== buttons[1].offsetTop;
      const next = {Home:0,End:buttons.length-1,
        [vertical ? 'ArrowUp' : 'ArrowLeft']:index-1,
        [vertical ? 'ArrowDown' : 'ArrowRight']:index+1}[event.key];
      if (!Number.isInteger(next)) return;
      event.preventDefault();
      const button = buttons[(next + buttons.length) % buttons.length];
      button.focus();
      button.click();
    }
    // Keep the glint in the selected pill's coordinates, independent of the
    // larger navigation tray. Don't read layout more than once per frame.
    let lightFrame = 0;
    function dim() {
      cancelAnimationFrame(lightFrame);
      lightFrame = 0;
      highlight?.style.removeProperty('--glint-strength');
    }
    function reflect(event) {
      if (lightFrame || event.pointerType === 'touch' || !highlight || fade) return;
      lightFrame = requestAnimationFrame(() => {
        lightFrame = 0;
        const box = highlight.getBoundingClientRect();
        const x = event.clientX - box.left, y = event.clientY - box.top;
        const outside = Math.max(-x, x - box.width, -y, y - box.height, 0);
        highlight.style.setProperty('--glint-strength', Math.max(0, 1 - outside / 24).toFixed(2));
        highlight.style.setProperty('--glint-x', Math.round(x) + 'px');
        highlight.style.setProperty('--glint-y', Math.round(y) + 'px');
      });
    }
    group.addEventListener('pointermove',reflect);
    group.addEventListener('pointerleave',dim);
    group.addEventListener('pointercancel',dim);
    group.addEventListener('keydown',navigate);
    for (const button of buttons) {
      button.classList.add('lg-opt');
      button.setAttribute('role','tab');
      button.draggable = false;
    }
    const state = {
      sync() {
        const next = buttons.find(b => b.matches('.on,[aria-pressed=true]'));
        if (!next || next === active) return;
        dim();
        const animate = !!active;
        active = next;
        for (const b of buttons) {
          b.setAttribute('aria-selected',String(b === next));
          b.tabIndex = b === next ? 0 : -1;
        }
        position(animate);
      },
      dispose() {
        dim();
        resize.disconnect();
        travel?.cancel();
        highlight.remove();
        group.removeEventListener('pointermove',reflect);
        group.removeEventListener('pointerleave',dim);
        group.removeEventListener('pointercancel',dim);
        group.removeEventListener('keydown',navigate);
        group.classList.remove('has-glass-lens');
        group.removeAttribute('data-glass-host');
        if (originalRole) group.setAttribute('role',originalRole);
        else group.removeAttribute('role');
        for (const b of buttons) {
          b.classList.remove('lg-opt');
          b.removeAttribute('role');
          b.removeAttribute('tabindex');
          b.removeAttribute('draggable');
          b.removeAttribute('aria-selected');
        }
      }
    };
    mounted.set(group,state);
    return state;
  }

  function clear() {
    for (const item of mounted.values()) item.dispose();
    mounted.clear();
  }
  function paint() {
    frame = 0;
    if (fade && !stopSweep) return;
    if (finish !== 'liquid' || quiet.matches) return clear();
    const targets = [...document.querySelectorAll(groups.join(','))]
      .filter(el => el.offsetWidth && !el.hidden);
    for (const [el,state] of mounted) {
      if (!targets.includes(el)) {
        state.dispose();
        mounted.delete(el);
      }
    }
    for (const el of targets) (mounted.get(el) || mountGroup(el)).sync();
  }
  function refresh() {
    if (!frame) frame = requestAnimationFrame(paint);
  }

  const solid = matchMedia('(prefers-reduced-transparency:reduce),(prefers-contrast:more),(forced-colors:active)');
  let backdropRevision = 0, backdropQueue = Promise.resolve();
  let waitingForTone = false;
  function syncBackdrop() {
    const api = window.pywebview?.api;
    if (!api?.set_backdrop) return;
    const enabled = finish !== 'minimal' && !solid.matches;
    // The outgoing view is translucent until the reveal reaches the window edges.
    if (fade && finish === 'minimal' && !solid.matches) return;
    const dark = isDark(), revision = ++backdropRevision;
    // The glass animation calls again while the backdrop is obscured.
    if (enabled && waitingForTone && root.classList.contains('native-glass')) return;
    if (!enabled) root.classList.remove('native-glass');
    backdropQueue = backdropQueue.then(async () => {
      if (revision !== backdropRevision) return;
      let ok = false;
      try { ok = await api.set_backdrop(dark, enabled); } catch {}
      if (revision === backdropRevision) root.classList.toggle('native-glass', enabled && ok === true);
    });
  }
  window.addEventListener('pywebviewready', syncBackdrop);
  solid.addEventListener('change', syncBackdrop);
  // Refresh the OS material preference on return from Windows Settings.
  window.addEventListener('focus', syncBackdrop);

  function syncModeControls(dark) {
    for (const b of byId('appearance').querySelectorAll('button')) {
      b.setAttribute('aria-pressed',String(mode === b.dataset.theme));
    }
    const toggle = byId('themeBtn');
    toggle.title = dark ? '切换到白天模式' : '切换到黑夜模式';
    toggle.setAttribute('aria-label',toggle.title);
    mounted.get(byId('appearance'))?.sync();
  }

  function render() {
    const app = byId('app'), dark = isDark(), tone = dark ? 'dark' : 'light';
    const changed = app.dataset.finish !== finish;
    if (changed) clear();
    root.classList.toggle('dark',dark);
    root.dataset.theme = tone;
    root.dataset.finish = app.dataset.finish = finish;
    Object.assign(root.dataset,{tide:finish === 'minimal' ? 'minimal' : 'glass', tideMode:tone, tideColor:'silver'});
    Object.assign(app.dataset,{tide:finish === 'minimal' ? 'minimal' : 'glass', tideMode:tone, tideColor:'silver'});
    syncModeControls(dark);
    for (const b of document.querySelectorAll('.swatch')) {
      b.setAttribute('aria-pressed',String(finish === b.dataset.style));
      b.querySelector('img').src = '/assets/ui/' + b.dataset.style + (dark ? '-night' : '-day') + '.webp';
    }
    syncBackdrop();
    if (changed) document.dispatchEvent(new Event('finishchange'));
    refresh();
  }

  // Day/night uses the original Tide UI sweep. Material changes keep the
  // local radial transition below because they also change the component set.
  let fade, stopSweep, toneRevision = 0;
  function startTideSweep(origin) {
    const band = document.createElement('div');
    band.className = 'td-sweep-band';
    band.setAttribute('aria-hidden','true');
    const rect = origin.getBoundingClientRect();
    root.style.setProperty('--td-sweep-x', (rect.left + rect.width / 2) / innerWidth * 100 + '%');
    root.setAttribute('data-tide-sweep','');
    // Move the segmented selection immediately, even before the page snapshot.
    syncModeControls(isDark());
    const events = ['pointerdown','keydown','wheel','resize'];
    let current, timer;
    function cleanup() {
      if (stopSweep !== stop) return;
      events.forEach(type => window.removeEventListener(type,stop,true));
      clearTimeout(timer);
      band.remove();
      root.removeAttribute('data-tide-sweep');
      root.style.removeProperty('--td-sweep-x');
      stopSweep = fade = null;
      waitingForTone = false;
      syncBackdrop();
      refresh();
    }
    function stop() {
      current?.skipTransition();
      cleanup();
      if (root.classList.contains('dark') !== isDark()) render();
    }
    stopSweep = stop;
    try {
      waitingForTone = finish === 'liquid' && root.classList.contains('native-glass');
      current = fade = document.startViewTransition(() => {
        if (stopSweep !== stop) return;
        render();
        document.body.append(band);
      });
      events.forEach(type => window.addEventListener(type,stop,{capture:true,passive:true}));
      if (waitingForTone) timer = setTimeout(() => {
        waitingForTone = false;
        syncBackdrop();
      },1660);
      current.ready.catch(() => {});
      current.finished.then(cleanup,cleanup);
    } catch {
      cleanup();
      render();
    }
  }
  function changeAppearance(origin = byId('themeBtn')) {
    const interrupted = !!stopSweep;
    if (stopSweep) stopSweep();
    else fade?.skipTransition();
    const toneOnly = root.dataset.finish === finish;
    const changed = root.classList.contains('dark') !== isDark() || !toneOnly;
    if (!changed || interrupted && toneOnly) return render();
    const revision = ++toneRevision;
    root.classList.remove('theme-anim');
    if (reduceMotion.matches || document.hidden) {
      root.removeAttribute('data-tide-sweep');
      root.classList.remove('theme-anim');
      return render();
    }
    if (toneOnly && document.startViewTransition && CSS.supports('mask-image','linear-gradient(black,transparent)') &&
        CSS.supports('selector(&)') && document.body) {
      startTideSweep(origin);
      return;
    }
    if (document.startViewTransition && CSS.registerProperty) {
      root.classList.remove('theme-anim');
      const rect = origin.getBoundingClientRect();
      root.style.setProperty('--tone-x', (rect.left + rect.width / 2) + 'px');
      root.style.setProperty('--tone-y', (rect.top + rect.height / 2) + 'px');
      const current = fade = document.startViewTransition(render);
      current.ready.catch(() => {});
      const finishTransition = () => {
        if (fade !== current) return;
        fade = null;
        if (finish === 'minimal') syncBackdrop();
        root.style.removeProperty('--tone-x');
        root.style.removeProperty('--tone-y');
        refresh();
      };
      current.finished.then(finishTransition,finishTransition);
      return;
    }
    // Fallback for old WebViews and material changes.
    root.classList.add('theme-anim');
    render();
    const transitions = byId('app').getAnimations().filter(a =>
      a.transitionProperty === '--night' || a.transitionProperty === 'background-color');
    const clearTone = () => {
      if (revision !== toneRevision) return;
      root.classList.remove('theme-anim');
      syncBackdrop();
    };
    if (transitions.length) Promise.allSettled(transitions.map(a => a.finished)).then(clearTone);
    setTimeout(clearTone,760);
  }

  // Keep the same selectedcontent node when account and filter options change.
  function fitSelectValues() {
    if (!CSS.supports('appearance:base-select') || !('HTMLSelectedContentElement' in window)) return;
    for (const select of document.querySelectorAll('select:not([multiple]):not([size])')) {
      const button = document.createElement('button');
      button.type = 'button';
      select.prepend(button);
      button.append(document.createElement('selectedcontent'));
    }
  }

  function bind(save,toast) {
    fitSelectValues();
    for (const el of document.querySelectorAll('.toptools .utility-btn,.account-picker,#btnRun,#homeScheduleActions button,#syncBalance,#exportSettings,#importSettings')) {
      el.classList.add('td-btn');
      if (el.matches('.utility-btn,#syncBalance')) el.classList.add('td-icon');
    }
    let queue = Promise.resolve(), revision = 0;
    let saved;
    function remember() {
      try {
        localStorage.setItem('theme',saved.theme);
        localStorage.setItem('finish',saved.finish);
      } catch {}
    }
    function restore(prefs) {
      stopSweep?.();
      revision++;
      mode = ['dark','light','auto'].includes(prefs.theme) ? prefs.theme : 'light';
      finish = normalizeFinish(prefs.finish);
      saved = {theme:mode,finish};
      remember();
      render();
    }
    function choose(theme,style,origin) {
      if (theme === mode && style === finish) return;
      mode = theme;
      finish = normalizeFinish(style);
      changeAppearance(origin);
      const current = ++revision;
      const patch = {theme,finish};
      queue = queue.then(async () => {
        try {
          await save(patch);
          saved = patch;
          remember();
        } catch (error) {
          if (current === revision) restore(saved);
          toast(error.message || '无法保存外观');
        }
      });
    }
    byId('themeBtn').onclick = () => choose(isDark() ? 'light' : 'dark',finish);
    byId('appearance').onclick = event => {
      const option = event.target.closest('button[data-theme]');
      if (option) choose(option.dataset.theme,finish,option);
    };
    document.querySelector('.swatches').onclick = event => {
      const option = event.target.closest('button[data-style]');
      if (option) choose(mode,option.dataset.style,option);
    };
    system.addEventListener('change',() => { if (mode === 'auto') changeAppearance(); });
    quiet.addEventListener('change',refresh);
    restore({theme:mode,finish});
    return restore;
  }

  // No synthetic samples: a missing series leaves the metric text on its own.
  function metrics(log,items) {
    function chart(id,content) {
      const parent = byId(id).parentNode;
      let svg = parent.querySelector('.mini');
      if (!content) return svg?.remove();
      if (!svg) {
        svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
        svg.setAttribute('class','mini');
        svg.setAttribute('aria-hidden','true');
        svg.setAttribute('viewBox','0 0 106 48');
        parent.append(svg);
      }
      if (svg._content !== content) svg.innerHTML = svg._content = content;
    }
    const buckets = log.activityByTime || [];
    const hours = buckets.map(bucket => bucket.count);
    const sums = buckets.map(bucket => bucket.points);
    // If any timestamp was missing, keep the totals and omit the incomplete plots.
    const complete = hours.reduce((a,b) => a+b,0) === log.actionCount;
    const max = complete && hours.filter(Boolean).length > 1 ? Math.max(...hours) : 0;
    chart('sCount',max ? hours.map((count,i) => {
      const h = Math.round(42 * count / max);
      return '<rect x="'+i*9+'" y="'+(46-h)+'" width="6" height="'+h+'" rx="2" fill="var(--blue)"/>';
    }).join('') : '');
    const total = sums.reduce((a,b) => a+b,0);
    let running = 0;
    const points = sums.map((v,i) => {
      running += v;
      return (i+1)*8.75+','+(44-40*running/(total || 1)).toFixed(1);
    });
    chart('sGained',max && total ? '<polyline points="0,44 '+points.join(' ')+'" fill="none" stroke="var(--green)" stroke-width="3" stroke-linejoin="round"/>' : '');
    const valid = items.filter(a => a.loggedIn && !a.needsLogin).length;
    chart('sSession',items.length ? '<g fill="none" stroke-width="5"><circle cx="81" cy="24" r="20" stroke="var(--line)"/><circle cx="81" cy="24" r="20" pathLength="100" stroke-dasharray="'+100*valid/items.length+' 100" stroke="var(--green)" transform="rotate(-90 81 24)"/></g>' : '');
  }
  return {bind,refresh,metrics};
})();
