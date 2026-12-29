# Cowherd Followups

An optional, read-only terminal inbox. It checks GitHub for open pull requests you authored or were asked to review, and Slack for recent messages addressed to your member ID. It makes requests only when you run it. There is no background worker, local message cache, AI summarization, or work-dashboard server.

## Set up

The guided installer offers to configure the inbox. The portable installer installs `~/.local/bin/cowherd-followups` without enabling any connectors. For an existing Cowherd installation, use `node scripts/environment/followups.mjs` from this checkout in place of `cowherd-followups` below.

```sh
cowherd-followups configure yes -             # GitHub only
cowherd-followups configure no U012345678    # Slack only; replace with your own member ID
cowherd-followups configure yes U012345678   # Both
```

- **GitHub:** Install GitHub CLI (`brew install gh`) and run `gh auth login`. The inbox uses the active account, not a configured username or organization.
- **Slack:** Use a workspace-approved Slack user token with `search:read` and set `COWHERD_SLACK_TOKEN` through your secret manager. A bot token is not a substitute for Slack user search. Copy your member ID from your Slack profile. Slack search results depend on token permissions and workspace search behavior. If your organization doesn't allow this access, leave Slack disabled.

Connector choices are saved in `${XDG_CONFIG_HOME:-$HOME/.config}/followups/inbox.json` outside Git. Edit that file to switch connectors; `configure` does not overwrite it. Don't put tokens there, in setup arguments, or in chat. The Slack token is sent only to Slack, and the GitHub credential stays with `gh`.

Run `cowherd-followups` to check your inbox. It prints matching titles or message snippets and links to your terminal, so avoid running it in a recorded or shared session. No data is sent to an AI provider. Cowherd does not include the original Followups dashboard, project service, or company integrations.
