import { type Row, type Section, progress, statusTone } from './output.ts';

const diagnostic =
  /^(?:\s*(?:error(?:\b|:)|fatal:|fail(?:ed)?\b|conflict\b|[\w.]+(?:Error|Exception):|panic:|npm err!|ERR_PNPM_|HTTP(?:\/\S+)? [45]\d\d\b))|\berror TS\d+:|permission denied|budget .{0,40}exhausted|rate limit exceeded|command timed out|non-zero exit|exited with code [1-9]/i;

export function errorRows(text: string): Row[] {
  const lines = text.split('\n').filter((line) => line.trim() !== '');
  const index = lines.findIndex((line) => diagnostic.test(line));
  const start = index < 0 ? Math.max(lines.length - 3, 0) : index;
  const selected = lines.slice(start, start + 3).filter((line) => !/^\s*at /.test(line));
  const rest = lines.slice(start + 3).filter((line) => diagnostic.test(line));
  if (rest.length) selected.push(`+ ${rest.length} more diagnostics`);
  return selected.map((line) => ({ text: line, tone: 'error' }));
}

export function progressSection(text: string): Section | undefined {
  const last = text.trimEnd().split('\n').at(-1) ?? '';
  const transfer = last.match(/^Progress: resolved (\d+), reused (\d+), downloaded (\d+), added (\d+)/i);
  if (transfer)
    return {
      label: 'Package progress',
      rows: [
        { text: `${transfer[1]} resolved · ${transfer[2]} reused`, tone: 'accent' },
        { text: `${transfer[3]} downloaded · ${transfer[4]} added`, tone: 'muted' },
      ],
    };
  const percent = last.match(/(?:^|\s)(\d{1,3}(?:\.\d+)?)%(?:\s|$|,)/);
  const ratio = last.match(/\b(\d+)\s*(?:\/|of)\s*(\d+)\b/i);
  if (
    !/^(?:\s*(?:progress|fetching|building|installing|downloading|linking|uploading|compiling|processing|receiving|resolving|counting|writing|running|enumerating|checking|deploying|\[|\d+%))/i.test(
      last,
    )
  )
    return;
  if (ratio) return progress({ current: Number(ratio[1]), total: Number(ratio[2]), label: last });
  if (percent) return progress({ current: Number(percent[1]), total: 100, label: last });
}

function testResults(lines: string[]): Section | undefined {
  const summary = lines.filter((line) =>
    /^\s*(?:Test (?:Files|Suites)|Tests?\s*:|Tests\s+\d|Duration\s+\d|# (?:tests|pass|fail|skipped|cancelled) \d|[= ]*\d+ (?:passed|failed|skipped)\b)/i.test(
      line,
    ),
  );
  if (!summary.length) return;
  const failures = lines.filter((line) =>
    /^(?:\s*(?:FAIL(?:ED)?\s|[✗×✕]|not ok |[\w.]+Error:|\d+\) \[))/.test(line),
  );
  const suites = lines.filter(
    (line) => /^\s*(?:✓|PASS\s)/.test(line) && /(?:test|spec)\.[cm]?[jt]sx?/.test(line),
  );
  const totals = summary.filter((line) => !/^\s*# (?:tests|pass|fail|skipped|cancelled) /.test(line));
  const tap = summary.filter((line) => /^\s*# (?:tests|pass|fail|skipped|cancelled) /.test(line));
  if (tap.length) totals.push(tap.map((line) => line.trim().slice(2)).join(' · '));
  return {
    label: 'Tests',
    rows: [
      ...totals.map((line): Row => ({
        text: line.trim(),
        tone: /\b(?:fail|cancelled) [1-9]/.test(line)
          ? 'error'
          : statusTone(line.replace(/\b0 (?:failed|cancelled|skipped)\b|\b(?:fail|cancelled|skipped) 0\b/g, '')),
      })),
      ...failures.map((line): Row => ({ text: line.trim(), tone: 'error' })),
      ...suites.map((line): Row => ({ text: line.trim(), tone: 'success' })),
    ],
  };
}

function changes(lines: string[]): Section {
  let added = 0;
  let removed = 0;
  let lineNumber = 0;
  const rows = lines.map((line): Row => {
    if (/^(?:diff --git|\+\+\+ |--- |@@)/.test(line)) {
      const hunk = line.match(/^@@ .*?\+(\d+)/);
      if (hunk) lineNumber = Number(hunk[1]);
      return { text: line, tone: 'accent' };
    }
    const addition = line.startsWith('+');
    const deletion = line.startsWith('-');
    if (addition) added++;
    if (deletion) removed++;
    const prefix = lineNumber && !deletion ? `${lineNumber++}  ` : '';
    return { text: prefix + line, tone: addition ? 'success' : deletion ? 'error' : 'muted' };
  });
  return { label: `Diff  +${added}  −${removed}`, rows };
}

export function parseText(input: { text: string; tool: string; failed: boolean; partial: boolean }): Section {
  const { text, tool, failed, partial } = input;
  const lines = text.trimEnd().split('\n');
  if (!failed && /^(?:diff --git |@@ |--- .+\n\+\+\+ )/m.test(text)) return changes(lines);
  if (!failed && tool === 'read' && /^#{1,6} /m.test(text) && text.length < 32000)
    return { markdown: text, rows: [] };
  if (!failed) {
    const bar = progressSection(text);
    if (
      bar &&
      (partial || lines.length === 1 || lines.slice(0, -1).some((line) => /\d%|^Progress:/.test(line)))
    )
      return bar;
  }
  const tests = testResults(lines);
  if (tests) return tests;
  if (failed || lines.some((line) => diagnostic.test(line)))
    return { label: 'Diagnostic', rows: errorRows(text) };
  if (
    (lines.length > 1 ||
      /^## (?:No commits yet on |HEAD |\S+\.\.\.)/.test(text) ||
      !text.startsWith('## ')) &&
    lines.every(
      (line, index) =>
        (index === 0 && line.startsWith('## ')) || /^(?:[MADRCU][ MADRCU]| [MADRCU]|\?\?|!!) .+/.test(line),
    )
  ) {
    const rows = lines.map((line): Row => {
      if (line.startsWith('## ')) return { text: `⎇  ${line.slice(3)}`, tone: 'accent' };
      const status = line.slice(0, 2).trim();
      return {
        text: `${status}  ${line.slice(3)}`,
        tone: /[DU]/.test(status) ? 'error' : /[A?]/.test(status) ? 'success' : 'warning',
      };
    });
    if (lines.length === 1 && text.startsWith('## '))
      rows.push({ text: 'No changes listed', tone: 'success' });
    return { label: 'Git status', rows };
  }
  if (
    lines.every((line) =>
      /^(?:[a-f0-9]{7,40} |[ *+] [\w./-]+\s+[a-f0-9]{7,40} |\/[^\n]+\s+[a-f0-9]{7,40} \[)/.test(line),
    )
  ) {
    return {
      label: 'Git',
      rows: lines.map((line) => ({ text: line, tone: line.startsWith('*') ? 'accent' : 'toolOutput' })),
    };
  }
  const checks = lines.map((line) =>
    line.match(
      /^([^\t]+)\t(pass|fail|pending|skipping|cancel|success|failure)\t([^\t]*)\t(https?:\/\/[^\s]+)(?:\t.*)?$/i,
    ),
  );
  if (checks.every((match) => match !== null)) {
    return {
      label: 'CI checks',
      rows: checks.map(([, name, state, time, url]) => ({
        text: name,
        meta: [state, time].filter(Boolean).join(' · '),
        url,
        tone: statusTone(state),
      })),
    };
  }
  const matches = lines.map((line) => line.match(/^([^\n:]+):(\d+)(?::(\d+))?:\s?(.*)$/));
  if (matches.every((match) => match !== null)) {
    const files = new Map<string, Row[]>();
    for (const match of matches) {
      if (!files.has(match[1])) files.set(match[1], [{ text: match[1], tone: 'mdCode' }]);
      files.get(match[1])?.push({ text: `  ${match[2]}  ${match[4]}` });
    }
    return { label: `${matches.length} matches · ${files.size} files`, rows: [...files.values()].flat() };
  }
  if (
    tool === 'find' ||
    tool === 'ls' ||
    (lines.length > 1 && lines.every((line) => /^(?:[\w.-]+\/)*[\w.-]+(?:\/|\.[a-z0-9]{1,8})$/i.test(line)))
  ) {
    const paths = lines
      .slice()
      .sort((a, b) => Number(b.endsWith('/')) - Number(a.endsWith('/')) || a.localeCompare(b));
    const rows: Row[] = [];
    const previous: string[] = [];
    for (const path of paths) {
      const parts = path.replace(/\/$/, '').split('/');
      let depth = 0;
      while (depth < parts.length - 1 && parts[depth] === previous[depth]) depth++;
      previous.length = depth;
      for (; depth < parts.length; depth++) {
        const folder = depth < parts.length - 1 || path.endsWith('/');
        rows.push({
          text: `${'  '.repeat(Math.min(8, depth))}${folder ? '▾ ' : '  '}${parts[depth]}${folder ? '/' : ''}`,
          tone: folder ? 'accent' : 'toolOutput',
        });
        if (folder) previous.push(parts[depth]);
      }
      if (rows.length > 100) break;
    }
    return { label: `${paths.length} paths`, rows };
  }
  if (/^(?:#{1,6} |```|[-*] \[[ x]\] |\|.+\|\n\|[ |:-]+\|)/m.test(text) && text.length < 32000)
    return { markdown: text, rows: [] };
  const deployment = /\b(?:Buildkite|Vercel|Deploy(?:ed|ing|ment)|Docker|[Bb]uild #\d+)\b/.test(text);
  const rows: Row[] = [];
  let repeat = 1;
  for (const line of lines) {
    const prior = rows.at(-1);
    if (prior && line === prior.text && line !== '') {
      prior.meta = `× ${++repeat}`;
      continue;
    }
    repeat = 1;
    const url = line.match(/https?:\/\/[^\s<>]+/)?.[0];
    const timestamp = line.match(/^(\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:\.\d+)?Z?)\s+(.+)$/);
    rows.push({ text: timestamp?.[2] ?? line, meta: timestamp?.[1], tone: statusTone(line), url });
  }
  return { label: deployment ? 'Build & deployment' : undefined, rows };
}
