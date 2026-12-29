#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

const configPath = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'followups', 'inbox.json');
const clean = (value) => String(value ?? '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').slice(0, 240);

function readGitHub(query) {
  const response = execFileSync('gh', ['api', '--method', 'GET', 'search/issues', '-f', `q=${query}`, '-F', 'per_page=15'], {
    encoding: 'utf8', timeout: 20_000, stdio: ['ignore', 'pipe', 'ignore'],
  });
  return JSON.parse(response).items.map((item) => ({ title: item.title, url: item.html_url }));
}

async function readSlack(member) {
  const token = process.env.COWHERD_SLACK_TOKEN;
  if (token === undefined || token.length === 0) throw new Error('Supply COWHERD_SLACK_TOKEN via your secret manager.');
  const query = new URLSearchParams({ query: `to:<@${member}>`, count: '15', sort: 'timestamp', sort_dir: 'desc' });
  const response = await fetch(`https://slack.com/api/search.messages?${query}`, {
    headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Slack returned HTTP ${response.status}.`);
  const result = await response.json();
  if (result.ok !== true) throw new Error(`Slack search failed: ${clean(result.error)}.`);
  return (result.messages?.matches ?? []).map((item) => ({ title: item.text, url: item.permalink }));
}

async function showSection(title, readItems) {
  console.log(`\n${title}`);
  try {
    const items = await readItems();
    if (items.length === 0) console.log('  No matches.');
    for (const item of items) console.log(`  ${clean(item.title)}\n  ${clean(item.url)}`);
  } catch (error) {
    const message = title.startsWith('GitHub') ? 'Check that gh is installed and authenticated with gh auth login.' : error.message;
    console.error(`  ${clean(message)}`);
    process.exitCode = 1;
  }
}

async function main() {
  const [command, github, member, extra] = process.argv.slice(2);
  if (command === 'configure' && ['yes', 'no'].includes(github) && member !== undefined && extra === undefined &&
      (member === '-' || /^[UW][A-Z0-9]{5,}$/.test(member)) && (github === 'yes' || member !== '-')) {
    mkdirSync(dirname(configPath), { recursive: true, mode: 0o700 });
    writeFileSync(configPath, JSON.stringify({ github: github === 'yes', slackMember: member === '-' ? null : member }) + '\n', {
      mode: 0o600, flag: 'wx',
    });
    console.log('Saved connector preferences. No credentials were written. Run cowherd-followups to check your inbox.');
    return;
  }
  if (command !== undefined) throw new Error('Usage: cowherd-followups [configure yes|no SLACK_MEMBER_ID|-]');
  const config = JSON.parse(readFileSync(configPath, 'utf8'));
  console.log('Cowherd Followups · read-only inbox');
  if (config.github === true) {
    await showSection('GitHub · reviews requested', () => readGitHub('is:pr is:open review-requested:@me'));
    await showSection('GitHub · your open pull requests', () => readGitHub('is:pr is:open author:@me'));
  }
  if (typeof config.slackMember === 'string' && /^[UW][A-Z0-9]{5,}$/.test(config.slackMember)) {
    await showSection('Slack · recent mentions', () => readSlack(config.slackMember));
  }
}

try {
  await main();
} catch (error) {
  console.error(error.code === 'ENOENT' ? 'No Followups config found. Run cowherd-followups configure first.' :
    error.code === 'EEXIST' ? 'Followups is already configured. Edit inbox.json locally to change connector preferences.' : clean(error.message));
  process.exitCode = 1;
}
