import { getMarkdownTheme, highlightCode, type Theme } from '@earendil-works/pi-coding-agent';
import {
  Markdown,
  getCapabilities,
  hyperlink,
  replaceControlCharacters,
  stripTerminalSequences,
  truncateToWidth,
  visibleWidth,
  wrapTextWithAnsi,
} from '@earendil-works/pi-tui';
import { type Row, type Section, codePreview } from './output.ts';

export function cleanText(value: string) {
  return stripTerminalSequences(value)
    .replace(/\r\n?/g, '\n')
    .replaceAll('\t', '    ')
    .replace(/[\u202a-\u202e\u2066-\u2069]/g, '')
    .split('\n')
    .map((line) => replaceControlCharacters(line))
    .join('\n');
}

export function safeUrl(raw: string) {
  if (!/^https?:\/\//i.test(raw) || /[\s\u0000-\u001f\u007f-\u009f]/.test(raw)) return;
  try {
    const url = new URL(raw);
    if (!url.username && !url.password) return url.href;
  } catch {
    return;
  }
}

function link(text: string, url?: string) {
  const target = url && safeUrl(url);
  return target && getCapabilities().hyperlinks ? hyperlink(text, target) : text;
}

export function lineText(value: string) {
  return cleanText(value).replaceAll('\n', ' ');
}

function codeLines(input: { code: string; language: string }) {
  const { code, language } = input;
  try {
    if (code.length < 32000) return highlightCode(code, language);
  } catch {
    /* A noninteractive export may not have a syntax theme. */
  }
  return code.split('\n');
}

export function renderSource(input: { code: string; expanded: boolean; theme: Theme; width: number }) {
  const { theme, width, expanded } = input;
  const { lines, hidden } = codePreview(input);
  const digits = String(lines.length + hidden).length;
  const safe = lines.map((line) => {
    if (
      /(?:api[_-]?key|password|authorization|access[_-]?token|secret|bearer)\b|\b(?:sk-|ghp_|github_pat_)[\w-]{12,}/i.test(
        line,
      )
    )
      return '// sensitive line hidden';
    return expanded ? line : truncateToWidth(line, width);
  });
  const result = [
    theme.fg('dim', `CODE${hidden ? `  ·  ${hidden} earlier ${hidden === 1 ? 'line' : 'lines'}` : ''}`),
  ];
  const highlighted = codeLines({ code: safe.join('\n'), language: 'javascript' });
  const room = Math.max(1, width - digits - 2);
  for (const [index, line] of highlighted.entries()) {
    const number = String(hidden + index + 1).padStart(digits);
    const pieces = expanded ? wrapTextWithAnsi(line, room) : [truncateToWidth(line, room)];
    for (const [part, piece] of pieces.entries())
      result.push(
        theme.fg('dim', `${part === 0 ? number : ' '.repeat(digits)}  `) + theme.fg('muted', piece),
      );
  }
  return result;
}

function renderTable(input: { table: string[][]; theme: Theme; width: number }) {
  const { table, theme, width } = input;
  const columns = table[0].length;
  const clean = table.map((row) => row.map(lineText));
  if (width < columns * 9)
    return clean.slice(1).map((row) => row.map((cell, i) => `${clean[0][i]}: ${cell}`).join(' · '));
  const widths = clean[0].map((_, index) => Math.max(...clean.map((row) => visibleWidth(row[index]))));
  let available = width - (columns - 1) * 2;
  const order = widths.map((_, i) => i).sort((a, b) => widths[a] - widths[b]);
  for (const [position, index] of order.entries()) {
    widths[index] = Math.min(widths[index], Math.floor(available / (columns - position)));
    available -= widths[index];
  }
  return clean.map((row, index) => {
    const line = row.map((value, i) => truncateToWidth(value, widths[i], '…', true)).join('  ');
    return index === 0 ? theme.fg('muted', theme.bold(line)) : theme.fg('toolOutput', line);
  });
}

export function renderRow(input: { row: Row; theme: Theme; width: number }) {
  const { row, theme, width } = input;
  const value = lineText(row.text);
  const meta = lineText(row.meta ?? '');
  const tone = row.tone ?? 'toolOutput';
  const url = row.url || (safeUrl(value) ? value : undefined);
  if (!meta) return link(theme.fg(tone, value), url);
  const right = truncateToWidth(meta, Math.max(1, Math.floor(width * 0.56)));
  const space = Math.max(1, width - visibleWidth(right) - 2);
  return (
    link(theme.fg(tone, truncateToWidth(value, space, '…', true)), url) +
    '  ' +
    theme.fg(tone === 'toolOutput' ? 'muted' : tone, right)
  );
}

export function renderSection(input: { section: Section; theme: Theme; width: number }) {
  const { section, theme, width } = input;
  const lines: string[] = [];
  if (section.label) lines.push(theme.fg('muted', theme.bold(lineText(section.label))));
  if (section.progress !== undefined) {
    const size = Math.max(1, Math.min(width - 7, 38));
    const filled = Math.floor(section.progress * size);
    lines.push(
      theme.fg('accent', '━'.repeat(filled)) +
        theme.fg('borderMuted', '─'.repeat(size - filled)) +
        theme.fg('accent', `  ${Math.floor(section.progress * 100)}%`),
    );
  }
  if (section.table) lines.push(...renderTable({ table: section.table, theme, width }));
  if (section.markdown) {
    const styles = { ...getMarkdownTheme(), resolveLink: safeUrl };
    lines.push(
      ...new Markdown(cleanText(section.markdown), 0, 0, styles, undefined, { renderLatex: false }).render(
        width,
      ),
    );
  }
  if (section.language)
    lines.push(
      ...codeLines({ code: section.rows.map((row) => row.text).join('\n'), language: section.language }),
    );
  else
    for (const row of section.rows) {
      const line = renderRow({ row, theme, width });
      if (row.wrap) lines.push(...wrapTextWithAnsi(line, width).slice(0, 7));
      else lines.push(line);
    }
  return lines;
}
