# Pi tool display

`list_workers` shows plan progress and live workers. `spawn_worker` shows the terminal and assignment. `read_worker` previews recent output, `message_worker` shows the send receipt and message, and `stop_worker` shows the observed terminal state. `tool_search` lists loaded tools with descriptions. Press Ctrl+O to expand the results.

The card renderer uses text fallbacks unless the matching icon font is selected.
To enable Phosphor icons in Herdr on macOS:

1. Use the regular `Phosphor.ttf` from `@phosphor-icons/web` 2.1.2 (`src/regular/Phosphor.ttf` in the npm package) and the matching MesloLGSDZ Nerd Font Mono faces.
2. Install `Phosphor.ttf` in `~/Library/Fonts` for Herdr's project-list icons. From the repo root, build each installed terminal face with FontTools:

   ```sh
   for style in Regular Bold Italic BoldItalic; do
     uv run --no-project --with fonttools scripts/environment/build-pi-icon-font.py \
       "$HOME/Library/Fonts/MesloLGSDZNerdFontMono-$style.ttf" \
       /path/to/Phosphor.ttf "$HOME/Library/Fonts/PiCardsXLInset-$style.ttf"
   done
   ```

3. Select **Pi Cards XL Inset Nerd Font Mono** as Herdr's terminal font, restart Herdr, and reload Pi. In a different terminal using the same font, set `PI_PHOSPHOR_ICONS=1` before launching Pi.

Assistant shell blocks display a copy icon in mouse-enabled sessions. Use `/copy-shell` to copy the latest shell block with the keyboard. Both copy only the code, preserving its indentation.

The layout uses terminal cells rather than pixel measurements. Tool output can preview supported local temporary image markers when terminal graphics are available; remote links are not fetched.
