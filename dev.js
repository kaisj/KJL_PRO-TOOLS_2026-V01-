import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';

console.log('--- STARTING AUTOCAD BACKEND (FLASK) & FRONTEND (VITE) ---');

// 1. Immediately launch Vite on port 3000 so the dev server starts without any blocking delay
const viteBin = path.resolve('./node_modules/.bin/vite');
const viteCmd = fs.existsSync(viteBin) ? viteBin : 'npx';
const viteArgs = fs.existsSync(viteBin) ? ['--host', '0.0.0.0', '--port', '3000'] : ['vite', '--host', '0.0.0.0', '--port', '3000'];

console.log(`[Vite] Spawning frontend server: ${viteCmd} ${viteArgs.join(' ')}`);
const vite = spawn(viteCmd, viteArgs, {
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, PORT: '3000' }
});

vite.on('error', (err) => {
  console.error('[Vite] Failed to spawn Vite process:', err);
});

// 2. Concurrently launch Flask in non-blocking fashion
const pythonCmd = process.platform === 'win32' ? 'python' : 'python3';
const logStream = fs.createWriteStream('./flask.log', { flags: 'a' });

function launchFlask() {

  console.log(`[Flask] Spawning Python CAD bridge: ${pythonCmd} -u main_interface.py`);
  const flask = spawn(pythonCmd, ['-u', 'main_interface.py'], {
    shell: true,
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
    if (pythonCmd !== 'python') {
      console.log('[Flask] Trying fallback "python" executable...');
      spawn('python', ['-u', 'main_interface.py'], { shell: true });
    }
  });

  return flask;
}

const flask = launchFlask();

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
