# Using Halphy from any MCP client (Claude Desktop, Cursor, ...)

Halphy also ships a **portable MCP server**, `halphy-mcp`, so you can use it without Claude Code.
The Claude Code plugin is unchanged and does not load any of this.

## Install

Add it to your client's MCP configuration. Requires Node 20 or newer; with a `github:` spec, `npx` also needs `git` on your PATH.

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

## Which folder is "the project"

1. `HALPHY_PROJECT_DIR` (absolute path to an existing folder), else
2. the first MCP root the client reports (the folder you opened), else
3. **no project**: every tool that touches the project returns an error explaining this and writes nothing.
   The folder is resolved once per server process and then kept: to change project or roots, restart the server.
   The current working directory is never used. A `HALPHY_PROJECT_DIR` that does not exist is an error; nothing is created.

## What you get

- **Tools**: everything the task server has (`list_todos`, `list_ready`, `get_task`, `create_task`, `transition_status`,
  `append_comment`, `close_task`, `kb_lookup`, ...) plus `init_project`, `get_mode`, `set_mode`,
  `list_skills`, `load_skill`, `list_roles`, `load_role`.
- **Prompts**: the Halphy commands (`init-project`, `mode`, ...), rewritten to point at the tools above.
  Only `init-project` and `mode` are fully usable here; the others need Claude Code and say so.
- **Resources**: `halphy://skills/<name>` (and `halphy://skills/<name>/<reference>`).
- Start a session by asking the model to `load_skill` `orchestrator-routing`, then use the `init-project` prompt.

## Limits

- Outside Claude Code there are no subagents: `load_role` returns a role brief (developer, researcher, reviewer, ...) and
  the roles run one after another **in the same chat**. The reviewer therefore loses its fresh-context isolation, which is a
  weaker guarantee than in Claude Code.
- Not covered in this version: the multi-agent workflows (deep-research, deep-review), hooks, the brain, `watch`,
  the web task board, `pack-ctl`, `report-framework-bug`, `loop-ctl` beyond mode switching, and remote (HTTP) MCP.
