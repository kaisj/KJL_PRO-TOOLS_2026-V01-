import { spawn, spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import http from 'http';

console.log('--- STARTING AUTOCAD BACKEND (FLASK) & FRONTEND (VITE) ---');

const viteCli = path.resolve('./node_modules/vite/bin/vite.js');
const viteArgs = [viteCli, '--host', '0.0.0.0', '--port', '3000'];

console.log(`[Vite] Spawning frontend server: ${process.execPath} ${viteArgs.join(' ')}`);
const vite = spawn(process.execPath, viteArgs, {
  stdio: 'inherit',
  env: { ...process.env, PORT: '3000' }
});

vite.on('error', (err) => {
  console.error('[Vite] Failed to spawn Vite process:', err);
});

const pythonCandidates = process.platform === 'win32'
  ? [
      process.env.VIRTUAL_ENV ? path.join(process.env.VIRTUAL_ENV, 'Scripts', 'python.exe') : null,
      path.resolve('./.venv312/Scripts/python.exe'),
      path.resolve('./.venv/Scripts/python.exe'),
      'C:\\Python312\\python.exe',
      'C:\\Python311\\python.exe',
      'python',
    ].filter(Boolean)
  : [
      process.env.VIRTUAL_ENV ? path.join(process.env.VIRTUAL_ENV, 'bin', 'python') : null,
      path.resolve('./.venv312/bin/python'),
      path.resolve('./.venv/bin/python'),
      'python3',
      'python',
    ].filter(Boolean);

function pythonHasDependencies(candidate) {
  if (path.isAbsolute(candidate) && !fs.existsSync(candidate)) {
    return false;
  }

  const check = spawnSync(candidate, ['-c', 'import flask, flask_cors, waitress'], {
    stdio: 'ignore',
  });

  return check.status === 0;
}

let pythonCmd = pythonCandidates.find(pythonHasDependencies);

if (!pythonCmd) {
  const activeVenvPython = process.env.VIRTUAL_ENV
    ? path.join(process.env.VIRTUAL_ENV, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
    : null;
  const localVenvPython = path.resolve(
    process.platform === 'win32' ? './.venv/Scripts/python.exe' : './.venv/bin/python'
  );
  const installPython = activeVenvPython && fs.existsSync(activeVenvPython)
    ? activeVenvPython
    : fs.existsSync(localVenvPython)
      ? localVenvPython
      : null;

  if (installPython) {
    console.log(`[Flask] Installation des dependances Python dans ${installPython}...`);
    const install = spawnSync(installPython, ['-m', 'pip', 'install', '-r', 'requirements.txt'], {
      stdio: 'inherit',
    });

    if (install.status === 0 && pythonHasDependencies(installPython)) {
      pythonCmd = installPython;
    }
  }
}

if (!pythonCmd) {
  console.error('[Flask] Aucun interpreteur Python disponible.');
  process.exit(1);
}

const logStream = fs.createWriteStream('./flask.log', { flags: 'a' });

function launchFlask() {

  console.log(`[Flask] Spawning Python CAD bridge: ${pythonCmd} -u main_interface.py`);
  const flask = spawn(pythonCmd, ['-u', 'main_interface.py'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PYTHONUNBUFFERED: '1' }
  });

  if (flask.stdout) {
    flask.stdout.on('data', (data) => {
      logStream.write(data);
      process.stdout.write(`[Flask] ${data}`);
    });
  }

  if (flask.stderr) {
    flask.stderr.on('data', (data) => {
      logStream.write(data);
      process.stderr.write(`[Flask ERR] ${data}`);
    });
  }

  flask.on('close', (code) => {
    console.log(`[Flask] Process exited with code ${code}`);
  });

  flask.on('error', (err) => {
    console.error('[Flask] Failed to spawn python process:', err);
  });

  return flask;
}

const flask = launchFlask();

function waitForFlask(attempt = 1) {
  const request = http.get('http://127.0.0.1:5000/api/health', (response) => {
    response.resume();
    if (response.statusCode === 200) {
      console.log('[Flask] Backend ready at http://127.0.0.1:5000');
      return;
    }
    retryFlask(attempt);
  });

  request.on('error', () => retryFlask(attempt));
  request.setTimeout(2000, () => request.destroy());
}

function retryFlask(attempt) {
  if (attempt >= 30) {
    console.error('[Flask] Backend did not become ready on port 5000.');
    return;
  }
  setTimeout(() => waitForFlask(attempt + 1), 500);
}

waitForFlask();

// Clean up child processes on exit
const cleanup = () => {
  console.log('Cleaning up dev processes...');
  try {
    flask.kill('SIGINT');
  } catch (e) {}
  try {
    vite.kill('SIGINT');
  } catch (e) {}
};

process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);
process.on('exit', cleanup);
