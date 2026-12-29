import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { getWorkflow, runGit, validatePlan } from '../../integrations/pi/project-supervisor/workflow.ts';
import { initializeLocalFolder, listSnapshotFiles, snapshotLocalFolder } from '../../integrations/pi/project-supervisor/local-folder.ts';

function createRepository(context) {
  const root = mkdtempSync(join(tmpdir(), 'cowherd-workflow-test-'));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const folder = join(root, 'repo');
  runGit({ folder: root, args: ['init', '-b', 'main', folder] });
  runGit({ folder, args: ['config', 'user.name', 'Cowherd Test'] });
  runGit({ folder, args: ['config', 'user.email', 'test@example.invalid'] });
  writeFileSync(join(folder, 'README.md'), 'Original\n');
  runGit({ folder, args: ['add', 'README.md'] });
  runGit({ folder, args: ['commit', '-m', 'Initial test fixture'] });
  return { root, folder };
}

function finishWorker(options) {
  const { job, file, content } = options;
  writeFileSync(join(job.folder, file), content);
  runGit({ folder: job.folder, args: ['add', '--', file] });
  runGit({ folder: job.folder, args: ['commit', '-m', `Edit ${file}`] });
  const commit = runGit({ folder: job.folder, args: ['rev-parse', 'HEAD'] });
  writeFileSync(job.report, JSON.stringify({ outcome: 'ready', commit, summary: `Edited ${file}` }));
  return commit;
}

test('parallel worktrees, resumed reports, dependency gates and branch-only publication', (context) => {
  const { root, folder } = createRepository(context);
  const origin = join(root, 'origin.git');
  runGit({ folder: root, args: ['init', '--bare', origin] });
  runGit({ folder, args: ['remote', 'add', 'origin', origin] });
  const initial = runGit({ folder, args: ['rev-parse', 'HEAD'] });
  const workflow = getWorkflow(folder);
  const branch = workflow.create([
    { id: 'first', task: 'Add first file', requires: [] },
    { id: 'second', task: 'Add second file', requires: [] },
    { id: 'check', task: 'Verify both files', requires: ['first', 'second'] },
  ]);
  const jobs = new Map();
  for (const id of ['first', 'second']) workflow.dispatch({ id, slot: id, start: (job) => jobs.set(id, job) });
  assert.notEqual(jobs.get('first').folder, jobs.get('second').folder);
  assert.throws(() => workflow.dispatch({ id: 'check', slot: 'third', start: assert.fail }), /prerequisite/);
  assert.throws(() => workflow.publish({ branch, remote: origin, commit: initial }), /every approved/);
  const resumed = getWorkflow(folder);
  const firstCommit = finishWorker({ job: jobs.get('first'), file: 'first.txt', content: 'One\n' });
  const secondCommit = finishWorker({ job: jobs.get('second'), file: 'second.txt', content: 'Two\n' });
  assert.equal(resumed.status().steps[0].report.commit, firstCommit);
  assert.throws(() => resumed.integrate({ id: 'first', commit: initial }), /approve its commit/);
  resumed.integrate({ id: 'first', commit: firstCommit });
  resumed.integrate({ id: 'second', commit: secondCommit });
  resumed.dispatch({ id: 'check', slot: 'third', start: (job) => jobs.set('check', job) });
  const checkCommit = runGit({ folder: jobs.get('check').folder, args: ['rev-parse', 'HEAD'] });
  writeFileSync(jobs.get('check').report, JSON.stringify({ outcome: 'ready', commit: checkCommit, summary: 'Verified both changes' }));
  resumed.integrate({ id: 'check', commit: checkCommit });
  assert.throws(() => resumed.publish({ branch, remote: origin, commit: initial }), /commit changed/);
  resumed.publish({ branch, remote: origin, commit: checkCommit });
  assert.equal(runGit({ folder: origin, args: ['for-each-ref', '--format=%(refname)', 'refs/heads'] }), `refs/heads/${branch}`);
  assert.equal(runGit({ folder, args: ['rev-parse', 'HEAD'] }), initial);
  assert.equal(runGit({ folder, args: ['status', '--porcelain'] }), '');
});

test('conflicting worker merges are aborted without advancing integration', (context) => {
  const { folder } = createRepository(context);
  const workflow = getWorkflow(folder);
  workflow.create(['first', 'second'].map((id) => ({ id, task: `Edit ${id}`, requires: [] })));
  const jobs = new Map();
  for (const id of ['first', 'second']) workflow.dispatch({ id, slot: id, start: (job) => jobs.set(id, job) });
  const first = finishWorker({ job: jobs.get('first'), file: 'README.md', content: 'First change\n' });
  const second = finishWorker({ job: jobs.get('second'), file: 'README.md', content: 'Second change\n' });
  workflow.integrate({ id: 'first', commit: first });
  const integration = workflow.status().integration;
  const before = runGit({ folder: integration, args: ['rev-parse', 'HEAD'] });
  assert.throws(() => workflow.integrate({ id: 'second', commit: second }));
  assert.equal(runGit({ folder: integration, args: ['rev-parse', 'HEAD'] }), before);
  assert.equal(runGit({ folder: integration, args: ['status', '--porcelain'] }), '');
  assert.equal(workflow.status().steps[1].job.integrated, false);
});

test('ordinary folders apply isolated text edits locally without publishing or overwriting changes', (context) => {
  const folder = mkdtempSync(join(tmpdir(), 'cowherd-text-folder-'));
  context.after(() => rmSync(folder, { recursive: true, force: true }));
  writeFileSync(join(folder, 'notes.txt'), 'Original notes\n');
  writeFileSync(join(folder, '.private'), 'not in worker snapshot');
  initializeLocalFolder(folder);
  const files = listSnapshotFiles(folder);
  assert.deepEqual(files, ['notes.txt']);
  snapshotLocalFolder({ folder, files });
  const workflow = getWorkflow(folder);
  const branch = workflow.create([{ id: 'edit', task: 'Edit notes', requires: [] }]);
  const jobs = [];
  workflow.dispatch({ id: 'edit', slot: 'Agent 1', start: (job) => jobs.push(job) });
  assert.equal(existsSync(join(jobs[0].folder, '.private')), false);
  const commit = finishWorker({ job: jobs[0], file: 'notes.txt', content: 'Edited notes\n' });
  workflow.integrate({ id: 'edit', commit });
  const integrationCommit = runGit({ folder: workflow.status().integration, args: ['rev-parse', 'HEAD'] });
  assert.equal(readFileSync(join(folder, 'notes.txt'), 'utf8'), 'Original notes\n');
  assert.throws(() => workflow.publish({ branch, remote: '', commit: integrationCommit }), /cannot be published/);
  writeFileSync(join(folder, 'notes.txt'), 'User draft\n');
  assert.throws(() => workflow.applyLocal({ commit: integrationCommit }), /clean original/);
  assert.equal(readFileSync(join(folder, 'notes.txt'), 'utf8'), 'User draft\n');
  writeFileSync(join(folder, 'notes.txt'), 'Original notes\n');
  workflow.applyLocal({ commit: integrationCommit });
  assert.equal(readFileSync(join(folder, 'notes.txt'), 'utf8'), 'Edited notes\n');
  assert.equal(readFileSync(join(folder, '.private'), 'utf8'), 'not in worker snapshot');
  assert.equal(runGit({ folder, args: ['remote'] }), '');
});

test('plan validation rejects unknown prerequisites and cycles', () => {
  assert.throws(() => validatePlan([{ id: 'one', task: 'One', requires: ['missing'] }]), /Unknown dependency/);
  assert.throws(() => validatePlan([{ id: 'one', task: 'One', requires: ['two'] }, { id: 'two', task: 'Two', requires: ['one'] }]), /cycle/);
});
