import { record, scalar, statusTone, type RecordValue, type Row, type Section } from './output.ts';
import { cleanText, lineText } from './presentation.ts';

export const workerTools = new Map([
  ['list_workers', 'Workers'],
  ['spawn_worker', 'Spawn worker'],
  ['set_step_status', 'Set step status'],
  ['read_worker', 'Read worker'],
  ['message_worker', 'Message worker'],
  ['stop_worker', 'Stop worker'],
  ['tool_search', 'Tool search'],
]);

export function workerTitle(input: { tool: string; args: RecordValue }) {
  const { tool, args } = input;
  const title = workerTools.get(tool);
  if (title === undefined) return;
  if (tool === 'tool_search' && typeof args.query === 'string') return `${title}  ${lineText(args.query)}`;
  return Number.isSafeInteger(args.step) ? `${title} · Step ${args.step}` : title;
}

function decode(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function stateName(value: unknown) {
  const status = scalar(record(value) ? value.state : value);
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function roster(value: RecordValue): Section | undefined {
  if (!Array.isArray(value.agents)) return;
  const workers = value.agents.filter(record).filter((agent) => agent.status !== 'offline');
  const steps = Array.isArray(value.steps) ? value.steps.filter(record) : [];
  const finished = new Set(
    steps.filter((step) => Number.isFinite(step.completedAt)).map((step) => step.number),
  );
  const count = workers.length;
  const summary = count ? `${count} worker${count === 1 ? '' : 's'}` : 'No active workers';
  const rows: Row[] = [
    {
      text: steps.length ? `${summary} · ${finished.size}/${steps.length} steps done` : summary,
      tone: 'muted',
    },
  ];
  for (const worker of workers) {
    const step = steps.find((item) => item.number === worker.step);
    const status = stateName(worker.status);
    rows.push({
      text: [
        Number.isSafeInteger(worker.step) ? `Step ${scalar(worker.step)}` : '',
        scalar(step?.title ?? worker.name),
      ]
        .filter(Boolean)
        .join(' · '),
      meta: [status, scalar(worker.address), scalar(worker.tool)].filter(Boolean).join(' · '),
      tone: statusTone(status),
    });
  }
  for (const step of steps) {
    if (finished.has(step.number) || workers.some((worker) => worker.step === step.number)) continue;
    const waiting = Array.isArray(step.requires) ? step.requires.filter((id) => !finished.has(id)) : [];
    let state = 'Pending';
    if (waiting.length > 0) state = `Waiting on ${waiting.map(scalar).join(', ')}`;
    else if (scalar(step.decision) !== '' && scalar(step.answer).trim() === '') state = 'Decision needed';
    else if (scalar(step.gate) !== '' && step.approved !== true) state = 'Approval needed';
    rows.push({
      text: `Step ${scalar(step.number)} · ${scalar(step.title)}`,
      meta: state,
      tone: state === 'Pending' ? 'muted' : 'warning',
    });
  }
  return { rows };
}

function search(input: { text: string; loaded: unknown }): Section | undefined {
  const { text, loaded } = input;
  const matches = new Map<string, string>();
  if (Array.isArray(loaded)) {
    for (const name of loaded) if (typeof name === 'string') matches.set(name, '');
  }
  for (const line of text.split('\n')) {
    const match = line.match(/^- ([\w.:-]+):\s*(.*)$/);
    if (match) matches.set(match[1], match[2]);
  }
  const count = matches.size;
  if (!count && !Array.isArray(loaded) && !text.startsWith('No matching tools')) return;
  const summary = count ? `${count} tool${count === 1 ? '' : 's'} loaded` : 'No matching tools';
  const rows: Row[] = [{ text: summary, tone: 'muted' }];
  for (const [name, description] of matches) {
    rows.push({ text: name, meta: description, tone: 'accent' });
  }
  return { rows };
}

function terminal(text: string): Section {
  const lines = text
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.trim() && !/^\s*[─━]{4,}$/.test(line));
  const rows: Row[] = [];
  for (let index = lines.length - 1; index >= 0; index--) {
    const status = lines[index].trim();
    if (!/^[●○]\s+(?:idle|working|running tools|blocked)\b/.test(status)) continue;
    rows.push({ text: status, tone: statusTone(status) });
    lines.length = index;
    break;
  }
  for (const line of lines.slice(-5)) rows.push({ text: line, tone: statusTone(line) });
  if (!rows.length) rows.push({ text: 'No worker output yet', tone: 'muted' });
  return { rows };
}

interface WorkerDisplay {
  text: string;
  section: Section;
  warning?: boolean;
  failed?: boolean;
}

function stopReceipt(input: { receipt: RecordValue; text: string }): WorkerDisplay {
  const { receipt, text } = input;
  const stopped = receipt.state === 'finished';
  const outcome = stopped ? 'Stopped' : receipt.state === 'live' ? 'Still running' : 'Stop unconfirmed';
  const summary = [
    outcome,
    scalar(receipt.address),
    Number.isInteger(receipt.exit_code) ? `Exit ${receipt.exit_code}` : '',
    Number.isInteger(receipt.signal) ? `Signal ${receipt.signal}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const section: Section = { rows: [{ text: summary, tone: stopped ? 'success' : 'warning' }] };
  return { text, section, warning: !stopped };
}

export function workerDisplay(input: {
  tool: string;
  args: unknown;
  text: string;
  details: RecordValue;
  failed: boolean;
}): WorkerDisplay | undefined {
  const { tool, args, text, details, failed } = input;
  if (!workerTools.has(tool) || text.length > 512000) return;
  if (tool === 'tool_search') {
    const section = !failed && search({ text, loaded: details.loaded });
    return section ? { text, section } : undefined;
  }
  // The project client JSON-encodes hc's stdout, including its already-encoded receipts.
  const raw = text.trimStart().startsWith('"') ? decode(text) : text;
  const decoded = typeof raw === 'string' ? cleanText(raw) : text;
  if (failed) return { text: decoded, section: { rows: [{ text: decoded, tone: 'error' }] } };
  if (tool === 'read_worker') return { text: decoded, section: terminal(decoded) };
  const value = decode(decoded);
  if (!record(value)) return tool === 'stop_worker' ? stopReceipt({ receipt: {}, text: decoded }) : undefined;
  if (value.error) {
    const reason = record(value.error) ? value.error.message : value.error;
    return {
      text: decoded,
      section: { label: 'Error', rows: [{ text: scalar(reason) || 'Worker request failed', tone: 'error' }] },
      failed: true,
    };
  }
  const full = cleanText(JSON.stringify(value, null, 2));
  if (tool === 'set_step_status') {
    if (typeof value.id !== 'string' || !Number.isSafeInteger(value.revision)) return undefined;
    const status = record(args) ? stateName(args.kind) : '';
    const message = record(args) ? cleanText(scalar(args.text)).trim() : '';
    const rows: Row[] = [{ text: status || 'Status recorded', meta: `Revision ${value.revision}`, tone: statusTone(status) }];
    if (message.length > 0) rows.push({ text: message, tone: 'muted', wrap: true });
    return { text: [message, full].filter(Boolean).join('\n\n'), section: { rows }, warning: status === 'Blocked' };
  }
  if (tool === 'stop_worker') return stopReceipt({ receipt: value, text: full });
  if (tool === 'list_workers') {
    const section = roster(value);
    return section ? { text: full, section } : undefined;
  }
  const spawning = tool === 'spawn_worker';
  const address = spawning ? scalar(value.address) : '';
  const status = stateName(value.status);
  const warning = value.started === false || status === 'Blocked';
  let started = value.started === true ? 'Started' : value.started === false ? 'Not started' : '';
  if (address !== '' && value.started === undefined && status === '') started = 'Started';
  const turn = Number.isSafeInteger(value.turn) ? `Turn ${value.turn}` : '';
  const receipt = [started, address, status, turn].filter(Boolean).join(' · ');
  if (receipt === '') return;
  const message = record(args) ? cleanText(scalar(spawning ? args.assignment : args.message)).trim() : '';
  const rows: Row[] = [{ text: receipt, tone: warning ? 'warning' : statusTone(status) }];
  if (message) rows.push({ text: message, tone: 'muted', wrap: true });
  return { text: message ? `${message}\n\n${full}` : full, section: { rows }, warning };
}
