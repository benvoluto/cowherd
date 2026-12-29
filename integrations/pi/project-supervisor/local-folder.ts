import { existsSync, lstatSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isLocalFolder, localBranch, runGit } from './workflow.ts';

export function hasGitRepository(folder: string) {
  try { return runGit({ folder, args: ['rev-parse', '--is-inside-work-tree'] }) === 'true'; }
  catch { return false; }
}

export function hasCommit(folder: string) {
  try { return runGit({ folder, args: ['rev-parse', '--verify', 'HEAD^{commit}'] }).length > 0; }
  catch { return false; }
}

export function initializeLocalFolder(folder: string) {
  if (hasGitRepository(folder) || existsSync(join(folder, '.git'))) throw new Error('This folder is already inside a Git repository.');
  runGit({ folder, args: ['init', '--initial-branch', localBranch] });
  runGit({ folder, args: ['config', '--local', 'cowherd.localFolder', 'true'] });
  try { runGit({ folder, args: ['var', 'GIT_AUTHOR_IDENT'] }); }
  catch {
    runGit({ folder, args: ['config', '--local', 'user.name', 'Cowherd'] });
    runGit({ folder, args: ['config', '--local', 'user.email', 'cowherd@local.invalid'] });
  }
}

export function listSnapshotFiles(folder: string) {
  if (!isLocalFolder(folder) || hasCommit(folder) ||
    realpathSync(runGit({ folder, args: ['rev-parse', '--show-toplevel'] })) !== realpathSync(folder) ||
    runGit({ folder, args: ['ls-files', '--cached'] }).length > 0) {
    throw new Error('Only an unstaged Cowherd local folder can be snapshotted.');
  }
  return runGit({ folder, args: ['ls-files', '--others', '--exclude-standard', '-z'], preserveWhitespace: true })
    .split('\0').filter((path) => path.length > 0 && path.split('/').every((segment) => !segment.startsWith('.')) &&
      lstatSync(resolve(folder, path)).isFile());
}

export function snapshotLocalFolder(options: { folder: string; files: string[] }) {
  const { folder, files } = options;
  if (JSON.stringify(files) !== JSON.stringify(listSnapshotFiles(folder))) {
    throw new Error('The folder contents changed. Review the snapshot again.');
  }
  if (files.length > 0) runGit({ folder, args: ['--literal-pathspecs', 'add', '--', ...files] });
  runGit({ folder, args: ['-c', 'user.name=Cowherd', '-c', 'user.email=cowherd@local.invalid',
    'commit', '--allow-empty', '-m', 'Save initial Cowherd folder snapshot'] });
}