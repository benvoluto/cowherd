<img width="512" height="512" alt="cowherd" src="https://github.com/user-attachments/assets/d3ed7abb-dceb-49df-a028-2ce1195bac17" />

# Cowherd

A Portable set up for working on projects with multiple agent swarms and workflows, via Pi and Herdr. Point your agent here to try it, it won't overwrite your current configs if you have them.

Start with [Portable Setup](PORTABLE-SETUP.md) to create an isolated profile and connect your own model provider.

## New Mac: guided setup

You can start on a Mac without Node.js, Pi, Herdr, or uv. `./setup` detects installed tools and offers to install missing ones: Node.js 22.19+ and uv via Homebrew, Pi via npm under `~/.local`, and Herdr via its Homebrew cask (Apple Silicon). If Homebrew is missing, setup separately asks before downloading and running its official installer, which may ask for a password or install Command Line Tools. Keep Herdr open while applying the profile so setup can switch to Cowherd. Install and sign in to the `op` CLI first if choosing 1Password.

Run `./setup` in an interactive terminal. It asks which provider to use (Anthropic, OpenAI, or LiteLLM), how Pi should obtain credentials (1Password reference file, macOS Keychain, an externally supplied environment variable, or Pi login), how to handle images, and whether to update Zsh's PATH. It previews the setup and asks before installing. It never asks for the API key itself: enter it in your chosen credential store or in Pi. The configuration saves only the credential source, not the key.

After setup, Scratchpad appears at the top of the Cowherd sidebar. Select **Pi Cards XL Inset Nerd Font Mono** in Herdr or your terminal and start a new Pi session. For a direct provider, use `/model` to pick the model; use `/login` first if you chose Pi login. Choose automatic images unless you know you need a specific protocol. Use `none` for Apple Terminal if you want to explicitly disable inline graphics.

## Manual or agent-driven setup

An agent should collect preferences without asking for a key in chat, then either guide the user through `./setup` or use the explicit preview/apply commands below. Credential entry stays with the user.

1. Install Node.js, Pi, and Herdr. Open Herdr on the layout you want to use, and make sure `node`, `pi`, and `herdr-app` are on your `PATH`. Clone or unpack this repository and open a shell in it.
2. Run `./setup-portable --herdr --zsh` to preview, then repeat with `--apply`. This installs the isolated Pi profile, launcher, cards, Scratchpad mod, and both active themes. Omit `--zsh` to leave `.zshrc` untouched and use `~/.local/bin/pi-followups` directly. Omit `--herdr` for Pi only.
3. For your own direct-provider key, launch `~/.local/bin/pi-followups` and use `/login` if your provider supports it, or supply the provider's documented API-key environment variable from your secret manager. For LiteLLM, add `--litellm-url https://your-proxy.example/v1 --model your-model-id` to both install commands and supply `LITELLM_API_KEY` at launch. See [Authentication](PORTABLE-SETUP.md#authentication) for 1Password and Keychain. For Scratchpad, make any non-secret secret-manager settings available to the Herdr process too; a key exported only in another shell won't reach it. Never paste real keys into setup arguments, this repo, or shell startup files.
4. Open Scratchpad from the Cowherd sidebar and try a simple prompt to verify authentication. For exact card glyphs, follow the optional [font guide](integrations/pi/tool-display/README.md). For inline images or terminal compatibility, see [Inline images](PORTABLE-SETUP.md#inline-images).

## Themes

The isolated Pi profile uses `followups-light/system`. The Cowherd Herdr layout uses its own `pi-scratchpad-light` palette; setup does not apply a theme override to your previous layout. Switch layouts from Herdr to return to your previous setup.

## Herdr Scratchpad

`./setup` and `./setup-portable --herdr --apply` install and switch to Cowherd automatically. If the Pi profile is already installed, run `./setup-herdr` to preview and `./setup-herdr --apply` to install just the layout, mod, and theme. Setup refuses to replace files with different contents. The new layout reuses Herdr’s existing spaces, tabs, and terminals without importing any private workspace data.

Select **Scratchpad** to open or resume Pi. The conversation is stored in the isolated Pi profile, keyed to the scratchpad data directory. Make sure Pi is on Herdr's launch `PATH`; if it is not, configure Herdr's environment before opening the scratchpad.

Use `node --test scripts/environment/portable.test.js` to check the installer. To validate the Herdr mod locally, run `herdr-app check integrations/herdr/scratchpad`.
