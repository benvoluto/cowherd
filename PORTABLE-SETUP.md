# Set up Followups' Pi display on another Mac

This setup installs an isolated Pi profile with custom tool cards and an optional Herdr Scratchpad. It does not include any provider credentials or private integrations.

## Install with an AI assistant

Give your assistant the checkout and say:

> Follow `PORTABLE-SETUP.md`. Check that Node and Pi are available. Ask whether I use a direct provider or LiteLLM, whether I want 1Password or macOS Keychain, and which terminal launches Pi. Preview the install first. Do not ask me to paste credentials into chat, inspect credential files, or write a secret into this repo or my shell startup files. Ask before applying the setup or modifying my shell configuration. Afterward help me verify a fresh session and image rendering.

1. Install Node and [Pi](https://pi.dev) if needed. Confirm `node --version` and `pi --version`. Herdr is optional.
2. For a direct provider, run `./setup-portable` to preview, then `./setup-portable --apply`. For LiteLLM, pass `--litellm-url https://your-proxy.example/v1 --model your-model-id` to **both** commands. Use the API base URL and model ID supplied by the administrator, never a key in the URL. The installer refuses to overwrite an existing portable profile or launcher.
3. Run `~/.local/bin/pi-followups`. The Pi profile lives under `${XDG_CONFIG_HOME:-$HOME/.config}/followups/pi-agent`. Your existing Pi profile, history, settings, and authentication are left alone. Add `--zsh` to the preview and apply commands if you want the installer to add `~/.local/bin` to Zsh's `PATH`; otherwise invoke the launcher by its full path. For Herdr-launched sessions, use the full launcher path in the launch command.
4. Open a fresh Pi session and confirm `/tool-display` works. Run a harmless tool call to verify model authentication and the cards. Follow the [font setup](integrations/pi/tool-display/README.md) if you also want the exact Phosphor glyphs; text fallbacks work without it.

## Authentication

- **Direct provider:** Use Pi's `/login` for supported providers. Sign in yourself in the provider's browser flow or enter credentials directly in Pi when prompted. Alternatively, use the provider's documented environment variable, populated by your own secret manager at launch. The isolated profile does not copy existing authentication.
- **LiteLLM without 1Password:** Create a generic password in macOS Keychain Access. Use a service name such as `followups-litellm` and your macOS short username as the account. Enter the key in Keychain Access itself, then run `FOLLOWUPS_KEYCHAIN_SERVICE=followups-litellm pi-followups`. You can put the **service name**, not the key, in `.zshrc`. An already-exported `LITELLM_API_KEY` takes precedence.
- **1Password:** Install and sign in to the `op` CLI yourself. Create a private file outside the repo containing only 1Password references, for example `LITELLM_API_KEY=op://YourVault/YourItem/credential`, or the corresponding variable for your direct provider. Set `FOLLOWUPS_OP_ENV_FILE` to that file's path and start the launcher. It uses `op run` for the Pi process without writing resolved secrets into Pi settings or `.zshrc`. Do not enable shell tracing during credential setup.

## Inline images

| Terminal | Default | Troubleshooting |
| --- | --- | --- |
| Herdr | Launcher selects Kitty graphics when no protocol is set and tmux is not active. | Start `PI_IMAGE_PROTOCOL=kitty ~/.local/bin/pi-followups` if an inherited override prevents previews. |
| iTerm2 | Leave `PI_IMAGE_PROTOCOL` unset so Pi detects iTerm2. | Try `PI_IMAGE_PROTOCOL=iterm2` on a fresh launch. |
| Kitty, Ghostty, WezTerm | Leave detection automatic. | Use `PI_IMAGE_PROTOCOL=kitty` only if the terminal supports it and detection fails. |
| Apple Terminal or tmux | Leave detection automatic; expect an attachment caption or file link when inline graphics aren't available. | `PI_IMAGE_PROTOCOL=none` explicitly disables inline graphics. |

To verify, ask Pi to read a small, non-sensitive local PNG. A new launch is required after changing the image protocol; `/reload` cannot update the process environment. Never force a protocol on a terminal that does not support it.
