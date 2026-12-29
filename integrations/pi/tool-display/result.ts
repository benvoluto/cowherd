import { getLanguageFromPath, type ToolRenderers } from '@earendil-works/pi-coding-agent';
import { getImageDimensions, getCapabilities, hyperlink } from '@earendil-works/pi-tui';
import { basename, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { duration, parseCodeOutput, record, scalar, type Section } from './output.ts';
import { cleanText, lineText } from './presentation.ts';
import { parseResult } from './registry.ts';
import { describeReport } from './records.ts';
import { workerDisplay, workerTitle } from './workers.ts';

export type RenderResult = NonNullable<ToolRenderers['renderResult']>;
export type Result = Parameters<RenderResult>[0];
export type Context = Parameters<RenderResult>[3];

export function toolTitle(input: { tool: string; context: Context }) {
  const { tool, context } = input;
  const values = record(context.args) ? context.args : {};
  const supervisorTitle = workerTitle({ tool, args: values });
  if (supervisorTitle) return supervisorTitle;
  if (tool === 'bash' || tool === 'powershell') {
    const command = scalar(values.command);
    if (/\b(vitest|pytest|jest|playwright test|node --test|pnpm test)\b/.test(command)) return 'Tests';
    if (/\b(tsc|typecheck)\b/.test(command)) return 'Typecheck';
    if (/\b(prettier|eslint|oxlint)\b/.test(command)) return 'Code checks';
    if (/\bgit status\b/.test(command)) return 'Working tree';
    if (/\bgh pr\b/.test(command)) return 'Pull requests';
    if (/\b(?:pnpm|npm|yarn) (?:install|ci)\b/.test(command)) return 'Installing dependencies';
    if (/\bchorus review\b/.test(command)) return 'Code review';
    if (/\bdem standards grade\b/.test(command)) return 'Standards';
    return 'Command line';
  }
  if (tool === 'report_progress') {
    const kind = values.kind;
    const label =
      kind === 'blocked' ? 'Blocked' :
      kind === 'unblocked' ? 'Unblocked' :
      kind === 'done' ? 'Done' : 'Progress';
    const message = scalar(values.text);
    return lineText(message.length > 0 ? `${label} · ${message}` : label);
  }
  const names: Record<string, string> = {
    ask_user_question: 'Ask',
    codemode: 'Running code',
    read: 'Read',
    write: 'Write',
    edit: 'Edit',
    find: 'Find files',
    ls: 'Directory',
    grep: 'Search files',
    web_search: 'Web search',
    fetch_content: 'Fetch content',
    source_check: 'Source check',
    get_search_content: 'Search content',
  };
  const label =
    names[tool] ??
    tool
      .replace(/^mcp__/, '')
      .replace(/__([^_]+)_/, ' · $1 ')
      .replaceAll('_', ' ');
  const path = scalar(values.path ?? values.file_path);
  return lineText(
    path && ['read', 'write', 'edit', 'find', 'ls', 'grep'].includes(tool) ? `${label}  ${path}` : label,
  );
}

function imageCaption(input: { data: string; mimeType: string; index: number; show: boolean }) {
  const { data, mimeType, index, show } = input;
  const size = getImageDimensions(data, mimeType);
  const bytes = Math.max(
    0,
    Math.floor((data.length * 3) / 4) - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0),
  );
  const dimensions = size ? `${size.widthPx} × ${size.heightPx}` : '';
  return [
    `Image ${index}`,
    mimeType.split('/').at(-1)?.toUpperCase(),
    dimensions,
    bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`,
    !show ? 'Preview off' : !getCapabilities().images ? 'Preview unavailable' : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

export function imagePath(marker: string) {
  const match = marker.match(/^\[Image saved to (\/[^\n]+) \(image\/[\w.+-]+(?:, [^)]*)?\)\]$/);
  if (!match) return marker;
  const path = match[1];
  const trusted =
    [tmpdir(), '/tmp', '/private/tmp'].includes(dirname(path)) && /\.(png|gif|jpe?g|webp)$/i.test(path);
  return trusted && getCapabilities().hyperlinks
    ? hyperlink(`${basename(path)} ↗`, pathToFileURL(path).href)
    : path;
}

export function readResult(input: { tool: string; result: Result; context: Context }) {
  const { tool, result, context } = input;
  const details = record(result.details) ? result.details : {};
  const failed = context.isError || details.isError === true;
  const partial = context.isPartial;
  const shell = tool === 'bash' || tool === 'powershell';
  const parts: string[] = [];
  let index = 0;
  const images: string[] = [];
  for (const block of result.content) {
    if (block.type === 'text') parts.push(block.text);
    else if (block.type === 'image')
      images.push(
        imageCaption({
          data: block.data,
          mimeType: block.mimeType,
          index: ++index,
          show: context.showImages !== false,
        }),
      );
  }
  const diff = tool === 'edit' && !failed ? scalar(details.patch ?? details.diff) : '';
  const text = cleanText(diff || parts.join('\n'));
  if (tool === 'ask_user_question' && !partial) {
    const answerText = text.replace(/^User has answered your questions:\s*/, '')
      .replace(/\s+You can now continue with the user's answers in mind\.?\s*$/, '');
    const answers = [...answerText.matchAll(/"([^"\n]+)"\s*=\s*"((?:\\.|[^"\\])*)"/g)];
    return {
      text: answerText,
      sections: [{ rows: answers.length > 0 && !failed
        ? answers.map((answer) => ({ text: `${answer[1]}: ${answer[2]}`, tone: 'toolOutput', wrap: true }))
        : answerText.split('\n').filter((line) => line.trim().length > 0)
          .map((line) => ({ text: line, tone: failed ? 'error' : 'toolOutput', wrap: true })) }],
      shell: false,
      failed,
      warning: !failed && /^(?:no answers?\b|(?:the )?user (?:cancelled|canceled|dismissed|skipped)\b)/i.test(answerText),
      metadata: [],
      elapsed: context.durationMs,
    };
  }
  const parsed = tool === 'codemode' ? parseCodeOutput(text) : undefined;
  const sections: Section[] = [];
  const calls = Array.isArray(details.calls) ? details.calls.filter(record) : [];
  const errors = calls.filter((c) => c.status === 'error' || c.status === 'cancelled').length;
  const running = calls.filter((c) => c.status === 'running');
  const cost = calls.reduce((sum, c) => sum + (typeof c.cost === 'number' ? c.cost : 0), 0);
  const metadata = [
    calls.length ? `${calls.length} ${calls.length === 1 ? 'call' : 'calls'}` : '',
    errors ? `${errors} unsuccessful` : '',
    cost > 0 ? `$${Number(cost.toPrecision(4))}` : '',
    details.truncated === true || record(details.truncation) ? 'Truncated' : '',
  ];
  if (partial) {
    const progress = describeReport(record(details.progress) ? details.progress : details);
    if (progress?.progress !== undefined) sections.push(progress);
  }
  if (partial && running.length)
    sections.push({
      label: 'In progress',
      rows: running.slice(-4).map((call) => ({ text: scalar(call.name), tone: 'accent' })),
    });
  if (!partial && errors)
    sections.push({
      label: 'Nested calls',
      rows: calls
        .filter((c) => c.status === 'error' || c.status === 'cancelled')
        .map((c) => ({ text: scalar(c.name), meta: scalar(c.status), tone: 'warning' })),
    });
  const options = { tool, failed, partial };
  const path = record(context.args) ? scalar(context.args.path ?? context.args.file_path) : '';
  const language = tool === 'read' && path ? getLanguageFromPath(path) : undefined;
  const structured = details.structuredContent;
  const worker = partial ? undefined : workerDisplay({ tool, args: context.args, text, details, failed });
  if (worker) {
    sections.push(worker.section);
  } else if (tool === 'write') {
    if (failed)
      sections.push({
        rows: text
          .split('\n')
          .filter(Boolean)
          .slice(-3)
          .map((line) => ({ text: line, tone: 'error' })),
      });
  } else if (parsed) {
    let position = 0;
    for (const part of parsed.parts) {
      if (sections.length > 32 && part.kind !== 'error') continue;
      if (part.kind === 'image') {
        sections.push({ label: images[position++] ?? 'Image', rows: [{ text: part.text, tone: 'accent' }] });
      } else if (part.kind === 'console') {
        sections.push({
          label: 'Console',
          rows: part.text.split('\n').map((line) => ({ text: line, tone: 'muted' })),
        });
      } else if (part.kind === 'error')
        sections.unshift(...parseResult({ ...options, text: part.text, failed: true }));
      else sections.push(...parseResult({ ...options, text: part.text, failed: !parsed.seconds && failed }));
    }
    images.splice(0, position);
  } else if (!failed && structured != null && tool.startsWith('mcp__')) {
    sections.push(...parseResult({ ...options, text: JSON.stringify(structured) }));
  } else if (
    tool === 'read' &&
    !failed &&
    /(?:^|\/)(?:\.env(?:\..*)?|\.npmrc|\.zshrc|\.netrc|credentials(?:\.json)?|auth\.json|.*\.pem)$/i.test(
      path,
    )
  ) {
    sections.push({ rows: [{ text: 'Sensitive file · preview hidden', tone: 'muted' }] });
  } else if (!failed && language && !images.length && !['json', 'markdown', 'md'].includes(language)) {
    sections.push({
      language,
      rows: text
        .split('\n')
        .slice(0, 40)
        .map((line) => ({ text: line })),
    });
  } else if (failed || !images.length || !/^Read image file \[image\/[^\]]+\]$/.test(text.trim())) {
    sections.push(...parseResult({ ...options, text }));
  }
  for (const caption of images) sections.push({ label: caption, rows: [] });
  if (details.imageUnsupportedByModel)
    sections.push({
      rows: [{ text: 'The model received a placeholder instead of the image.', tone: 'warning' }],
    });
  const elapsed =
    context.durationMs ?? (parsed?.seconds !== undefined ? Number(parsed.seconds) * 1000 : undefined);
  const hasError = calls.some((call) => call.status === 'error') || sections.some(
    (section) => section.label === 'Diagnostic' || section.label === 'Error' ||
      (section.label === 'Tests' && section.rows.some((row) => row.tone === 'error')),
  );
  const warning = errors > 0 || sections.some(
    (section) => section.label === 'Review' && section.rows[0]?.tone === 'warning',
  );
  return {
    text: worker?.text ?? text,
    sections,
    shell,
    failed: failed || worker?.failed === true || parsed?.failed === true || (!partial && hasError),
    warning: warning || worker?.warning === true,
    metadata: metadata.filter(Boolean),
    elapsed: elapsed === undefined ? '' : duration(elapsed),
  };
}
