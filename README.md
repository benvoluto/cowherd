<img width="512" height="512" alt="cowherd" src="https://github.com/user-attachments/assets/d3ed7abb-dceb-49df-a028-2ce1195bac17" />

# Cowherd

<img width="1190" height="1015" alt="cowherd-screenshot" src="https://github.com/user-attachments/assets/89899003-2f34-46c2-adc8-7a829f360021" />

A portable set up for working on projects with multiple agent workers for more than just code, via Pi, Herdr and your API key. It offers project management (review a plan and let a supervisor coordinate up to five agents in separate
 Git worktrees, so independent tasks can move in parallel without editing the same checkout, and progress survives restarts), more readable tool output, and a persistent
 Scratchpad for quick questions. Point your agent here to try it, it won't overwrite your current configs if you have them.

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

## Supervise a local project

Choose any project folder: enter its absolute path in the sidebar or open it in a Herdr terminal, then click **Start Project Supervisor**. An existing Git checkout works as before. For an ordinary folder of notes, Markdown, or other text files, the supervisor asks before adding hidden `.git` metadata and saving a local snapshot of visible, unignored regular files. No GitHub account or remote is needed. Review the snapshot scope and keep sensitive files outside the chosen folder: the configured AI provider may receive content agents read.

The supervisor reads `PLAN.md` or drafts a plan with you. It registers the reviewed plan as steps with IDs and prerequisites. Cowherd rejects missing dependencies and cycles, and won't dispatch a dependent step until its prerequisites have been integrated.

Independent steps can run at the same time. Each approved dispatch creates its own branch and worktree from the integration branch. Workers commit in their own checkout and report whether they are ready or blocked. The supervisor can inspect those reports and, after you approve the reported commit, merge ready changes into the dedicated `cowherd/<run>/integration` branch. A merge conflict aborts without advancing that branch; coordinate the fix before retrying. Close finished worker tabs to free slots.

Plans, assignments, and reports survive supervisor restarts. Reopen the same repository and ask the supervisor to resume. Cowherd keeps one approved workflow per Git repository and retains its worktrees and records under `cowherd/` in the Git common directory. It does not automatically remove them or reset a finished workflow. The original files stay unchanged until you explicitly apply a local-folder result. Only committed content is available in worker worktrees; commit any intended base changes before approving a plan in an existing checkout.

After all steps are integrated, verify the integration checkout. For an ordinary folder, ask the supervisor to **apply the changes locally**. It asks first, skips publication entirely, and refuses to overwrite edits made in the original folder after the snapshot. For an existing Git project, ask it to publish: it shows the exact commit and destination for approval and pushes only the Cowherd integration branch to `origin`. It never force-pushes, pushes to the default branch, opens a pull request, or merges on GitHub. The supervisor and its workers share the sidebar’s five worker slots with manual agents and use the explicit Cowherd dispatch tools instead of auto-enabling Ultracode.

## Start workers manually

The Cowherd sidebar can start up to five Pi agents in a dedicated **Cowherd Agents** space. Open the directory you want the agent to work in, optionally enter its first task, then select **Start Pi agent**. Click a worker in the sidebar to open Herdr’s Peek overlay without switching tabs. Use Herdr’s tab strip for the full worker view. Clicking **Project Supervisor** still switches to its full tab. The list shows Herdr’s reported status, and **Stop** requires confirmation before closing the tab. Closing a tab frees its slot. Keep the managed tab names unchanged so Cowherd can identify them.

The sidebar’s five slots are manually supervised. Agents use the installed Pi profile and may share the same working tree. Choose separate Git worktrees before starting agents that will edit in parallel.

### Ultracode

The base Pi profile includes `pi-ultracode@0.11.2`. Pi fetches it on first launch. Normal Cowherd sessions, including agents launched from the sidebar, start in adaptive Ultracode mode. Scratchpad does not enable Ultracode by default. Run `/ultracode status` to check the mode, `/ultracode off` to turn it off for the session, or start with `COWHERD_ULTRACODE=off` to skip automatic activation. Ultracode’s internal workflow agents are separate from the five sidebar slots.

For an existing portable profile, add the package and update the launcher without replacing the profile or its credentials:

```sh
PI_CODING_AGENT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/followups/pi-agent" pi install npm:pi-ultracode@0.11.2
install -m 755 config/shell/pi-followups "$HOME/.local/bin/pi-followups"
```

On an existing install, rerun `./setup-herdr --apply` with Herdr open. It upgrades the prior unmodified Cowherd layout, but won’t replace a customized one.

Use `npm ci && npm test` to check the installer, agent limit, dependency graph, and worktree integration with a local test remote. To validate the Herdr mod locally, run `herdr-app check integrations/herdr/scratchpad`.
