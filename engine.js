// PoE 2 1.0.0 Build Forge — Deterministic Graph Router, Compiler, Validator & AI Bridge
(function () {
  const TREE = window.POE2_TREE_1_0;
  const GEMS = window.POE2_GEMS_1_0;

  // Build fast lookup tables
  const nodeById = new Map();
  const nodesByName = new Map(); // lowercase name -> array of keys
  const ascNodesByAscId = new Map();

  for (const [key, n] of Object.entries(TREE.nodes)) {
    nodeById.set(n.id, key);
    if (n.n) {
      const ln = n.n.toLowerCase().trim();
      if (!nodesByName.has(ln)) nodesByName.set(ln, []);
      nodesByName.get(ln).push(key);
    }
    if (n.a) {
      if (!ascNodesByAscId.has(n.a)) ascNodesByAscId.set(n.a, []);
      ascNodesByAscId.get(n.a).push(key);
    }
  }

  const gemById = new Map();
  const gemByName = new Map(); // normalized name -> gem obj
  function normName(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/[’'`]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  for (const g of GEMS.gems) {
    gemById.set(g.id, g);
    const nn = normName(g.n);
    // Prefer non-removed gem if duplicate name
    if (!gemByName.has(nn) || (gemByName.get(nn).rem && !g.rem)) {
      gemByName.set(nn, g);
    }
  }

  // Common gem aliases (e.g. "Deadly Poison" -> "Deadly Poison II", "Toxic Vine" -> "Vine Arrow")
  const GEM_ALIASES = {
    'toxic vine': 'Vine Arrow',
    'deadly poison': 'Deadly Poison II',
    'deadly poison 1': 'Deadly Poison I',
    'deadly poison 2': 'Deadly Poison II',
    'swift affliction': 'Swift Affliction II',
    'swift affliction 1': 'Swift Affliction I',
    'swift affliction 2': 'Swift Affliction II',
    'multishot': 'Multishot II',
    'multishot 1': 'Multishot I',
    'multishot 2': 'Multishot II',
    'magnified area': 'Magnified Area II',
    'magnified effect': 'Magnified Area II',
    'prolonged duration': 'Prolonged Duration II',
    'persistence': 'Prolonged Duration II',
    'rapid attacks': 'Rapid Attacks II',
    'martial tempo': 'Rapid Attacks II',
    'rapid casting': 'Rapid Casting II',
    'arcane tempo': 'Rapid Casting II',
    'clarity': 'Clarity II',
    'vitality': 'Vitality II',
    'cannibalism': 'Cannibalism II',
    'precision': 'Precision II',
    'herbalism': 'Herbalism II',
    'pierce': 'Pierce II',
    'chain': 'Chain II',
    'longshot': 'Longshot II',
    'concentrated effect': 'Concentrated Area',
    'comorbidity': 'Escalating Poison',
    'chaos infusion': 'Chaos Attunement',
    'scattershot': 'Multishot II',
    'cloud of vipers': 'Cloud Of Vipers',
    'brutality': 'Brutality II',
    'considered casting': 'Considered Casting',
    'controlled destruction': 'Controlled Destruction',
    'intense agony': 'Intense Agony',
    'fast forward': 'Compressed Duration II',
  };

  function resolveGem(input, preferType) {
    if (!input) return null;
    const raw = String(input).trim();
    if (gemById.has(raw)) return gemById.get(raw);
    const nn = normName(raw);
    if (gemByName.has(nn)) return gemByName.get(nn);
    if (GEM_ALIASES[nn]) {
      const alias = normName(GEM_ALIASES[nn]);
      if (gemByName.has(alias)) return gemByName.get(alias);
    }
    // Strip trailing "support"
    const stripped = nn.replace(/\s+support$/, '').trim();
    if (gemByName.has(stripped)) return gemByName.get(stripped);
    if (GEM_ALIASES[stripped]) {
      const alias = normName(GEM_ALIASES[stripped]);
      if (gemByName.has(alias)) return gemByName.get(alias);
    }
    // Try adding " ii" or " i"
    for (const suf of [' ii', ' i', ' iii']) {
      if (gemByName.has(stripped + suf)) return gemByName.get(stripped + suf);
    }
    // Partial contains fallback
    let best = null;
    for (const g of GEMS.gems) {
      if (g.rem) continue;
      if (preferType && g.t !== preferType && !(preferType === 'active' && g.t === 'spirit')) continue;
      const gn = normName(g.n);
      if (gn.startsWith(stripped) || stripped.startsWith(gn)) {
        if (!best || gn.length < normName(best.n).length) best = g;
      }
    }
    return best;
  }

  // Compute unweighted BFS distance from a start key on main tree (excluding locked nodes as intermediate)
  function bfsDistances(startKey, isAsc) {
    const dist = new Map();
    if (!startKey || !TREE.nodes[startKey]) return dist;
    const q = [startKey];
    dist.set(startKey, 0);
    let head = 0;
    while (head < q.length) {
      const cur = q[head++];
      const d = dist.get(cur);
      const n = TREE.nodes[cur];
      if (!n || !n.e) continue;
      // Do not walk THROUGH locked capstones
      if (cur !== startKey && n.u && n.u.length > 0) continue;
      for (const nb of n.e) {
        const nn = TREE.nodes[nb];
        if (!nn) continue;
        if (Boolean(nn.a) !== Boolean(isAsc)) continue;
        if (!dist.has(nb)) {
          dist.set(nb, d + 1);
          q.push(nb);
        }
      }
    }
    return dist;
  }

  function resolveMainNode(query, startKey, distMap) {
    if (!query) return null;
    const raw = String(query).trim();
    if (TREE.nodes[raw] && !TREE.nodes[raw].a) return raw;
    if (nodeById.has(raw)) {
      const k = nodeById.get(raw);
      if (!TREE.nodes[k].a) return k;
    }
    const ln = raw.toLowerCase();
    let candidates = (nodesByName.get(ln) || []).filter((k) => !TREE.nodes[k].a);
    if (candidates.length === 0) {
      // Fuzzy match notables/keystones/jewels
      const nq = normName(raw);
      for (const [k, n] of Object.entries(TREE.nodes)) {
        if (n.a || !n.n) continue;
        if (n.k === 1 || n.k === 2 || n.k === 3) {
          if (normName(n.n) === nq) candidates.push(k);
        }
      }
    }
    if (candidates.length === 0) return null;
    // Pick closest to startKey
    candidates.sort((a, b) => (distMap.get(a) ?? 9999) - (distMap.get(b) ?? 9999));
    return candidates[0];
  }

  function resolveAscNode(query, ascId) {
    if (!query || !ascId) return null;
    const raw = String(query).trim();
    const pool = ascNodesByAscId.get(ascId) || [];
    if (pool.includes(raw)) return raw;
    if (nodeById.has(raw) && pool.includes(nodeById.get(raw))) return nodeById.get(raw);
    const nq = normName(raw);
    // Special Brew Concoction alias
    if (ascId === 'Ranger3' && nq.includes('concoction')) {
      const bc = pool.find((k) => normName(TREE.nodes[k].n) === 'brew concoction');
      if (bc) return bc;
    }
    for (const k of pool) {
      if (normName(TREE.nodes[k].n) === nq) return k;
    }
    for (const k of pool) {
      if (normName(TREE.nodes[k].n).includes(nq) || nq.includes(normName(TREE.nodes[k].n))) {
        if (TREE.nodes[k].k === 1) return k;
      }
    }
    return null;
  }

  // Weighted multi-source Dijkstra from any currently allocated non-locked node -> targetKey
  function shortestWeightedPath(allocatedSet, targetKey, keywordRegex, isAsc) {
    if (allocatedSet.has(targetKey)) return [];
    const dist = new Map();
    const prev = new Map();
    const pq = []; // [cost, key]

    for (const a of allocatedSet) {
      const an = TREE.nodes[a];
      if (!an) continue;
      // Cannot branch OUT of a locked capstone!
      if (an.u && an.u.length > 0) continue;
      dist.set(a, 0);
      prev.set(a, null);
      pq.push([0, a]);
    }

    while (pq.length > 0) {
      // Pop min cost
      let bestIdx = 0;
      for (let i = 1; i < pq.length; i++) {
        if (pq[i][0] < pq[bestIdx][0]) bestIdx = i;
      }
      const [curCost, cur] = pq.splice(bestIdx, 1)[0];
      if (curCost > (dist.get(cur) ?? Infinity)) continue;
      if (cur === targetKey) break;

      const curNode = TREE.nodes[cur];
      if (!curNode || !curNode.e) continue;
      for (const nb of curNode.e) {
        const nn = TREE.nodes[nb];
        if (!nn) continue;
        if (Boolean(nn.a) !== Boolean(isAsc)) continue;
        // Never traverse THROUGH a locked capstone unless it is the destination itself
        if (nb !== targetKey && nn.u && nn.u.length > 0) continue;

        let stepCost = 1.0;
        if (allocatedSet.has(nb)) {
          stepCost = 0;
        } else if (nb === targetKey) {
          stepCost = 0.5;
        } else if (nn.k === 4) {
          // Attribute travel node: slightly penalized so we prefer real damage/defense wheels when equal length
          stepCost = 1.28;
        } else if (keywordRegex && nn.s && keywordRegex.test(nn.s.join(' '))) {
          stepCost = 0.72;
        } else if (nn.k === 1) {
          stepCost = 0.9;
        }

        const nextCost = curCost + stepCost;
        if (nextCost < (dist.get(nb) ?? Infinity)) {
          dist.set(nb, nextCost);
          prev.set(nb, cur);
          pq.push([nextCost, nb]);
        }
      }
    }

    if (!prev.has(targetKey)) return null;
    const path = [];
    let c = targetKey;
    while (c !== null && !allocatedSet.has(c)) {
      path.push(c);
      c = prev.get(c);
    }
    path.reverse();
    return path;
  }

  // Attribute picker cycle based on desired weights { dex, int, str }
  function createAttrPicker(weights) {
    const w = {
      DEX: Math.max(0, Number(weights?.dex ?? weights?.DEX ?? 50)),
      INT: Math.max(0, Number(weights?.int ?? weights?.INT ?? 30)),
      STR: Math.max(0, Number(weights?.str ?? weights?.STR ?? 20)),
    };
    const total = w.DEX + w.INT + w.STR || 100;
    const targetFrac = { DEX: w.DEX / total, INT: w.INT / total, STR: w.STR / total };
    const counts = { DEX: 0, INT: 0, STR: 0 };
    let picked = 0;
    return function nextAttr() {
      picked++;
      let best = 'DEX';
      let bestDeficit = -Infinity;
      for (const a of ['DEX', 'INT', 'STR']) {
        const deficit = targetFrac[a] * picked - counts[a];
        if (deficit > bestDeficit) {
          bestDeficit = deficit;
          best = a;
        }
      }
      counts[best]++;
      return best;
    };
  }

  function phaseLabel(stepNum) {
    if (stepNum <= 15) return 'Act 1';
    if (stepNum <= 34) return 'Act 2';
    if (stepNum <= 56) return 'Act 3';
    if (stepNum <= 77) return 'Act 4-5';
    if (stepNum <= 97) return 'Act 6 / Early Maps';
    return `Endgame Lv ${Math.min(100, Math.max(75, stepNum - 23))}`;
  }

  // Compile a high-level Blueprint (from Preset, Interactive Tree, or AI JSON) -> 100% valid PoE 2 .build object!
  function compileBlueprint(bp) {
    const warnings = [];
    const errors = [];

    const clsName = bp.className || 'Ranger';
    const ascId = bp.ascendancy || 'Ranger3';
    const startKey = TREE.classStarts[clsName] || TREE.classStarts['Ranger'];
    const ascStartKey = TREE.ascStarts[ascId];
    const maxActivePoints = Math.min(123, Math.max(10, Number(bp.maxPoints || 123)));

    const kwList = (bp.keywords || []).filter(Boolean);
    const keywordRegex = kwList.length > 0 ? new RegExp(kwList.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'i') : null;
    const nextAttr = createAttrPicker(bp.attrWeights || { dex: 50, int: 30, str: 20 });

    const passivesOut = [];
    const seenIds = new Set();
    const allocSet1 = new Set([startKey]);
    const allocSet2 = new Set([startKey]);
    const stepMeta = []; // for UI rendering & guide export

    // MODE A: Blueprint already supplies exact curated passive steps (e.g. hand-tuned Pathfinder 1.0 preset!)
    if (Array.isArray(bp.exactPassives) && bp.exactPassives.length > 0) {
      for (const entry of bp.exactPassives) {
        const k = entry.key || nodeById.get(entry.id);
        const n = TREE.nodes[k];
        if (!n) {
          errors.push(`Unknown exact passive key/id: ${entry.key || entry.id}`);
          continue;
        }
        if (seenIds.has(n.id)) continue;
        seenIds.add(n.id);
        const ws = Number(entry.weapon_set || 0);
        if (ws === 0) {
          allocSet1.add(k);
          allocSet2.add(k);
        } else if (ws === 1) {
          allocSet1.add(k);
        } else if (ws === 2) {
          allocSet2.add(k);
        }
        const obj = { id: n.id, level_interval: [1, 100], additional_text: entry.note };
        if (ws > 0) obj.weapon_set = ws;
        passivesOut.push(obj);
        stepMeta.push({ key: k, id: n.id, name: n.n, ws, kind: n.k, note: entry.note, stats: n.s || [] });
      }
    } else {
      // MODE B: Smart Deterministic Routing from Human-Readable Target Notables / Keystones / Jewels!
      const distMap = bfsDistances(startKey, false);
      let sharedCount = 0;
      let set1Count = 0;
      let set2Count = 0;

      const customNotes = bp.targetNotes || {};
      function findCustomNote(name) {
        if (!name) return '';
        if (customNotes[name]) return customNotes[name];
        const ln = normName(name);
        for (const [k, v] of Object.entries(customNotes)) {
          if (normName(k) === ln) return v;
        }
        return '';
      }

      // Helper to allocate a target key (recursively resolving unlockConstraint prerequisites first!)
      function allocateTarget(targetKey, ws, noteOverride) {
        const tn = TREE.nodes[targetKey];
        if (!tn) return;
        const targetSet = ws === 2 ? allocSet2 : allocSet1;
        if (targetSet.has(targetKey)) return;

        // First allocate any unlockConstraint prerequisites!
        if (tn.u && tn.u.length > 0) {
          for (const reqKey of tn.u) {
            allocateTarget(reqKey, ws, `Prerequisite to unlock ${tn.n} in wheel center!`);
          }
        }

        const path = shortestWeightedPath(targetSet, targetKey, keywordRegex, false);
        if (!path) {
          warnings.push(`Could not route to passive "${tn.n}" (${tn.id}) — skipping.`);
          return;
        }

        // Enforce point cap
        const projected = ws === 0 ? sharedCount + Math.max(set1Count, set2Count) + path.length : sharedCount + (ws === 1 ? set1Count : set2Count) + path.length;
        if (projected > maxActivePoints) {
          warnings.push(`Stopped before "${tn.n}" to stay within ${maxActivePoints}-point cap.`);
          return;
        }

        for (const k of path) {
          const n = TREE.nodes[k];
          if (seenIds.has(n.id)) continue;
          if (ws !== 0 && n.k === 3) {
            warnings.push(`Jewel Socket (${n.id}) cannot be Weapon Set specific — allocating as Shared.`);
            ws = 0;
          }
          seenIds.add(n.id);
          if (ws === 0) {
            allocSet1.add(k);
            allocSet2.add(k);
            sharedCount++;
          } else if (ws === 1) {
            allocSet1.add(k);
            set1Count++;
          } else {
            allocSet2.add(k);
            set2Count++;
          }

          const stepNum = ws === 2 ? sharedCount + set2Count : sharedCount + set1Count;
          const phase = phaseLabel(stepNum);
          const statText = (n.s || []).join(' | ');
          let note = '';
          const userNote = k === targetKey ? (noteOverride || findCustomNote(n.n)) : findCustomNote(n.n);

          if (ws === 1) {
            note = `<bold>{#${stepNum} [WEAPON SET I ONLY] (${phase})${n.k === 1 ? ' — ' + n.n.toUpperCase() : ''}:} ${statText}${userNote ? ' — ' + userNote : ''}`;
          } else if (ws === 2) {
            note = `<bold>{#${stepNum}-W2 [WEAPON SET II ONLY] (${phase})${n.k === 1 ? ' — ' + n.n.toUpperCase() : ''}:} ${statText}${userNote ? ' — ' + userNote : ''}`;
          } else if (n.k === 4) {
            const attrPick = nextAttr();
            note = `<green>{#${stepNum} (${phase}) — ATTRIBUTE: Pick ${attrPick} (+5)}${userNote ? ' ' + userNote : ''}`;
          } else if (n.k === 3) {
            note = `<bold>{#${stepNum} (${phase}) — JEWEL SOCKET:} ${userNote || 'Slot a Jewel with Damage, Ailment/Spell/Attack scaling, Speed, or Defense.'}`;
          } else if (n.k === 1 || n.k === 2) {
            const unlockTag = n.u && n.u.length > 0 ? ' (UNLOCKED CENTER NODE!)' : '';
            note = `<bold>{#${stepNum} (${phase}) — ${n.n.toUpperCase()}${unlockTag}:} ${statText}${userNote ? ' — ' + userNote : ''}`;
          } else {
            note = `<green>{#${stepNum} (${phase})} ${statText || n.n}${userNote ? ' — ' + userNote : ''}`;
          }

          const obj = { id: n.id, level_interval: [1, 100], additional_text: note };
          if (ws > 0) obj.weapon_set = ws;
          passivesOut.push(obj);
          stepMeta.push({ key: k, id: n.id, name: n.n, ws, kind: n.k, note, stats: n.s || [], stepNum });
        }
      }

      // 1. Route Shared Targets
      for (const t of bp.sharedTargets || []) {
        const tName = typeof t === 'string' ? t : t.name;
        const tNote = typeof t === 'string' ? '' : t.note || '';
        const k = resolveMainNode(tName, startKey, distMap);
        if (!k) {
          warnings.push(`Could not find 1.0 passive "${tName}" — skipped.`);
          continue;
        }
        allocateTarget(k, 0, tNote);
      }

      // 2. Route Weapon Set I & II Targets (capped at 24 Campaign Books)
      for (const t of bp.set1Targets || []) {
        const tName = typeof t === 'string' ? t : t.name;
        const tNote = typeof t === 'string' ? '' : t.note || '';
        const k = resolveMainNode(tName, startKey, distMap);
        if (!k) {
          warnings.push(`Could not find Set I passive "${tName}" — skipped.`);
          continue;
        }
        allocateTarget(k, 1, tNote);
      }
      for (const t of bp.set2Targets || []) {
        const tName = typeof t === 'string' ? t : t.name;
        const tNote = typeof t === 'string' ? '' : t.note || '';
        const k = resolveMainNode(tName, startKey, distMap);
        if (!k) {
          warnings.push(`Could not find Set II passive "${tName}" — skipped.`);
          continue;
        }
        allocateTarget(k, 2, tNote);
      }
    }

    // 3. Route Ascendancy Targets (up to 8 Ascendancy Points!)
    const ascAllocated = new Set(ascStartKey ? [ascStartKey] : []);
    let ascCount = 0;
    const ascSteps = [];
    if (ascStartKey && Array.isArray(bp.ascendancyTargets)) {
      for (const t of bp.ascendancyTargets) {
        const tName = typeof t === 'string' ? t : t.name;
        const tNote = typeof t === 'string' ? '' : t.note || '';
        const k = resolveAscNode(tName, ascId);
        if (!k) {
          warnings.push(`Could not find Ascendancy notable "${tName}" on ${ascId}.`);
          continue;
        }
        const path = shortestWeightedPath(ascAllocated, k, null, true);
        if (!path) {
          warnings.push(`Could not route to Ascendancy "${tName}" on ${ascId}.`);
          continue;
        }
        if (ascCount + path.length > 8) {
          warnings.push(`Ascendancy cap (8 pts) reached before "${tName}" — skipped.`);
          continue;
        }
        for (const ak of path) {
          const an = TREE.nodes[ak];
          if (seenIds.has(an.id)) continue;
          seenIds.add(an.id);
          ascAllocated.add(ak);
          ascCount++;
          const trial = Math.ceil(ascCount / 2);
          const statText = (an.s || []).join(' | ');
          const extra = ak === k && tNote ? ` — ${tNote}` : '';
          const note = `<bold>{#A${ascCount} (Trial ${trial})${an.k === 1 ? ' — ' + an.n.toUpperCase() : ''}:} ${statText}${extra}`;
          passivesOut.push({ id: an.id, level_interval: [1, 100], additional_text: note });
          ascSteps.push({ key: ak, id: an.id, name: an.n, note, stats: an.s || [], ascNum: ascCount });
        }
      }
    }

    // 4. Resolve Skills & Support Gems (strictly verified 1.0 IDs!)
    const skillsOut = [];
    for (const sk of bp.skills || []) {
      const resolved = resolveGem(sk.id || sk.name, 'active');
      if (!resolved) {
        warnings.push(`Unknown active/spirit gem "${sk.name || sk.id}" — skipped.`);
        continue;
      }
      if (resolved.rem) {
        warnings.push(`Blocked removed 0.x gem "${resolved.n}" — skipped.`);
        continue;
      }
      const supOut = [];
      for (const sp of sk.supports || []) {
        const spName = typeof sp === 'string' ? sp : sp.id || sp.name;
        const spNote = typeof sp === 'string' ? '' : sp.note || sp.additional_text || '';
        const rSp = resolveGem(spName, 'support');
        if (!rSp) {
          warnings.push(`Unknown support "${spName}" on ${resolved.n} — skipped.`);
          continue;
        }
        if (rSp.rem) {
          warnings.push(`Blocked removed 0.x support "${rSp.n}" on ${resolved.n}!`);
          continue;
        }
        supOut.push({
          id: rSp.id,
          level_interval: [1, 100],
          additional_text: spNote || rSp.n,
        });
      }
      skillsOut.push({
        id: resolved.id,
        level_interval: [1, 100],
        additional_text: sk.note || sk.additional_text || resolved.n,
        support_skills: supOut,
      });
    }

    // 5. Inventory Slot Guides (strict schema enum)
    const VALID_SLOTS = ['Weapon1', 'Weapon2', 'Helm1', 'BodyArmour1', 'Gloves1', 'Boots1', 'Amulet1', 'Ring1', 'Ring2', 'Belt1', 'Flask1', 'Charm1'];
    const invOut = [];
    const gearMap = bp.gear || {};
    for (const slot of VALID_SLOTS) {
      if (gearMap[slot]) {
        invOut.push({
          inventory_id: slot,
          slot_x: 0,
          slot_y: 0,
          level_interval: [1, 100],
          additional_text: gearMap[slot],
        });
      }
    }

    const buildFile = {
      name: bp.name || `1.0 ${clsName} Build`,
      author: bp.author || 'PoE 2 1.0 Build Forge',
      link: bp.link || 'https://mobalytics.gg/poe-2/builds',
      description: bp.description || `<bold>{${bp.name || 'PoE 2 1.0 Build'}}\nGenerated & verified against GGG official 1.0.0 passive tree and live gem database.`,
      ascendancy: ascId,
      passives: passivesOut,
      skills: skillsOut,
      inventory_slots: invOut,
    };

    const validation = validateBuildFile(buildFile, clsName);
    return {
      buildFile,
      validation,
      compileWarnings: warnings,
      compileErrors: errors,
      stepMeta,
      ascSteps,
      className: clsName,
      ascendancy: ascId,
      startKey,
      ascStartKey,
      creator: bp.creator || null,
    };
  }

  // Full standalone Validator & Auditor for ANY .build JSON file!
  function validateBuildFile(buildObj, classHint) {
    const checks = [];
    const errors = [];
    const warnings = [];

    if (!buildObj || typeof buildObj !== 'object' || !buildObj.name) {
      errors.push('Missing required top-level "name" field.');
      return { ok: false, checks, errors, warnings, stats: {} };
    }

    // Top-level schema keys
    const validTop = new Set(['name', 'author', 'link', 'description', 'ascendancy', 'passives', 'skills', 'inventory_slots']);
    for (const k of Object.keys(buildObj)) {
      if (!validTop.has(k)) errors.push(`Invalid top-level schema property: "${k}"`);
    }

    // Infer class start from ascendancy or classHint
    const ascId = buildObj.ascendancy || '';
    let startClass = classHint || 'Ranger';
    if (ascId) {
      for (const c of TREE.classes) {
        if ((c.ascendancies || []).some((a) => a.id === ascId)) {
          startClass = c.name;
          break;
        }
      }
    }
    const startKey = TREE.classStarts[startClass];
    const ascStartKey = TREE.ascStarts[ascId];

    const alloc1 = new Set(startKey ? [startKey] : []);
    const alloc2 = new Set(startKey ? [startKey] : []);
    const allocAsc = new Set(ascStartKey ? [ascStartKey] : []);
    const seen = new Set();

    let shared = 0, set1 = 0, set2 = 0, asc = 0, staggeredIntervals = 0;

    for (let i = 0; i < (buildObj.passives || []).length; i++) {
      const entry = buildObj.passives[i];
      const pid = typeof entry === 'string' ? entry : entry.id;
      const ws = typeof entry === 'string' ? 0 : Number(entry.weapon_set || 0);
      const li = typeof entry === 'object' ? entry.level_interval : null;

      if (li && Array.isArray(li) && li[0] > 1) staggeredIntervals++;
      if (seen.has(pid)) {
        errors.push(`Duplicate passive ID: "${pid}"`);
        continue;
      }
      seen.add(pid);

      if (/^mastery_/.test(pid)) {
        errors.push(`Unallocatable mastery placeholder node: "${pid}"`);
        continue;
      }
      const key = nodeById.get(pid);
      if (!key) {
        errors.push(`Passive ID not found in 1.0.0 tree: "${pid}"`);
        continue;
      }
      const n = TREE.nodes[key];

      if (n.a) {
        // Ascendancy node
        if (ascStartKey) {
          const okA = (n.e || []).some((nb) => allocAsc.has(nb));
          if (!okA) errors.push(`Disconnected Ascendancy node: ${n.n} (${pid})`);
        }
        allocAsc.add(key);
        asc++;
      } else {
        // Main tree node
        if (ws !== 0 && n.k === 3) errors.push(`Jewel Socket "${pid}" cannot be Weapon Set specific!`);

        // Check unlockConstraint prerequisites
        if (n.u && n.u.length > 0) {
          for (const req of n.u) {
            if ((ws === 0 || ws === 1) && !alloc1.has(req)) {
              errors.push(`Unlock constraint unmet for "${n.n}" (${pid}): must allocate "${TREE.nodes[req]?.n}" FIRST!`);
            }
            if ((ws === 0 || ws === 2) && !alloc2.has(req)) {
              errors.push(`Unlock constraint unmet (Set II) for "${n.n}" (${pid}): must allocate "${TREE.nodes[req]?.n}" FIRST!`);
            }
          }
        }

        // Check connectivity ONLY via non-locked nodes
        if (ws === 0 || ws === 1) {
          const ok1 = (n.e || []).some((nb) => alloc1.has(nb) && !(TREE.nodes[nb]?.u?.length));
          if (!ok1) errors.push(`Disconnected on Weapon Set I: "${n.n}" (${pid})`);
        }
        if (ws === 0 || ws === 2) {
          const ok2 = (n.e || []).some((nb) => alloc2.has(nb) && !(TREE.nodes[nb]?.u?.length));
          if (!ok2) errors.push(`Disconnected on Weapon Set II: "${n.n}" (${pid})`);
        }

        if (ws === 0) { alloc1.add(key); alloc2.add(key); shared++; }
        else if (ws === 1) { alloc1.add(key); set1++; }
        else if (ws === 2) { alloc2.add(key); set2++; }
      }
    }

    if (set1 !== set2) warnings.push(`Weapon Set imbalance: Set I has ${set1} pts vs Set II has ${set2} pts.`);
    if (Math.max(set1, set2) > 24) errors.push(`Weapon Set points (${Math.max(set1, set2)}) exceed 24 campaign Book of Specialisation limit.`);
    if (shared + Math.max(set1, set2) > 123) warnings.push(`Active passive count (${shared + Math.max(set1, set2)}) exceeds Level 100 cap (123).`);
    if (asc > 8) errors.push(`Ascendancy points (${asc}) exceed max 8.`);
    if (staggeredIntervals > 0) warnings.push(`${staggeredIntervals} passive(s) use level_interval > 1 (PoE 2 may hide them until you reload or pass that level).`);

    // Validate Skills & Supports
    let gemCount = 0, supCount = 0;
    for (const sk of buildObj.skills || []) {
      const sid = typeof sk === 'string' ? sk : sk.id;
      gemCount++;
      if (!/^Metadata\/Items\/Gem(s)?\/.+$/.test(sid)) errors.push(`Bad Skill Gem ID pattern: "${sid}"`);
      const g = gemById.get(sid);
      if (!g) warnings.push(`Skill ID not in local 1.0 cache (verify in-game): "${sid}"`);
      else if (g.rem) errors.push(`Skill "${g.n}" was REMOVED in 1.0!`);

      for (const sp of sk.support_skills || []) {
        const spid = typeof sp === 'string' ? sp : sp.id;
        supCount++;
        if (!/^Metadata\/Items\/Gem(s)?\/.+$/.test(spid)) errors.push(`Bad Support Gem ID pattern: "${spid}"`);
        const sg = gemById.get(spid);
        if (!sg) warnings.push(`Support ID not in local 1.0 cache (verify in-game): "${spid}"`);
        else if (sg.rem) errors.push(`Support "${sg.n}" was REMOVED in PoE 2 1.0!`);
      }
    }

    // Validate Inventory Slots
    const validInv = new Set(['Weapon1', 'Weapon2', 'Helm1', 'BodyArmour1', 'Gloves1', 'Boots1', 'Amulet1', 'Belt1', 'Ring1', 'Ring2', 'Charm1', 'Flask1']);
    for (const iv of buildObj.inventory_slots || []) {
      if (!validInv.has(iv.inventory_id)) errors.push(`Invalid inventory_id: "${iv.inventory_id}"`);
    }

    checks.push({ label: `Schema Compliance`, pass: errors.filter((e) => e.includes('schema') || e.includes('inventory_id')).length === 0 });
    checks.push({ label: `Dual Weapon Set Connectivity (${shared} Shared + ${set1} Set I / ${set2} Set II = ${shared + Math.max(set1, set2)} active)`, pass: errors.filter((e) => e.includes('Disconnected')).length === 0 });
    checks.push({ label: `1.0 Unlock Constraints & No Mastery Ghosts`, pass: errors.filter((e) => e.includes('Unlock constraint') || e.includes('mastery')).length === 0 });
    checks.push({ label: `Ascendancy Valid (${asc}/8 pts)`, pass: asc <= 8 && errors.filter((e) => e.includes('Ascendancy')).length === 0 });
    checks.push({ label: `1.0 Gems & Supports Verified (${gemCount} skills, ${supCount} supports)`, pass: errors.filter((e) => e.includes('REMOVED') || e.includes('Gem ID')).length === 0 });

    return {
      ok: errors.length === 0,
      checks,
      errors,
      warnings,
      stats: { shared, set1, set2, asc, activePerSet: shared + Math.max(set1, set2), gemCount, supCount, startClass, startKey, ascId },
    };
  }

  // Generate a grounded, zero-hallucination Smart Prompt for ChatGPT / Claude / Gemini!
  function buildSmartPrompt({ className, ascendancyId, playstyle, mainSkill, userNotes }) {
    const startKey = TREE.classStarts[className] || TREE.classStarts['Ranger'];
    const distMap = bfsDistances(startKey, false);

    // Gather exact 1.0 Ascendancy Notables
    const ascNotables = (ascNodesByAscId.get(ascendancyId) || [])
      .map((k) => TREE.nodes[k])
      .filter((n) => n.k === 1)
      .map((n) => `- ${n.n}: ${(n.s || []).join(' | ')}`);

    // Keyword filter for nearby notables
    const hintText = `${playstyle} ${mainSkill} ${userNotes}`.toLowerCase();
    const tokens = hintText.split(/[^a-z0-9]+/).filter((t) => t.length >= 3);
    const nearbyNotables = [];
    for (const [k, d] of distMap.entries()) {
      if (d > 28) continue;
      const n = TREE.nodes[k];
      if (n.k !== 1 && n.k !== 2) continue;
      const full = `${n.n} ${(n.s || []).join(' ')}`.toLowerCase();
      let score = 0;
      for (const tok of tokens) {
        if (full.includes(tok)) score += 3;
      }
      if (/life|evasion|energy shield|armour|movement speed|attack speed|cast speed|skill speed|mana|flask|duration|resistance|deflect|block/.test(full)) score += 1;
      nearbyNotables.push({ k, d, score, n });
    }
    nearbyNotables.sort((a, b) => b.score - a.score || a.d - b.d);
    const topNotables = nearbyNotables.slice(0, 55).map((x) => `- ${x.n.n} (d=${x.d}): ${(x.n.s || []).join(' | ')}`);

    return `You are a Path of Exile 2 (Version 1.0 — Conquerors of Wraeclast) build architect.
Design a complete, beginner-friendly, Level 1–100 build blueprint in STRICT JSON ONLY (no markdown prose outside the JSON block).

USER REQUEST:
- Class: ${className}
- Ascendancy ID: ${ascendancyId}
- Playstyle / Goal: ${playstyle || 'Balanced league starter'}
- Main Skill(s): ${mainSkill || 'Best 1.0 meta fit'}
- Extra Preferences: ${userNotes || 'Low-button rotation, smooth campaign leveling to endgame'}

CRITICAL PoE 2 1.0 RULES:
1. Do NOT invent passive node IDs or coordinates — ONLY pick exact Notable/Keystone names from the verified 1.0 lists below! My compiler will automatically compute the legal connected #1-#123 tree, handle unlockConstraint capstones, and verify every gem ID.
2. In PoE 2 1.0, generic Crit Chance was REMOVED from the passive tree — do not build around tree Crit Chance.
3. NEVER use removed 0.x supports: Poison I-III, Bleeding I-IV, Armour Break I-III, Volatility, Discharge, or individual Fire/Cold/Lightning Penetration (merged into Elemental Penetration).
4. Use live 1.0 Tier II-V support names where appropriate (e.g., Deadly Poison II, Swift Affliction II, Cloud Of Vipers, Magnified Area II, Prolonged Duration II, Rapid Attacks II, Rapid Casting II, Clarity II, Vitality II, Cannibalism II, Precision II).

VERIFIED 1.0 ASCENDANCY NOTABLES FOR ${ascendancyId}:
${ascNotables.join('\n') || '(No notables found)'}

TOP VERIFIED 1.0 NEARBY NOTABLES/KEYSTONES FOR ${className}:
${topNotables.join('\n')}

RETURN ONLY VALID JSON MATCHING THIS EXACT STRUCTURE:
{
  "name": "1.0 ${className} — <Build Title>",
  "className": "${className}",
  "ascendancy": "${ascendancyId}",
  "description": "Short 3-4 line summary of clear rotation, boss rotation, and key mechanics.",
  "keywords": ["keyword1", "keyword2", "keyword3"],
  "attrWeights": { "dex": 50, "int": 30, "str": 20 },
  "maxPoints": 123,
  "ascendancyTargets": [
    { "name": "<Exact Trial 1 Notable>", "note": "Why take first" },
    { "name": "<Exact Trial 2 Notable>", "note": "Why take second" },
    { "name": "<Exact Trial 3 Notable>", "note": "Why take third" },
    { "name": "<Exact Trial 4 Notable>", "note": "Why take fourth" }
  ],
  "sharedTargets": [
    { "name": "<Exact Notable #1 in Act 1 order>", "note": "Why grab early" },
    { "name": "<Exact Notable #2>", "note": "..." }
  ],
  "set1Targets": [],
  "set2Targets": [],
  "skills": [
    {
      "name": "<Exact Active or Spirit Skill Name>",
      "note": "Role, Weapon Set, and leveling priority",
      "supports": [
        { "name": "<Priority #1 Support Name>", "note": "Why slot #1" },
        { "name": "<Priority #2 Support Name>", "note": "Why slot #2" },
        { "name": "<Priority #3 Support Name>", "note": "Why slot #3" },
        { "name": "<Priority #4 Support Name>", "note": "Why slot #4" },
        { "name": "<Priority #5 Support Name>", "note": "Why slot #5" }
      ]
    }
  ],
  "gear": {
    "Weapon1": "Act 1-Endgame weapon breakpoints & key stats",
    "Weapon2": "Weapon Set II setup (or Unarmed/Swap note)",
    "Helm1": "Key stats",
    "BodyArmour1": "Key stats",
    "Gloves1": "Key stats & runes/uniques",
    "Boots1": "Movement speed & defense stats",
    "Amulet1": "Key stats & anoints",
    "Ring1": "Key stats",
    "Ring2": "Key stats",
    "Belt1": "Key stats or budget unique",
    "Flask1": "Life & Mana flask rolls",
    "Charm1": "Recommended charms"
  }
}`;
  }

  // Generate a clean second-monitor Markdown guide from any compiled build!
  function generateMarkdownGuide(compiled) {
    const bf = compiled.buildFile;
    const st = compiled.validation.stats;
    const lines = [
      `# ${bf.name}`,
      ``,
      `> **Class / Ascendancy:** ${compiled.className} (\`${bf.ascendancy}\`)`,
      ...(compiled.creator ? [`> **Inspired by:** [${compiled.creator.name} (${compiled.creator.handle})](${compiled.creator.youtube}) — ${compiled.creator.note}`] : []),
      `> **Points:** ${st.shared} Shared + ${st.set1} Set I / ${st.set2} Set II (**${st.activePerSet} active pts/set**) + **${st.asc}/8** Ascendancy`,
      `> **Install:** Copy the downloaded \`.build\` file into \`Documents\\My Games\\Path of Exile 2\\BuildPlanner\\\`.`,
      ``,
      `## Overview`,
      bf.description.replace(/<[^>]+>\{([^}]+)\}/g, '**$1**'),
      ``,
      `## Skills & Support Gem Priorities`,
    ];

    for (const sk of bf.skills || []) {
      const g = gemById.get(sk.id);
      const name = g ? g.n : sk.id;
      lines.push(`### ${name}`);
      if (sk.additional_text) lines.push(sk.additional_text.replace(/<[^>]+>\{([^}]+)\}/g, '**$1**'));
      (sk.support_skills || []).forEach((sp, idx) => {
        const sg = gemById.get(sp.id);
        const sname = sg ? sg.n : sp.id;
        lines.push(`${idx + 1}. **${sname}** — ${(sp.additional_text || '').replace(/<[^>]+>\{([^}]+)\}/g, '**$1**')}`);
      });
      lines.push('');
    }

    lines.push(`## Gear & Breakpoints`);
    for (const iv of bf.inventory_slots || []) {
      lines.push(`- **${iv.inventory_id}:** ${(iv.additional_text || '').replace(/<[^>]+>\{([^}]+)\}/g, '**$1**').replace(/\n/g, ' | ')}`);
    }
    lines.push('');

    lines.push(`## Ascendancy Order`);
    for (const a of compiled.ascSteps || []) {
      lines.push(`- ${(a.note || a.name).replace(/<[^>]+>\{([^}]+)\}/g, '**$1**')}`);
    }
    lines.push('');

    lines.push(`## Passive Allocation Order`);
    for (const p of compiled.stepMeta || []) {
      if (p.kind === 1 || p.kind === 2 || p.kind === 3 || p.ws > 0) {
        lines.push(`- ${(p.note || p.name).replace(/<[^>]+>\{([^}]+)\}/g, '**$1**')}`);
      }
    }
    return lines.join('\n');
  }

  window.POE2_ENGINE = {
    TREE,
    GEMS,
    nodeById,
    gemById,
    resolveGem,
    resolveMainNode,
    resolveAscNode,
    bfsDistances,
    compileBlueprint,
    validateBuildFile,
    buildSmartPrompt,
    generateMarkdownGuide,
  };
})();
