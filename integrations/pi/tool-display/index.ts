import {
  type ExtensionAPI,
  type ExtensionContext,
  AssistantMessageComponent,
  copyToClipboard,
  UserMessageComponent,
} from '@earendil-works/pi-coding-agent';
import { Container, getCapabilities, rgbColor, setCapabilities, type TuiMouseEvent, truncateToWidth, visibleWidth } from '@earendil-works/pi-tui';
import { type Mode, toolCard } from './card.ts';
import { previewLocalImage } from './local-image.ts';
import { workerTools } from './workers.ts';
import { record } from './output.ts';
import { lineText } from './presentation.ts';
import { formatHerdrNotices } from './herdr-notice.ts';

const scratchpadSummaryTools = new Map<string, [string, string]>([
  ['web_search', ['web search', 'web searches']],
  ['fetch_content', ['page fetch', 'page fetches']],
  ['source_check', ['source check', 'source checks']],
  ['get_search_content', ['result lookup', 'result lookups']],
  ['codemode', ['code run', 'code runs']],
  ['bash', ['shell command', 'shell commands']],
  ['powershell', ['shell command', 'shell commands']],
]);

const tools = new Set([
  ...workerTools.keys(),
  'codemode',
  'report_progress',
  'bash',
  'powershell',
  'write',
  'read',
  'edit',
  'ls',
  'find',
  'grep',
  'web_search',
  'fetch_content',
  'source_check',
  'get_search_content',
]);

function isMode(value: string): value is Mode {
  return value === 'compact' || value === 'standard' || value === 'expanded';
}

// Pi's Markdown hook runs before wrapping, so frame the native TUI rows rather than rewriting prompts.
function frameUserMessages(ui: ExtensionContext['ui']) {
  const prototype = UserMessageComponent.prototype;
  const nativeRender = prototype.render;
  const cache = new WeakMap<readonly string[], readonly string[]>();
  function render(this: UserMessageComponent, width: number) {
    if (width < 8) return nativeRender.call(this, width);
    const inner = width - 2;
    const lines = nativeRender.call(this, inner);
    if (lines.length === 0) return lines;
    const previous = cache.get(lines);
    if (previous !== undefined) return previous;
    const padding = ' '.repeat(inner);
    const first = lines[0];
    const last = lines.at(-1);
    if (
      lines.length < 3 ||
      !first?.includes(padding) ||
      !last?.includes(padding) ||
      lines.some((line) => visibleWidth(line) !== inner)
    ) {
      return nativeRender.call(this, width);
    }
    const background = process.env.FOLLOWUPS_SCRATCHPAD === '1'
      ? rgbColor(247, 239, 201)
      : rgbColor(234, 242, 255);
    const nativeBackground = ui.theme.getBgAnsi('userMessageBg');
    const fill = (text: string) => ui.theme.style(text.replaceAll(nativeBackground, ''), { bg: background });
    const paddingRow = fill(' '.repeat(width));
    // Keep Pi's OSC 133 navigation markers on the original padding rows.
    const framed = [
      first.replace(padding, '').replaceAll(nativeBackground, '') + paddingRow,
      ...lines.slice(1, -1).map((line) => fill(` ${line} `)),
      last.replace(padding, '').replaceAll(nativeBackground, '') + paddingRow,
    ];
    cache.set(lines, framed);
    return framed;
  }
  prototype.render = render;
  return () => {
    if (prototype.render === render) prototype.render = nativeRender;
  };
}

const shellLanguage = /^(?:bash|sh|shell|zsh|fish|shellscript)(?:\s|$)/i;

export function findLatestShellBlock(markdown: string) {
  let fence: { marker: string; indent: number; shell: boolean; lines: string[] } | undefined;
  let latest: string | undefined;
  for (const line of markdown.split(/\r?\n/)) {
    const match = /^( {0,3})(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence === undefined) {
      if (match !== null) fence = {
        marker: match[2], indent: match[1].length, shell: shellLanguage.test(match[3].trimStart()), lines: [],
      };
    } else if (match !== null && match[2].startsWith(fence.marker) && match[3].trim() === '') {
      if (fence.shell && fence.lines.length > 0) latest = fence.lines.join('\n');
      fence = undefined;
    } else if (fence.shell) {
      const leading = /^ */.exec(line)?.[0].length ?? 0;
      fence.lines.push(line.slice(Math.min(fence.indent, leading)));
    }
  }
  return latest;
}

function styleShellFences(ui: ExtensionContext['ui']) {
  const prototype = AssistantMessageComponent.prototype;
  const nativeRender = prototype.render;
  const nativeMouse = prototype.handleMouse;
  const blocks = new WeakMap<AssistantMessageComponent, Map<number, string>>();
  const buttons = new WeakMap<AssistantMessageComponent, Map<number, { column: number; code: string }>>();
  let nextButton = 0;
  function render(this: AssistantMessageComponent, width: number) {
    const styles: unknown = Reflect.get(this, 'markdownTheme');
    if (typeof styles !== 'object' || styles === null ||
      !('codeBlockBorder' in styles) || typeof styles.codeBlockBorder !== 'function' ||
      !('highlightCode' in styles) || typeof styles.highlightCode !== 'function') {
      return nativeRender.call(this, width);
    }
    const { codeBlockBorder, highlightCode } = styles;
    let shellFence = false;
    styles.codeBlockBorder = (text: string) => {
      if (shellFence && text === '```') {
        shellFence = false;
        return '';
      }
      shellFence = text.startsWith('```') && shellLanguage.test(text.slice(3));
      return shellFence ? '' : codeBlockBorder(text);
    };
    styles.highlightCode = (code: string, language?: string) => {
      if (!shellFence) return highlightCode(code, language);
      const lines = code.split('\n');
      const columns = Math.min(100, lines.reduce((longest, line) => Math.max(longest, visibleWidth(line)), 0));
      const button = ++nextButton;
      const sources = blocks.get(this) ?? new Map<number, string>();
      sources.set(button, code);
      blocks.set(this, sources);
      const buttonColumn = Math.max(0, Math.min(columns + 2, width - 6));
      const copy = `${' '.repeat(buttonColumn)}\x1b]8;;pi-copy-shell:${button}\x1b\\⧉\x1b]8;;\x1b\\ `;
      return [copy, ...lines.map((line) => `  ${line}${' '.repeat(Math.max(0, columns - visibleWidth(line)))}  `),
        ' '.repeat(columns + 4)].map((line) => ui.theme.style(line, {
        fg: rgbColor(133, 239, 160), bg: rgbColor(23, 32, 28),
      }));
    };
    try {
      const targets = new Map<number, { column: number; code: string }>();
      const output = nativeRender.call(this, width).map((line, row) => line.replace(
        /\x1b\]8;;pi-copy-shell:(\d+)\x1b\\([\s\S]*?)\x1b\]8;;\x1b\\/g,
        (_marker, id: string, icon: string, position: number) => {
          const code = blocks.get(this)?.get(Number(id));
          if (code !== undefined) targets.set(row, { column: visibleWidth(line.slice(0, position)), code });
          return icon;
        },
      ));
      buttons.set(this, targets);
      return output;
    } finally {
      styles.codeBlockBorder = codeBlockBorder;
      styles.highlightCode = highlightCode;
    }
  }
  function handleMouse(this: AssistantMessageComponent, event: TuiMouseEvent) {
    const target = buttons.get(this)?.get(event.y);
    if (event.type === 'click' && event.button === 'left' && target?.column === event.x) {
      void copyToClipboard(target.code).then(
        () => ui.notify('Shell block copied', 'info'),
        () => ui.notify('Could not copy the shell block', 'error'),
      );
      return { handled: true };
    }
    return nativeMouse.call(this, event);
  }
  prototype.render = render;
  prototype.handleMouse = handleMouse;
  return () => {
    if (prototype.render === render) prototype.render = nativeRender;
    if (prototype.handleMouse === handleMouse) prototype.handleMouse = nativeMouse;
  };
}

export default function registerToolDisplay(pi: ExtensionAPI) {
  pi.registerMarkdownTransformer((markdown) => formatHerdrNotices(markdown), {
    messageTypes: ['user', 'assistant', 'custom'],
  });
  let mode: Mode = 'standard';
  let restoreMessages: (() => void) | undefined;
  let restoreShellFences: (() => void) | undefined;
  const active = new Map<string, { started: number; redraw?: () => void; query?: string }>();
  const recentTools: { name: string; topics: string[]; failed: boolean }[] = [];
  const scratchpadRemarks = new Map<string, [string, string]>();
  let timer: ReturnType<typeof setInterval> | undefined;
  let confirmation: ReturnType<typeof setTimeout> | undefined;
  let original: ReturnType<typeof getCapabilities> | undefined;
  const message = () =>
    `Tool display: ${mode} · /tool-display compact | standard | expanded · Ctrl+O for details`;

  pi.on('session_start', (event, context) => {
    if (context.mode !== 'tui') return;
    restoreMessages ??= frameUserMessages(context.ui);
    restoreShellFences ??= styleShellFences(context.ui);
    const capabilities = getCapabilities();
    // Herdr supports Kitty placements; Pi's fullscreen renderer cannot scroll iTerm2 images.
    if (
      process.env.HC_TERMINAL_ID &&
      !process.env.TMUX &&
      capabilities.images === 'iterm2' &&
      process.env.PI_IMAGE_PROTOCOL === 'iterm2'
    ) {
      original = capabilities;
      setCapabilities({ ...capabilities, images: 'kitty' });
    }
    if (event.reason === 'reload') {
      confirmation = setTimeout(() => context.ui.notify(message(), 'info'), 350);
      confirmation.unref();
    }
  });
  pi.on('tool_execution_start', (event, context) => {
    if (context.mode !== 'tui' || event.parentToolCallId) return;
    const query = process.env.FOLLOWUPS_SCRATCHPAD === '1' && event.toolName === 'web_search' && record(event.args)
      ? (Array.isArray(event.args.queries) ? event.args.queries.filter((item) => typeof item === 'string').join(', ') : event.args.query)
      : undefined;
    active.set(event.toolCallId, { started: Date.now(), query: typeof query === 'string' ? lineText(query).slice(0, 100) : undefined });
    if (timer === undefined) {
      timer = setInterval(() => {
        for (const task of active.values()) task.redraw?.();
      }, 500);
      timer.unref();
    }
  });
  function stopTimer() {
    if (active.size === 0) {
      clearInterval(timer);
      timer = undefined;
    }
  }
  pi.on('tool_execution_end', (event) => {
    const task = active.get(event.toolCallId);
    if (process.env.FOLLOWUPS_SCRATCHPAD === '1' && !event.parentToolCallId &&
      scratchpadSummaryTools.has(event.toolName)) {
      const result: unknown = event.result;
      const calls = record(result) && record(result.details) && Array.isArray(result.details.calls) ? result.details.calls : [];
      const topics = event.toolName === 'web_search'
        ? (task?.query === undefined ? [] : [task.query])
        : calls.filter(record).flatMap((call) => typeof call.name === 'string' ? [lineText(call.name).slice(0, 30)] : []);
      recentTools.push({ name: event.toolName, topics, failed: event.isError || calls.some((call) => record(call) && call.status === 'error') });
      if (recentTools.length === 5) {
        const searches = recentTools.filter((entry) => entry.name === 'web_search');
        const codeRuns = recentTools.filter((entry) => entry.name === 'codemode');
        const failures = recentTools.filter((entry) => entry.failed).length;
        const totals = new Map<string, { count: number; singular: string }>();
        for (const entry of recentTools) {
          const labels = scratchpadSummaryTools.get(entry.name);
          if (labels === undefined) continue;
          const [singular, plural] = labels;
          totals.set(plural, { count: (totals.get(plural)?.count ?? 0) + 1, singular });
        }
        const counts = [...totals].map(([plural, { count, singular }]) => `${count} ${count === 1 ? singular : plural}`);
        const queries = [...new Set(searches.flatMap((entry) => entry.topics))].filter((topic) => topic.length > 0);
        const executed = [...new Set(codeRuns.flatMap((entry) => entry.topics))].filter((topic) => topic.length > 0);
        const detail = [queries.length > 0 ? `Searched: ${queries.join('; ')}` : '',
          executed.length > 0 ? `Tools used: ${executed.join(', ')}` : ''].filter(Boolean).join(' · ');
        scratchpadRemarks.set(event.toolCallId, [
          `So far: ${counts.join(counts.length === 2 ? ' and ' : ', ')}.`,
          [failures > 0 ? `${failures} unsuccessful.` : '', detail].filter(Boolean).join(' ') || 'Still working on your request.',
        ]);
        recentTools.length = 0;
        task?.redraw?.();
      }
    }
    active.delete(event.toolCallId);
    stopTimer();
  });
  pi.on('agent_end', () => { recentTools.length = 0; });
  pi.on('agent_settled', () => {
    active.clear();
    stopTimer();
  });
  pi.on('session_shutdown', () => {
    clearTimeout(confirmation);
    restoreMessages?.();
    restoreMessages = undefined;
    restoreShellFences?.();
    restoreShellFences = undefined;
    recentTools.length = 0;
    scratchpadRemarks.clear();
    active.clear();
    stopTimer();
    if (original !== undefined) setCapabilities(original);
    original = undefined;
  });
  pi.registerCommand('copy-shell', {
    description: 'Copy the latest assistant shell block without display padding',
    async handler(_args, context) {
      for (const entry of [...context.sessionManager.getBranch()].reverse()) {
        if (entry.type !== 'message' || entry.message.role !== 'assistant') continue;
        for (const block of [...entry.message.content].reverse()) {
          if (block.type !== 'text') continue;
          const code = findLatestShellBlock(block.text);
          if (code === undefined) continue;
          try {
            await copyToClipboard(code);
            context.ui.notify('Shell block copied', 'info');
          } catch {
            context.ui.notify('Could not copy the shell block', 'error');
          }
          return;
        }
      }
      context.ui.notify('No shell block found in this conversation', 'warning');
    },
  });
  pi.registerCommand('tool-display', {
    description: 'Set tool output for this session: compact, standard, or expanded',
    async handler(args, context) {
      const value = args.trim().toLowerCase();
      if (isMode(value)) mode = value;
      context.ui.notify(message(), value && !isMode(value) ? 'warning' : 'info');
    },
  });
  pi.registerToolRenderer((name, next) => {
    if (name === 'ask_user_question') {
      const native = next();
      return {
        ...native,
        renderShell: 'self',
        renderCall(args, theme, context) {
          if (!context.isPartial || context.state?.hasDisplayResult === true) return new Container();
          const pending = native?.renderCall?.(args, theme, context);
          return {
            render: (width) => context.state?.hasDisplayResult === true ? [] : pending?.render(width) ?? [],
            invalidate: () => pending?.invalidate(),
          };
        },
        renderResult(result, options, theme, context) {
          if (options.isPartial && native?.renderResult !== undefined)
            return native.renderResult(result, options, theme, context);
          if (context.state !== undefined) context.state.hasDisplayResult = true;
          const card = toolCard({ tool: name, theme, context, result, mode: () => mode === 'compact' ? 'standard' : mode });
          if ((process.env.FOLLOWUPS_SCRATCHPAD === '1' && !context.expanded) ||
            result.content.some((block) => block.type === 'text' && block.text.trim().length > 0)) return card;
          const summary = native?.renderResult?.(result, options, theme, context);
          if (summary === undefined) return card;
          return {
            render(width) {
              const rows = summary.render(width);
              return rows.length === 0 ? card.render(width) : [...card.render(width), '', ...rows];
            },
            invalidate() {
              card.invalidate();
              summary.invalidate();
            },
          };
        },
      };
    }
    if (!tools.has(name) && !name.startsWith('mcp__')) {
      const native = next();
      if (native !== undefined) return native;
    }
    return {
      renderShell: 'self',
      renderCall(_args, theme, context) {
        if (!context.isPartial) return new Container();
        const task = active.get(context.toolCallId);
        if (task) task.redraw = context.invalidate;
        const pending = toolCard({ tool: name, theme, context, started: task?.started, mode: () => mode });
        // A streaming result replaces the placeholder rather than adding another card.
        return {
          render: (width) => (context.state?.hasDisplayResult ? [] : pending.render(width)),
          invalidate: () => pending.invalidate(),
        };
      },
      renderResult(result, _options, theme, context) {
        if (context.state) context.state.hasDisplayResult = true;
        const task = active.get(context.toolCallId);
        if (task) task.redraw = context.invalidate;
        const body = toolCard({ tool: name, theme, context, result, started: task?.started, mode: () => mode });
        const card = process.env.FOLLOWUPS_SCRATCHPAD === '1' && scratchpadSummaryTools.has(name)
          ? {
              render(width: number) {
                const lines = body.render(width);
                const remark = scratchpadRemarks.get(context.toolCallId);
                return remark === undefined ? lines : [...lines, ...remark.map((line) =>
                  theme.style(truncateToWidth(line, width), { fg: 'muted', italic: true }))];
              },
              invalidate: () => body.invalidate(),
            }
          : body;
        if ((process.env.FOLLOWUPS_SCRATCHPAD === '1' && !context.expanded) ||
          context.isError || context.isPartial || context.showImages === false || !getCapabilities().images ||
          result.content.some((block) => block.type === 'image')) return card;
        const markers = new Set(result.content.flatMap((block) => block.type === 'text'
          ? block.text.split('\n').filter((line) => line.startsWith('[Image saved to ')) : []));
        if (markers.size === 0) return card;
        const container = new Container();
        container.addChild(card);
        for (const marker of [...markers].slice(0, 3)) {
          const preview = previewLocalImage(marker);
          if (preview !== undefined) container.addChild(preview);
        }
        return container;
      },
    };
  });
}
