import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Type } from 'typebox';
import { Check } from 'typebox/value';

export const planSchema = Type.Array(Type.Object({
  id: Type.String({ pattern: '^[a-z0-9][a-z0-9-]{0,39}$' }),
  task: Type.String({ minLength: 1, maxLength: 4000 }),
  requires: Type.Array(Type.String()),
}), { minItems: 1, maxItems: 50 });
const reportSchema = Type.Object({ outcome: Type.Union([Type.Literal('ready'), Type.Literal('blocked')]), summary: Type.String(), commit: Type.String() });

function readReport(path: string) {
  if (!existsSync(path)) return null;
  const report: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!Check(reportSchema, report)) throw new Error('Invalid worker report.');
  return report;
}

const jobSchema = Type.Object({ slot: Type.String(), integrated: Type.Boolean() });
const stateSchema = Type.Object({
  run: Type.String({ pattern: '^[a-f0-9-]{36}$' }), base: Type.String(), plan: planSchema,
  jobs: Type.Record(Type.String(), jobSchema),
});
export type Plan = typeof planSchema.static;
type State = typeof stateSchema.static;

export const localBranch = 'cowherd-local';

export function runGit(options: { folder: string; args: string[]; preserveWhitespace?: boolean }) {
  const output = execFileSync('git', ['-C', options.folder, ...options.args], {
    encoding: 'utf8', timeout: 60_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  return options.preserveWhitespace === true ? output : output.trim();
}

export function isLocalFolder(folder: string) {
  return runGit({ folder, args: ['config', '--local', '--default', 'false', '--get', 'cowherd.localFolder'] }) === 'true';
}

export function validatePlan(plan: Plan) {
  if (!Check(planSchema, plan)) throw new Error('Invalid plan. Use unique lowercase step IDs and explicit dependencies.');
  const steps = new Map(plan.map((step) => [step.id, step]));
  if (steps.size !== plan.length) throw new Error('Step IDs must be unique.');
  const visiting = new Set<string>();
  const visited = new Set<string>();
  function visit(id: string) {
    if (visiting.has(id)) throw new Error(`Dependency cycle at ${id}.`);
    if (visited.has(id)) return;
    const step = steps.get(id);
    if (step === undefined) throw new Error(`Unknown dependency: ${id}.`);
    visiting.add(id);
    for (const parent of step.requires) visit(parent);
    visiting.delete(id);
    visited.add(id);
  }
  for (const step of plan) visit(step.id);
}

export function getWorkflow(folder: string) {
  const commonDirectory = runGit({ folder, args: ['rev-parse', '--path-format=absolute', '--git-common-dir'] });
  const directory = join(commonDirectory, 'cowherd');
  const stateFile = join(directory, 'workflow.json');
  const lock = join(directory, 'lock');
  function withLock<Return>(action: () => Return) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    if (lstatSync(directory).isSymbolicLink()) throw new Error('Cowherd state must be a real directory.');
    mkdirSync(lock, { mode: 0o700 });
    try { return action(); }
    finally { rmSync(lock, { recursive: true }); }
  }
  function save(state: State) {
    const temporary = join(directory, `${randomUUID()}.tmp`);
    writeFileSync(temporary, JSON.stringify(state, null, 2), { mode: 0o600, flag: 'wx' });
    renameSync(temporary, stateFile);
  }
  function load() {
    const value: unknown = JSON.parse(readFileSync(stateFile, 'utf8'));
    if (!Check(stateSchema, value)) throw new Error('Invalid Cowherd workflow state.');
    validatePlan(value.plan);
    return value;
  }
  function getPaths(state: State) {
    const run = join(directory, state.run);
    const branch = `cowherd/${state.run}/integration`;
    const integration = join(run, 'integration');
    return { branch, integration, worker: (id: string) => join(run, 'workers', id), report: (id: string) => join(run, `${id}.report`) };
  }
  return {
    create(plan: Plan) {
      validatePlan(plan);
      return withLock(() => {
        if (existsSync(stateFile)) throw new Error('A plan already exists for this Git repository. Reopen the existing plan.');
        const base = runGit({ folder, args: ['rev-parse', '--verify', 'HEAD^{commit}'] });
        const state: State = { run: randomUUID(), base, plan, jobs: {} };
        const paths = getPaths(state);
        mkdirSync(join(directory, state.run, 'workers'), { recursive: true, mode: 0o700 });
        runGit({ folder, args: ['worktree', 'add', '-b', paths.branch, '--', paths.integration, base] });
        save(state);
        return paths.branch;
      });
    },
    status() {
      if (!existsSync(stateFile)) return null;
      const state = load();
      const paths = getPaths(state);
      return { branch: paths.branch, integration: paths.integration, steps: state.plan.map((step) => ({
        ...step,
        job: Object.hasOwn(state.jobs, step.id) ? state.jobs[step.id] : null,
        report: readReport(paths.report(step.id)),
      })) };
    },
    dispatch(options: { id: string; slot: string; start: (job: { folder: string; report: string; task: string }) => void }) {
      return withLock(() => {
        const state = load();
        const step = state.plan.find((item) => item.id === options.id);
        if (step === undefined) throw new Error('Only approved plan steps can be dispatched.');
        if (Object.hasOwn(state.jobs, step.id)) throw new Error('This step has already been dispatched.');
        if (step.requires.some((id) => !Object.hasOwn(state.jobs, id) || state.jobs[id]?.integrated !== true)) {
          throw new Error('Integrate all prerequisite steps before dispatching this step.');
        }
        const paths = getPaths(state);
        const worker = paths.worker(step.id);
        const branch = `cowherd/${state.run}/worker-${step.id}`;
        if (!existsSync(worker)) runGit({ folder, args: ['worktree', 'add', '-b', branch, '--', worker, paths.branch] });
        options.start({ folder: worker, report: paths.report(step.id), task: step.task });
        state.jobs[step.id] = { slot: options.slot, integrated: false };
        save(state);
        return worker;
      });
    },
    integrate(options: { id: string; commit: string }) {
      const { id, commit } = options;
      return withLock(() => {
        const state = load();
        const job = state.plan.some((step) => step.id === id) && Object.hasOwn(state.jobs, id) ? state.jobs[id] : undefined;
        if (job === undefined || job.integrated) throw new Error('Only dispatched, unintegrated steps can be integrated.');
        const paths = getPaths(state);
        const report = readReport(paths.report(id));
        if (report?.outcome !== 'ready' || report.commit !== commit) throw new Error('Wait for a ready report and approve its commit before integrating.');
        for (const checkout of [paths.integration, paths.worker(id)]) {
          if (runGit({ folder: checkout, args: ['status', '--porcelain'] }).length > 0) {
            throw new Error(`Uncommitted changes in ${checkout}. Commit worker edits first; keep the integration worktree clean.`);
          }
        }
        const branch = `cowherd/${state.run}/worker-${id}`;
        if (runGit({ folder: paths.integration, args: ['branch', '--show-current'] }) !== paths.branch ||
          runGit({ folder: paths.worker(id), args: ['branch', '--show-current'] }) !== branch) {
          throw new Error('Cowherd worktrees must remain on their assigned branches.');
        }
        if (runGit({ folder: paths.worker(id), args: ['rev-parse', 'HEAD'] }) !== commit) {
          throw new Error('The worker commit changed. Ask for a fresh report and approval.');
        }
        try { runGit({ folder: paths.integration, args: ['merge', '--no-edit', '--no-ff', '--', commit] }); }
        catch (error) {
          if (existsSync(runGit({ folder: paths.integration, args: ['rev-parse', '--path-format=absolute', '--git-path', 'MERGE_HEAD'] }))) {
            runGit({ folder: paths.integration, args: ['merge', '--abort'] });
          }
          throw error;
        }
        job.integrated = true;
        save(state);
        return paths.branch;
      });
    },
    applyLocal(expected: { commit: string }) {
      return withLock(() => {
        const state = load();
        if (!isLocalFolder(folder)) throw new Error('Apply is only available for Cowherd local folders.');
        if (state.plan.some((step) => !Object.hasOwn(state.jobs, step.id) || state.jobs[step.id]?.integrated !== true)) {
          throw new Error('Finish integrating every approved plan step before applying.');
        }
        const { branch } = getPaths(state);
        const commit = runGit({ folder, args: ['rev-parse', '--verify', `refs/heads/${branch}^{commit}`] });
        if (commit !== expected.commit) throw new Error('The integration commit changed. Request approval again.');
        const target = runGit({ folder, args: ['rev-parse', '--show-toplevel'] });
        if (runGit({ folder: target, args: ['branch', '--show-current'] }) !== localBranch ||
          runGit({ folder: target, args: ['status', '--porcelain', '--untracked-files=no'] }).length > 0) {
          throw new Error('Open the clean original Cowherd folder on its local branch before applying.');
        }
        const head = runGit({ folder: target, args: ['rev-parse', 'HEAD'] });
        if (head === commit) return target;
        if (head !== state.base) throw new Error('The original folder has advanced. Cowherd will not replace your changes.');
        runGit({ folder: target, args: ['merge', '--ff-only', '--no-overwrite-ignore', '--', commit] });
        return target;
      });
    },
    publish(expected: { branch: string; remote: string; commit: string }) {
      return withLock(() => {
        const state = load();
        const { branch, integration } = getPaths(state);
        if (isLocalFolder(folder)) throw new Error('Local-folder workflows cannot be published. Use Apply to local folder.');
        if (state.plan.some((step) => !Object.hasOwn(state.jobs, step.id) || state.jobs[step.id]?.integrated !== true)) {
          throw new Error('Finish integrating every approved plan step before publishing.');
        }
        const remote = runGit({ folder: integration, args: ['remote', 'get-url', '--push', '--all', 'origin'] });
        const commit = runGit({ folder: integration, args: ['rev-parse', '--verify', `refs/heads/${branch}^{commit}`] });
        if (remote.includes('\n') || remote !== expected.remote || branch !== expected.branch || commit !== expected.commit) {
          throw new Error('The publication destination or commit changed. Request approval again.');
        }
        try { runGit({ folder: integration, args: ['push', '--no-follow-tags', '--', remote, `${commit}:refs/heads/${branch}`] }); }
        catch { throw new Error('Push failed. Check Git authentication, remote permissions, and whether the remote branch has diverged.'); }
        return branch;
      });
    },
  };
}
