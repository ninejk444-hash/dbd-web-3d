import { spawn } from 'node:child_process';

const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

console.log('[Ashes Before Dawn] Starting Authoritative Multiplayer Server (:3001) + Vite Client (:5174)...');

const children = [
  spawn(npmCmd, ['run', 'server:watch'], { stdio: 'inherit', shell: isWin }),
  spawn(npmCmd, ['run', 'dev'], { stdio: 'inherit', shell: isWin }),
];

let exiting = false;
function cleanup(code = 0) {
  if (exiting) return;
  exiting = true;
  for (const child of children) {
    if (!child.killed) {
      child.kill('SIGTERM');
    }
  }
  process.exit(code);
}

for (const child of children) {
  child.on('exit', (code) => {
    if (!exiting && code && code !== 0) {
      cleanup(code);
    }
  });
}

process.on('SIGINT', () => cleanup(0));
process.on('SIGTERM', () => cleanup(0));
