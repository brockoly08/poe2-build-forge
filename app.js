// PoE 2 1.0 Build Forge v1.1 — Interactive UI, Scrubber, Click-to-Edit Tree, Share Links, AI Bridge & .build Auditor
(function () {
  const ENG = window.POE2_ENGINE;
  const TREE = ENG.TREE;
  const PRESETS = window.POE2_PRESETS_1_0;

  let currentCompiled = null;
  let currentBuildFile = null;
  let currentBlueprint = null; // editable blueprint backing current build (null if audited raw .build)
  let currentPresetId = PRESETS[0].id;
  let isCustomizedPreset = false;
  let activeClassFilter = 'All';

  // Progression scrubber state
  let maxStepNum = 123;
  let scrubLimit = 123;

  // Canvas camera & hover state
  const canvas = document.getElementById('treeCanvas');
  const ctx = canvas.getContext('2d');
  const tooltip = document.getElementById('treeTooltip');
  const cam = { x: 0, y: 0, zoom: 0.045, dragging: false, lx: 0, ly: 0, downX: 0, downY: 0 };
  let allocatedMap = new Map(); // nodeKey -> { ws, note, isAsc, isStart, stepNum }
  let activeNodeKeys = new Set();

  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), 2800);
  }

  async function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }

  function cleanMarkup(s) {
    return String(s || '')
      .replace(/<[^>]+>\{([^}]+)\}/g, '$1')
      .replace(/\\n/g, '\n');
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function escapeAttr(s) {
    return escapeHtml(s).replace(/"/g, '&quot;');
  }

  function cloneObj(o) {
    return JSON.parse(JSON.stringify(o));
  }

  // UTF-8 Base64URL helpers for zero-backend shareable links
  function b64uEncode(obj) {
    const json = JSON.stringify(obj);
    const bytes = new TextEncoder().encode(json);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function b64uDecode(str) {
    const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
    const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad;
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  function phaseLabelForStep(step) {
    if (step <= 15) return 'Act 1';
    if (step <= 34) return 'Act 2';
    if (step <= 56) return 'Act 3';
    if (step <= 77) return 'Act 4–5';
    if (step <= 97) return 'Act 6 / Early Maps';
    return 'Endgame (Lv 75–100)';
  }

  // === SIDEBAR TABS ===
  document.querySelectorAll('.tab').forEach((t) => {
    t.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((x) => x.classList.remove('active'));
      document.querySelectorAll('.tab-body').forEach((x) => x.classList.remove('active'));
      t.classList.add('active');
      document.getElementById('tab-' + t.dataset.tab).classList.add('active');
    });
  });

  document.querySelectorAll('.subtab').forEach((t) => {
    t.addEventListener('click', () => {
      document.querySelectorAll('.subtab').forEach((x) => x.classList.remove('active'));
      document.querySelectorAll('.subpanel').forEach((x) => x.classList.remove('active'));
      t.classList.add('active');
      document.getElementById('sub-' + t.dataset.sub).classList.add('active');
    });
  });

  // === CLASS FILTER PILLS ===
  function renderClassFilters() {
    const wrap = document.getElementById('classFilters');
    const classes = ['All', ...new Set(PRESETS.map((p) => p.className))];
    wrap.innerHTML = '';
    for (const cls of classes) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'filter-pill' + (cls === activeClassFilter ? ' active' : '');
      const count = cls === 'All' ? PRESETS.length : PRESETS.filter((p) => p.className === cls).length;
      btn.textContent = `${cls} (${count})`;
      btn.addEventListener('click', () => {
        activeClassFilter = cls;
        renderClassFilters();
        renderPresets();
      });
      wrap.appendChild(btn);
    }
  }

  // === POPULATE PRESETS ===
  function renderPresets() {
    const wrap = document.getElementById('presetList');
    wrap.innerHTML = '';
    const list = activeClassFilter === 'All' ? PRESETS : PRESETS.filter((p) => p.className === activeClassFilter);
    for (const p of list) {
      const card = document.createElement('div');
      card.className = 'preset-card' + (p.id === currentPresetId ? ' selected' : '');
      const creatorHtml = p.creator
        ? `<div class="preset-creator">
             <span>Inspired by <strong>${escapeHtml(p.creator.name)}</strong></span>
             <a class="yt-link" href="${escapeAttr(p.creator.youtube)}" target="_blank" rel="noopener noreferrer">YouTube ↗</a>
           </div>`
        : '';
      card.innerHTML = `
        <div class="preset-badge">${escapeHtml(p.badge)}</div>
        <h3>${escapeHtml(p.name)}</h3>
        <p>${escapeHtml(p.playstyle)}</p>
        ${creatorHtml}
      `;
      // Prevent YouTube link click from triggering card selection
      const ytA = card.querySelector('.yt-link');
      if (ytA) ytA.addEventListener('click', (e) => e.stopPropagation());

      card.addEventListener('click', () => {
        currentPresetId = p.id;
        isCustomizedPreset = false;
        renderPresets();
        loadBlueprint(cloneObj(p), { isPreset: true });
      });
      wrap.appendChild(card);
    }
  }

  // === POPULATE AI CLASS & ASCENDANCY SELECTORS ===
  const aiClassSel = document.getElementById('aiClass');
  const aiAscSel = document.getElementById('aiAsc');
  for (const c of TREE.classes) {
    if (!c.ascendancies || c.ascendancies.length === 0) continue;
    const opt = document.createElement('option');
    opt.value = c.name;
    opt.textContent = c.name;
    aiClassSel.appendChild(opt);
  }
  function updateAscOptions() {
    const cls = TREE.classes.find((c) => c.name === aiClassSel.value);
    aiAscSel.innerHTML = '';
    for (const a of cls?.ascendancies || []) {
      const opt = document.createElement('option');
      opt.value = a.id;
      opt.textContent = `${a.name} (${a.id})`;
      aiAscSel.appendChild(opt);
    }
  }
  aiClassSel.value = 'Witch';
  updateAscOptions();
  aiClassSel.addEventListener('change', updateAscOptions);

  // Restore saved Gemini key if present
  const savedKey = localStorage.getItem('poe2_forge_gemini_key');
  if (savedKey) document.getElementById('geminiKey').value = savedKey;

  // === LOAD & RENDER ANY COMPILED OR AUDITED BUILD ===
  function loadBlueprint(bp, opts = {}) {
    currentBlueprint = bp;
    if (!opts.isPreset) {
      currentPresetId = bp._sourcePresetId || null;
      isCustomizedPreset = Boolean(bp._sourcePresetId);
      renderPresets();
    }
    const res = ENG.compileBlueprint(bp);
    currentCompiled = res;
    currentBuildFile = res.buildFile;
    renderActiveBuild(
      res.buildFile,
      res.validation,
      [...res.compileWarnings, ...res.validation.warnings],
      [...res.compileErrors, ...res.validation.errors],
      { preserveCamera: Boolean(opts.preserveCamera), creator: res.creator }
    );
  }

  function loadRawBuildFile(buildObj) {
    currentBlueprint = null;
    currentPresetId = null;
    isCustomizedPreset = false;
    renderPresets();
    const val = ENG.validateBuildFile(buildObj);
    currentCompiled = {
      buildFile: buildObj,
      validation: val,
      className: val.stats.startClass || 'Ranger',
      ascendancy: buildObj.ascendancy || '',
      startKey: val.stats.startKey,
      stepMeta: [],
      ascSteps: [],
      creator: null,
    };
    currentBuildFile = buildObj;
    renderActiveBuild(buildObj, val, val.warnings, val.errors, { preserveCamera: false, creator: null });
  }

  function renderCreatorBanner(creator, buildObj) {
    const el = document.getElementById('creatorBanner');
    const resetBtn = document.getElementById('btnResetPreset');
    resetBtn.style.display = isCustomizedPreset && currentPresetId ? 'inline-flex' : 'none';

    if (creator && creator.name) {
      const hasSeparateGuide = creator.guide && creator.guide !== creator.youtube;
      el.style.display = 'flex';
      el.innerHTML = `
        <div>
          <strong>Creator Spotlight — ${escapeHtml(creator.name)} (${escapeHtml(creator.handle || '')}):</strong>
          ${escapeHtml(creator.note || 'Starter template — visit creator for endgame crafting & gameplay advice.')}
        </div>
        <div class="cb-links">
          <a class="yt-link" href="${escapeAttr(creator.youtube)}" target="_blank" rel="noopener noreferrer">Watch ${escapeHtml(creator.name)} on YouTube ↗</a>
          ${hasSeparateGuide ? `<a class="guide-link" href="${escapeAttr(creator.guide)}" target="_blank" rel="noopener noreferrer">Full Guide ↗</a>` : ''}
        </div>
      `;
    } else if (buildObj.link && /^https?:\/\//i.test(buildObj.link)) {
      el.style.display = 'flex';
      el.innerHTML = `
        <div><strong>Reference Link:</strong> ${escapeHtml(buildObj.author || 'Custom Build')}</div>
        <div class="cb-links">
          <a class="guide-link" href="${escapeAttr(buildObj.link)}" target="_blank" rel="noopener noreferrer">Open Reference ↗</a>
        </div>
      `;
    } else {
      el.style.display = 'none';
    }
  }

  function updateScrubberUI() {
    const slider = document.getElementById('pointScrubber');
    slider.max = String(Math.max(1, maxStepNum));
    slider.value = String(Math.min(scrubLimit, maxStepNum));
    const lbl = document.getElementById('scrubberLabel');
    const isFull = scrubLimit >= maxStepNum;
    lbl.textContent = isFull
      ? `Progression Preview: Step #${maxStepNum} / #${maxStepNum} (Full Build)`
      : `Progression Preview: Step #${scrubLimit} / #${maxStepNum} (${phaseLabelForStep(scrubLimit)})`;

    document.querySelectorAll('#scrubberPresets button').forEach((btn) => {
      const step = Number(btn.dataset.step);
      const isActive = (step >= 999 && isFull) || (step < 999 && scrubLimit === Math.min(step, maxStepNum));
      btn.classList.toggle('active', isActive);
    });
  }

  function renderActiveBuild(buildObj, val, warnings, errors, opts = {}) {
    document.getElementById('activeBuildName').textContent =
      (buildObj.name || 'Untitled Build') + (isCustomizedPreset ? ' (Customized)' : '');

    renderCreatorBanner(opts.creator || null, buildObj);

    // Pills
    const pills = document.getElementById('valPills');
    pills.innerHTML = val.checks
      .map((c) => `<span class="pill ${c.pass ? 'ok' : 'err'}">${c.pass ? '✓' : '✗'} ${escapeHtml(c.label)}</span>`)
      .join('');

    const errEl = document.getElementById('valErrors');
    if (errors.length > 0) {
      errEl.style.display = 'block';
      errEl.innerHTML = errors.map((e) => `<li><strong>Error:</strong> ${escapeHtml(e)}</li>`).join('');
    } else {
      errEl.style.display = 'none';
    }

    const warnEl = document.getElementById('valWarnings');
    if (warnings.length > 0) {
      warnEl.style.display = 'block';
      warnEl.innerHTML = warnings.map((w) => `<li><strong>Note:</strong> ${escapeHtml(w)}</li>`).join('');
    } else {
      warnEl.style.display = 'none';
    }

    // Build allocatedMap with stepNum for canvas & scrubber
    allocatedMap = new Map();
    activeNodeKeys = new Set();
    if (val.stats.startKey) {
      allocatedMap.set(val.stats.startKey, { ws: 0, note: 'Class Start', isAsc: false, isStart: true, stepNum: 0 });
      activeNodeKeys.add(val.stats.startKey);
    }
    if (buildObj.ascendancy && TREE.ascStarts[buildObj.ascendancy]) {
      const ak = TREE.ascStarts[buildObj.ascendancy];
      allocatedMap.set(ak, { ws: 0, note: 'Ascendancy Start', isAsc: true, isStart: true, stepNum: 0 });
    }

    let cShared = 0, cSet1 = 0, cSet2 = 0, highestStep = 1;
    for (const p of buildObj.passives || []) {
      const pid = typeof p === 'string' ? p : p.id;
      const ws = typeof p === 'string' ? 0 : Number(p.weapon_set || 0);
      const note = typeof p === 'string' ? '' : p.additional_text || '';
      const key = ENG.nodeById.get(pid);
      if (!key) continue;
      const n = TREE.nodes[key];
      const isAsc = Boolean(n.a);
      let stepNum = 0;
      if (!isAsc) {
        if (ws === 0) { cShared++; stepNum = cShared; }
        else if (ws === 1) { cSet1++; stepNum = cShared + cSet1; }
        else if (ws === 2) { cSet2++; stepNum = cShared + cSet2; }
        const m = note.match(/#(\d+)/);
        if (m) {
          const parsed = Number(m[1]);
          if (parsed >= 1 && parsed <= 130) stepNum = parsed;
        }
        if (stepNum > highestStep) highestStep = stepNum;
        activeNodeKeys.add(key);
      }
      allocatedMap.set(key, { ws, note, isAsc, isStart: false, stepNum });
    }

    const wasAtFull = scrubLimit >= maxStepNum;
    maxStepNum = Math.max(1, highestStep);
    scrubLimit = opts.preserveCamera && !wasAtFull ? Math.min(scrubLimit, maxStepNum) : maxStepNum;
    updateScrubberUI();

    if (opts.preserveCamera) drawTree();
    else fitTreeToBuild();

    renderSkills(buildObj);
    renderGear(buildObj);
    renderPassiveTable(buildObj);
    document.getElementById('rawPre').textContent = JSON.stringify(buildObj, null, 2);
  }

  function renderSkills(buildObj) {
    const grid = document.getElementById('skillsGrid');
    grid.innerHTML = '';
    for (const sk of buildObj.skills || []) {
      const g = ENG.gemById.get(sk.id);
      const title = g ? g.n : sk.id;
      const card = document.createElement('div');
      card.className = 'card';
      const sups = (sk.support_skills || [])
        .map((sp, i) => {
          const sg = ENG.gemById.get(sp.id);
          const sname = sg ? sg.n : sp.id;
          return `<li><strong>#${i + 1} ${escapeHtml(sname)}</strong><br/>${escapeHtml(cleanMarkup(sp.additional_text))}</li>`;
        })
        .join('');
      card.innerHTML = `
        <h4>${escapeHtml(title)}</h4>
        <div class="desc">${escapeHtml(cleanMarkup(sk.additional_text))}</div>
        <ul class="sup-list">${sups || '<li>No supports linked</li>'}</ul>
      `;
      grid.appendChild(card);
    }
  }

  function renderGear(buildObj) {
    const grid = document.getElementById('gearGrid');
    grid.innerHTML = '';
    for (const iv of buildObj.inventory_slots || []) {
      const card = document.createElement('div');
      card.className = 'card';
      card.innerHTML = `
        <h4>${escapeHtml(iv.inventory_id)}</h4>
        <div class="desc" style="margin:0;">${escapeHtml(cleanMarkup(iv.additional_text))}</div>
      `;
      grid.appendChild(card);
    }
  }

  function renderPassiveTable(buildObj) {
    const tbody = document.getElementById('passiveTbody');
    const q = (document.getElementById('passiveSearch').value || '').toLowerCase().trim();
    const onlyNotables = document.getElementById('notablesOnly').checked;
    tbody.innerHTML = '';
    let idx = 0;

    for (const p of buildObj.passives || []) {
      idx++;
      const pid = typeof p === 'string' ? p : p.id;
      const ws = typeof p === 'string' ? 0 : Number(p.weapon_set || 0);
      const note = cleanMarkup(typeof p === 'string' ? '' : p.additional_text || '');
      const key = ENG.nodeById.get(pid);
      const n = key ? TREE.nodes[key] : null;
      const name = n ? n.n || pid : pid;
      const stats = n && n.s ? n.s.join(' | ') : '';
      const isAsc = Boolean(n?.a);

      if (onlyNotables && n && n.k !== 1 && n.k !== 2 && n.k !== 3 && ws === 0 && !isAsc) continue;
      const hay = `${idx} ${name} ${pid} ${note} ${stats} set ${ws}`.toLowerCase();
      if (q && !hay.includes(q)) continue;

      let badge = `<span class="tag-ws0">Shared</span>`;
      if (isAsc) badge = `<span class="tag-asc">Ascendancy</span>`;
      else if (ws === 1) badge = `<span class="tag-ws1">Set I</span>`;
      else if (ws === 2) badge = `<span class="tag-ws2">Set II</span>`;

      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${badge}</td>
        <td><strong>${escapeHtml(name)}</strong><br/><span style="font-size:11px;color:var(--muted);">${escapeHtml(pid)}</span></td>
        <td>${escapeHtml(note || stats)}${note && stats ? `<div style="font-size:11px;color:#93c5fd;margin-top:3px;">${escapeHtml(stats)}</div>` : ''}</td>
      `;
      tbody.appendChild(tr);
    }
  }
  document.getElementById('passiveSearch').addEventListener('input', () => currentBuildFile && renderPassiveTable(currentBuildFile));
  document.getElementById('notablesOnly').addEventListener('change', () => currentBuildFile && renderPassiveTable(currentBuildFile));

  // === SCRUBBER CONTROLS ===
  document.getElementById('pointScrubber').addEventListener('input', (e) => {
    scrubLimit = Number(e.target.value);
    updateScrubberUI();
    drawTree();
  });
  document.querySelectorAll('#scrubberPresets button').forEach((btn) => {
    btn.addEventListener('click', () => {
      const step = Number(btn.dataset.step);
      scrubLimit = step >= 999 ? maxStepNum : Math.min(step, maxStepNum);
      updateScrubberUI();
      drawTree();
    });
  });

  // === RESET CUSTOM PRESET BUTTON ===
  document.getElementById('btnResetPreset').addEventListener('click', () => {
    const preset = PRESETS.find((p) => p.id === currentPresetId);
    if (!preset) return;
    isCustomizedPreset = false;
    loadBlueprint(cloneObj(preset), { isPreset: true });
    toast('Restored original preset tree!');
  });

  // === CLICK-TO-CUSTOMIZE NOTABLES ON CANVAS ===
  function convertExactBlueprintToEditable(bp) {
    // Extract all Notable (1), Keystone (2), Jewel (3) targets from exactPassives preserving order & Weapon Set
    const st = [], s1 = [], s2 = [];
    const seen = new Set();
    for (const ep of bp.exactPassives || []) {
      const k = ep.key || ENG.nodeById.get(ep.id);
      const n = k ? TREE.nodes[k] : null;
      if (!n || n.a) continue;
      if (n.k !== 1 && n.k !== 2 && n.k !== 3) continue;
      if (seen.has(k)) continue;
      seen.add(k);
      const entry = { name: n.k === 3 ? n.id : n.n, note: '' };
      const ws = Number(ep.weapon_set || 0);
      if (ws === 1) s1.push(entry);
      else if (ws === 2) s2.push(entry);
      else st.push(entry);
    }
    const next = cloneObj(bp);
    delete next.exactPassives;
    next.sharedTargets = st;
    next.set1Targets = s1;
    next.set2Targets = s2;
    return next;
  }

  function buildEditableBlueprintFromRaw() {
    const bf = currentBuildFile;
    if (!bf) return null;
    const val = currentCompiled?.validation;
    const clsName = val?.stats?.startClass || 'Ranger';
    const st = [], s1 = [], s2 = [], ascT = [];
    for (const p of bf.passives || []) {
      const pid = typeof p === 'string' ? p : p.id;
      const ws = typeof p === 'string' ? 0 : Number(p.weapon_set || 0);
      const k = ENG.nodeById.get(pid);
      const n = k ? TREE.nodes[k] : null;
      if (!n) continue;
      if (n.a) {
        if (n.k === 1) ascT.push({ name: n.n, note: '' });
      } else if (n.k === 1 || n.k === 2 || n.k === 3) {
        const item = { name: n.k === 3 ? n.id : n.n, note: '' };
        if (ws === 1) s1.push(item);
        else if (ws === 2) s2.push(item);
        else st.push(item);
      }
    }
    return {
      name: bf.name || `1.0 ${clsName} Custom Build`,
      author: bf.author || 'PoE 2 1.0 Build Forge',
      link: bf.link || '',
      description: bf.description || '',
      className: clsName,
      ascendancy: bf.ascendancy || '',
      maxPoints: 123,
      attrWeights: { dex: 35, int: 35, str: 30 },
      sharedTargets: st,
      set1Targets: s1,
      set2Targets: s2,
      ascendancyTargets: ascT,
      skills: (bf.skills || []).map((sk) => ({
        id: sk.id,
        note: sk.additional_text || '',
        supports: (sk.support_skills || []).map((sp) => ({ id: sp.id, note: sp.additional_text || '' })),
      })),
      gear: Object.fromEntries((bf.inventory_slots || []).map((iv) => [iv.inventory_id, iv.additional_text || ''])),
    };
  }

  function handleCanvasNodeClick(nodeKey) {
    const n = TREE.nodes[nodeKey];
    if (!n || n.a) return;
    if (n.k !== 1 && n.k !== 2 && n.k !== 3) {
      toast('Tip: Click any Notable, Keystone, or Jewel Socket to add/remove it!');
      return;
    }

    let bp = currentBlueprint ? cloneObj(currentBlueprint) : buildEditableBlueprintFromRaw();
    if (!bp) return;

    if (currentPresetId && !bp._sourcePresetId) {
      bp._sourcePresetId = currentPresetId;
    }
    if (Array.isArray(bp.exactPassives) && bp.exactPassives.length > 0) {
      bp = convertExactBlueprintToEditable(bp);
    }

    bp.sharedTargets = bp.sharedTargets || [];
    bp.set1Targets = bp.set1Targets || [];
    bp.set2Targets = bp.set2Targets || [];

    const startKey = TREE.classStarts[bp.className || 'Ranger'];
    const distMap = ENG.bfsDistances(startKey, false);

    // Helper: check if a target array contains nodeKey
    function removeFromList(arr) {
      let removed = false;
      for (let i = arr.length - 1; i >= 0; i--) {
        const tName = typeof arr[i] === 'string' ? arr[i] : arr[i].name;
        const resolved = ENG.resolveMainNode(tName, startKey, distMap);
        if (resolved === nodeKey) {
          arr.splice(i, 1);
          removed = true;
        }
      }
      return removed;
    }

    const wasAllocated = allocatedMap.has(nodeKey);
    const removed = removeFromList(bp.sharedTargets) || removeFromList(bp.set1Targets) || removeFromList(bp.set2Targets);

    if (removed) {
      isCustomizedPreset = Boolean(currentPresetId);
      loadBlueprint(bp, { isPreset: Boolean(currentPresetId), preserveCamera: true });
      toast(`Removed "${n.n || n.id}" and re-routed #1–#${maxStepNum}!`);
      return;
    }

    if (wasAllocated) {
      toast(`"${n.n || n.id}" is an intermediate path node for another target — remove the outer target first.`);
      return;
    }

    // Add target (use exact ID so duplicate notable names or Jewel Sockets resolve unambiguously!)
    bp.sharedTargets.push({ name: n.id, note: 'Custom canvas pick.' });
    isCustomizedPreset = Boolean(currentPresetId);
    loadBlueprint(bp, { isPreset: Boolean(currentPresetId), preserveCamera: true });
    toast(`Added "${n.n || n.id}" and re-routed #1–#${maxStepNum}!`);
  }

  // === INTERACTIVE TREE CANVAS ===
  function resizeCanvas() {
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawTree();
  }

  function fitTreeToBuild() {
    const keys = [...activeNodeKeys];
    if (keys.length === 0) return;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const k of keys) {
      const n = TREE.nodes[k];
      if (!n) continue;
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.y > maxY) maxY = n.y;
    }
    const rect = canvas.parentElement.getBoundingClientRect();
    const pad = 1100;
    const spanX = Math.max(2500, maxX - minX + pad * 2);
    const spanY = Math.max(2500, maxY - minY + pad * 2);
    cam.x = (minX + maxX) / 2;
    cam.y = (minY + maxY) / 2;
    cam.zoom = Math.min((rect.width || 800) / spanX, (rect.height || 400) / spanY);
    drawTree();
  }

  function worldToScreen(wx, wy) {
    const rect = canvas.parentElement.getBoundingClientRect();
    return {
      sx: (wx - cam.x) * cam.zoom + rect.width / 2,
      sy: (wy - cam.y) * cam.zoom + rect.height / 2,
    };
  }

  function screenToWorld(sx, sy) {
    const rect = canvas.parentElement.getBoundingClientRect();
    return {
      wx: (sx - rect.width / 2) / cam.zoom + cam.x,
      wy: (sy - rect.height / 2) / cam.zoom + cam.y,
    };
  }

  function findHoveredNode(sx, sy) {
    const { wx, wy } = screenToWorld(sx, sy);
    const hitDist = Math.max(110, 14 / cam.zoom);
    let bestK = null, bestD = hitDist * hitDist;
    for (const [k, n] of Object.entries(TREE.nodes)) {
      if (n.a) continue;
      const dx = n.x - wx, dy = n.y - wy;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD) { bestD = d2; bestK = k; }
    }
    return bestK;
  }

  function drawTree() {
    const rect = canvas.parentElement.getBoundingClientRect();
    ctx.clearRect(0, 0, rect.width, rect.height);

    // 1. Background main-tree edges
    ctx.lineWidth = Math.max(0.7, cam.zoom * 14);
    ctx.strokeStyle = 'rgba(71, 85, 115, 0.28)';
    ctx.beginPath();
    for (const [k, n] of Object.entries(TREE.nodes)) {
      if (n.a) continue;
      const p1 = worldToScreen(n.x, n.y);
      if (p1.sx < -40 || p1.sx > rect.width + 40 || p1.sy < -40 || p1.sy > rect.height + 40) continue;
      for (const nb of n.e || []) {
        if (nb <= k) continue;
        const nn = TREE.nodes[nb];
        if (!nn || nn.a) continue;
        const p2 = worldToScreen(nn.x, nn.y);
        ctx.moveTo(p1.sx, p1.sy);
        ctx.lineTo(p2.sx, p2.sy);
      }
    }
    ctx.stroke();

    // 2. Highlighted allocated edges (dimmed if beyond scrubLimit)
    for (const [k, info] of allocatedMap.entries()) {
      const n = TREE.nodes[k];
      if (!n || n.a) continue;
      const p1 = worldToScreen(n.x, n.y);
      for (const nb of n.e || []) {
        if (nb <= k) continue;
        const info2 = allocatedMap.get(nb);
        if (!info2 || info2.isAsc) continue;
        if (info.ws === 1 && info2.ws === 2) continue;
        if (info.ws === 2 && info2.ws === 1) continue;
        const nn = TREE.nodes[nb];
        const p2 = worldToScreen(nn.x, nn.y);
        const visibleNow = (info.isStart || info.stepNum <= scrubLimit) && (info2.isStart || info2.stepNum <= scrubLimit);

        ctx.beginPath();
        ctx.lineWidth = visibleNow ? Math.max(2.2, cam.zoom * 38) : Math.max(1.2, cam.zoom * 22);
        if (visibleNow) {
          if (info.ws === 1 || info2.ws === 1) ctx.strokeStyle = '#34d399';
          else if (info.ws === 2 || info2.ws === 2) ctx.strokeStyle = '#a78bfa';
          else ctx.strokeStyle = '#e5b869';
        } else {
          if (info.ws === 1 || info2.ws === 1) ctx.strokeStyle = 'rgba(52, 211, 153, 0.22)';
          else if (info.ws === 2 || info2.ws === 2) ctx.strokeStyle = 'rgba(167, 139, 250, 0.22)';
          else ctx.strokeStyle = 'rgba(229, 184, 105, 0.22)';
        }
        ctx.moveTo(p1.sx, p1.sy);
        ctx.lineTo(p2.sx, p2.sy);
        ctx.stroke();
      }
    }

    // 3. Background & allocated nodes
    for (const [k, n] of Object.entries(TREE.nodes)) {
      if (n.a) continue;
      const p = worldToScreen(n.x, n.y);
      if (p.sx < -20 || p.sx > rect.width + 20 || p.sy < -20 || p.sy > rect.height + 20) continue;
      const info = allocatedMap.get(k);
      let baseR = n.k === 2 ? 75 : n.k === 1 || n.k === 3 ? 52 : n.k === 5 ? 95 : 28;
      let r = Math.max(info ? 3.2 : 1.6, baseR * cam.zoom);

      ctx.beginPath();
      ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
      if (info) {
        const visibleNow = info.isStart || info.stepNum <= scrubLimit;
        if (visibleNow) {
          ctx.fillStyle = info.isStart ? '#ffffff' : info.ws === 1 ? '#34d399' : info.ws === 2 ? '#a78bfa' : '#e5b869';
          ctx.fill();
          if (n.k === 1 || n.k === 2 || n.k === 3) {
            ctx.lineWidth = 1.6;
            ctx.strokeStyle = '#0b0d12';
            ctx.stroke();
          }
          // Highlight the active frontier node when scrubbing
          if (!info.isStart && scrubLimit < maxStepNum && info.stepNum === scrubLimit) {
            ctx.beginPath();
            ctx.arc(p.sx, p.sy, r + 4.5, 0, Math.PI * 2);
            ctx.lineWidth = 2.2;
            ctx.strokeStyle = '#ffffff';
            ctx.stroke();
          }
        } else {
          ctx.fillStyle = info.ws === 1 ? 'rgba(52,211,153,0.22)' : info.ws === 2 ? 'rgba(167,139,250,0.22)' : 'rgba(229,184,105,0.22)';
          ctx.fill();
        }
      } else {
        ctx.fillStyle = n.k === 1 ? 'rgba(148,163,184,0.42)' : n.k === 3 ? 'rgba(96,165,250,0.45)' : 'rgba(71,85,115,0.32)';
        ctx.fill();
      }
    }
  }

  // Pan, click-to-toggle, zoom, hover tooltip
  canvas.addEventListener('mousedown', (e) => {
    cam.dragging = true;
    cam.lx = e.clientX;
    cam.ly = e.clientY;
    cam.downX = e.clientX;
    cam.downY = e.clientY;
  });

  window.addEventListener('mouseup', (e) => {
    if (!cam.dragging) return;
    cam.dragging = false;
    const moved = Math.hypot(e.clientX - cam.downX, e.clientY - cam.downY);
    if (moved < 5 && e.target === canvas) {
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const hitKey = findHoveredNode(sx, sy);
      if (hitKey) handleCanvasNodeClick(hitKey);
    }
  });

  window.addEventListener('mousemove', (e) => {
    if (cam.dragging) {
      cam.x -= (e.clientX - cam.lx) / cam.zoom;
      cam.y -= (e.clientY - cam.ly) / cam.zoom;
      cam.lx = e.clientX;
      cam.ly = e.clientY;
      drawTree();
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    if (sx < 0 || sy < 0 || sx > rect.width || sy > rect.height) {
      tooltip.style.display = 'none';
      return;
    }
    const bestK = findHoveredNode(sx, sy);
    if (!bestK) { tooltip.style.display = 'none'; return; }
    const n = TREE.nodes[bestK];
    const info = allocatedMap.get(bestK);
    const isEditableNode = n.k === 1 || n.k === 2 || n.k === 3;
    const stepTag = info && !info.isStart && info.stepNum ? ` • Step #${info.stepNum}` : '';
    const actionHint = isEditableNode
      ? `<div class="tt-hint">${info ? 'Click to Remove from Build (re-routes tree)' : 'Click to Add to Build (auto-routes & numbers)'}</div>`
      : '';

    tooltip.innerHTML = `
      <div class="tt-name">${escapeHtml(n.n || n.id)} <span style="font-size:11px;color:var(--muted);">(${escapeHtml(n.id)}${escapeHtml(stepTag)})</span></div>
      ${n.s ? `<div class="tt-stats">${escapeHtml(n.s.join('\n')).replace(/\n/g, '<br/>')}</div>` : ''}
      ${info?.note ? `<div class="tt-note">${escapeHtml(cleanMarkup(info.note))}</div>` : ''}
      ${actionHint}
    `;
    tooltip.style.display = 'block';
    tooltip.style.left = Math.min(rect.width - 340, Math.max(10, sx + 14)) + 'px';
    tooltip.style.top = Math.min(rect.height - 150, Math.max(10, sy + 14)) + 'px';
  });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.18 : 0.85;
    cam.zoom = Math.max(0.015, Math.min(0.28, cam.zoom * factor));
    drawTree();
  }, { passive: false });

  document.getElementById('btnFitTree').addEventListener('click', fitTreeToBuild);
  document.getElementById('btnZoomIn').addEventListener('click', () => { cam.zoom = Math.min(0.28, cam.zoom * 1.25); drawTree(); });
  document.getElementById('btnZoomOut').addEventListener('click', () => { cam.zoom = Math.max(0.015, cam.zoom * 0.8); drawTree(); });
  window.addEventListener('resize', resizeCanvas);

  // === SHAREABLE BUILD LINKS (#b=...) ===
  function createShareHash() {
    if (currentPresetId && !isCustomizedPreset) {
      return '#b=p:' + encodeURIComponent(currentPresetId);
    }
    if (currentPresetId && isCustomizedPreset && currentBlueprint) {
      const compact = {
        pid: currentPresetId,
        st: (currentBlueprint.sharedTargets || []).map((t) => (typeof t === 'string' ? t : t.name)),
        s1: (currentBlueprint.set1Targets || []).map((t) => (typeof t === 'string' ? t : t.name)),
        s2: (currentBlueprint.set2Targets || []).map((t) => (typeof t === 'string' ? t : t.name)),
      };
      return '#b=c:' + b64uEncode(compact);
    }
    if (currentBlueprint) {
      return '#b=bp:' + b64uEncode(currentBlueprint);
    }
    if (currentBuildFile) {
      const enc = b64uEncode(currentBuildFile);
      if (enc.length > 24000) return null;
      return '#b=raw:' + enc;
    }
    return null;
  }

  function tryLoadFromHash() {
    const h = window.location.hash || '';
    if (!h.startsWith('#b=')) return false;
    const raw = h.slice(3);
    try {
      if (raw.startsWith('p:')) {
        const pid = decodeURIComponent(raw.slice(2));
        const preset = PRESETS.find((p) => p.id === pid);
        if (!preset) return false;
        currentPresetId = preset.id;
        isCustomizedPreset = false;
        renderPresets();
        loadBlueprint(cloneObj(preset), { isPreset: true });
        toast(`Loaded shared starter: ${preset.name}`);
        return true;
      }
      if (raw.startsWith('c:')) {
        const data = b64uDecode(raw.slice(2));
        const preset = PRESETS.find((p) => p.id === data.pid);
        if (!preset) return false;
        const bp = cloneObj(preset);
        delete bp.exactPassives;
        bp._sourcePresetId = preset.id;
        bp.sharedTargets = (data.st || []).map((name) => ({ name, note: '' }));
        bp.set1Targets = (data.s1 || []).map((name) => ({ name, note: '' }));
        bp.set2Targets = (data.s2 || []).map((name) => ({ name, note: '' }));
        currentPresetId = preset.id;
        isCustomizedPreset = true;
        renderPresets();
        loadBlueprint(bp, { isPreset: true });
        toast('Loaded customized shared build from link!');
        return true;
      }
      if (raw.startsWith('bp:')) {
        const bp = b64uDecode(raw.slice(3));
        loadBlueprint(bp);
        toast('Loaded shared custom AI build from link!');
        return true;
      }
      if (raw.startsWith('raw:')) {
        const obj = b64uDecode(raw.slice(4));
        loadRawBuildFile(obj);
        toast('Loaded shared .build file from link!');
        return true;
      }
    } catch (err) {
      console.warn('Could not decode share hash:', err);
    }
    return false;
  }

  document.getElementById('btnShareLink').addEventListener('click', async () => {
    const hash = createShareHash();
    if (!hash) {
      toast('This audited .build file is too large for a URL — use Download .build instead!');
      return;
    }
    try {
      history.replaceState(null, '', hash);
    } catch (_) {
      window.location.hash = hash;
    }
    await copyText(window.location.href);
    toast('Shareable build link copied to clipboard!');
  });

  window.addEventListener('hashchange', () => {
    tryLoadFromHash();
  });

  // === AI BRIDGE ACTIONS ===
  function extractJsonBlock(txt) {
    const cleaned = String(txt || '').trim();
    const fence = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const body = fence ? fence[1].trim() : cleaned;
    const first = body.indexOf('{');
    const last = body.lastIndexOf('}');
    if (first === -1 || last === -1) throw new Error('No JSON object found in pasted text.');
    return JSON.parse(body.slice(first, last + 1));
  }

  document.getElementById('btnCopyPrompt').addEventListener('click', async () => {
    const prompt = ENG.buildSmartPrompt({
      className: aiClassSel.value,
      ascendancyId: aiAscSel.value,
      playstyle: document.getElementById('aiStyle').value,
      mainSkill: document.getElementById('aiSkill').value,
      userNotes: document.getElementById('aiStyle').value,
    });
    await copyText(prompt);
    toast('Grounded 1.0 AI prompt copied! Paste into ChatGPT, Claude, or Gemini.');
  });

  document.getElementById('btnCompileAi').addEventListener('click', () => {
    try {
      const bp = extractJsonBlock(document.getElementById('aiJsonInput').value);
      loadBlueprint(bp);
      toast('Compiled & validated custom 1.0 .build file!');
    } catch (err) {
      alert('Could not parse AI JSON:\n' + err.message);
    }
  });

  document.getElementById('btnDirectGemini').addEventListener('click', async () => {
    const key = document.getElementById('geminiKey').value.trim();
    if (!key) { alert('Enter your Gemini API key first.'); return; }
    localStorage.setItem('poe2_forge_gemini_key', key);
    const btn = document.getElementById('btnDirectGemini');
    btn.disabled = true;
    btn.textContent = 'Generating with Gemini...';
    try {
      const prompt = ENG.buildSmartPrompt({
        className: aiClassSel.value,
        ascendancyId: aiAscSel.value,
        playstyle: document.getElementById('aiStyle').value,
        mainSkill: document.getElementById('aiSkill').value,
        userNotes: document.getElementById('aiStyle').value,
      });
      const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json' },
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error?.message || 'Gemini API request failed');
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
      document.getElementById('aiJsonInput').value = text;
      const bp = extractJsonBlock(text);
      loadBlueprint(bp);
      toast('Generated, compiled & validated with Gemini!');
    } catch (err) {
      alert('Gemini generation failed:\n' + err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Generate Directly with Gemini';
    }
  });

  // === AUDITOR TAB ===
  const dropzone = document.getElementById('dropzone');
  const fileInput = document.getElementById('fileInput');
  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('drag'); });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault(); dropzone.classList.remove('drag');
    const f = e.dataTransfer.files[0];
    if (f) readAuditFile(f);
  });
  fileInput.addEventListener('change', () => { if (fileInput.files[0]) readAuditFile(fileInput.files[0]); });

  function readAuditFile(f) {
    const reader = new FileReader();
    reader.onload = () => {
      document.getElementById('auditPaste').value = reader.result;
      runAudit();
    };
    reader.readAsText(f);
  }

  function runAudit() {
    try {
      const obj = JSON.parse(document.getElementById('auditPaste').value);
      loadRawBuildFile(obj);
      toast('Audited .build file!');
    } catch (err) {
      alert('Invalid JSON:\n' + err.message);
    }
  }
  document.getElementById('btnRunAudit').addEventListener('click', runAudit);

  document.getElementById('btnFixIntervals').addEventListener('click', () => {
    if (!currentBuildFile) return;
    const copy = cloneObj(currentBuildFile);
    for (const p of copy.passives || []) if (typeof p === 'object') p.level_interval = [1, 100];
    for (const s of copy.skills || []) {
      if (typeof s === 'object') {
        s.level_interval = [1, 100];
        for (const sp of s.support_skills || []) if (typeof sp === 'object') sp.level_interval = [1, 100];
      }
    }
    for (const iv of copy.inventory_slots || []) iv.level_interval = [1, 100];
    document.getElementById('auditPaste').value = JSON.stringify(copy, null, 2);
    loadRawBuildFile(copy);
    toast('Fixed all level_interval values to [1, 100]!');
  });

  // === EXPORT BUTTONS ===
  function safeSlug(name) {
    return String(name || 'poe2_build').replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 70);
  }

  function triggerDownload(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  }

  document.getElementById('btnDownloadBuild').addEventListener('click', () => {
    if (!currentBuildFile) return;
    triggerDownload(safeSlug(currentBuildFile.name) + '.build', JSON.stringify(currentBuildFile, null, 2), 'application/json');
    toast('Downloaded .build! Drop into Documents/My Games/Path of Exile 2/BuildPlanner/');
  });

  document.getElementById('btnDownloadGuide').addEventListener('click', () => {
    if (!currentCompiled) return;
    const md = ENG.generateMarkdownGuide(currentCompiled);
    triggerDownload(safeSlug(currentBuildFile.name) + '_guide.md', md, 'text/markdown');
    toast('Downloaded Markdown guide!');
  });

  document.getElementById('btnCopyJson').addEventListener('click', async () => {
    if (!currentBuildFile) return;
    await copyText(JSON.stringify(currentBuildFile, null, 2));
    toast('Copied .build JSON to clipboard!');
  });

  // === INIT ===
  renderClassFilters();
  renderPresets();
  resizeCanvas();
  if (!tryLoadFromHash()) {
    loadBlueprint(cloneObj(PRESETS[0]), { isPreset: true });
  }
})();
