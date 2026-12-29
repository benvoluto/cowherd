import { parseText } from './diagnostics.ts';
import { type RecordValue, type Row, type Section, duration, record, scalar } from './output.ts';
import { describeRecords, describeReport } from './records.ts';

interface Source {
  tool: string;
  partial: boolean;
  failed: boolean;
}

const privateKey =
  /(?:^|[-_])(?:authorization|password|passwd|secret|token|api[-_]?key|access[-_]?token|refresh[-_]?token|cookie|private[-_]?key)$/i;

function valueText(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return `${value.length} items`;
  if (record(value)) return `${Object.keys(value).length} fields`;
  return scalar(value);
}

function tree(value: unknown): Section {
  const rows: Row[] = [];
  function visit({ node, depth }: { node: unknown; depth: number }) {
    if (!record(node) && !Array.isArray(node)) return;
    for (const [key, child] of Object.entries(node)) {
      if (rows.length >= 60) return;
      const hidden = privateKey.test(key);
      rows.push({
        text: '  '.repeat(depth) + key,
        meta: hidden ? '[hidden]' : valueText(child),
        tone: 'mdCode',
      });
      if (!hidden && depth < 3) visit({ node: child, depth: depth + 1 });
    }
  }
  visit({ node: value, depth: 0 });
  return { label: 'Data', rows: rows.length ? rows : [{ text: 'No results', tone: 'muted' }] };
}

function table(items: RecordValue[]): Section | undefined {
  const keys = Object.keys(items[0]).filter(
    (key) =>
      !privateKey.test(key) &&
      items.every((item) => Object.hasOwn(item, key) && typeof item[key] !== 'object'),
  );
  if (keys.length < 2) return;
  const columns = keys.slice(0, 5);
  const omitted = Object.keys(items[0]).length - columns.length;
  return {
    label: `${items.length} records${omitted ? ` · ${omitted} more fields` : ''}`,
    rows: [],
    table: [columns, ...items.slice(0, 30).map((item) => columns.map((key) => valueText(item[key])))],
  };
}

function records(input: Source, value: unknown, depth: number): Section[] {
  if (depth >= 6) return [tree(value)];
  const next = (item: unknown) => records(input, item, depth + 1);
  if (Array.isArray(value)) {
    if (!value.length) return [tree(value)];
    if (value.every((item) => typeof item === 'string'))
      return [parseText({ ...input, text: value.join('\n') })];
    if (value.every(record)) {
      if (
        value.every(
          (item) =>
            item.type === 'text' ||
            item.type === 'image' ||
            item.status === 'fulfilled' ||
            item.status === 'rejected' ||
            item.output !== undefined ||
            item.standards !== undefined ||
            item.structuredContent !== undefined,
        )
      )
        return value.slice(0, 60).flatMap(next);
      const section = describeRecords({ items: value, tool: input.tool }) ?? table(value);
      if (section) return [section];
    }
    return [tree(value)];
  }
  if (!record(value)) return [parseText({ ...input, text: valueText(value) })];
  if (
    typeof value.output === 'string' &&
    ('exit_code' in value || 'wall_time_seconds' in value || 'truncated' in value)
  ) {
    const failed = typeof value.exit_code === 'number' && value.exit_code !== 0;
    const sections = parseResult({ ...input, failed: input.failed || failed, text: value.output }, depth + 1);
    const meta = [
      failed ? `Exit ${value.exit_code}` : '',
      value.truncated ? 'Truncated' : '',
      typeof value.wall_time_seconds === 'number' ? duration(1000 * value.wall_time_seconds) : '',
    ]
      .filter(Boolean)
      .join(' · ');
    if (meta)
      sections.push({
        label: failed && sections.length === 0 ? 'Diagnostic' : undefined,
        rows: [{ text: meta, tone: failed ? 'error' : value.truncated ? 'warning' : 'dim' }],
      });
    return sections;
  }
  if (value.type === 'image')
    return [{ rows: [{ text: `Image · ${scalar(value.mimeType) || 'attachment'}`, tone: 'accent' }] }];
  if (value.type === 'text' && typeof value.text === 'string')
    return parseResult({ ...input, text: value.text }, depth + 1);
  if (value.status === 'fulfilled' && Object.hasOwn(value, 'value')) return next(value.value);
  if (value.status === 'rejected' && value.reason !== undefined)
    return [{ label: 'Error', rows: [{ text: scalar(value.reason) || 'Request rejected', tone: 'error' }] }];
  if (value.structuredContent != null) return next(value.structuredContent);
  if (Array.isArray(value.content))
    return records({ ...input, failed: input.failed || value.isError === true }, value.content, depth + 1);
  if (
    input.tool === 'report_progress' &&
    !input.failed &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.revision === 'number' &&
    Number.isSafeInteger(value.revision) &&
    value.revision >= 0
  ) {
    return [{ rows: [{ text: `Revision ${value.revision}`, meta: value.id, tone: 'dim' }] }];
  }
  const report = describeReport(value);
  if (report) return [report];
  if (record(value.data) && (input.tool.includes('asana') || Object.keys(value).length === 1))
    return next(value.data);
  if (record(value.matches) && Array.isArray(value.matches.messages)) return next(value.matches.messages);
  for (const key of [
    'results',
    'tasks',
    'messages',
    'terminals',
    'agents',
    'checks',
    'pullRequests',
    'deployments',
    'data',
  ]) {
    if (Array.isArray(value[key])) return next(value[key]);
  }
  if (Array.isArray(value.queries) && value.queries.every(record)) {
    return value.queries.flatMap((query) => {
      const results = Array.isArray(query.results) ? next(query.results) : next(query);
      return [{ label: scalar(query.query) || 'Search results', rows: [] }, ...results];
    });
  }
  const section = describeRecords({ items: [value], tool: input.tool });
  if (section) return [section];
  if (value.error || (Array.isArray(value.errors) ? value.errors.length > 0 : value.errors))
    return [
      {
        label: 'Error',
        rows: [{ text: scalar(value.error) || scalar(value.message) || 'Error returned', tone: 'error' }],
      },
      tree(value),
    ];
  return [tree(value)];
}

export function parseResult(input: Source & { text: string }, depth = 0): Section[] {
  const { text } = input;
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (text.length > 512000)
    return [
      {
        label: 'Large result · expand for full output',
        rows: [{ text: text.slice(0, 600) }, { text: '…', tone: 'dim' }, { text: text.slice(-600) }],
      },
    ];
  if (depth < 6 && (trimmed.startsWith('{') || trimmed.startsWith('['))) {
    try {
      return records(input, JSON.parse(trimmed), depth);
    } catch {
      const lines = trimmed.split('\n');
      if (lines.length > 1 && lines.every((line) => line.startsWith('{') && line.endsWith('}'))) {
        try {
          return records(
            input,
            lines.map((line) => JSON.parse(line)),
            depth,
          );
        } catch {
          /* Keep malformed JSON readable as text. */
        }
      }
    }
  }
  return [parseText(input)];
}
