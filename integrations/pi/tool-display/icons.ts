import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

function usesPhosphorFont() {
  if (process.env.PI_PHOSPHOR_ICONS !== undefined) return process.env.PI_PHOSPHOR_ICONS === '1';
  if (process.env.HC_TERMINAL_ID === undefined) return false;
  try {
    const settings = JSON.parse(readFileSync(join(homedir(), '.config/herdr-app/settings.json'), 'utf8'));
    return ['Pi Cards XL Inset Nerd Font Mono', 'Pi Cards XL Nerd Font Mono', 'Pi Cards Large Nerd Font Mono', 'Pi Cards Display Nerd Font Mono', 'Pi Cards Nerd Font Mono']
      .includes(settings?.font);
  } catch {
    return false;
  }
}

const phosphorEnabled = usesPhosphorFont();
const hammer = 7;

const titles = new Map([
  ['Command line', 0], ['Tests', 1], ['Typecheck', 2], ['Code checks', 2],
  ['Working tree', 3], ['Pull requests', 4], ['Installing dependencies', 5],
  ['Code review', 2], ['Standards', 6],
  ['Run code', hammer], ['Running code', hammer], ['Ran code', hammer], ['Code failed', hammer],
  ['Read', 8], ['Write', 9], ['Edit', 10], ['Directory', 11], ['Find files', 12], ['Search files', 13],
  ['Spawn worker', hammer], ['Set step status', 18],
  ['Workers', 11], ['Read worker', 8], ['Message worker', 22], ['Stop worker', 19], ['Tool search', 13],
  ['Web search', 14], ['Fetch content', 15], ['Source check', 16], ['Search content', 17],
  ['Progress', 18], ['Blocked', 19], ['Unblocked', 20], ['Done', 21], ['Ask', 22],
]);

export function getIcon(input: { index: number; fallback: string }) {
  return phosphorEnabled ? String.fromCodePoint(0xf8c0 + input.index) : input.fallback;
}

export function getTitleIcon(title: string) {
  const index = titles.get(title.split(' · ')[0]);
  return index === undefined ? '·' : getIcon({ index, fallback: '·' });
}
