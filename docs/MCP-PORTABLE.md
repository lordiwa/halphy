# Using Halphy from any MCP client (Claude Desktop, Cursor, ...)

Halphy also ships a **portable MCP server**, `halphy-mcp`, so you can use it without Claude Code.
The Claude Code plugin is unchanged and does not load any of this.

## Install

Add it to your client's MCP configuration. Requires Node 20 or newer; with a `github:` spec, `npx` also needs `git` on your PATH. The download is about 1 MB (see `files` in `package.json`).
`report_framework_bug` additionally uses the `gh` CLI if present.

**Claude Desktop** (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "halphy": {
      "command": "npx",
      "args": ["-y", "-p", "github:lordiwa/halphy", "halphy-mcp"],
      "env": { "HALPHY_PROJECT_DIR": "/absolute/path/to/your/project" }
    }
  }
}
```

**Cursor** (`.cursor/mcp.json` in the project, or the global one): same block. In a project-level file you can omit `env`
because Cursor reports the open folder as an MCP root.

On Windows use `"command": "npx.cmd"` if your client cannot start `npx` directly.

`init_project` run from this server does not write `.claude/settings.json` hooks or a statusLine (they would point into the temporary npx cache); the Claude Code plugin's own init still does.

## Which folder is "the project"

1. `HALPHY_PROJECT_DIR` (absolute path to an existing folder), else
2. the first MCP root the client reports (the folder you opened), else
3. **no project**: every tool that touches the project returns an error explaining this and writes nothing.
   The folder is resolved once per server process and then kept: to change project or roots, restart the server.
   The current working directory is never used. A `HALPHY_PROJECT_DIR` that does not exist is an error; nothing is created.

## What you get

- **Tools**: everything the task server has (`list_todos`, `list_ready`, `get_task`, `create_task`, `transition_status`,
  `append_comment`, `close_task`, `kb_lookup`, ...) plus `init_project`, `get_mode`, `set_mode`,
  `list_skills`, `load_skill`, `list_roles`, `load_role`, `pack_plan`, `pack_apply` and `report_framework_bug`.
  (`mcp_build_status` is a plugin-bundle diagnostic and is not exposed here.)
- **Prompts**: the Halphy commands (`init-project`, `mode`, ...), rewritten to point at the tools above.
  `init-project`, `mode`, `design-pack` and `report-framework-bug` are fully usable here (they call the tools above);
  the others need Claude Code and say so.
- **Resources**: `halphy://skills/<name>` (and `halphy://skills/<name>/<reference>`).
- Start a session by asking the model to `load_skill` `orchestrator-routing`, then use the `init-project` prompt.

## Design pack (`pack_plan`, `pack_apply`)

Both need an initialized project (`PROJECT.md`); in a folder without one they return an error telling you to run `init_project` first and write nothing.
`pack_plan` shows which skills would be installed, removed or replaced (plus the MCP/plugin resources the reconciler leaves to you) and never writes.
`pack_apply` installs that same plan into `<project>/.claude/skills/` and writes `<project>/integrations.lock.json`; nothing outside the project
is touched, and running it again changes nothing. A skill id in `integrations.lock.json` that is not a single plain name, or whose folder resolves outside `.claude/skills` (symlink/junction), is never deleted or written: `pack_plan` lists it under `rejected` (a `.claude/skills` that itself resolves outside the project shows up there as `.claude/skills`; ids ending in `.` or a space, or named like a Windows device such as `NUL`/`CON`/`COM1`, are rejected too) and `pack_apply` reports it as an error. The assimilate flow (vendoring third-party skills) is **not** available here: it needs an
isolated security reviewer, which requires subagents.

## Reporting a Halphy bug (`report_framework_bug`)

Nothing leaves your machine without your explicit approval of the exact text:

1. Call it with the report fields and **without** `confirm`. It returns the issue title and body with secrets masked (GitHub/Anthropic/OpenAI/AWS/Slack/Google
   keys, bearer tokens, `user:pass@` URLs, `*_TOKEN=`-style assignments, private keys) and a `preview_id` (a SHA-256 of that exact content, remembered by this server process). No `gh` call, no file.
2. Read the preview. If you agree, the model calls it again with the **same** fields, `confirm: true` and the `preview_id`. If anything differs from the
   preview (or the id is missing) the call is rejected and you must request a new preview. A confirm is only accepted for a preview this server process issued: after a restart (or with an id from elsewhere) you must preview again. A repeated or simultaneous confirm of the same preview opens one issue, not two.
3. With `gh` installed and logged in it files on `lordiwa/halphy` and returns the issue URL. Otherwise (no `gh`, no login, or `gh issue create` fails) it saves the report to
   `<project>/.claude/framework-bug-reports/` and tells you where and why. With **no resolved project** nothing is written anywhere: it returns an error that
   includes the scrubbed report so you can file it by hand. The scrubber catches common patterns only; review the preview. If `gh issue create` times out (60 s) the issue may nevertheless exist: the result says so, check GitHub before filing again.

## Limits

- Outside Claude Code there are no subagents: `load_role` returns a role brief (developer, researcher, reviewer, ...) and
  the roles run one after another **in the same chat**. The reviewer therefore loses its fresh-context isolation, which is a
  weaker guarantee than in Claude Code.
- Not covered in this version: the multi-agent workflows (deep-research, deep-review), hooks, the brain, `watch`,
  the web task board, `pack-ctl assimilate`, `loop-ctl` beyond mode switching, and remote (HTTP) MCP.
