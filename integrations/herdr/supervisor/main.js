import { View, div } from 'gpui-kit';
import { h_flex, Input, InputState, v_flex } from 'gpui-base';
import { focused, panes, run, spaces, theme } from 'herdr';

const GROUP = 'Cowherd Agents';
const SLOTS = ['Agent 1', 'Agent 2', 'Agent 3', 'Agent 4', 'Agent 5'];
const STATUS = { working: 'Working', blocked: 'Needs you', done: 'Done', idle: 'Idle' };

export default class CowherdSupervisor extends View {
  init() {
    this.task = InputState.new({ placeholder: 'First task (optional)' });
    this.folder = InputState.new({ placeholder: 'Project folder (optional absolute path)' });
    this.folderError = undefined;
    this.confirmStop = undefined;
  }

  render() {
    const group = spaces().find((space) => space.machine === null && space.name === GROUP);
    const workers = group?.tabs.filter((tab) => SLOTS.includes(tab.name)) ?? [];
    const colors = theme();
    const body = v_flex().w_full().px(8).gap(4);
    body.child(div().text_size(13).font_semibold().child(`Agents · ${workers.length}/${SLOTS.length}`));
    const supervisor = group?.tabs.find((tab) => tab.name === 'Project Supervisor');
    if (supervisor === undefined) body.child(Input.new(this.folder).h(24).px(4));
    if (this.folderError !== undefined) body.child(div().text_size(11).child(this.folderError));
    body.child(div().id('cowherd-project-supervisor').h(24).text_size(12).cursor_pointer()
      .child(supervisor === undefined ? '+ Start Project Supervisor' : `Project Supervisor · ${STATUS[supervisor.status] ?? 'Open'}`)
      .on_click((_event, context) => {
        const current = spaces().find((space) => space.machine === null && space.name === GROUP);
        const running = current?.tabs.find((tab) => tab.name === 'Project Supervisor');
        if (current !== undefined && running !== undefined) {
          run('space.select', { id: current.id });
          run('tab.select', { id: running.id });
          return;
        }
        const argv = ['/bin/sh', '-c', 'export COWHERD_ROLE=supervisor COWHERD_ULTRACODE=off; exec "$HOME/.local/bin/pi-followups" "$@"', 'cowherd-supervisor'];
        const requestedFolder = this.folder.value().trim();
        if (requestedFolder.length > 0 && !requestedFolder.startsWith('/')) {
          this.folderError = 'Enter an absolute folder path.';
          context.notify();
          return;
        }
        this.folderError = undefined;
        const task = 'Use cowherd_workers to resume an existing workflow. For an ordinary folder, offer cowherd_local_folder to prepare it. Read PLAN.md if present or draft a plan with the user, then use cowherd_plan for approval. Dispatch independent steps with cowherd_spawn, review reports, and integrate with cowherd_integrate. Stop on blockers or conflicts. After verification, use cowherd_apply for local folders or offer cowherd_publish for Git projects. Do not push or merge through the shell.';
        const options = { argv, task, folder: requestedFolder.length > 0 ? requestedFolder : focused()?.cwd ?? undefined };
        if (current === undefined) run('space.new', { ...options, name: GROUP, tab: 'Project Supervisor' });
        else {
          run('tab.new', { ...options, space: current.id, name: 'Project Supervisor' });
          run('space.select', { id: current.id });
        }
      }));
    body.child(Input.new(this.task).h(24).px(4));
    body.child(
      div().h(24).text_size(12).id('cowherd-spawn')
        .child(workers.length >= SLOTS.length ? 'Agent limit reached' : '+ Start Pi agent')
        .when(workers.length < SLOTS.length, (button) => button.cursor_pointer().on_click(() => {
          const current = spaces().find((space) => space.machine === null && space.name === GROUP);
          const name = SLOTS.find((slot) => !(current?.tabs.some((tab) => tab.name === slot) ?? false));
          if (name === undefined) return;
          const argv = ['/bin/sh', '-c', 'exec "$HOME/.local/bin/pi-followups" "$@"', 'cowherd-agent'];
          const task = this.task.value().trim();
          const options = { argv, folder: focused()?.cwd ?? undefined, ...(task.length > 0 ? { task } : {}) };
          if (current === undefined) run('space.new', { ...options, name: GROUP, tab: name });
          else {
            run('tab.new', { ...options, space: current.id, name });
            run('space.select', { id: current.id });
          }
        })),
    );
    for (const worker of workers) {
      const confirming = this.confirmStop === worker.id;
      body.child(h_flex().id(worker.id).h(20).gap(6).items_center()
        .child(div().id(`${worker.id}-open`).flex_1().cursor_pointer().text_size(12)
          .child(`${worker.name} · ${STATUS[worker.status] ?? 'Open'}`)
          .when(group?.active === true && worker.active, (row) => row.font_semibold())
          .on_click(() => {
            const pane = panes().find((item) => item.tab === worker.id && item.terminal !== null);
            if (pane !== undefined) run('terminal.peek', { terminal: pane.terminal });
          }))
        .child(div().id(`${worker.id}-stop`).cursor_pointer().text_size(12).text_color(colors.foreground)
          .accessibility_label(confirming ? `Confirm stop ${worker.name}` : `Stop ${worker.name}`)
          .child(confirming ? 'Confirm' : 'Stop')
          .on_click((_event, context) => {
            if (this.confirmStop === worker.id) {
              run('tab.close', { id: worker.id });
              this.confirmStop = undefined;
            } else this.confirmStop = worker.id;
            context.notify();
          }))
        .when(confirming, (row) => row.child(div().id(`${worker.id}-cancel`).cursor_pointer().text_size(12)
          .child('Cancel').on_click((_event, context) => {
            this.confirmStop = undefined;
            context.notify();
          }))));
    }
    return body;
  }
}
