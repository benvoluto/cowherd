export type Tone = 'toolOutput' | 'muted' | 'dim' | 'success' | 'warning' | 'error' | 'accent' | 'mdCode';
export interface Row {
  text: string;
  tone?: Tone;
  meta?: string;
  url?: string;
  wrap?: boolean;
}
export interface Section {
  label?: string;
  rows: Row[];
  progress?: number;
  table?: string[][];
  markdown?: string;
  language?: string;
}
export type RecordValue = Record<string, unknown>;

export function record(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function scalar(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

export function duration(ms: number) {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60000)}m ${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}s`;
}

export function formatCommandOutput(text: string) {
  return text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').slice(-3).join('\n');
}

export function codePreview(input: { code: string; expanded: boolean }) {
  const { code, expanded } = input;
  const lines = code.replace(/\r\n?/g, '\n').trimEnd().split('\n');
  const hidden = expanded ? 0 : Math.max(0, lines.length - 5);
  return { hidden, lines: lines.slice(hidden) };
}

export function parseCodeOutput(text: string) {
  const normalized = text.replace(/\r\n?/g, '\n');
  const header = normalized.match(/^Script (completed|failed)\nWall time ([\d.]+) seconds\nOutput:\n/);
  const parts: { kind: 'text' | 'image' | 'console' | 'error'; text: string }[] = [];
  let kind: (typeof parts)[number]['kind'] = 'text';
  const lines: string[] = [];
  function flush() {
    const value = lines.join('\n').replace(/^\n+|\n+$/g, '');
    if (value !== '') parts.push({ kind, text: value });
    lines.length = 0;
  }
  for (const line of normalized.slice(header?.[0].length ?? 0).split('\n')) {
    if (kind !== 'error' && (/^==> text \d+\/\d+ <==$/.test(line) || line === '</console_output>')) {
      flush();
      kind = 'text';
    } else if (line === '<console_output>') {
      flush();
      kind = 'console';
    } else if (line.startsWith('[Image saved to ')) {
      flush();
      parts.push({ kind: 'image', text: line });
    } else if (line === 'Script error:' && header?.[1] === 'failed') {
      flush();
      kind = 'error';
    } else lines.push(line);
  }
  flush();
  return { parts, failed: header?.[1] === 'failed', seconds: header?.[2] };
}

export function progress(input: { current: number; total: number; label: string }): Section | undefined {
  const { current, total, label } = input;
  if (!Number.isFinite(current) || !Number.isFinite(total) || total <= 0 || current < 0 || current > total)
    return;
  return { label: 'Progress', progress: current / total, rows: [{ text: label, tone: 'accent' }] };
}

export function statusTone(status: string): Tone {
  if (/\b(error|fail(?:ed|ure)?|cancelled|conflicting|rejected|blocked|denied|timed_out)\b/i.test(status))
    return 'error';
  if (
    /\b(pending|queued|waiting|partial|draft|skipped|skipping|warn(?:ing)?|changes_requested|review_required|unverified)\b/i.test(
      status,
    )
  )
    return 'warning';
  if (/\b(success|succeeded|pass(?:ed)?|approved|completed|done|ready|merged|ok)\b/i.test(status))
    return 'success';
  if (/\b(running|in_progress|working|building|deploying)\b/i.test(status)) return 'accent';
  return 'toolOutput';
}
