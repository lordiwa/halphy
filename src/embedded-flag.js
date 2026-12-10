// src/embedded-flag.js
// TASK-263 — side-effect-only module. src/mcp-portable.js imports it FIRST so that,
// when src/mcp-server.js and bin/init.js are bundled into dist/halphy-mcp.cjs, their
// "run as entry script" guards (`require.main === module`, true for the whole
// bundle) see this flag and stay inert instead of starting a second server / init run.
globalThis.__HALPHY_EMBEDDED__ = true;
