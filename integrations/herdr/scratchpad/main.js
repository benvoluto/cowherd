import { View, div } from 'gpui-kit';
import { h_flex } from 'gpui-base';
import { run, spaces, theme } from 'herdr';

export default class Scratchpad extends View {
  render() {
    const scratchpad = spaces().find((space) => space.machine === null && space.name === 'Scratchpad');
    const tab = scratchpad?.tabs.find((item) => item.name === 'Scratchpad');
    const colors = theme();
    return h_flex()
      .id('scratchpad')
      .items_center()
      .gap(6)
      .px(8)
      .h(32)
      .cursor_pointer()
      .accessibility_label(`Scratchpad${tab?.status === 'working' ? ', working' : tab?.status === 'blocked' ? ', needs you' : ''}`)
      .when(scratchpad?.active === true, (row) => row.bg('#F7EFC9').text_color('#252315'))
      .when(scratchpad?.active !== true, (row) => row.text_color(colors.foreground))
      .child(div().child('🗒'))
      .child(div().flex_1().child('Scratchpad'))
      .when(tab?.status === 'working', (row) => row.child(div().child('…')))
      .when(tab?.status === 'blocked', (row) => row.child(div().tooltip('Needs you').child('!')))
      .on_click(() => {
        const argv = ['/bin/zsh', '-c', 'folder="${XDG_DATA_HOME:-$HOME/.local/share}/followups/scratchpad"; umask 077; mkdir -p "$folder" && cd "$folder" || exit 1; printf "\\033]11;#FFFBE8\\007\\033]10;#252315\\007"; export FOLLOWUPS_SCRATCHPAD=1; exec "$HOME/.local/bin/pi-followups" --continue'];
        if (scratchpad === undefined) run('space.new', { name: 'Scratchpad', tab: 'Scratchpad', argv });
        else {
          run('space.select', { id: scratchpad.id });
          if (tab === undefined) run('tab.new', { name: 'Scratchpad', space: scratchpad.id, argv });
          else run('tab.select', { id: tab.id });
        }
      });
  }
}
