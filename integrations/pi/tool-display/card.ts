import type { Theme } from '@earendil-works/pi-coding-agent';
import { type Component, rgbColor, truncateToWidth, visibleWidth, wrapTextWithAnsi } from '@earendil-works/pi-tui';
import { duration, formatCommandOutput, record, scalar, type Section } from './output.ts';
import { cleanText, renderSection, renderSource } from './presentation.ts';
import { type Context, type Result, imagePath, readResult, toolTitle } from './result.ts';

import { getIcon, getTitleIcon } from './icons.ts';

export type Mode = 'compact' | 'standard' | 'expanded';
interface CardOptions {
  tool: string;
  context: Context;
  theme: Theme;
  mode: () => Mode;
  started?: number;
  result?: Result;
}

function sectionLines(input: { sections: Section[]; theme: Theme; width: number; tool: string }) {
  const { sections, theme, width, tool } = input;
  const result: string[] = [];
  for (const section of sections) {
    if (result.length >= 30) break;
    if (result.length) result.push('');
    const lines =
      section.label?.startsWith('Image') && section.rows[0]?.text.startsWith('[Image saved to ')
        ? [theme.fg('muted', section.label) + '  ' + theme.fg('accent', imagePath(section.rows[0].text))]
        : renderSection({ section: { ...section, rows: section.rows.slice(0, 40) }, theme, width });
    for (const line of lines) {
      if (result.length >= 30) break;
      result.push(line);
    }
  }
  const limit = tool === 'read' ? 14 : 24;
  if (result.length > limit) return [...result.slice(0, limit), theme.fg('dim', '…  Expand for full output')];
  return result;
}

function renderCard(options: CardOptions, width: number) {
  const { theme, tool, context, result, started } = options;
  const mode = context.expanded ? 'expanded' : options.mode();
  const expanded = mode === 'expanded';
  const pending = context.isPartial;
  const scratchpad = process.env.FOLLOWUPS_SCRATCHPAD === '1';
  const searchPreview = scratchpad && tool === 'web_search' && !context.expanded;
  const response = result && readResult({ tool, context, result });
  const failed = response?.failed ?? context.isError;
  const clock = pending && started !== undefined ? duration(Date.now() - started) : response?.elapsed;
  const spin = ['◐', '◓', '◑', '◒'][Math.floor(Date.now() / 500) % 4];
  const headerColor = rgbColor(82, 103, 131);
  const status = pending
    ? theme.style(spin, { fg: headerColor })
    : failed
      ? theme.fg('error', getIcon({ index: 23, fallback: '✕' }))
      : response?.warning
        ? theme.style(getIcon({ index: 24, fallback: '!' }), { fg: headerColor })
        : theme.style(getIcon({ index: 25, fallback: '✓' }), { fg: rgbColor(43, 166, 0) });
  const baseTitle = toolTitle({ tool, context });
  const title = tool === 'codemode' && !pending ? (failed ? 'Code failed' : 'Ran code') : baseTitle;
  const titleColor = failed ? 'error' : headerColor;
  const [name, ...path] = title.split('  ');
  const titleHeading = `${theme.style(getTitleIcon(name), { fg: titleColor })}    ${theme.style(name, { fg: titleColor, bold: true })}`;
  if (scratchpad && !searchPreview && !context.expanded && !pending && result !== undefined) {
    const link = theme.style('Expand', { fg: 'accent', underline: true });
    return [truncateToWidth(`${titleHeading}  ${link}`, width)];
  }
  const heading = `${titleHeading}  ${status}`;
  const sections = response?.sections ?? [];
  const metadata = [path.join('  '), ...(response?.metadata ?? [])];
  const shellRows = response?.shell
    ? sections.reduce((sum, section) => sum + section.rows.length + (section.table?.length ?? 0), 0)
    : 0;
  const meta = [...metadata, !expanded && shellRows > 3 ? 'Expand for more' : '', clock]
    .filter(Boolean)
    .join('  ·  ');
  if (width < 12 || (mode === 'compact' && !searchPreview) || (tool === 'write' && !failed)) {
    const first = sections[0];
    const hint =
      tool === 'write' && !failed
        ? ''
        : first?.progress !== undefined
          ? `${Math.floor(first.progress * 100)}%`
          : (first?.rows[0]?.text ?? first?.label ?? (first?.markdown ? first.markdown.slice(0, 90) : ''));
    const summary = hint
      ? `  ${theme.fg(failed ? 'error' : 'muted', cleanText(hint).replaceAll('\n', ' '))}`
      : '';
    const suffix = meta && width > visibleWidth(meta) + 20 ? `  ${theme.fg('dim', meta)}` : '';
    return [truncateToWidth(heading + summary, width - visibleWidth(suffix), '…', true) + suffix];
  }
  const pad = Math.min(Math.max(1, context.outputPad ?? 1), Math.floor(width / 4));
  const room = width - 6 - pad;
  const body: string[] = [];
  const code =
    tool === 'codemode' && result && !pending && record(context.args)
      ? cleanText(scalar(context.args.code))
      : '';
  if (code.trim()) {
    for (const line of renderSource({ code, expanded, theme, width: room })) body.push(line);
    if (sections.length) body.push('', theme.fg('dim', 'RESULTS'));
  }
  if (response) {
    if (expanded && tool !== 'write' && !pending) {
      for (const line of response.text.split('\n')) {
        body.push(theme.fg(failed ? 'error' : 'toolOutput', line));
      }
      for (const section of sections)
        if (section.label?.startsWith('Image ')) body.push(theme.fg('muted', section.label));
    } else if (response.shell || tool === 'write') {
      const special = sections.some(
        (section) =>
          section.label ||
          section.table ||
          section.markdown ||
          section.progress !== undefined ||
          section.rows.some((row) => row.meta || row.url),
      );
      const lines = special
        ? sectionLines({ sections, theme, width: room, tool })
        : formatCommandOutput(response.text)
            .split('\n')
            .map((line) => theme.fg(failed ? 'error' : 'toolOutput', line));
      if (special && lines.length > 3) {
        const start = sections[0].label && sections[0].progress === undefined ? 1 : 0;
        if (sections[0].label === 'Tests' && sections[0].rows.some((row) => row.tone === 'error')) {
          const firstFailure = sections[0].rows.findIndex((row) => row.tone === 'error');
          body.push(...lines.slice(1 + firstFailure, 4 + firstFailure));
        } else body.push(...lines.slice(start, start + 3));
      } else if (response.text || special) body.push(...lines);
    } else {
      const preview = sections.map((section) => {
        if (!section.label?.startsWith('Diff  ')) return section;
        const changes = section.rows.filter((row) => row.tone === 'success' || row.tone === 'error');
        return changes.length > 0 ? { ...section, rows: changes } : section;
      });
      body.push(...sectionLines({ sections: preview, theme, width: room, tool }));
    }
  }
  const headerMetadata = [clock, ...metadata].filter(Boolean).join('  ');
  const expandLink = searchPreview && !pending ? `  ${theme.style('Expand', { fg: 'accent', underline: true })}` : '';
  const header = truncateToWidth(`${heading}${expandLink}    ${theme.fg('muted', headerMetadata)}`, width);
  const lines: string[] = [];
  const margin = ' '.repeat(pad);
  for (const line of body) {
    const parts =
      expanded || (response?.shell && !failed && !sections[0]?.label) ? wrapTextWithAnsi(line, room) : [line];
    for (const part of response?.shell && !expanded ? parts.slice(-3) : parts) {
      const body = '  ' + truncateToWidth(part, room, '…', true) + margin;
      lines.push(body);
    }
  }
  if (response?.shell && !expanded && lines.length > 3) lines.splice(0, lines.length - 3);
  if (searchPreview && !pending && lines.length > 8) lines.length = 8;
  else if (!expanded && !pending && !failed && lines.length > 7) lines.length = 7;
  if (lines.length === 0) return [header];
  const caret = expanded ? getIcon({ index: 27, fallback: '⌃' }) : getIcon({ index: 26, fallback: '⌄' });
  const gutterBackground = scratchpad ? rgbColor(247, 239, 201) : rgbColor(245, 247, 251);
  return [header, '', ...lines.map((line, index) => {
    const last = index === lines.length - 1;
    const gutter = theme.style(last ? ` ${caret}  ` : '    ', {
      bg: gutterBackground,
      fg: rgbColor(200, 213, 230),
    });
    return truncateToWidth(gutter + line, width);
  }), ''];
}

export function toolCard(options: CardOptions): Component {
  let cache: { width: number; mode: Mode; lines: string[] } | undefined;
  return {
    invalidate() {
      cache = undefined;
    },
    render(width) {
      if (width < 1) return [];
      const mode = options.mode();
      if (cache?.width === width && cache.mode === mode) return cache.lines;
      let lines: string[];
      try {
        lines = renderCard(options, width);
      } catch {
        const text =
          options.result?.content
            .flatMap((block) => (block.type === 'text' ? [block.text] : []))
            .join('\n') ?? '';
        const safe = options.tool === 'write' ? '' : cleanText(text);
        lines = [
          options.tool,
          ...(options.context.expanded ? safe.split('\n') : safe.split('\n').slice(0, 8)),
        ].map((line) => truncateToWidth(line, width));
      }
      cache = { width, mode, lines };
      return lines;
    },
  };
}
