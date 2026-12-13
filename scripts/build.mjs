// Build entry: runs env validation (non-fatal) then `next build` with the same
// environment the old cross-env wrapper set. Kept in Node so it behaves
// identically on Windows cmd.exe and POSIX sh (no 2>/dev/null / cross-env).
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const nextBin = path.join(process.cwd(), 'node_modules', 'next', 'dist', 'bin', 'next');

const validate = spawnSync('tsx', ['scripts/validate-env.ts'], { stdio: 'inherit' });
if (validate.status !== 0) {
  console.warn('[build] env validation failed — continuing with build anyway');
}

const build = spawnSync(process.execPath, [nextBin, 'build'], { stdio: 'inherit' });
if (build.error) {
  console.error('[build] failed to start next:', build.error.message);
  process.exit(1);
}
process.exit(build.status === null ? 1 : build.status);