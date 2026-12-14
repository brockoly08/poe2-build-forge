# PoE 2 1.0 Build Forge (v1.1)

A free, open-source, zero-backend web app for generating, visualizing, and auditing annotated **Path of Exile 2 (v1.0.0 — Conquerors of Wraeclast)** in-game `.build` files (`Documents\My Games\Path of Exile 2\BuildPlanner\`).

**Live App:** https://brockoly08.github.io/poe2-build-forge/

> **For New Players:** This tool gives you a clean, numbered `#1`–`#123` passive tree and gem setup you can follow directly inside Path of Exile 2. We **highly recommend visiting the creators linked below** for deeper gameplay mechanics, endgame crafting, boss tips, and live patch updates!

---

## What's New in v1.1
- **7 Curated 1.0 Starters with Class Filters & Creator YouTube Credits:** Filter by `Ranger`, `Witch`, `Shadow`, `Duelist`, or `Warrior`, with direct YouTube links on every card and active build banner.
- **Act / Point Progression Scrubber (`#1` → `#123`):** Drag the slider or click Act 1–Endgame milestones to watch your passive path grow step-by-step on the tree.
- **Click-to-Customize Tree Canvas:** Click any Notable, Keystone, or Jewel Socket directly on the interactive passive tree to add or remove it and live re-route + re-number `#1`–`#123` (with 1-click Reset).
- **1-Click Shareable Build Links (`#b=...`):** Share any starter, customized tree, or AI-generated build with a single URL — zero backend or accounts required.
- **UTF-8 Encoding Cleanup:** Fixed character encoding across all data bundles and build descriptions so symbols (`—`, `•`, `–`) render cleanly everywhere.

---

## Featured PoE 2 1.0 Creators & Starter Templates

Each preset is a beginner-friendly starter template inspired by top Path of Exile 2 creators, verified against GGG's official `1.0.0` passive tree and live gem database:

| Build Starter | Class / Ascendancy | Playstyle | Inspired By | YouTube Channel |
| :--- | :--- | :--- | :--- | :--- |
| **Bow Poison (Gas Arrow + Acidic Concoction)** | Ranger — Pathfinder | Low-Button Poison DoT • Dual Weapon Sets | **Path of Evening** | [@PathofEvening](https://www.youtube.com/@PathofEvening) |
| **Chaos DoT (ED + Contagion + Dark Effigy)** | Witch — Lich | Beginner-Friendly 2-Button Spell DoT • High ES | **DEADRABB1T** | [@DEADR4BB1T](https://www.youtube.com/@DEADR4BB1T) |
| **Lightning Arrow + Lightning Rod** | Ranger — Deadeye | Ultra-Fast Ranged Bow Mapper | **Fubgun** | [@Fubgun](https://www.youtube.com/@Fubgun) |
| **Combo Traps (Concussive + Shrapnel + Frost)** | Shadow — Infiltrator | Active Burst Trapper + Freeze Control | **Fubgun** | [@Fubgun](https://www.youtube.com/@Fubgun) |
| **Poison Dagger (Viper Strike + Pestilent Volley)** | Shadow — Assassin | High-Ceiling Melee/Stealth Poison | **GuyThatDies** | [@GuyThatDies](https://www.youtube.com/@GuyThatDies) |
| **Bleed Cyclone (Cyclone + Perforate)** | Duelist — Master at Arms | Mobile Spin-to-Win Physical Bleed | **ronarray** | [@ronarray](https://www.youtube.com/@ronarray) |
| **Smith of Kitava Slams (Rolling Slam + Boneshatter)** | Warrior — Smith of Kitava | Ultra-Tanky HC-Safe Melee Slammer | **Zizaran** | [@Zizaran](https://www.youtube.com/@Zizaran) |

> **Are you a creator or want to suggest a 1.0 build?** Open an [Issue or Pull Request](https://github.com/brockoly08/poe2-build-forge/issues) to submit a build template, add/update your guide links, or request removal at any time.

---

## Core Engine Features
- **Zero-Hallucination 1.0.0 Engine:** Bundles GGG's official `1.0.0` passive tree (`4,987` allocatable nodes, `25` ascendancies) and `1,093` live `1.0` skill/support gems.
- **Hybrid AI Custom Build Generator (Free Copy/Paste + Optional BYOK Gemini API):** Pick any Class/Ascendancy/Skill → copy a grounded prompt pre-loaded with that class's real `1.0.0` Notables → paste the reply from ChatGPT, Claude, or Gemini → automatically routes a legal, connected `#1`–`#123` tree with DEX/INT/STR labels, `unlockConstraint` resolution, and verified `1.0` gem IDs.
- **`.build` File Auditor & Fixer:** Drag-and-drop any `.build` file to check for disconnected nodes, `mastery_*` ghosts, unmet `unlockConstraint` capstones (e.g., `Viridi's Boon`), removed 0.x supports, or hidden `level_interval` ranges (with 1-click `[1, 100]` fix).

## How to Use a Downloaded `.build` File in PoE 2
1. Click **Download `.build`** in the app.
2. Drop the file into `Documents\My Games\Path of Exile 2\BuildPlanner\`.
3. Open your Passive Tree in Path of Exile 2 → click **Build Planner** (top-left) → select your build!

## How to Run Locally or Host for Free
1. **Local / Offline:** Double-click `index.html` in any modern browser (uses zero-CORS JS data bundles — no server required!).
2. **Free Public Hosting:** Push this `poe2-build-forge` folder to a GitHub repo and enable **GitHub Pages** (or deploy to Cloudflare Pages / Netlify Drop / Vercel).

---

*Free community tool built for Path of Exile 2 (v1.0.0). Not affiliated with or endorsed by Grinding Gear Games.*
