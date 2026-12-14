# PoE 2 1.0 Build Forge

A zero-backend, offline-ready web app for generating, visualizing, and auditing annotated **Path of Exile 2 (v1.0.0 — Conquerors of Wraeclast)** in-game `.build` files (`Documents\My Games\Path of Exile 2\BuildPlanner\`).

## Features
- **Zero-Hallucination 1.0.0 Engine:** Bundles GGG's official `1.0.0` passive tree (`4,987` allocatable nodes, `25` ascendancies) and `1,093` live `1.0` skill/support gems.
- **4 Curated 1.0 Starters:** Pathfinder Bow Poison (`Gas Arrow` + `Acidic Concoction` with 14 paired Weapon Set I/II swap points), Beginner-Friendly Lich (`Essence Drain` + `Contagion` + `Dark Effigy`), Deadeye Bow (`Lightning Arrow` + `Lightning Rod`), and Duelist Master at Arms (`Bleed Cyclone`).
- **Hybrid AI Custom Build Generator (Free Copy/Paste + Optional BYOK Gemini API):** Pick any Class/Ascendancy/Skill → copy a grounded prompt pre-loaded with that class's real `1.0.0` Notables → paste the reply from ChatGPT, Claude, or Gemini → automatically routes a legal, connected `#1`–`#123` tree with DEX/INT/STR labels, `unlockConstraint` resolution, and verified `1.0` gem IDs.
- **`.build` File Auditor & Fixer:** Drag-and-drop any `.build` file to check for disconnected nodes, `mastery_*` ghosts, unmet `unlockConstraint` capstones (e.g., `Viridi's Boon`), removed 0.x supports, or hidden `level_interval` ranges (with 1-click `[1, 100]` fix).

## How to Run or Host for Free
1. **Local / Offline:** Just double-click `index.html` in any modern browser (uses zero-CORS JS data bundles — no server required!).
2. **Free Public Hosting:** Push this entire `poe2-build-forge` folder to a GitHub repo and enable **GitHub Pages** (or drag-and-drop the folder into **Cloudflare Pages** / **Netlify Drop** / **Vercel**).
