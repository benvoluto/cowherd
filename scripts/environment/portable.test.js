import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./portable.mjs', import.meta.url));

test('portable install keeps existing Pi settings and previews before changing Zsh', (context) => {
  const home = mkdtempSync(join(tmpdir(), 'followups-portable-'));
  context.after(() => rmSync(home, { recursive: true, force: true }));
  const env = { HOME: home, XDG_CONFIG_HOME: join(home, 'config'), PATH: process.env.PATH };
  const profile = join(env.XDG_CONFIG_HOME, 'followups', 'pi-agent');
  const existing = join(home, '.pi', 'agent', 'settings.json');
  mkdirSync(join(home, '.pi', 'agent'), { recursive: true });
  writeFileSync(existing, '{"keep":true}');
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { env, encoding: 'utf8' });
  assert.equal(run('--zsh').status, 0);
  assert.equal(existsSync(profile), false);
  assert.equal(existsSync(join(home, '.zshrc')), false);
  assert.equal(run('--apply', '--litellm-url', 'http://example.com/v1', '--model', 'test').status, 1);
  assert.equal(existsSync(profile), false);
  assert.equal(run('--apply', '--zsh', '--litellm-url', 'https://example.com/v1', '--model', 'test').status, 0);
  assert.equal(readFileSync(existing, 'utf8'), '{"keep":true}');
  assert.match(readFileSync(join(home, '.zshrc'), 'utf8'), /followups portable launcher/);
  assert.equal(JSON.parse(readFileSync(join(profile, 'models.json'), 'utf8')).providers.litellm.apiKey, '$LITELLM_API_KEY');
  assert.equal(run('--apply').status, 1);

  const executable = join(home, '.pi', 'agent', 'bin');
  mkdirSync(executable);
  writeFileSync(join(executable, 'pi'), '#!/bin/sh\nprintf "%s|%s|%s" "$PI_CODING_AGENT_DIR" "${PI_IMAGE_PROTOCOL:-auto}" "$*"\n', { mode: 0o755 });
  const launch = (settings) => spawnSync(join(home, '.local', 'bin', 'pi-followups'), [], {
    env: { ...env, ...settings }, encoding: 'utf8',
  }).stdout;
  assert.equal(launch({ HC_TERMINAL_ID: 'test' }), `${profile}|kitty|--ultracode`);
  assert.equal(launch({ HC_TERMINAL_ID: 'test', PI_IMAGE_PROTOCOL: 'none', FOLLOWUPS_SCRATCHPAD: '1' }), `${profile}|none|`);
  assert.equal(launch({ TERM_PROGRAM: 'Apple_Terminal', COWHERD_ULTRACODE: 'off' }), `${profile}|auto|`);
});
