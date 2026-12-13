import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const cwd = new URL('.', import.meta.url);
if (!existsSync(new URL('node_modules/@opentui/react/package.json', cwd))) {
  execFileSync(process.execPath, [process.env.npm_execpath, 'ci', '--no-fund', '--no-audit'], {
    cwd,
    stdio: 'inherit',
  });
}
