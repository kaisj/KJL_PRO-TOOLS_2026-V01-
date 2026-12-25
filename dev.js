import { spawn, execSync } from 'child_process';
import fs from 'fs';
import net from 'net';
import path from 'path';

console.log('--- STARTING AUTOCAD BACKEND (FLASK) & FRONTEND (VITE) ---');

const isWin = process.platform === 'win32';
const pythonCmd = isWin ? 'python' : 'python3';
const backendPort = Number(process.env.KJL_BACKEND_PORT || process.env.KJL_PORT || 5000);
const frontendPort = Number(process.env.KJL_FRONTEND_PORT || 3000);
const pydepsDir = path.resolve('./.pydeps_linux');

const pythonEnv = {
  ...process.env,
  PYTHONUNBUFFERED: '1',
  PYTHONIOENCODING: 'utf-8',
  PYTHONUTF8: '1',
};

if (!isWin && fs.existsSync(pydepsDir)) {
  pythonEnv.PYTHONPATH = pythonEnv.PYTHONPATH
    ? `${pydepsDir}:${pythonEnv.PYTHONPATH}`
    : pydepsDir;
}

const logStream = fs.createWriteStream('./flask.log', { flags: 'w' });
let flaskProcess = null;
let aiServerProcess = null;
let viteProcess = null;
let tailwindProcess = null;

function cleanupBackendPort() {
  try {
    if (isWin) {
      // Free a stale backend listener on the configured local API port.
      const out = execSync('netstat -ano -p tcp', { encoding: 'utf8' });
      const pids = new Set();
      const backendPortPattern = new RegExp(`(?:127\\.0\\.0\\.1|0\\.0\\.0\\.0):${backendPort}\\s+.*LISTENING`, 'i');
      for (const line of out.split('\n')) {
        if (!backendPortPattern.test(line)) continue;
        const pid = line.trim().split(/\s+/).pop();
        if (pid && /^\d+$/.test(pid) && pid !== String(process.pid)) pids.add(pid);
      }
      for (const pid of pids) {
        try { execSync(`taskkill /PID ${pid} /F /T`, { stdio: 'ignore' }); } catch {}
      }
      if (pids.size) console.log(`[Flask] Libéré le port ${backendPort} (PID: ${[...pids].join(', ')})`);
    } else {
      execSync('pkill -f "main_interface\\.py" || true', { stdio: 'ignore' });
    }
  } catch {}
}

function hasPythonDeps() {
  try {
    execSync(
      `${pythonCmd} -c "import flask, flask_cors, waitress, openpyxl, pypdf, docx, PIL"`,
      {
        env: pythonEnv,
        stdio: 'ignore',
      }
    );
    return true;
  } catch {
    return false;
  }
}

function waitForPort(port, host = '127.0.0.1', timeoutMs = 15000) {
  return new Promise((resolve) => {
    const start = Date.now();
    const check = () => {
      const socket = net.createConnection({ port, host });
      socket.once('connect', () => {
        socket.destroy();
        resolve(true);
      });
      socket.once('error', () => {
        socket.destroy();
        if (Date.now() - start >= timeoutMs) {
          resolve(false);
        } else {
          setTimeout(check, 100);
        }
      });
    };
    check();
  });
}

function launchFlask() {
  cleanupBackendPort();
  console.log(`[Flask] Spawning Python CAD bridge: ${pythonCmd} -u main_interface.py`);
  const proc = spawn(pythonCmd, ['-u', 'main_interface.py'], {
    env: { ...pythonEnv, KJL_PORT: String(backendPort) },
  });

  if (proc.stdout) {
    proc.stdout.on('data', (data) => {
      logStream.write(data);
      process.stdout.write(`[Flask] ${data}`);
    });
  }

  if (proc.stderr) {
    proc.stderr.on('data', (data) => {
      logStream.write(data);
      process.stderr.write(`[Flask ERR] ${data}`);
    });
  }

  proc.on('close', (code) => {
    console.log(`[Flask] Process exited with code ${code}`);
  });

  proc.on('error', (err) => {
    console.error('[Flask] Failed to spawn python process:', err);
    if (pythonCmd !== 'python') {
      console.log('[Flask] Trying fallback "python" executable...');
      spawn('python', ['-u', 'main_interface.py'], { env: pythonEnv });
    }
  });

  flaskProcess = proc;
  return proc;
}

function launchAiServer() {
  if (aiServerProcess) return aiServerProcess;
  const aiEntry = path.resolve('./workflowAiServer.ts');
  if (!fs.existsSync(aiEntry)) return null;
  const tsxEntry = path.resolve('./node_modules/tsx/dist/cli.mjs');
  if (!fs.existsSync(tsxEntry)) {
    console.warn('[WorkflowAI] Dépendance tsx introuvable (exécutez « npm install »). Service IA non démarré.');
    return null;
  }
  console.log('[WorkflowAI] Spawning Gemini NLP service on port 5001...');
  const proc = spawn(process.execPath, [tsxEntry, aiEntry], {
    stdio: 'inherit',
    env: { ...process.env, KJL_AI_PORT: '5001' },
  });
  proc.on('error', (err) => {
    console.error('[WorkflowAI] Failed to spawn AI server:', err);
  });
  proc.on('close', (code) => {
    if (!isShuttingDown) {
      console.log(`[WorkflowAI] Process exited with code ${code}`);
    }
  });
  aiServerProcess = proc;
  return proc;
}

function canConnect(port, host) {
  return new Promise((resolve) => {
    const sock = net.connect({ port, host });
    const done = (ok) => {
      sock.destroy();
      resolve(ok);
    };
    sock.setTimeout(400, () => done(false));
    sock.once('connect', () => done(true));
    sock.once('error', () => done(false));
  });
}

async function isPortFree(port) {
  const bindable = await new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => srv.close(() => resolve(true)));
    srv.listen(port, '0.0.0.0');
  });
  if (!bindable) return false;
  // Windows allows 0.0.0.0 to bind while another app listens on 127.0.0.1: same port.
  if (await canConnect(port, '127.0.0.1')) return false;
  if (await canConnect(port, '::1')) return false;
  return true;
}

async function findFreePort(startPort = 3000, maxTries = 30) {
  for (let port = startPort; port < startPort + maxTries; port++) {
    if (await isPortFree(port)) return port;
  }
  return startPort;
}

async function launchVite() {
  if (viteProcess) return;
  const port = await findFreePort(3000);
  if (port !== 3000) {
    console.log(`[Vite] Port 3000 occupé — le frontend bascule sur le port ${port}.`);
  }
  const viteEntry = path.resolve('./node_modules/vite/bin/vite.js');
  const hasLocalVite = fs.existsSync(viteEntry);
  const viteCmd = hasLocalVite ? process.execPath : (isWin ? 'npx.cmd' : 'npx');
  const viteHost = process.env.KJL_LAN === '1' ? '0.0.0.0' : '127.0.0.1';
  const viteArgs = hasLocalVite
    ? [viteEntry, '--host', viteHost, '--port', String(port)]
    : ['vite', '--host', viteHost, '--port', String(port)];

  console.log(`[Vite] Spawning frontend server: ${viteCmd} ${viteArgs.join(' ')}`);
  viteProcess = spawn(viteCmd, viteArgs, {
    stdio: 'inherit',
    shell: !hasLocalVite && isWin,
    env: { ...process.env, PORT: String(port) },
  });

  viteProcess.on('error', (err) => {
    console.error('[Vite] Failed to spawn Vite process:', err);
  });
}

function waitForFile(filePath, timeoutMs = 15000) {
  return new Promise((resolve) => {
    const start = Date.now();
    const check = () => {
      if (fs.existsSync(filePath)) {
        resolve(true);
      } else if (Date.now() - start >= timeoutMs) {
        resolve(false);
      } else {
        setTimeout(check, 100);
      }
    };
    check();
  });
}

function runTailwindBuildOnce(tailwindEntry, inputPath, tempOutputPath) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [
      tailwindEntry,
      '-i', inputPath,
      '-o', tempOutputPath,
    ], { stdio: 'inherit', env: process.env });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Tailwind CSS a échoué (code ${code}).`));
    });
  });
}

function replaceFileAtomically(tempPath, targetPath) {
  try {
    fs.renameSync(tempPath, targetPath);
  } catch {
    fs.copyFileSync(tempPath, targetPath);
    try { fs.rmSync(tempPath, { force: true }); } catch {}
  }
}

async function launchTailwind() {
  const tailwindEntry = path.resolve('./node_modules/@tailwindcss/cli/dist/index.mjs');
  const inputPath = path.resolve('./tailwind.input.css');
  const outputPath = path.resolve('./tailwind.generated.css');
  if (!fs.existsSync(inputPath)) {
    throw new Error(`Fichier introuvable : ${inputPath}. Vérifiez que le projet a été extrait complètement.`);
  }
  if (!fs.existsSync(tailwindEntry)) {
    throw new Error(
      'Dépendance @tailwindcss/cli introuvable dans node_modules. Exécutez « npm install » dans ce dossier puis relancez « npm run dev ».'
    );
  }

  // Build to a temp file and atomically replace so Vite/HMR never sees a missing stylesheet.
  const cacheDir = path.resolve('./.kjl_cache');
  fs.mkdirSync(cacheDir, { recursive: true });
  const tempOutputPath = path.join(cacheDir, `tailwind.generated.${process.pid}.css`);
  console.log('[Tailwind] Generating utility CSS and watching source files...');
  try {
    await runTailwindBuildOnce(tailwindEntry, inputPath, tempOutputPath);
    if (fs.existsSync(tempOutputPath)) {
      replaceFileAtomically(tempOutputPath, outputPath);
    }
  } catch (err) {
    try { fs.rmSync(tempOutputPath, { force: true }); } catch {}
    if (!fs.existsSync(outputPath)) throw err;
    console.warn('[Tailwind] Initial build warning (keeping existing stylesheet):', err?.message || err);
  }

  tailwindProcess = spawn(process.execPath, [
    tailwindEntry,
    '-i', inputPath,
    '-o', outputPath,
    '--watch',
  ], { stdio: 'inherit', env: process.env });
  tailwindProcess.on('error', (err) => {
    console.error('[Tailwind] Failed to start Tailwind CLI:', err);
  });

  const ready = await waitForFile(outputPath);
  if (!ready) throw new Error('Tailwind CSS n’a pas été généré avant le démarrage de Vite.');
}

function installDepsAndLaunchFlask() {
  return new Promise((resolve) => {
    console.log('[Flask] Python dependencies missing. Installing...');
    const linuxInstallCmd = [
      `rm -rf "${pydepsDir}";`,
      'if python3 -m pip --version >/dev/null 2>&1; then',
      `  python3 -m pip install --no-cache-dir --target="${pydepsDir}" -r requirements.txt;`,
      'elif command -v pip3 >/dev/null 2>&1; then',
      `  pip3 install --no-cache-dir --target="${pydepsDir}" -r requirements.txt || pip3 install --break-system-packages -r requirements.txt;`,
      'else',
      '  python3 -c "import urllib.request; urllib.request.urlretrieve(\'https://bootstrap.pypa.io/pip/pip.pyz\', \'/tmp/pip.pyz\')"',
      `  && python3 /tmp/pip.pyz install --no-cache-dir --target="${pydepsDir}" -r requirements.txt`,
      '  && rm -f /tmp/pip.pyz;',
      'fi',
    ].join(' ');
    const installer = isWin
      ? spawn(pythonCmd, ['-m', 'pip', 'install', '-r', 'requirements.txt'], { stdio: 'inherit' })
      : spawn(linuxInstallCmd, { shell: true, stdio: 'inherit' });
    installer.on('error', (err) => {
      console.error('[Flask] Failed to run pip installer:', err);
      resolve(false);
    });
    installer.on('close', async (code) => {
      if (code === 0) {
        if (!isWin && fs.existsSync(pydepsDir)) {
          pythonEnv.PYTHONPATH = pythonEnv.PYTHONPATH
            ? `${pydepsDir}:${pythonEnv.PYTHONPATH}`
            : pydepsDir;
        }
        launchFlask();
        await waitForPort(backendPort, '127.0.0.1', 15000);
        resolve(true);
      } else {
        console.error(`[Flask] Pip install exited with code ${code}.`);
        resolve(false);
      }
    });
  });
}

const FLASK_RESTART_DEBOUNCE_MS = 500;
const FLASK_RESTART_COOLDOWN_MS = 2000;
const FLASK_RESTART_SPAWN_DELAY_MS = 400;
const MAX_WATCH_REASON_LENGTH = 160;

let isShuttingDown = false;
let flaskRestartTimer = null;
let flaskRestartInProgress = false;
let flaskRestartPendingReason = null;
let lastFlaskRestartAt = 0;
let backendWatcher = null;
let watchedBackendDir = '';
let watchedBackendRealDir = '';

function sanitizeWatchReason(value) {
  const cleaned = String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_WATCH_REASON_LENGTH);
  return cleaned || 'fichier inconnu';
}

function scheduleFlaskRestart(reason) {
  if (isShuttingDown) return;
  flaskRestartPendingReason = sanitizeWatchReason(reason);
  if (flaskRestartInProgress) return;
  const elapsed = Date.now() - lastFlaskRestartAt;
  const waitMs = Math.max(FLASK_RESTART_DEBOUNCE_MS, FLASK_RESTART_COOLDOWN_MS - elapsed);
  if (flaskRestartTimer) clearTimeout(flaskRestartTimer);
  flaskRestartTimer = setTimeout(() => {
    flaskRestartTimer = null;
    const pendingReason = flaskRestartPendingReason || reason;
    flaskRestartPendingReason = null;
    restartFlask(pendingReason);
  }, waitMs);
}

function restartFlask(reason) {
  if (isShuttingDown) return;
  flaskRestartInProgress = true;
  lastFlaskRestartAt = Date.now();
  const safeReason = sanitizeWatchReason(reason);
  console.log(`[Flask] Changement détecté (${safeReason}). Redémarrage du serveur Python...`);
  try {
    if (flaskProcess && !flaskProcess.killed) {
      flaskProcess.kill('SIGTERM');
    }
  } catch {}
  setTimeout(() => {
    if (!isShuttingDown) {
      launchFlask();
    }
    flaskRestartInProgress = false;
    if (!isShuttingDown && flaskRestartPendingReason) {
      scheduleFlaskRestart(flaskRestartPendingReason);
    }
  }, FLASK_RESTART_SPAWN_DELAY_MS);
}

function resolveSafeBackendPythonPath(filename) {
  if (typeof filename !== 'string' || !filename || filename.length > 1024) return null;
  if (/[\u0000-\u001f\u007f]/.test(filename)) return null;

  const relative = filename.replace(/\\/g, '/');
  if (relative.startsWith('/') || /^[A-Za-z]:/.test(relative)) return null;

  const segments = relative.split('/');
  if (segments.length === 0 || segments.length > 64) return null;
  if (segments.some((segment) => !segment || segment === '.' || segment === '..' || segment.startsWith('.') || segment.includes(':'))) {
    return null;
  }
  if (segments.includes('__pycache__')) return null;
  if (!relative.endsWith('.py')) return null;

  const target = path.resolve(watchedBackendDir, ...segments);
  const relToRoot = path.relative(watchedBackendDir, target);
  if (!relToRoot || relToRoot.startsWith('..') || path.isAbsolute(relToRoot)) return null;

  let existingPath = target;
  let stat = null;
  try {
    stat = fs.lstatSync(target);
  } catch {
    existingPath = path.dirname(target);
  }
  if (stat) {
    if (stat.isSymbolicLink() || !stat.isFile()) return null;
  } else {
    try {
      const parentStat = fs.lstatSync(existingPath);
      if (parentStat.isSymbolicLink() || !parentStat.isDirectory()) return null;
    } catch {
      return null;
    }
  }

  try {
    const realPath = fs.realpathSync(existingPath);
    const relReal = path.relative(watchedBackendRealDir, realPath);
    if (relReal.startsWith('..') || path.isAbsolute(relReal)) return null;
  } catch {
    return null;
  }

  return segments.join('/');
}

function watchPythonBackend() {
  const filesToWatch = ['main_interface.py', 'cad_plugin_client.py', 'preview_cache.py'];
  for (const file of filesToWatch) {
    const fullPath = path.resolve(file);
    if (!fs.existsSync(fullPath)) continue;
    fs.watchFile(fullPath, { interval: 1000 }, (curr, prev) => {
      if (curr.mtimeMs !== prev.mtimeMs) {
        scheduleFlaskRestart(file);
      }
    });
  }

  watchedBackendDir = path.resolve('./backend');
  if (!fs.existsSync(watchedBackendDir)) return;
  try {
    watchedBackendRealDir = fs.realpathSync(watchedBackendDir);
  } catch {
    return;
  }
  try {
    const watcher = fs.watch(watchedBackendDir, { recursive: true }, (_eventType, filename) => {
      const safeRelative = resolveSafeBackendPythonPath(filename);
      if (!safeRelative) return;
      scheduleFlaskRestart(`backend/${safeRelative}`);
    });
    backendWatcher = watcher;
    watcher.on('error', (err) => {
      console.warn(`[Flask] Surveillance de backend/ interrompue : ${sanitizeWatchReason(err?.message || err)}`);
      try { watcher.close(); } catch {}
      if (backendWatcher === watcher) backendWatcher = null;
    });
  } catch (err) {
    console.warn(`[Flask] Surveillance récursive de backend/ indisponible : ${sanitizeWatchReason(err?.message || err)}`);
  }
}

function verifyFrontendPrerequisites() {
  const missing = [];
  if (!fs.existsSync(path.resolve('./node_modules/@tailwindcss/cli/dist/index.mjs'))) {
    missing.push('@tailwindcss/cli');
  }
  if (!fs.existsSync(path.resolve('./node_modules/vite/bin/vite.js'))) {
    missing.push('vite');
  }
  if (!fs.existsSync(path.resolve('./tailwind.input.css'))) {
    console.error('[Startup] Fichier manquant : tailwind.input.css.');
    process.exit(1);
  }
  if (missing.length > 0) {
    console.error(
      `[Startup] Dépendances Node manquantes (${missing.join(', ')}). Exécutez d'abord :\n  npm install\npuis relancez :\n  npm run dev`
    );
    process.exit(1);
  }
}

verifyFrontendPrerequisites();
launchAiServer();

if (hasPythonDeps()) {
  launchFlask();
  watchPythonBackend();
  await Promise.all([
    waitForPort(backendPort, '127.0.0.1', 15000),
    waitForPort(5001, '127.0.0.1', 5000),
  ]);
  await launchTailwind();
  await launchVite();
} else {
  await installDepsAndLaunchFlask();
  watchPythonBackend();
  await waitForPort(5001, '127.0.0.1', 5000);
  await launchTailwind();
  await launchVite();
}

const cleanup = () => {
  isShuttingDown = true;
  console.log('Cleaning up dev processes...');
  if (flaskRestartTimer) {
    clearTimeout(flaskRestartTimer);
    flaskRestartTimer = null;
  }
  flaskRestartPendingReason = null;
  for (const file of ['main_interface.py', 'cad_plugin_client.py', 'preview_cache.py']) {
    try { fs.unwatchFile(path.resolve(file)); } catch {}
  }
  try {
    if (backendWatcher) {
      backendWatcher.close();
      backendWatcher = null;
    }
  } catch {}
  try {
    if (flaskProcess) flaskProcess.kill('SIGINT');
  } catch {}
  try {
    if (aiServerProcess) aiServerProcess.kill('SIGINT');
  } catch {}
  try {
    if (viteProcess) viteProcess.kill('SIGINT');
  } catch {}
  try {
    if (tailwindProcess) tailwindProcess.kill('SIGINT');
  } catch {}
};

process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);
process.on('exit', cleanup);
