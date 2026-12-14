// PoE 2 1.0 Build Forge — Interactive UI, Tree Canvas, AI Bridge & .build Auditor
(function () {
  const ENG = window.POE2_ENGINE;
  const TREE = ENG.TREE;
  const PRESETS = window.POE2_PRESETS_1_0;

  let currentCompiled = null;
  let currentBuildFile = null;
  let currentPresetId = PRESETS[0].id;

  // Canvas camera & hover state
  const canvas = document.getElementById('treeCanvas');
  const ctx = canvas.getContext('2d');
  const tooltip = document.getElementById('treeTooltip');
  const cam = { x: 0, y: 0, zoom: 0.045, dragging: false, lx: 0, ly: 0 };
  let allocatedMap = new Map(); // nodeKey -> { ws, note, label, isAsc }
  let activeNodeKeys = new Set();

  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), 2600);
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

  // === POPULATE PRESETS ===
  function renderPresets() {
    const wrap = document.getElementById('presetList');
    wrap.innerHTML = '';
    for (const p of PRESETS) {
      const card = document.createElement('div');
      card.className = 'preset-card' + (p.id === currentPresetId ? ' selected' : '');
      card.innerHTML = `
        <div class="preset-badge">${escapeHtml(p.badge)}</div>
        <h3>${escapeHtml(p.name)}</h3>
        <p>${escapeHtml(p.playstyle)}</p>
      `;
      card.addEventListener('click', () => {
        currentPresetId = p.id;
        renderPresets();
        loadBlueprint(p);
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
  function loadBlueprint(bp) {
    const res = ENG.compileBlueprint(bp);
    currentCompiled = res;
    currentBuildFile = res.buildFile;
    renderActiveBuild(res.buildFile, res.validation, [...res.compileWarnings, ...res.validation.warnings], [...res.compileErrors, ...res.validation.errors]);
  }

  function loadRawBuildFile(buildObj) {
    const val = ENG.validateBuildFile(buildObj);
    currentCompiled = {
      buildFile: buildObj,
      validation: val,
      className: val.stats.startClass || 'Ranger',
      ascendancy: buildObj.ascendancy || '',
      startKey: val.stats.startKey,
      stepMeta: [],
      ascSteps: [],
    };
    currentBuildFile = buildObj;
    renderActiveBuild(buildObj, val, val.warnings, val.errors);
  }

  function renderActiveBuild(buildObj, val, warnings, errors) {
    document.getElementById('activeBuildName').textContent = buildObj.name || 'Untitled Build';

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

    // Build allocatedMap for canvas
    allocatedMap = new Map();
    activeNodeKeys = new Set();
    if (val.stats.startKey) {
      allocatedMap.set(val.stats.startKey, { ws: 0, note: 'Class Start', isAsc: false, isStart: true });
      activeNodeKeys.add(val.stats.startKey);
    }
    if (buildObj.ascendancy && TREE.ascStarts[buildObj.ascendancy]) {
      const ak = TREE.ascStarts[buildObj.ascendancy];
      allocatedMap.set(ak, { ws: 0, note: 'Ascendancy Start', isAsc: true, isStart: true });
    }

    for (const p of buildObj.passives || []) {
      const pid = typeof p === 'string' ? p : p.id;
      const ws = typeof p === 'string' ? 0 : Number(p.weapon_set || 0);
      const note = typeof p === 'string' ? '' : p.additional_text || '';
      const key = ENG.nodeById.get(pid);
      if (!key) continue;
      const n = TREE.nodes[key];
      allocatedMap.set(key, { ws, note, isAsc: Boolean(n.a), isStart: false });
      if (!n.a) activeNodeKeys.add(key);
    }

    fitTreeToBuild();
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

    // 2. Highlighted allocated edges
    for (const [k, info] of allocatedMap.entries()) {
      const n = TREE.nodes[k];
      if (!n || n.a) continue;
      const p1 = worldToScreen(n.x, n.y);
      for (const nb of n.e || []) {
        if (nb <= k) continue;
        const info2 = allocatedMap.get(nb);
        if (!info2 || info2.isAsc) continue;
        // Skip Set I <-> Set II cross-draw
        if (info.ws === 1 && info2.ws === 2) continue;
        if (info.ws === 2 && info2.ws === 1) continue;
        const nn = TREE.nodes[nb];
        const p2 = worldToScreen(nn.x, nn.y);
        ctx.beginPath();
        ctx.lineWidth = Math.max(2.2, cam.zoom * 38);
        if (info.ws === 1 || info2.ws === 1) ctx.strokeStyle = '#34d399';
        else if (info.ws === 2 || info2.ws === 2) ctx.strokeStyle = '#a78bfa';
        else ctx.strokeStyle = '#e5b869';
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
        ctx.fillStyle = info.isStart ? '#ffffff' : info.ws === 1 ? '#34d399' : info.ws === 2 ? '#a78bfa' : '#e5b869';
        ctx.fill();
        if (n.k === 1 || n.k === 2 || n.k === 3) {
          ctx.lineWidth = 1.6;
          ctx.strokeStyle = '#0b0d12';
          ctx.stroke();
        }
      } else {
        ctx.fillStyle = n.k === 1 ? 'rgba(148,163,184,0.42)' : n.k === 3 ? 'rgba(96,165,250,0.45)' : 'rgba(71,85,115,0.32)';
        ctx.fill();
      }
    }
  }

  // Pan, zoom, hover tooltip
  canvas.addEventListener('mousedown', (e) => { cam.dragging = true; cam.lx = e.clientX; cam.ly = e.clientY; });
  window.addEventListener('mouseup', () => { cam.dragging = false; });
  window.addEventListener('mousemove', (e) => {
    if (cam.dragging) {
      cam.x -= (e.clientX - cam.lx) / cam.zoom;
      cam.y -= (e.clientY - cam.ly) / cam.zoom;
      cam.lx = e.clientX; cam.ly = e.clientY;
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
    const { wx, wy } = screenToWorld(sx, sy);
    const hitDist = Math.max(110, 14 / cam.zoom);
    let bestK = null, bestD = hitDist * hitDist;
    for (const [k, n] of Object.entries(TREE.nodes)) {
      if (n.a) continue;
      const dx = n.x - wx, dy = n.y - wy;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD) { bestD = d2; bestK = k; }
    }
    if (!bestK) { tooltip.style.display = 'none'; return; }
    const n = TREE.nodes[bestK];
    const info = allocatedMap.get(bestK);
    tooltip.innerHTML = `
      <div class="tt-name">${escapeHtml(n.n || n.id)} <span style="font-size:11px;color:var(--muted);">(${escapeHtml(n.id)})</span></div>
      ${n.s ? `<div class="tt-stats">${escapeHtml(n.s.join('\n')).replace(/\n/g, '<br/>')}</div>` : ''}
      ${info?.note ? `<div class="tt-note">${escapeHtml(cleanMarkup(info.note))}</div>` : ''}
    `;
    tooltip.style.display = 'block';
    tooltip.style.left = Math.min(rect.width - 340, Math.max(10, sx + 14)) + 'px';
    tooltip.style.top = Math.min(rect.height - 130, Math.max(10, sy + 14)) + 'px';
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
    await navigator.clipboard.writeText(prompt);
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
    const copy = JSON.parse(JSON.stringify(currentBuildFile));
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
    await navigator.clipboard.writeText(JSON.stringify(currentBuildFile, null, 2));
    toast('Copied .build JSON to clipboard!');
  });

  // === INIT ===
  renderPresets();
  resizeCanvas();
  loadBlueprint(PRESETS[0]);
})();
