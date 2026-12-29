import { appendFileSync, chmodSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const home = homedir();
const config = process.env.XDG_CONFIG_HOME || join(home, '.config');
const profile = join(config, 'followups', 'pi-agent');
const launcher = join(home, '.local', 'bin', 'pi-followups');
const shellFile = join(process.env.ZDOTDIR || home, '.zshrc');
const options = process.argv.slice(2);

function install() {
  const args = new Map();
  for (let index = 0; index < options.length; index++) {
    const option = options[index];
    if (option === '--apply' || option === '--zsh' || option === '--herdr') args.set(option, true);
    else if (option === '--litellm-url' || option === '--model') {
      const value = options[++index];
      if (value === undefined || value.startsWith('--') || value.trim() === '') throw new Error(`Missing value for ${option}`);
      args.set(option, value);
    } else throw new Error(`Unknown option: ${option}`);
  }

  const endpoint = args.get('--litellm-url');
  const model = args.get('--model');
  if ((endpoint === undefined) !== (model === undefined)) throw new Error('LiteLLM requires both --litellm-url and --model.');
  if (endpoint !== undefined) {
    const url = new URL(endpoint);
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.username || url.password || url.search || url.hash ||
      (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:'))) {
      throw new Error('Use an HTTPS API base URL (or loopback HTTP) without credentials, a query, or a fragment.');
    }
  }

  console.log(`${args.has('--apply') ? 'Installing' : 'Would install'} ${profile} and ${launcher}`);
  if (args.has('--zsh')) console.log(`Would add ~/.local/bin to PATH in ${shellFile} if needed.`);
  if (args.has('--herdr')) {
    const herdrHome = process.env.HERDR_APP_HOME || join(home, '.config', 'herdr-app');
    console.log(`Scratchpad mod: ${join(herdrHome, 'mods', 'scratchpad')}`);
    const themeSetup = join(root, 'setup-herdr-theme');
    if (args.has('--apply')) {
      const mod = join(herdrHome, 'mods', 'scratchpad');
      if (existsSync(mod)) throw new Error('A Scratchpad mod already exists. Nothing was overwritten.');
      if (existsSync(profile) || existsSync(launcher)) throw new Error('That profile or launcher already exists. Nothing was overwritten.');
      execFileSync(themeSetup, ['--apply'], { stdio: 'inherit' });
      cpSync(join(root, 'integrations/herdr/scratchpad'), mod, { recursive: true, force: false, errorOnExist: true });
    } else execFileSync(themeSetup, [], { stdio: 'inherit' });
  }
  if (!args.has('--apply')) return;
  if (existsSync(profile) || existsSync(launcher)) throw new Error('That profile or launcher already exists. Nothing was overwritten.');

  const settings = { theme: 'followups-light/system' };
  if (endpoint !== undefined) {
    settings.defaultProvider = 'litellm';
    settings.defaultModel = model;
  }
  mkdirSync(profile, { recursive: true, mode: 0o700 });
  writeFileSync(join(profile, 'settings.json'), JSON.stringify(settings, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  if (endpoint !== undefined) {
    const models = { providers: { litellm: { baseUrl: endpoint, api: 'openai-completions', apiKey: '$LITELLM_API_KEY', models: [{ id: model }] } } };
    writeFileSync(join(profile, 'models.json'), JSON.stringify(models, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  }
  cpSync(join(root, 'integrations/pi/themes'), join(profile, 'themes'), { recursive: true });
  cpSync(join(root, 'integrations/pi/tool-display'), join(profile, 'extensions/tool-display'), { recursive: true });
  mkdirSync(dirname(launcher), { recursive: true });
  cpSync(join(root, 'config/shell/pi-followups'), launcher, { errorOnExist: true, force: false });
  chmodSync(launcher, 0o755);
  if (args.has('--zsh')) {
    const hook = 'export PATH="$HOME/.local/bin:$PATH" # followups portable launcher';
    const existing = existsSync(shellFile) ? readFileSync(shellFile, 'utf8') : '';
    if (!existing.includes(hook)) appendFileSync(shellFile, `\n${hook}\n`, { mode: 0o600 });
  }
  console.log(`Start a fresh session with ${launcher}. ${endpoint === undefined ? 'Use /login or configure your provider key.' : 'Supply LITELLM_API_KEY at launch.'}`);
}

try {
  install();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
