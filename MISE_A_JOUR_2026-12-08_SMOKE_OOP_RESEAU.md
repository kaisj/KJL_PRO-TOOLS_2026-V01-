# Mise à jour (points 3 / 4 / 5)

Date : 2026-12-08  
Branche cible : `main` (repo GitHub `kaisj/KJL_PRO-TOOLS_2026-V01-`)

## Fait (3 / 4 / 5)

### 3) Smoke-check reproductible (local/CI)
- Ajouté `scripts/smoke-check.ps1` (PowerShell) :
  - `python -m py_compile main_interface.py cad_plugin_client.py preview_cache.py connection-test.py`
  - `node --check dev.js`
  - `tsc --noEmit`
  - `npm run build` (sauf `-SkipBuild`)
  - démarre le backend Flask, attend `/api/health`, puis lance `connection-test.py`, puis stoppe le backend
- Ajouté les scripts npm :
  - `npm run smoke`
  - `npm run smoke:quick` (`-SkipBuild`)

### 4) Architecture OOP / découpage (fait de manière sûre, sans changement de comportement)
- Ajouté le package `cad_backend/` (OOP, domaine backend) :
  - `cad_backend/logger.py` → `CADLogger`
  - `cad_backend/library_store.py` → `LibraryStore` (config/librairie, JSON, scan/indexation, helpers)
  - `cad_backend/bridge_service.py` → `BridgeService` (proxy plugin + état watchdog/snapshot)
  - `cad_backend/__init__.py`
- `main_interface.py` refactoré pour utiliser ces classes (imports + instances) et ajout d’une classe `BridgeServer` pour le bootstrap/serve (même host/port/comportement).
- **Important (honnêteté)** : ce n’est pas encore un découpage complet de `main_interface.py` en blueprints/routes par domaine, ni un découpage des gros composants TS/C# (fichiers très volumineux). Je n’ai pas fait ce refactor massif maintenant pour éviter une régression fonctionnelle sans tests automatisés. La base OOP est en place pour continuer le split par domaine (library/routes CAD/watchdog/etc.) en étapes sûres.

### 5) Exposition réseau / modèle de confiance (confirmé + documenté)
- Confirmé dans le code :
  - Flask bind par défaut `127.0.0.1:5000` (`KJL_HOST` pour override explicite) — `main_interface.py`.
  - Vite lancé en `--host 0.0.0.0 --port 3000` (LAN) avec proxy `/api` vers Flask local — `dev.js` / `vite.config.ts`.
  - Bridge plugin AutoCAD en loopback `127.0.0.1` (ports 5055+).
- Documenté dans `README.md` (section “Network / trust model (local tool)”) : API locale = surface de confiance (pas d’auth), ne pas exposer à un réseau/utilisateurs non fiables.

## Vérifications exécutées (réelles)

- `python -m py_compile ...` (backend + `cad_backend`) : **OK**
- `node --check dev.js` : **OK** (fait aussi via smoke)
- `npx tsc -p tsconfig.json --noEmit` : **OK**
- `npm run build` (frontend/interface) : **OK** (build Vite réussi; warning chunk size non bloquant)
- Backend boot + health + diagnostic : **OK**
  - `/api/health` a répondu `200` (backend démarré)
  - `python connection-test.py` : **9/9 PASS, 0 FAIL** (plugin AutoCAD détecté, bridge in-process OK, dessin actif lu)
- Smoke script : **OK**
  - `powershell -ExecutionPolicy Bypass -File ./scripts/smoke-check.ps1 -SkipBuild` → `SMOKE CHECK PASSED`

Note : un premier `npm run build` a échoué après ajout de fichiers avec BOM UTF-8 (PostCSS/JSON parse) ; les encodages ont été corrigés (UTF-8 sans BOM) et le build repasse.

## Fichiers modifiés/ajoutés (non commités ici)

- `scripts/smoke-check.ps1` (nouveau)
- `cad_backend/__init__.py`, `cad_backend/logger.py`, `cad_backend/library_store.py`, `cad_backend/bridge_service.py` (nouveaux)
- `main_interface.py` (intégration OOP/BridgeServer)
- `package.json` (scripts `smoke`, `smoke:quick`)
- `README.md` (run local + smoke + trust model)

## Action requise (avant push)

Merci de tester de ton côté :

1. `npm run dev` (UI + backend)
2. (optionnel) `npm run smoke`
3. Vérifier dans l’UI la connexion AutoCAD / actions principales que tu utilises

Si tout est bon de ton côté, répondre “ok pour push” (et préciser si je dois pousser **uniquement ces fichiers** sur `main`). Le push doit être fait depuis un clone propre du repo GitHub (ce dossier n’est pas un repo git) sans embarquer `node_modules/obj/__pycache__`.
