import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../../integrations/herdr/supervisor/main.js', import.meta.url), 'utf8')
  .replace(/^import .*;\n/gm, '')
  .replace('export default class', 'class');

test('supervisor rechecks capacity at click time and reuses a free slot', () => {
  const clicks = new Map();
  const commands = [];
  let group;
  function element() {
    let id;
    const node = new Proxy({}, {
      get(_target, method) {
        return (...args) => {
          if (method === 'id') [id] = args;
          if (method === 'on_click') clicks.set(id, args[0]);
          if (method === 'when' && args[0]) args[1](node);
          return node;
        };
      },
    });
    return node;
  }
  const Supervisor = runInNewContext(`${source}\nCowherdSupervisor`, {
    View: class {}, div: element, h_flex: element, v_flex: element,
    Input: { new: element }, InputState: { new: () => ({ value: () => '' }) },
    spaces: () => group === undefined ? [] : [group], focused: () => ({ cwd: '/workspace' }),
    theme: () => ({}), run: (command, args) => commands.push({ command, args }),
  });
  const panel = new Supervisor();
  panel.init();
  panel.render();
  const start = clicks.get('cowherd-spawn');
  start();
  assert.equal(commands[0].command, 'space.new');
  assert.equal(commands[0].args.tab, 'Agent 1');
  group = { id: 'group', machine: null, name: 'Cowherd Agents', tabs: Array.from({ length: 5 }, (_, index) => ({ name: `Agent ${index + 1}` })) };
  start();
  assert.equal(commands.length, 1);
  group.tabs.splice(1, 1);
  start();
  assert.equal(commands[1].command, 'tab.new');
  assert.equal(commands[1].args.name, 'Agent 2');
  assert.equal(commands[1].args.folder, '/workspace');
  clicks.get('cowherd-project-supervisor')();
  assert.equal(commands[3].command, 'tab.new');
  assert.equal(commands[3].args.name, 'Project Supervisor');
  assert.match(commands[3].args.task, /PLAN\.md.*cowherd_plan for approval/);
  group.tabs.push({ name: 'Project Supervisor', id: 'supervisor' });
  clicks.get('cowherd-project-supervisor')();
  assert.equal(commands[6].command, 'tab.select');
  assert.equal(commands[6].args.id, 'supervisor');
});
