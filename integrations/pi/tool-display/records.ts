import { type RecordValue, type Row, type Section, progress, record, scalar, statusTone } from './output.ts';

function label(value: unknown) {
  return record(value) ? scalar(value.name ?? value.login ?? value.displayName) : scalar(value);
}

function timestamp(value: unknown) {
  const raw = scalar(value);
  if (!/^\d{4}-\d\d-\d\dT/.test(raw) && !/^\d{10}\.\d+$/.test(raw)) return raw;
  const time = raw.includes('T') ? Date.parse(raw) : Number(raw) * 1000;
  return Number.isFinite(time) ? new Date(time).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : raw;
}

function itemRow(item: RecordValue, tool = ''): Row | undefined {
  const url = scalar(item.url ?? item.permalink ?? item.permalink_url ?? item.html_url ?? item.web_url);
  const name = scalar(item.title ?? item.name ?? item.subject);
  const state = scalar(item.state ?? item.status);
  if (item.path && item.line && item.body) {
    const reviewer = label(item.author ?? item.user);
    return {
      text: `${reviewer ? `${reviewer}: ` : ''}${scalar(item.body)}`,
      meta: `${scalar(item.path).split('/').at(-1)}:${scalar(item.line)}`,
      url,
    };
  }
  if (
    item.number !== undefined &&
    (item.headRefName !== undefined || item.isDraft !== undefined || /\/pull\/\d+/.test(url))
  ) {
    const checks = Array.isArray(item.statusCheckRollup) ? item.statusCheckRollup.filter(record) : [];
    const states = checks.map((check) => scalar(check.conclusion || check.state || check.status));
    const failed = states.filter((value) => statusTone(value) === 'error').length;
    const pending = states.filter((value) => /PENDING|IN_PROGRESS|QUEUED/.test(value)).length;
    const ci = failed
      ? `${failed} failed`
      : pending
        ? `${pending} pending`
        : checks.length
          ? `${states.filter((s) => s === 'SUCCESS').length}/${checks.length} passed`
          : '';
    const review = scalar(item.reviewDecision).replaceAll('_', ' ').toLowerCase();
    const threads = item.unresolvedThreads ?? item.unresolvedReviewThreads;
    const meta = [
      item.isDraft === true ? 'Draft' : state,
      review,
      ci,
      item.mergeable === 'CONFLICTING' ? 'Conflicting' : '',
      typeof threads === 'number' ? `${threads} open threads` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    return {
      text: `#${scalar(item.number)}  ${name || scalar(item.headRefName)}`,
      url,
      meta,
      tone: statusTone(`${meta} ${scalar(item.reviewDecision)}`),
    };
  }
  if (
    item.conclusion !== undefined ||
    (typeof item.context === 'string' && state !== '') ||
    item.bucket !== undefined
  ) {
    const meta = scalar(item.conclusion || item.bucket || state);
    return {
      text: name || scalar(item.context),
      meta,
      url: url || scalar(item.detailsUrl ?? item.targetUrl ?? item.link),
      tone: statusTone(meta),
    };
  }
  if (typeof item.completed === 'boolean' && (item.gid !== undefined || tool.includes('asana'))) {
    const due = scalar(item.due_on);
    const overdue =
      !item.completed && /^\d{4}-\d\d-\d\d$/.test(due) && due < new Date().toLocaleDateString('sv-SE');
    const meta = [label(item.assignee), overdue ? `Overdue ${due}` : due, label(item.priority)]
      .filter(Boolean)
      .join(' · ');
    return {
      text: `${item.completed ? '✓' : '○'}  ${name}`,
      meta,
      url,
      tone: overdue ? 'warning' : item.completed ? 'success' : 'toolOutput',
    };
  }
  if (typeof item.text === 'string' && (item.ts !== undefined || tool.includes('slack'))) {
    const author = label(item.user ?? item.author ?? item.username);
    const meta = [
      label(item.channel),
      timestamp(item.ts ?? item.timestamp),
      item.reply_count ? `${scalar(item.reply_count)} replies` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    return { text: `${author ? `${author}: ` : ''}${item.text}`, meta, url };
  }
  if (
    (item.pid !== undefined || item.address !== undefined || item.role !== undefined) &&
    (state || item.program || item.agent)
  ) {
    const text = [
      item.parent ? '↳' : '',
      name || label(item.program ?? item.agent ?? item.role),
      scalar(item.address),
      item.pid ? `PID ${scalar(item.pid)}` : '',
    ]
      .filter(Boolean)
      .join('  ');
    const meta = [
      (record(item.status) ? scalar(item.status.state) : scalar(item.status)) || state,
      scalar(item.elapsed),
      item.count ? `${scalar(item.count)} processes` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    return { text, meta, tone: statusTone(meta) };
  }
  if (item.severity && (item.headline || item.comment || item.message)) {
    const meta = [scalar(item.verdict), scalar(item.severity), scalar(item.file), scalar(item.line)]
      .filter(Boolean)
      .join(' · ');
    return {
      text: scalar(item.headline || item.comment || item.message),
      meta,
      tone: item.severity === 'must_fix' ? 'error' : 'warning',
      url,
    };
  }
  if (record(item.score) && typeof item.score.enabled === 'number') {
    const score = item.score.enabled;
    return { text: name, meta: `${score}/100`, tone: score === 100 ? 'success' : 'warning' };
  }
  if (item.readyState || item.deploymentId || (state && (item.environment || item.pipeline || item.image))) {
    const meta = scalar(item.readyState ?? state);
    return {
      text: [
        name || label(item.pipeline ?? item.image ?? item.deploymentId),
        label(item.environment ?? item.target),
      ]
        .filter(Boolean)
        .join(' · '),
      meta,
      tone: statusTone(meta),
      url: url || scalar(item.webUrl),
    };
  }
  if (name && url) {
    const meta = [
      label(item.source ?? item.datasource ?? item.app),
      label(item.author ?? item.owner),
      timestamp(item.updatedAt ?? item.date),
    ]
      .filter(Boolean)
      .join(' · ');
    return { text: name, meta, url, tone: 'accent' };
  }
}

function metric(value: unknown): string {
  if (!Array.isArray(value) || value.length < 2 || !value.every(Number.isFinite)) return '';
  const samples = value.slice(-30);
  const low = Math.min(...samples);
  const high = Math.max(...samples);
  const spark = samples.map((n) => '▁▂▃▄▅▆▇█'[Math.round((7 * (n - low)) / (high - low || 1))]).join('');
  return `${spark}  ${samples.at(-1)}`;
}

export function describeRecords(input: { items: RecordValue[]; tool: string }): Section | undefined {
  const { items, tool } = input;
  const rows: Row[] = [];
  for (const item of items) {
    const source = record(item.document) ? item.document : item;
    const row = itemRow(source, tool);
    if (!row) return;
    rows.push(row);
    const snippet = scalar(
      item.snippet ??
        item.excerpt ??
        item.summary ??
        (Array.isArray(item.snippets) ? label(item.snippets[0]) : undefined),
    );
    if (snippet) rows.push({ text: snippet, tone: 'muted' });
  }
  const first = items[0];
  const category =
    first?.number !== undefined && (first.headRefName !== undefined || first.isDraft !== undefined)
      ? 'Pull requests'
      : first?.gid !== undefined
        ? 'Tasks'
        : first?.ts !== undefined
          ? 'Messages'
          : first?.address !== undefined || first?.pid !== undefined
            ? 'Agents & processes'
            : first?.readyState || first?.deploymentId
              ? 'Deployments'
              : undefined;
  return { label: category, rows };
}

export function describeReport(item: RecordValue): Section | undefined {
  if (Array.isArray(item.standards)) {
    const rows = item.standards.filter(record).flatMap((value) => itemRow(value) ?? []);
    if (rows.length) return { label: `Standards · ${scalar(item.subject)}`, rows };
  }
  if (Array.isArray(item.findings) && (item.run_id || item.status)) {
    const findings = item.findings.filter(record);
    const status = scalar(item.status);
    const cost = typeof item.cost_usd === 'number' ? ` · $${item.cost_usd.toFixed(2)}` : '';
    const coverage = record(item.coverage) ? item.coverage : {};
    const unverified =
      typeof coverage.unverified === 'number'
        ? coverage.unverified
        : findings.filter((finding) => finding.verdict === 'unverified').length;
    const budget = typeof item.budget_usd === 'number' && item.budget_usd > 0 ? item.budget_usd : undefined;
    return {
      label: 'Review',
      progress:
        budget !== undefined && typeof item.cost_usd === 'number'
          ? Math.max(0, Math.min(1, item.cost_usd / budget))
          : undefined,
      rows: [
        {
          text: `${status} · ${findings.length} findings${cost}${budget !== undefined ? ` of $${budget}` : ''}`,
          tone: statusTone(status),
        },
        ...(unverified ? [{ text: `${unverified} unverified`, tone: 'warning' } satisfies Row] : []),
        ...findings.flatMap((value) => itemRow(value) ?? []),
      ],
    };
  }
  const current = item.current ?? item.completed ?? item.processed;
  if (typeof current === 'number' && typeof item.total === 'number') {
    return progress({
      current,
      total: item.total,
      label: `${current} / ${item.total}  ${scalar(item.message ?? item.label ?? item.status)}`,
    });
  }
  if (typeof item.percent === 'number')
    return progress({
      current: item.percent,
      total: 100,
      label: scalar(item.message ?? item.status) || 'Progress',
    });
  if (
    !Object.keys(item).some((key) =>
      /^(?:cost(_usd)?|budget(_usd)?|input_?tokens|output_?tokens|metrics|samples|latency_?ms|usage|cache_?hit_?rate)$/i.test(
        key,
      ),
    )
  )
    return;
  const values = record(item.metrics) ? item.metrics : record(item.usage) ? item.usage : item;
  const rows = Object.entries(values).flatMap(([key, value]) => {
    const meta =
      typeof value === 'number'
        ? /^(cost|budget)/i.test(key)
          ? `$${Number(value.toPrecision(5))}`
          : value.toLocaleString('en-US')
        : metric(value);
    return meta ? [{ text: key.replaceAll('_', ' '), meta }] : [];
  });
  const cost = values.cost_usd ?? values.cost;
  const budget = values.budget_usd ?? values.budget;
  const ratio =
    typeof cost === 'number' && typeof budget === 'number' && cost >= 0 && budget > 0
      ? Math.min(1, cost / budget)
      : undefined;
  if (rows.length) return { label: 'Metrics', rows, progress: ratio };
}
