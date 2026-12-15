// tests/framework-bug-report.spec.js
// TASK-010 — Failing tests for src/framework-bug-report.js and
// commands/report-framework-bug.md.
//
// All tests in this file are pure-logic / in-process (no real disk I/O,
// no real `gh` invocations). Every `runner` and `fallbackWriter` argument
// is an injected mock. This keeps the spec in the FAST tier (tests/*.spec.js).
//
// AC map:
//   AC1 — command file exists with correct frontmatter and body reference
//   AC2 — gh-available + authenticated path: detectGh, ghIssueCreate, fileFrameworkBug
//   AC3 — gh-unavailable / not-authenticated fallback path
//   AC4 — scrubSecrets redacts each pattern family; collectContext never reads
//          .claude/settings.json; buildIssueBody scrubs embedded secrets
//   AC5 — body assembly / context collection / scrub / gh-success vs gh-missing
//          are distinct, non-tautological assertions

import { describe, it, expect, vi } from 'vitest';
import { existsSync, readFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __thisDir = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__thisDir, '..');

// ---------------------------------------------------------------------------
// Module-under-test (dynamic import so tests fail with the right reason when
// the file is absent — not with a parse error in the test itself).
// ---------------------------------------------------------------------------
const MOD_URL = pathToFileURL(join(REPO_ROOT, 'src', 'framework-bug-report.js')).href;

let scrubSecrets, collectContext, buildIssueBody, detectGh, ghIssueCreate, ghIssueCreateAsync, asyncRunner, detectGhAsync, fileFrameworkBug, DEFAULT_REPO;

try {
  const mod = await import(MOD_URL);
  scrubSecrets = mod.scrubSecrets;
  collectContext = mod.collectContext;
  buildIssueBody = mod.buildIssueBody;
  detectGh = mod.detectGh;
  ghIssueCreate = mod.ghIssueCreate;
  ghIssueCreateAsync = mod.ghIssueCreateAsync;
  asyncRunner = mod.asyncRunner;
  detectGhAsync = mod.detectGhAsync;
  fileFrameworkBug = mod.fileFrameworkBug;
  DEFAULT_REPO = mod.DEFAULT_REPO;
} catch {
  // Module not found yet — every test below will fail because the exported
  // names are undefined. That is the correct "right-reason" failure for TDD.
}

// ---------------------------------------------------------------------------
// AC1 — command file exists and has correct frontmatter + body reference
// ---------------------------------------------------------------------------

describe('AC1 — commands/report-framework-bug.md', () => {
  const CMD_PATH = join(REPO_ROOT, 'commands', 'report-framework-bug.md');

  it('the command file exists on disk', () => {
    expect(existsSync(CMD_PATH)).toBe(true);
  });

  it('frontmatter has a non-empty description field', () => {
    const raw = readFileSync(CMD_PATH, 'utf8');
    // YAML frontmatter is the block between leading --- and the second ---
    expect(raw).toMatch(/^---[\s\S]*?description:\s*.+[\s\S]*?---/m);
  });

  it('frontmatter has panel_safe: true', () => {
    const raw = readFileSync(CMD_PATH, 'utf8');
    expect(raw).toMatch(/panel_safe:\s*true/);
  });

  it('the body mentions the command name report-framework-bug', () => {
    const raw = readFileSync(CMD_PATH, 'utf8');
    expect(raw).toMatch(/report-framework-bug/);
  });
});

// ---------------------------------------------------------------------------
// AC2 — gh available + authenticated → files a GitHub issue
// ---------------------------------------------------------------------------

describe('AC2 — detectGh with authenticated mock runner', () => {
  function makeAuthenticatedRunner() {
    return vi.fn((cmd, args) => {
      if (args.includes('--version')) {
        return { status: 0, stdout: 'gh version 2.50.0 (2024-01-01)\n', stderr: '' };
      }
      if (args.includes('auth') && args.includes('status')) {
        // auth status exits 0 and stderr does NOT include "not logged into"
        return { status: 0, stdout: '', stderr: 'Logged in to github.com account testuser\n' };
      }
      return { status: 1, stdout: '', stderr: 'unexpected call' };
    });
  }

  it('returns available:true when gh --version exits 0', () => {
    const runner = makeAuthenticatedRunner();
    const result = detectGh(runner);
    expect(result.available).toBe(true);
  });

  it('returns authenticated:true when auth status exits 0 and stderr has no "not logged into" string', () => {
    const runner = makeAuthenticatedRunner();
    const result = detectGh(runner);
    expect(result.authenticated).toBe(true);
  });
});

describe('AC2 — ghIssueCreate parses the URL from last non-empty stdout line', () => {
  it('returns the URL from the last non-empty stdout line on success', () => {
    const mockUrl = 'https://github.com/lordiwa/halphy/issues/42';
    const runner = vi.fn(() => ({
      status: 0,
      stdout: `Creating issue...\n\n${mockUrl}\n`,
      stderr: '',
    }));

    const result = ghIssueCreate(
      { title: 'Test bug', body: 'Some body', repo: 'lordiwa/halphy' },
      runner,
    );
    expect(result.url).toBe(mockUrl);
  });

  it('throws an error mentioning the exit status on non-zero exit', () => {
    // The thrown error message must mention the exit code so callers can diagnose failures.
    // This also guards against vacuous-pass when ghIssueCreate is undefined (TypeError
    // would not contain "exit 1" in its message, so toThrow(/exit 1/) fails correctly).
    const runner = vi.fn(() => ({
      status: 1,
      stdout: '',
      stderr: 'authentication required',
    }));

    expect(() =>
      ghIssueCreate(
        { title: 'Test bug', body: 'body', repo: 'lordiwa/halphy' },
        runner,
      ),
    ).toThrow(/exit 1/);
  });
});

describe('AC2 — fileFrameworkBug returns {filed:"github", url} when gh is authed', () => {
  it('files via github and returns the issue URL', async () => {
    const issueUrl = 'https://github.com/lordiwa/halphy/issues/99';
    const runner = vi.fn((cmd, args) => {
      if (args.includes('--version')) {
        return { status: 0, stdout: 'gh version 2.50.0\n', stderr: '' };
      }
      if (args.includes('auth') && args.includes('status')) {
        return { status: 0, stdout: '', stderr: 'Logged in to github.com account user\n' };
      }
      if (args.includes('issue') && args.includes('create')) {
        return { status: 0, stdout: `\n${issueUrl}\n`, stderr: '' };
      }
      return { status: 1, stdout: '', stderr: 'unexpected' };
    });

    const fallbackWriter = vi.fn();
    const result = await fileFrameworkBug({
      title: 'Framework bug title',
      body: 'Bug body text',
      pluginRoot: '/fake/plugin',
      projectDir: '/fake/project',
      runner,
      fallbackWriter,
    });

    expect(result.filed).toBe('github');
    expect(result.url).toBe(issueUrl);
    expect(fallbackWriter).not.toHaveBeenCalled();
  });
});

describe('AC2 — buildIssueBody assembles the expected sections', () => {
  it('includes observed, expected, steps, severity in the body', () => {
    // buildIssueBody must be a function — if undefined, this call throws TypeError (right failure)
    const ctx = '```\nplugin_version: 1.0.0\n```';
    const body = buildIssueBody({
      title: 'My bug',
      observed: 'it crashes',
      expected: 'it should work',
      steps: '1. do thing',
      environment: 'macOS',
      severity: 'high',
      context: ctx,
    });
    expect(body).toMatch(/it crashes/);
    expect(body).toMatch(/it should work/);
    expect(body).toMatch(/1\. do thing/);
    expect(body).toMatch(/high/);
  });

  it('includes the auto-collected context block in the assembled body', () => {
    const ctx = '```\nplugin_version: 2.3.1\nproject: my-project\n```';
    const body = buildIssueBody({
      title: 'Bug',
      observed: 'bad',
      expected: 'good',
      steps: 'step 1',
      environment: 'linux',
      severity: 'medium',
      context: ctx,
    });
    expect(body).toMatch(/plugin_version: 2\.3\.1/);
    expect(body).toMatch(/my-project/);
  });

  it('includes optional evidence section when provided', () => {
    const body = buildIssueBody({
      title: 'Bug',
      observed: 'bad',
      expected: 'good',
      steps: 'step 1',
      environment: 'linux',
      severity: 'low',
      evidence: 'Error: stack trace here',
      context: '```\nctx\n```',
    });
    expect(body).toMatch(/stack trace here/);
  });
});

// ---------------------------------------------------------------------------
// AC3 — gh-unavailable / not-authenticated fallback path
// ---------------------------------------------------------------------------

describe('AC3 — detectGh with gh binary absent', () => {
  it('returns available:false and authenticated:false when gh --version exits non-zero', () => {
    const runner = vi.fn(() => ({ status: 127, stdout: '', stderr: 'command not found: gh' }));
    const result = detectGh(runner);
    expect(result.available).toBe(false);
    expect(result.authenticated).toBe(false);
  });
});

describe('AC3 — detectGh with gh present but not authenticated (exit-code bug scenario)', () => {
  it('returns authenticated:false when auth status exits 0 but stderr says "not logged into any GitHub hosts"', () => {
    // This is the known gh <= 2.42.1 exit-code bug: auth status exits 0 even when not authed.
    // The implementation MUST also check stderr.
    const runner = vi.fn((cmd, args) => {
      if (args.includes('--version')) {
        return { status: 0, stdout: 'gh version 2.42.0\n', stderr: '' };
      }
      if (args.includes('auth') && args.includes('status')) {
        // exits 0 (the bug), but stderr betrays the truth
        return { status: 0, stdout: '', stderr: 'You are not logged into any GitHub hosts. Run gh auth login to authenticate.\nnot logged into any GitHub hosts\n' };
      }
      return { status: 1, stdout: '', stderr: '' };
    });

    const result = detectGh(runner);
    expect(result.available).toBe(true);
    expect(result.authenticated).toBe(false);
  });

  it('returns authenticated:false when auth status exits 1 (normal not-authed case)', () => {
    const runner = vi.fn((cmd, args) => {
      if (args.includes('--version')) {
        return { status: 0, stdout: 'gh version 2.50.0\n', stderr: '' };
      }
      if (args.includes('auth') && args.includes('status')) {
        return { status: 1, stdout: '', stderr: 'not logged into any GitHub hosts' };
      }
      return { status: 1, stdout: '', stderr: '' };
    });

    const result = detectGh(runner);
    expect(result.authenticated).toBe(false);
  });
});

describe('AC3 — fileFrameworkBug falls back to local when gh is missing', () => {
  it('calls fallbackWriter and returns {filed:"local", path} when gh is unavailable', async () => {
    const runner = vi.fn(() => ({ status: 127, stdout: '', stderr: 'command not found: gh' }));
    const fallbackWriter = vi.fn();

    const result = await fileFrameworkBug({
      title: 'Framework bug',
      body: 'Some body',
      pluginRoot: '/fake/plugin',
      projectDir: '/fake/project',
      runner,
      fallbackWriter,
    });

    expect(result.filed).toBe('local');
    expect(typeof result.path).toBe('string');
    expect(result.path.length).toBeGreaterThan(0);
    expect(fallbackWriter).toHaveBeenCalledOnce();
  });

  it('does not throw when gh is unavailable', async () => {
    const runner = vi.fn(() => ({ status: 127, stdout: '', stderr: 'command not found: gh' }));
    const fallbackWriter = vi.fn();

    await expect(
      fileFrameworkBug({
        title: 'test',
        body: 'body',
        pluginRoot: '/p',
        projectDir: '/d',
        runner,
        fallbackWriter,
      }),
    ).resolves.not.toThrow();
  });
});

describe('AC3 — fileFrameworkBug falls back to local when gh present but not authenticated', () => {
  it('calls fallbackWriter and returns {filed:"local"} when gh is present but unauthed', async () => {
    const runner = vi.fn((cmd, args) => {
      if (args.includes('--version')) {
        return { status: 0, stdout: 'gh version 2.50.0\n', stderr: '' };
      }
      if (args.includes('auth') && args.includes('status')) {
        return { status: 1, stdout: '', stderr: 'not logged into any GitHub hosts' };
      }
      return { status: 1, stdout: '', stderr: '' };
    });
    const fallbackWriter = vi.fn();

    const result = await fileFrameworkBug({
      title: 'Bug',
      body: 'body',
      pluginRoot: '/p',
      projectDir: '/d',
      runner,
      fallbackWriter,
    });

    expect(result.filed).toBe('local');
    expect(fallbackWriter).toHaveBeenCalledOnce();
  });

  it('does not throw when gh is present but not authenticated', async () => {
    const runner = vi.fn((cmd, args) => {
      if (args.includes('--version')) {
        return { status: 0, stdout: 'gh version 2.50.0\n', stderr: '' };
      }
      if (args.includes('auth') && args.includes('status')) {
        return { status: 1, stdout: '', stderr: 'not logged into any GitHub hosts' };
      }
      return { status: 1, stdout: '', stderr: '' };
    });

    await expect(
      fileFrameworkBug({
        title: 'test',
        body: 'body',
        pluginRoot: '/p',
        projectDir: '/d',
        runner: runner,
        fallbackWriter: vi.fn(),
      }),
    ).resolves.not.toThrow();
  });
});

describe('AC3 — fallbackWriter is called with the report content containing title and body', () => {
  it('passes content containing the title to fallbackWriter', async () => {
    const runner = vi.fn(() => ({ status: 127, stdout: '', stderr: 'not found' }));
    const fallbackWriter = vi.fn();

    await fileFrameworkBug({
      title: 'Unique bug title XYZ',
      body: 'body content',
      pluginRoot: '/p',
      projectDir: '/d',
      runner,
      fallbackWriter,
    });

    const [, content] = fallbackWriter.mock.calls[0];
    expect(content).toMatch(/Unique bug title XYZ/);
  });
});

// ---------------------------------------------------------------------------
// AC4 — scrubSecrets: each pattern family is redacted; safe text passes through
// ---------------------------------------------------------------------------

describe('AC4 — scrubSecrets: GitHub token patterns', () => {
  it('redacts ghp_ classic PAT tokens', () => {
    const input = 'token ghp_' + 'A'.repeat(36) + ' end';
    expect(scrubSecrets(input)).not.toMatch(/ghp_[A-Za-z0-9]{36}/);
    expect(scrubSecrets(input)).toMatch(/\[REDACTED/);
  });

  it('redacts gho_ OAuth tokens', () => {
    const input = 'token=gho_' + 'B'.repeat(36);
    expect(scrubSecrets(input)).not.toMatch(/gho_[A-Za-z0-9]{36}/);
  });

  it('redacts ghs_ server-to-server tokens', () => {
    const input = 'auth ghs_' + 'C'.repeat(36);
    expect(scrubSecrets(input)).not.toMatch(/ghs_[A-Za-z0-9]{36}/);
  });

  it('redacts ghu_ user-to-server tokens', () => {
    const input = 'ghu_' + 'D'.repeat(36);
    expect(scrubSecrets(input)).not.toMatch(/ghu_[A-Za-z0-9]{36}/);
  });

  it('redacts ghr_ refresh tokens', () => {
    const input = 'ghr_' + 'E'.repeat(36);
    expect(scrubSecrets(input)).not.toMatch(/ghr_[A-Za-z0-9]{36}/);
  });

  it('redacts github_pat_ fine-grained PATs', () => {
    const input = 'github_pat_' + 'F'.repeat(82);
    expect(scrubSecrets(input)).not.toMatch(/github_pat_/);
  });
});

describe('AC4 — scrubSecrets: Anthropic and generic API key patterns', () => {
  it('redacts sk-ant- Anthropic keys', () => {
    const input = 'key=sk-ant-' + 'api03-' + 'G'.repeat(40);
    expect(scrubSecrets(input)).not.toMatch(/sk-ant-/);
  });

  it('redacts generic sk- keys (OpenAI style)', () => {
    const input = 'OPENAI_KEY=sk-' + 'H'.repeat(20);
    expect(scrubSecrets(input)).not.toMatch(/sk-[A-Za-z0-9]{20}/);
  });
});

describe('AC4 — scrubSecrets: AWS key patterns', () => {
  it('redacts AKIA* AWS access key IDs', () => {
    const input = 'key=AKIA' + 'I'.repeat(16);
    expect(scrubSecrets(input)).not.toMatch(/AKIA[A-Z0-9]{16}/);
  });

  it('redacts ASIA* AWS STS access key IDs', () => {
    const input = 'key=ASIA' + 'J'.repeat(16);
    expect(scrubSecrets(input)).not.toMatch(/ASIA[A-Z0-9]{16}/);
  });
});

describe('AC4 — scrubSecrets: modern OpenAI key patterns (regression: TASK-010 HIGH)', () => {
  it('redacts sk-proj-... segmented OpenAI project keys', () => {
    // Real format: sk-proj-<base62_body>-<more_segments>
    const input = 'OPENAI_KEY=sk-proj-Ab3xYzT3BlbkFJxy9abc123defghijklmnopqrstuvwx';
    const out = scrubSecrets(input);
    expect(out).not.toMatch(/sk-proj-/);
    expect(out).toMatch(/\[REDACTED/);
  });

  it('redacts sk-svcacct-... OpenAI service-account keys', () => {
    const input = `key: sk-svcacct-${'A'.repeat(40)}`;
    const out = scrubSecrets(input);
    expect(out).not.toMatch(/sk-svcacct-/);
    expect(out).toMatch(/\[REDACTED/);
  });

  it('redacts sk-admin-... OpenAI admin keys', () => {
    const input = `admin key: sk-admin-${'B'.repeat(30)}`;
    const out = scrubSecrets(input);
    expect(out).not.toMatch(/sk-admin-/);
    expect(out).toMatch(/\[REDACTED/);
  });

  it('still redacts legacy sk- keys without a named segment', () => {
    const input = 'OPENAI_KEY=sk-' + 'H'.repeat(20);
    expect(scrubSecrets(input)).not.toMatch(/sk-[A-Za-z0-9]{20}/);
  });
});

describe('AC4 — scrubSecrets: Slack token patterns (regression: TASK-010 MEDIUM)', () => {
  it('redacts xoxb- Slack bot tokens', () => {
    const input = 'token: xoxb-123456789012-1234567890123-abcdefghijklmnop';
    const out = scrubSecrets(input);
    expect(out).not.toMatch(/xoxb-/);
    expect(out).toMatch(/\[REDACTED/);
  });

  it('redacts xoxp- Slack user tokens', () => {
    const input = 'slack_user_token=xoxp-' + 'A'.repeat(20);
    expect(scrubSecrets(input)).not.toMatch(/xoxp-/);
  });

  it('redacts xoxa- Slack app tokens', () => {
    const input = 'xoxa-' + '9'.repeat(15);
    expect(scrubSecrets(input)).not.toMatch(/xoxa-/);
  });

  it('redacts xoxr- Slack refresh tokens', () => {
    const input = 'refresh=xoxr-' + 'z'.repeat(15);
    expect(scrubSecrets(input)).not.toMatch(/xoxr-/);
  });

  it('redacts xoxs- Slack socket-mode tokens', () => {
    const input = 'socket=xoxs-' + 'Q'.repeat(15);
    expect(scrubSecrets(input)).not.toMatch(/xoxs-/);
  });
});

describe('AC4 — scrubSecrets: Google API key pattern (regression: TASK-010 MEDIUM)', () => {
  it('redacts AIza... Google API keys', () => {
    // Google API keys are exactly AIza + 35 alphanumeric/dash/underscore chars
    const input = 'google_key=AIza' + 'Bb3cD4eF5gH6iJ7kL8mN9oP0qR1sT2uV3wX4y5z6';
    const out = scrubSecrets(input);
    expect(out).not.toMatch(/AIza[0-9A-Za-z_-]{35}/);
    expect(out).toMatch(/\[REDACTED/);
  });

  it('does NOT redact AIza strings shorter than the required body length', () => {
    // AIza + 34 chars = too short — should pass through
    const input = 'AIza' + 'x'.repeat(34);
    // Should not be redacted (34 < 35)
    expect(scrubSecrets(input)).toBe(input);
  });
});

describe('AC4 — scrubSecrets: PEM private key block (regression: TASK-010 MEDIUM)', () => {
  it('redacts RSA PRIVATE KEY PEM blocks', () => {
    const pem = [
      '-----BEGIN RSA PRIVATE KEY-----',
      'MIIEpAIBAAKCAQEA0Z3VS5JJcds3xHn/ygWep4GHXhB2vBmNkuNKhQFCaXfBi9Z',
      'MIIEpAIBAAKCAQEA0Z3VS5JJcds3xHn/ygWep4GHXhB2vBmNkuNKhQFCaXfBi9Z',
      '-----END RSA PRIVATE KEY-----',
    ].join('\n');
    const out = scrubSecrets(`key material:\n${pem}\nend`);
    expect(out).not.toMatch(/BEGIN RSA PRIVATE KEY/);
    expect(out).not.toMatch(/MIIEpAIBAAK/);
    expect(out).toMatch(/\[REDACTED/);
  });

  it('redacts generic PRIVATE KEY PEM blocks (PKCS#8)', () => {
    const pem = [
      '-----BEGIN PRIVATE KEY-----',
      'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7',
      '-----END PRIVATE KEY-----',
    ].join('\n');
    const out = scrubSecrets(pem);
    expect(out).not.toMatch(/BEGIN PRIVATE KEY/);
    expect(out).toMatch(/\[REDACTED/);
  });

  it('does NOT redact BEGIN PUBLIC KEY blocks (not private)', () => {
    const pub = '-----BEGIN PUBLIC KEY-----\nMFwwDQYJKoZIhvcNAQEBBQADSwAw\n-----END PUBLIC KEY-----';
    expect(scrubSecrets(pub)).toBe(pub);
  });
});

describe('AC4 — scrubSecrets: github_pat_ loosened boundary (regression: TASK-010 LOW)', () => {
  it('redacts github_pat_ tokens with just-under-82-char suffix', () => {
    // 20 chars after prefix — well below the old 82-char floor
    const input = 'github_pat_' + 'F'.repeat(20);
    expect(scrubSecrets(input)).not.toMatch(/github_pat_/);
  });

  it('still redacts the original 82-char suffix length', () => {
    const input = 'github_pat_' + 'G'.repeat(82);
    expect(scrubSecrets(input)).not.toMatch(/github_pat_/);
  });
});

describe('AC4 — scrubSecrets: Authorization/Bearer header patterns', () => {
  it('redacts Bearer token values', () => {
    const input = 'Authorization: Bearer mySecretToken123456';
    const out = scrubSecrets(input);
    expect(out).not.toMatch(/mySecretToken123456/);
    expect(out).toMatch(/\[REDACTED/);
  });

  // TASK-278 — prevents a credential after a prose word ("Bearer token <value>") from being left readable in a filed report.
  it.each([
    'Bearer token abc123def456ghi789',
    'Bearer token abc.def.ghi',
    'Authorization: Bearer token abc123def456ghi789',
    'Bearer token "abc123def456ghi789"',
    "Bearer token 'abc123def456ghi789'",
    'Bearer token \\"abc123def456ghi789\\"',
    'Bearer token \u201cabc123def456ghi789\u201d',
    'Bearer token (abc123def456ghi789)',
    'Bearer token `abc123def456ghi789`',
    'Bearer token <abc123def456ghi789>',
    'Bearer token [abc123def456ghi789]',
    'Bearer token *abc123def456ghi789*',
    'Bearer token \u2018abc123def456ghi789\u2019',
    'Bearer token abc123d\u00e9f456ghi789',
    'Bearer token (abc123def456)ghi789xyz000',
    'abc123def456ghi789Proxy-Authorization: invalid "hunter:two,three"',
    'Authorization: missing Authorization: Bearer token abc123def456ghi789',
    'Bearer token **abc123def456ghi789**',
    'Bearer token abc123def456ghi789 was rejected',
    'Bearer token "abc123 def456ghi789" was rejected',
    'Bearer token abc:123,def%456',
    'Bearer token https://user:pass1@host/x',
    'Bearer header abc123def456ghi789',
    'Bearer auth abc123def456ghi789',
    'Bearer authentication abc123def456ghi789',
    'Bearer authorization abc123def456ghi789',
    'Bearer scheme abc123def456ghi789',
    'Authorization: invalid abc123def456ghi789',
    'Authorization: missing abc123def456ghi789',
    'Authorization: expired abc123def456ghi789',
    'Bearer token x-Bearer abc123def456ghi789',
    'Authorization: header X-Auth/Bearer abc123def456ghi789',
    'Bearer token a-Bearer token zzz999yyy888',
  ])('masks the value after a prose word: %s', (input) => {
    const out = scrubSecrets(input);
    expect(out).not.toMatch(/abc123|def456|ghi789|xyz000|hunter|abc\.def|pass1|zzz999|yyy888|abc:123|def%456/);
    expect(out).toMatch(/\[REDACTED:/);
  });

  // Harm: prevents the scrubber from deleting non-secret diagnostic prose a maintainer needs for triage (and from orphaning prose after a value).
  it('keeps prose after the value and plain prose untouched', () => {
    expect(scrubSecrets('Bearer token abc123def456ghi789 was rejected')).toBe('[REDACTED:bearer_token] was rejected');
    for (const s of ['The bearer token was rejected', 'Authorization: required for this endpoint', 'Bearer token expired', 'Authorization: error 401 unauthorized', 'Bearer token v2 is required', 'Bearer token re-issued today', 'Bearer token 2026-12-13 was rejected', 'Bearer token authentication, then retry', 'Bearer token expiration: 3600', 'Bearer token (see the docs) ok',
      'Bearer token (optional)', 'Bearer token "required"', 'Bearer token (mandatory) must be sent', 'Bearer token **optional**', 'Authorization: header "Authorization"',
      "Authorization: failed 'cause the server returned 500, don't retry"]) expect(scrubSecrets(s)).toBe(s);
    expect(scrubSecrets('curl -H Proxy-Authorization: invalid abc123def456ghi789')).toBe('curl -H Proxy-[REDACTED:bearer_token]');   // the text before the header survives
  });
});

describe('AC4 — scrubSecrets: env-var assignment patterns', () => {
  it('redacts *_TOKEN= assignments', () => {
    const input = 'GITHUB_TOKEN=abcdefghijklmn';
    const out = scrubSecrets(input);
    expect(out).not.toMatch(/abcdefghijklmn/);
  });

  it('redacts *_SECRET= assignments', () => {
    const input = 'AWS_SECRET=supersecretvalue123';
    const out = scrubSecrets(input);
    expect(out).not.toMatch(/supersecretvalue123/);
  });

  it('redacts *_KEY= assignments', () => {
    const input = 'API_KEY=myprivatekey9999';
    const out = scrubSecrets(input);
    expect(out).not.toMatch(/myprivatekey9999/);
  });

  it('redacts *_PASSWORD= assignments', () => {
    const input = 'DB_PASSWORD=hunter2hunter2';
    const out = scrubSecrets(input);
    expect(out).not.toMatch(/hunter2hunter2/);
  });
});

describe('AC4 — scrubSecrets: safe text passes through unchanged', () => {
  it('does NOT redact a 40-character git SHA (no secret prefix)', () => {
    const sha = 'a'.repeat(40);
    expect(scrubSecrets(sha)).toBe(sha);
  });

  it('does NOT redact plain prose text', () => {
    const text = 'The quick brown fox jumps over the lazy dog';
    expect(scrubSecrets(text)).toBe(text);
  });

  it('does NOT redact ordinary version strings', () => {
    const text = 'v1.2.3 and node 20.0.0';
    expect(scrubSecrets(text)).toBe(text);
  });

  it('returns a string (never mutates), even for an empty input', () => {
    expect(scrubSecrets('')).toBe('');
  });
});

describe('AC4 — scrubSecrets: hyphenated identifier pass-through (regression: TASK-010 HIGH)', () => {
  // These are legitimate hyphenated identifiers that contain "sk" as a natural
  // syllable inside a longer word (task, risk, disk, ask, desk). Before the \b
  // anchor was added to pattern #4, the bare /sk-.../ regex would latch onto the
  // "sk" tail of those words and mangle the identifier.

  it('does NOT redact task-management-system-component-handler', () => {
    const text = 'task-management-system-component-handler';
    expect(scrubSecrets(text)).toBe(text);
  });

  it('does NOT redact risk-based-assessment-framework-evaluation-model', () => {
    const text = 'risk-based-assessment-framework-evaluation-model';
    expect(scrubSecrets(text)).toBe(text);
  });

  it('does NOT redact disk-usage-monitoring-subsystem-daemon-process', () => {
    const text = 'disk-usage-monitoring-subsystem-daemon-process';
    expect(scrubSecrets(text)).toBe(text);
  });

  it('does NOT redact ask-me-anything-about-the-framework-system-components', () => {
    const text = 'ask-me-anything-about-the-framework-system-components';
    expect(scrubSecrets(text)).toBe(text);
  });

  it('does NOT redact desk-reference-guide-for-system-administration-tasks', () => {
    const text = 'desk-reference-guide-for-system-administration-tasks';
    expect(scrubSecrets(text)).toBe(text);
  });

  it('does NOT redact myxoxb-... (xox as part of a longer word prefix)', () => {
    // Regression for pattern #6: \b anchor ensures xox- is only matched when
    // "xox" starts at a word boundary, not as a suffix of a compound word.
    const text = 'myxoxb-123456789012-1234567890123-abcdefghijklmnop';
    // no slack_token label (the slack pattern's \b anchor does not match here); the keyword-independent entropy pass masks the 32+ char mixed run instead
    expect(scrubSecrets(text)).toBe('[REDACTED:high_entropy]');
  });
});

describe('AC4 — buildIssueBody scrubs secrets embedded in inputs', () => {
  it('redacts a token that appears in the observed field', () => {
    // buildIssueBody must be a function — TypeError on undefined is the right pre-impl failure
    const token = 'ghp_' + 'Z'.repeat(36);
    const body = buildIssueBody({
      title: 'Bug',
      observed: `Got error, token was ${token}`,
      expected: 'no error',
      steps: 'step 1',
      environment: 'linux',
      severity: 'high',
      context: '```\nctx\n```',
    });
    expect(body).not.toMatch(/ghp_[A-Za-z0-9]{36}/);
    expect(body).toMatch(/\[REDACTED/);
  });

  it('redacts a secret embedded in the steps field', () => {
    const secret = 'sk-ant-api03-' + 'Q'.repeat(40);
    const body = buildIssueBody({
      title: 'Bug',
      observed: 'error',
      expected: 'no error',
      steps: `1. Set key to ${secret}`,
      environment: 'linux',
      severity: 'medium',
      context: '```\nctx\n```',
    });
    expect(body).not.toMatch(/sk-ant-/);
  });
});

describe('AC4 — collectContext never reads .claude/settings.json', () => {
  it('does not call the reader for .claude/settings.json', async () => {
    // collectContext must be a function — TypeError is the right pre-impl failure

    // We inject a spy as the fs-reader to intercept every file path requested.
    // The implementation must accept injectable readers; if it does not accept
    // them, it will still use real fs — but then the spy won't be called and
    // the test would pass vacuously. So we also verify at least one EXPECTED
    // read DID happen (plugin.json), proving the injection works.
    const readSpy = vi.fn((filePath) => {
      if (filePath.includes('plugin.json')) {
        return JSON.stringify({ version: '1.0.0' });
      }
      if (filePath.includes('PROJECT.md')) {
        return '---\nproject_name: test-project\n---\n';
      }
      if (filePath.includes('session.json') && !filePath.includes('sessions')) {
        return JSON.stringify({ active_session_id: 'sess-abc' });
      }
      if (filePath.includes('sessions')) {
        return JSON.stringify({ active_task: 'TASK-001' });
      }
      return '';
    });
    const existsSpy = vi.fn(() => true);

    // Call with injected reader helpers. The exact parameter names are what
    // IMPL must honor: { pluginRoot, projectDir, readFile?, exists? }
    const ctx = collectContext({
      pluginRoot: '/fake/plugin',
      projectDir: '/fake/project',
      readFile: readSpy,
      exists: existsSpy,
    });

    // Verify the collector produced output (it ran, not a stub)
    expect(typeof ctx).toBe('string');
    expect(ctx.length).toBeGreaterThan(0);

    // CRITICAL: settings.json must NEVER be read
    const settingsRead = readSpy.mock.calls.some(
      ([p]) => typeof p === 'string' && p.includes('settings.json'),
    );
    expect(settingsRead).toBe(false);
  });

  it('includes plugin version in the context output when plugin.json is readable', async () => {
    const readFile = vi.fn((filePath) => {
      if (filePath.includes('plugin.json')) {
        return JSON.stringify({ version: '3.7.2' });
      }
      if (filePath.includes('PROJECT.md')) {
        return '---\nproject_name: myproject\n---\n';
      }
      if (filePath.includes('session.json') && !filePath.includes('sessions')) {
        return JSON.stringify({ active_session_id: null });
      }
      return '';
    });
    const exists = vi.fn((p) => !p.includes('sessions'));

    const ctx = collectContext({
      pluginRoot: '/fake/plugin',
      projectDir: '/fake/project',
      readFile,
      exists,
    });
    expect(ctx).toMatch(/3\.7\.2/);
  });

  it('includes the active_session_id in context when set', async () => {
    const readFile = vi.fn((filePath) => {
      if (filePath.includes('plugin.json')) return JSON.stringify({ version: '1.0' });
      if (filePath.includes('PROJECT.md')) return '---\nproject_name: p\n---\n';
      if (filePath.includes('session.json') && !filePath.includes('sessions')) {
        return JSON.stringify({ active_session_id: 'ses-XYZ123' });
      }
      if (filePath.includes('sessions') && filePath.includes('session.json')) {
        return JSON.stringify({ active_task: 'TASK-042' });
      }
      return '';
    });
    const exists = vi.fn(() => true);

    const ctx = collectContext({
      pluginRoot: '/fake/plugin',
      projectDir: '/fake/project',
      readFile,
      exists,
    });
    expect(ctx).toMatch(/ses-XYZ123/);
    expect(ctx).toMatch(/TASK-042/);
  });
});

// ---------------------------------------------------------------------------
// AC5 — non-tautological: distinct assertions for each branch
// ---------------------------------------------------------------------------

describe('AC5 — gh success vs gh-missing are distinguishable results', () => {
  it('gh-success result has url and not path', async () => {
    const url = 'https://github.com/lordiwa/halphy/issues/1';
    const runner = vi.fn((cmd, args) => {
      if (args.includes('--version')) return { status: 0, stdout: 'gh version 2.50.0\n', stderr: '' };
      if (args.includes('auth') && args.includes('status')) return { status: 0, stdout: '', stderr: 'Logged in\n' };
      if (args.includes('issue') && args.includes('create')) return { status: 0, stdout: `\n${url}\n`, stderr: '' };
      return { status: 1, stdout: '', stderr: '' };
    });

    const result = await fileFrameworkBug({
      title: 't', body: 'b', pluginRoot: '/p', projectDir: '/d',
      runner, fallbackWriter: vi.fn(),
    });

    expect(result.filed).toBe('github');
    expect(result.url).toBeTruthy();
    expect(result.path).toBeUndefined();
  });

  it('gh-missing result has path and not url', async () => {
    const runner = vi.fn(() => ({ status: 127, stdout: '', stderr: 'not found' }));
    const fallbackWriter = vi.fn();

    const result = await fileFrameworkBug({
      title: 't', body: 'b', pluginRoot: '/p', projectDir: '/d',
      runner, fallbackWriter,
    });

    expect(result.filed).toBe('local');
    expect(result.path).toBeTruthy();
    expect(result.url).toBeUndefined();
  });

  it('gh-success does not call fallbackWriter; gh-missing does call it', async () => {
    const successUrl = 'https://github.com/lordiwa/halphy/issues/5';
    const authRunner = vi.fn((cmd, args) => {
      if (args.includes('--version')) return { status: 0, stdout: 'gh version 2.50.0\n', stderr: '' };
      if (args.includes('auth') && args.includes('status')) return { status: 0, stdout: '', stderr: 'Logged in\n' };
      if (args.includes('issue') && args.includes('create')) return { status: 0, stdout: `\n${successUrl}\n`, stderr: '' };
      return { status: 1, stdout: '', stderr: '' };
    });
    const failRunner = vi.fn(() => ({ status: 127, stdout: '', stderr: 'not found' }));

    const successWriter = vi.fn();
    const failWriter = vi.fn();

    await fileFrameworkBug({ title: 't', body: 'b', pluginRoot: '/p', projectDir: '/d', runner: authRunner, fallbackWriter: successWriter });
    await fileFrameworkBug({ title: 't', body: 'b', pluginRoot: '/p', projectDir: '/d', runner: failRunner, fallbackWriter: failWriter });

    expect(successWriter).not.toHaveBeenCalled();
    expect(failWriter).toHaveBeenCalledOnce();
  });
});

// ---------------------------------------------------------------------------
// TASK-101 (R12) — repo identity, URI-userinfo/_AUTH scrub, agent confirm
// gate, and the misleading fallback-cause message.
// ---------------------------------------------------------------------------

describe('TASK-101 AC1 — DEFAULT_REPO points at this product, not the pre-rebrand upstream', () => {
  it('exports DEFAULT_REPO as the single shared constant', () => {
    expect(DEFAULT_REPO).toBe('lordiwa/halphy');
  });

  it('fileFrameworkBug uses DEFAULT_REPO when no repo is supplied', async () => {
    // Capture the --repo arg into a variable and assert it AFTER the await,
    // at the top level of the test — asserting inside the mocked runner is
    // vacuous: if it throws there, fileFrameworkBug's inner catch around
    // ghIssueCreate swallows it and falls through to the local fallback,
    // and a test with no top-level assertions still passes (regression:
    // this spec passed while DEFAULT_REPO was still lordiwa/agent-framework).
    let capturedRepo;
    const runner = vi.fn((cmd, args) => {
      if (args.includes('--version')) return { status: 0, stdout: 'gh version 2.50.0\n', stderr: '' };
      if (args.includes('auth') && args.includes('status')) return { status: 0, stdout: '', stderr: 'Logged in\n' };
      if (args.includes('issue') && args.includes('create')) {
        const repoIdx = args.indexOf('--repo');
        capturedRepo = args[repoIdx + 1];
        return { status: 0, stdout: '\nhttps://github.com/lordiwa/halphy/issues/1\n', stderr: '' };
      }
      return { status: 1, stdout: '', stderr: '' };
    });

    const result = await fileFrameworkBug({
      title: 't', body: 'b', pluginRoot: '/p', projectDir: '/d',
      runner, fallbackWriter: vi.fn(),
    });

    // Guards against a swallowed failure silently surfacing as a fallback.
    expect(result.filed).toBe('github');
    expect(capturedRepo).toBe('lordiwa/halphy');
  });

  it('README.md install example points at lordiwa/halphy, not the pre-rebrand upstream', () => {
    const raw = readFileSync(join(REPO_ROOT, 'README.md'), 'utf8');
    expect(raw).not.toMatch(/lordiwa\/agent-framework/);
    expect(raw).toMatch(/lordiwa\/halphy/);
  });

  it('commands/report-framework-bug.md references lordiwa/halphy, not the pre-rebrand upstream', () => {
    const raw = readFileSync(join(REPO_ROOT, 'commands', 'report-framework-bug.md'), 'utf8');
    expect(raw).not.toMatch(/lordiwa\/agent-framework/);
    expect(raw).toMatch(/lordiwa\/halphy/);
  });
});

describe('TASK-101 AC2 — URI-userinfo credential scrub (regression: R12 live repro)', () => {
  it('scrubs bolt://neo4j:hunter2@db:7687 while keeping scheme and host readable', () => {
    const input = 'connect with bolt://neo4j:hunter2@db:7687 please';
    const out = scrubSecrets(input);
    expect(out).not.toMatch(/hunter2/);
    expect(out).toMatch(/\[REDACTED/);
    // Scheme + host stay legible so the report is still useful to a maintainer.
    expect(out).toMatch(/bolt:\/\//);
    expect(out).toMatch(/db:7687/);
  });

  it('scrubs generic scheme://user:pass@host userinfo', () => {
    const input = 'https://svc:s3cr3tPass@example.com/path';
    const out = scrubSecrets(input);
    expect(out).not.toMatch(/s3cr3tPass/);
    expect(out).toMatch(/\[REDACTED/);
  });

  it('does not touch a plain URL with no userinfo', () => {
    const input = 'see https://github.com/lordiwa/halphy/issues/1';
    expect(scrubSecrets(input)).toBe(input);
  });

  it('scrubs redis://:hunter2@db:6379 (RFC-valid empty-username form)', () => {
    // Regression: reviewer MEDIUM finding — the original pattern required a
    // non-empty username, so the RFC-valid empty-username userinfo form
    // (scheme://:password@host) leaked the password verbatim.
    const input = 'set REDIS_URL=redis://:hunter2@db:6379 in the compose file';
    const out = scrubSecrets(input);
    expect(out).not.toMatch(/hunter2/);
    expect(out).toMatch(/\[REDACTED/);
    // Scheme + host stay legible, same as the non-empty-username case.
    expect(out).toMatch(/redis:\/\//);
    expect(out).toMatch(/db:6379/);
  });
});

describe('TASK-101 AC2 — env-var *_AUTH and bare PASSWORD= scrub (regression: R12 live repro)', () => {
  it('scrubs NEO4J_AUTH=neo4j/hunter2', () => {
    const input = 'set NEO4J_AUTH=neo4j/hunter2 in the compose file';
    const out = scrubSecrets(input);
    expect(out).not.toMatch(/hunter2/);
    expect(out).toMatch(/\[REDACTED/);
  });

  it('scrubs a bare PASSWORD= assignment (no prefix)', () => {
    const input = 'PASSWORD=hunter2hunter2';
    const out = scrubSecrets(input);
    expect(out).not.toMatch(/hunter2hunter2/);
    expect(out).toMatch(/\[REDACTED/);
  });

  it('still redacts the existing *_PASSWORD= form (regression guard)', () => {
    const input = 'DB_PASSWORD=hunter2hunter2';
    const out = scrubSecrets(input);
    expect(out).not.toMatch(/hunter2hunter2/);
  });
});

describe('TASK-101 AC3 — agent filing path requires an explicit human confirm-preview', () => {
  const CMD_PATH = join(REPO_ROOT, 'commands', 'report-framework-bug.md');

  function normalize(text) {
    return text.replace(/\s+/g, ' ');
  }

  it('the agent-caller instructions require presenting the scrubbed body and collecting explicit confirmation before filing', () => {
    const raw = normalize(readFileSync(CMD_PATH, 'utf8'));
    expect(raw).toMatch(/present the (assembled|scrubbed).{0,80}confirm/i);
    expect(raw).toMatch(/do not (call|invoke|file).{0,80}(gh issue create|Step 2).{0,120}without.{0,40}confirmation/i);
  });

  it('the confirm gate is scoped to the agent/GitHub path — the local-file fallback stays confirm-free', () => {
    const raw = normalize(readFileSync(CMD_PATH, 'utf8'));
    expect(raw).toMatch(/local-file fallback.{0,60}(never requires confirmation|confirm-free)/i);
  });
});

describe('TASK-101 AC4 — fallback reason names the actual failure, not a generic auth/availability guess', () => {
  it('reason is "gh CLI not found" when gh is absent', async () => {
    const runner = vi.fn(() => ({ status: 127, stdout: '', stderr: 'command not found: gh' }));
    const result = await fileFrameworkBug({
      title: 't', body: 'b', pluginRoot: '/p', projectDir: '/d',
      runner, fallbackWriter: vi.fn(),
    });
    expect(result.filed).toBe('local');
    expect(result.reason).toMatch(/gh CLI not found/i);
  });

  it('reason is "gh not authenticated" when gh is present but unauthenticated', async () => {
    const runner = vi.fn((cmd, args) => {
      if (args.includes('--version')) return { status: 0, stdout: 'gh version 2.50.0\n', stderr: '' };
      if (args.includes('auth') && args.includes('status')) return { status: 1, stdout: '', stderr: 'not logged into any GitHub hosts' };
      return { status: 1, stdout: '', stderr: '' };
    });
    const result = await fileFrameworkBug({
      title: 't', body: 'b', pluginRoot: '/p', projectDir: '/d',
      runner, fallbackWriter: vi.fn(),
    });
    expect(result.filed).toBe('local');
    expect(result.reason).toMatch(/gh not authenticated/i);
  });

  it('reason names the ACTUAL ghIssueCreate failure (e.g. wrong repo) instead of a misleading auth/availability guess', async () => {
    // gh IS available and authenticated — the failure happens at `gh issue create`
    // itself (e.g. repo not found), which is exactly the R12 misdiagnosis: the
    // old code funneled this into the generic "gh unavailable/unauthenticated"
    // fallback message even though gh was neither unavailable nor unauthenticated.
    const runner = vi.fn((cmd, args) => {
      if (args.includes('--version')) return { status: 0, stdout: 'gh version 2.50.0\n', stderr: '' };
      if (args.includes('auth') && args.includes('status')) return { status: 0, stdout: '', stderr: 'Logged in\n' };
      if (args.includes('issue') && args.includes('create')) {
        return { status: 1, stdout: '', stderr: "GraphQL: Could not resolve to a Repository with the name 'wrong/repo'." };
      }
      return { status: 1, stdout: '', stderr: '' };
    });

    const result = await fileFrameworkBug({
      title: 't', body: 'b', pluginRoot: '/p', projectDir: '/d',
      runner, fallbackWriter: vi.fn(),
    });

    expect(result.filed).toBe('local');
    // Must name the real cause...
    expect(result.reason).toMatch(/Could not resolve to a Repository/);
    // ...and must NOT misreport it as an availability/auth problem.
    expect(result.reason).not.toMatch(/gh CLI not found/i);
    expect(result.reason).not.toMatch(/gh not authenticated/i);
  });
});

describe('AC5 — body assembly is non-tautological', () => {
  it('buildIssueBody without evidence omits the evidence section', () => {
    // buildIssueBody must be a function — TypeError is the right pre-impl failure
    const body = buildIssueBody({
      title: 'Bug',
      observed: 'crash',
      expected: 'no crash',
      steps: 'step 1',
      environment: 'linux',
      severity: 'high',
      context: '```\nctx\n```',
      // no evidence field
    });
    // Should NOT contain a dedicated Evidence heading
    expect(body).not.toMatch(/## Evidence/);
  });

  it('buildIssueBody with evidence includes the evidence section', () => {
    const body = buildIssueBody({
      title: 'Bug',
      observed: 'crash',
      expected: 'no crash',
      steps: 'step 1',
      environment: 'linux',
      severity: 'high',
      evidence: 'Error: something went wrong at line 42',
      context: '```\nctx\n```',
    });
    expect(body).toMatch(/## Evidence/);
    expect(body).toMatch(/line 42/);
  });
});

// ---------------------------------------------------------------------------
// TASK-264 R-6 / L-1..L-4 — scrubber coverage and gh-call hardening
// ---------------------------------------------------------------------------
describe('TASK-264 — scrubber shapes and gh call hardening', () => {
  it('masks_password_kv_jwt_aws_npm_gitlab_and_short_gh_tokens_but_not_prose (R-6)', () => {
    // Harm prevented: a credential in a bug report reaching a public GitHub issue because its shape was not covered.
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1r';
    const aws = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY';
    const cases = {
      'password: hunter2': 'hunter2', 'password=hunter2': 'hunter2', '"password": "hunter2"': 'hunter2',
      'token=abc123def456': 'abc123def456', 'secret: s3cr3tvalue': 's3cr3tvalue', 'api_key=AbCdEf123456': 'AbCdEf123456',
      [`aws_secret_access_key = ${aws}`]: aws, [`AWS_SECRET_ACCESS_KEY: ${aws}`]: aws,
      [`jwt ${jwt}`]: jwt, 'npm_abcdefghijklmnopqrstuvwxyz0123456789': 'npm_abcdefghij',
      'glpat-abcdefghij0123456789': 'glpat-abcdefghij', 'ghp_abcdefghij0123456789': 'ghp_abcdefghij',
      // TASK-264 N-1: a quoted value with spaces is masked whole, up to its closing quote
      'token: "abc 123 def"': 'abc 123 def', 'password: "correct horse battery"': 'horse battery',
      "password='hunter2 with space'": 'with space', 'MY_SECRET="x y z w"': 'y z w',
      // N-2: AWS camelCase JSON and PASSWORD with no separator before it
      [`{"SecretAccessKey": "${aws}"}`]: aws, 'PGPASSWORD=hunter2pw': 'hunter2pw', 'export DBPASSWORD="a b"': 'a b',
      // M-1: no length cap may un-mask what was masked before (spaces around the separator, very long names)
      ['password' + ' '.repeat(17) + '= hunter2pass']: 'hunter2pass', ['MY_TOKEN' + ' '.repeat(17) + '=hunter2pass']: 'hunter2pass',
      ['MY_TOKEN=' + ' '.repeat(17) + 'hunter2pass']: 'hunter2pass', ['a'.repeat(70) + '_TOKEN=hunter2pass']: 'hunter2pass',
      ['a'.repeat(70) + '_password: hunter2pass']: 'hunter2pass',
      // L-2: unterminated and backslash-escaped quotes
      'token: "abc 123 def': 'abc 123 def', "password='hunter2 with space": 'with space', 'MY_SECRET="x y z w': 'y z w',
      'password="a\\"b secretpw"': 'secretpw',
      // L-3: camelCase / compound keys and curly quotes
      'mypassword: hunter2pass': 'hunter2pass', 'userPassword: hunter2pass': 'hunter2pass', 'authToken: hunter2pass': 'hunter2pass',
      'apiKey: hunter2pass': 'hunter2pass', 'clientSecret: hunter2pass': 'hunter2pass',
      'password: “correct horse”': 'horse', 'token: ‘abc 123 def’': '123 def',
      // R3 M-1: short curly values, unterminated curly, and ":=" "=>" "==" ": =" separators
      'password: “abc”': 'abc', 'token=‘xyz’': 'xyz', 'secret:“Zq9': 'Zq9', 'password:=“hunter2pass”': 'hunter2pass',
      'secret=>‘hunter2pass’': 'hunter2pass', 'password: =“hunter2 pass”': 'hunter2 pass', 'token==“hunter2pass”': 'hunter2pass',
      // R4-H1: letter-prefixed pwd keys (only the shell variable OLDPWD is exempt)
      'dbPwd=hunter2pass': 'hunter2pass', 'userPwd: hunter2pass': 'hunter2pass', '-Dpwd=hunter2pass': 'hunter2pass',
      'DBPWD=hunter2pass': 'hunter2pass', '{"sqlPwd": "hunter2pass"}': 'hunter2pass',
      // R4-M1: second separator character pinned with straight quotes and bare values
      'password:="hunter2 pass"': 'hunter2 pass', "secret => 'hunter2 pass'": 'hunter2 pass', 'token == "hunter2pass"': 'hunter2pass',
      'token: = hunter2pass': 'hunter2pass',
      // R5: two keys on one line, whatever separates them: a match never consumes the next key
      'A_TOKEN="x1abc",B_TOKEN="y2def"': 'y2def', 'A_TOKEN="x1abc";B_TOKEN="y2def"': 'y2def', "A_KEY='x1abc'&B_KEY='y2def'": 'y2def',
      'password="x1abc"|token="y2def"': 'y2def', 'password: "x1abc"/secret: "y2def"': 'y2def',
      // R6: an exempt OLDPWD must not hide the key that follows it, and an empty value never takes the next line's key
      'OLDPWD=\ntoken=defg2': 'defg2', 'OLDPWD= secret=defg2': 'defg2', 'OLDPWD=\nPWD=defg2': 'defg2', 'OLDPWD="/home/me token=Abcd1234x"': 'Abcd1234x',
      'dbPwd=\ntoken: defg2': 'defg2',
      // R6: the OLDPWD name must start at a word boundary
      'XOLDPWD=hunter2x': 'hunter2x', 'MY_OLDPWD=hunter2x': 'hunter2x',
      // R9: base64 padding and slashes inside a secret are not a delimiter+key
      'JWT_SECRET=6SBkQNFpH/fVcjEMals2hKXw8GxGNTtDvknpVTyuRN8=': 'RN8=', 'password: 7LIGQGRg1eh1GC/S/VqRqQ==': 'RqQ==',
      'aws_secret_access_key = wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKE=': 'EKE=',
      // R9: one line break (plus indentation) between the separator and the value
      'password:\n  hunter2': 'hunter2', 'DB_PASSWORD=\nhunter2': 'hunter2', 'secret:\n\thunter2': 'hunter2', 'token:\n  "hunter2"': 'hunter2',
      // R6: a bare value that contains a comma but no next key stays whole
      'password=abc,def': 'abc,def',
      // R5: only the exact upper-case shell variable OLDPWD is exempt from the pwd key
      'oldPwd: hunter2x': 'hunter2x', 'oldpwd=hunter2x&newpwd=hunter3y': 'hunter3y', 'myoldpwd=hunter2x': 'hunter2x', 'goldpwd=hunter2x': 'hunter2x',
      '-----BEGIN RSA PRIVATE KEY-----\nMIIEabcdefgh\n-----END RSA PRIVATE KEY-----': 'MIIEabcdefgh',
      // R4-H2: JWTs with a long header / payload, and in a cookie
      ['cookie: sess=eyJ' + 'a'.repeat(3000) + '.eyJ' + 'b'.repeat(12000) + '.SiGnAtUrE1']: 'SiGnAtUrE1',
      ['x_eyJ' + 'a'.repeat(3000) + '.eyJ' + 'b'.repeat(12000) + '.SiGnAtUrE2']: 'SiGnAtUrE2',
      // R3 M-2: a JWT right after a hyphen is still masked
      ['sb-' + jwt]: 'dBjftJeZ4CVPmB92K27uhbUJU1p1r', ['--jwt-' + jwt]: 'dBjftJeZ4CVPmB92K27uhbUJU1p1r',
    };
    for (const [input, secret] of Object.entries(cases)) {
      const out = scrubSecrets(`before ${input} after`);
      expect(out, input).not.toContain(secret);
      expect(out, input).toContain('[REDACTED');
    }
    for (const prose of [
      'The login token expires after one hour; max_tokens: 100, tokens=5, token_count=1234, and the password field is hidden.',
      'El token expira en una hora; la contraseña es secreta: ver el manual.',
      'We discussed the secret ingredient: love and patience. tokenizer: bert, secretary: Ana',
      'cd failed, OLDPWD=/home/me',
    ]) expect(scrubSecrets(prose)).toBe(prose);
    // R4-M1: the whole curly value (including the part after the space) is gone, and the key stays legible
    expect(scrubSecrets('password: =“hunter2 pass”')).toBe('password: =[REDACTED:kv_secret]');
    expect(scrubSecrets('token == "hunter2pass" end')).toBe('token == [REDACTED:kv_secret] end');
    // R3 L-3: an unterminated quote masks a bounded stretch (<= 256 chars), not the whole line; a value ending in a backslash is masked, never left half-visible
    expect(scrubSecrets('password: "C:\\secrets\\" and then more words')).not.toContain('secrets');
    // round 11: an unclosed quote masks to the end of the line (over-masking accepted), the next line stays
    expect(scrubSecrets('token: "' + 'word '.repeat(100) + 'END\nnext line')).toBe('token: [REDACTED:kv_secret]\nnext line');
    // R3-final: a quoted secret longer than the 256-char bound is still masked from its start; ' hunter2 x' (quote then space) is masked again
    expect(scrubSecrets('token: "Zq9aXw1' + 'k'.repeat(400) + '"')).not.toContain('Zq9aXw1');
    expect(scrubSecrets("password=' hunter2 x")).not.toContain('hunter2');
    // N-1: a quote closes the secret, text after it stays legible
    expect(scrubSecrets('password: "a b c d" then more')).toBe('password: [REDACTED:kv_secret] then more');
    // N-4: a long unbroken token must not make the scrubber quadratic (was 20-30 s per 160 KB)
    // JWT-shaped runs are linear now: a tight bound (at 160 KB the previous bounded-quantifier version took 420-720 ms, i.e. ~2 s at the 320 KB used here; a linear scan takes < 200 ms)
    const jwtA = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1r';
    const jwtBlock = '-eyJ'.repeat(512) + '.eyJ' + '-eyJ'.repeat(2048);
    for (const evil of ['eyJ-'.repeat(40_000), '-eyJ'.repeat(40_000), '_eyJ'.repeat(80_000), jwtBlock.repeat(Math.ceil(320_000 / jwtBlock.length))]) {
      const t0 = Date.now();
      scrubSecrets(evil);
      expect(Date.now() - t0).toBeLessThan(1000);
    }
    // a truncated PEM header repeated (no END marker) is linear too (the lazy-regex version is quadratic: seconds at 640 KB)
    const pemHead = '-----BEGIN PRIVATE KEY-----';
    const tp = Date.now();
    scrubSecrets(pemHead.repeat(Math.ceil(640_000 / pemHead.length)));
    expect(Date.now() - tp).toBeLessThan(1000);
    // R5: a normal PEM block is masked whole and what follows stays; a PEM with no END masks to the end of the text
    expect(scrubSecrets('k:\n-----BEGIN PRIVATE KEY-----\n' + 'MIIE'.repeat(800) + '\n-----END PRIVATE KEY-----\nTAIL')).toBe('k:\n[REDACTED:pem_private_key]\nTAIL');
    expect(scrubSecrets('-----BEGIN PRIVATE KEY-----\nTRUNCATEDKEY123\nabcdefghijkl')).toBe('[REDACTED:pem_private_key]');
    // round 11: an orphan BEGIN masks everything to the end of the text, prose after it included
    expect(scrubSecrets('-----BEGIN PRIVATE KEY----- header expected but not found in file key.pem')).toBe('[REDACTED:pem_private_key]');
    expect(scrubSecrets('openssl: no start line: Expecting: -----BEGIN PRIVATE KEY-----\nstep 2 failed\nstep 3 ok')).toBe('openssl: no start line: Expecting: [REDACTED:pem_private_key]');
    // R6: no length window: a 25,000-character body is masked whole; a header mention followed by 16,000 characters of text and then a real key masks the key; two keys both go
    expect(scrubSecrets('-----BEGIN PRIVATE KEY-----\n' + 'MIIE'.repeat(6250) + '\n-----END PRIVATE KEY-----\nTAIL')).toBe('[REDACTED:pem_private_key]\nTAIL');
    // the body has spaces and punctuation, so the orphan (no END) rule alone would not mask it: only the END search past the filler does
    expect(scrubSecrets('see -----BEGIN PRIVATE KEY-----' + ' filler'.repeat(2300) + '\n-----BEGIN PRIVATE KEY-----\nREAL KEY BODY! 1234\n-----END PRIVATE KEY-----\nTAIL')).toBe('see [REDACTED:pem_private_key]\nTAIL');
    expect(scrubSecrets('-----BEGIN PRIVATE KEY-----\nKEYONEBODY1234\n-----END PRIVATE KEY-----\nmid\n-----BEGIN RSA PRIVATE KEY-----\nKEYTWOBODY5678\n-----END RSA PRIVATE KEY-----\nTAIL'))
      .toBe('[REDACTED:pem_private_key]\nmid\n[REDACTED:pem_private_key]\nTAIL');
    // R9: an orphan PEM (no END): indented lines, an encrypted key's Proc-Type/DEK-Info, a one-line key, CRLF, a key pasted into JSON; prose is kept
    expect(scrubSecrets('-----BEGIN PRIVATE KEY-----\n    MIIEvQIBADANBgkq\n    hkiG9w0BAQEFAASC\nafter')).toBe('[REDACTED:pem_private_key]');
    expect(scrubSecrets('-----BEGIN RSA PRIVATE KEY-----\nProc-Type: 4,ENCRYPTED\nDEK-Info: AES-128-CBC,ABCDEF0123456789\n\nMIIEowIBAAKCAQEAabc\nTAIL')).toBe('[REDACTED:pem_private_key]');
    expect(scrubSecrets('x=-----BEGIN PRIVATE KEY-----MIIEvQIBADANBgkqhkiG9w0BAQEF end?')).toBe('x=[REDACTED:pem_private_key]');
    expect(scrubSecrets('-----BEGIN PRIVATE KEY-----\r\nMIIEvQIBADANBgkq\r\nhkiG9w0BAQEF\r\nafter')).toBe('[REDACTED:pem_private_key]');
    expect(scrubSecrets('{"k":"-----BEGIN PRIVATE KEY-----\\nMIIEvQIBADANBgkq\\nhkiG9w0BAQEFAASC\\n"}')).not.toContain('hkiG9w0BAQEFAASC');
    // round 11 (R10-H4): an orphan BEGIN masks everything after it, whatever the spacing: trailing blanks, space-joined body
    expect(scrubSecrets('-----BEGIN PRIVATE KEY-----\nTraceback (most recent call last)')).toBe('[REDACTED:pem_private_key]');
    for (const orphan of ['-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqSECRET1  \nSECRET2base64body   \n', '-----BEGIN PRIVATE KEY----- MIIEvQSECRET1 hkiG9w0SECRET2 AASCBKcwggSj', '-----BEGIN RSA PRIVATE KEY-----\n\n  MIIEowSECRET3 \n\nSECRET4xyz']) {
      const out = scrubSecrets('log\n' + orphan);
      expect(out).toBe('log\n[REDACTED:pem_private_key]');
    }
    // R9: an empty env value never takes the next line's key; & is a delimiter too
    expect(scrubSecrets('A_KEY=\nB_KEY=abcd12')).toBe('A_KEY=\n[REDACTED:env_secret]');
    // R9: 160 KB of "OLDPWD=" (exempt, but scanned head-first) and a long run of spaces after a separator stay linear
    for (const evil of ['OLDPWD='.repeat(23_000), 'OLDPWD= '.repeat(20_000), 'password:' + ' '.repeat(160_000) + 'x', 'password:\n'.repeat(15_000)]) {
      const t1 = Date.now();
      scrubSecrets(evil);
      expect(Date.now() - t1).toBeLessThan(1000);
    }
    // round 11 (R10-H1..H3): err toward masking. Base64 in quote contexts, a stop-keyword tail, a next-line value with a later key
    const b64 = '6SBkQNFpH/fVcjEMals2hKXw8GxGNTtDvknpVTyuRN8=';
    for (const [input, secret] of Object.entries({
      ['"JWT_SECRET=' + b64 + '"']: 'RN8=', ['{"v": "JWT_SECRET=' + b64 + '"}']: 'fVcjEM', ['docker run -e "API_TOKEN=' + b64 + '" img']: 'RN8=',
      'password=hunter2&key=xyz98765': 'xyz98765', 'password=Tr0ub4dor&3key=horsebattery': 'horsebattery', 'password=hunter2&name=bob&token=abcdefgh': 'abcdefgh',
      'TOKEN:\n  m8t6d0,GITHUB_TOKEN:ghx12345': 'm8t6d0', 'password:\n\n  user: bobpw': 'bobpw', 'A_KEY=\nB_KEY=abcd12': 'abcd12',
      // keyword-independent: a long mixed-class run whose key was missed
      'blob Zq9aXw1kLm3Np5Rt7Vy2Bc4Df6Hj8Ks0': 'Zq9aXw1kLm3Np5', 'x 0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef y': '0123456789abcdef0123',
    })) {
      const out = scrubSecrets(input);
      expect(out, input).not.toContain(secret);
      expect(out, input).toContain('[REDACTED');
    }
    // accepted over-masking stays bounded to the line / keeps exempt shapes: a git sha, a UUID and a kebab branch name are not masked
    expect(scrubSecrets('password=hunter2 failed, see below\nnext line')).toBe('[REDACTED:env_secret]\nnext line');
    for (const keep of ['commit 0123456789abcdef0123456789abcdef01234567', 'id 123e4567-e89b-12d3-a456-426614174000', 'branch feat/task-264-pack-bug-tools-v2-final-name-here']) expect(scrubSecrets(keep)).toBe(keep);
    // round 12 (R11-H1): a secret key swallowed by an earlier end-of-line mask still masks its next-line value
    for (const [input, secret] of Object.entries({
      'user=bob password=abcd1234 token:\n  hunter2value': 'hunter2value', 'A_KEY=\nB_KEY=\nrealsecretvalue9': 'realsecretvalue9',
      'token:\npassword:\n  hunter2value': 'hunter2value', 'api_key:\n  secret:\n    hunter2value': 'hunter2value',
      'GITHUB_TOKEN:\r\n  5jV2xyz& -e dbPwd:\n\n  71xn26#828qabc': '71xn26#828qabc',
    })) expect(scrubSecrets(input), input).not.toContain(secret);
    // ... but a value that merely ends in "=" does not swallow the next line
    expect(scrubSecrets('password=abc=\nnext line')).toBe('[REDACTED:env_secret]\nnext line');
    // R12-H1: no GitHub-URL exemption - a base64 secret glued after a github.com URL (compact JSON, query string) is masked; a bare 40-hex sha still survives
    for (const [input, secret] of Object.entries({
      '{"repo":"https://github.com/lordiwa/halphy","sig":"kJ8sD2fVcjEMals/2hKXw8GxGNTtDvkn/pVTyuRN8aQ1x="}': 'kJ8sD2fVcjEMals',
      'https://github.com/o/r?sig=6SBkQNFpH/fVcjEMals2hKXw8GxGNTtDvknpVTyuRN8=': 'fVcjEMals2hKXw8',
    })) { const out = scrubSecrets(input); for (const frag of [secret, 'GxGNTtDvkn', 'RN8', 'aQ1x']) if (input.includes(frag)) expect(out, input).not.toContain(frag); }
    expect(scrubSecrets('https://github.com/o/r/blob/' + 'Zq9aXw1kLm3Np5Rt7Vy2Bc4Df6Hj8Ks0')).toContain('[REDACTED:high_entropy]');
    expect(scrubSecrets('at 0123456789abcdef0123456789abcdef01234567 ok')).toBe('at 0123456789abcdef0123456789abcdef01234567 ok');
    // R12-M1 / R12-L1: a bare env key ending a masked span takes the "=" on the next line; trailing padding does not hide a dangling key
    for (const [input, secret] of Object.entries({ 'password=abcd1234 A_KEY\n=hunter2value': 'hunter2value', ['password=abcd1234 token' + ' '.repeat(130) + ':\nhunter2value']: 'hunter2value' })) expect(scrubSecrets(input), input).not.toContain(secret);
    // R11-M1: many closed quoted values on ONE long line are linear (480 KB took > 1 s when each head rescanned to the line end)
    const tq = Date.now();
    scrubSecrets('token:"a"'.repeat(480_000 / 9));
    expect(Date.now() - tq).toBeLessThan(300);
    // R6: two keys on one line, separated by , | / ; & (also quoted second key): both values masked
    for (const line of ['PGPASSWORD=abcd1,JWT_SECRET="defg2"', 'userPassword=abcd1,PASSWORD="defg2"', "authToken=abcd1|JWT_SECRET : 'defg2'",
      'sessionToken: abcd1/password: "defg2"', 'dbPwd: abcd1/password: "defg2"', 'oldpwd=abcd1/token: "defg2"', 'password=abcd1&token="defg2"', "A_TOKEN=abcd1&B_TOKEN='defg2'", 'pwd:abcd1&B_TOKEN=xyz12;"secretKey": “defg2”']) {
      const out = scrubSecrets(line);
      expect(out, line).not.toContain('abcd1');
      expect(out, line).not.toContain('defg2');
    }
    // R5: several JWTs in one run are all masked; over-masking after a closing quote stays bounded and legible
    expect(scrubSecrets(jwtA + '.' + jwtA)).toBe('[REDACTED:jwt].[REDACTED:jwt]');
    expect(scrubSecrets('{"password":"abcd1"} was rejected')).toBe('{"password":[REDACTED:kv_secret]} was rejected');
    expect(scrubSecrets('password="abcd1234"&user=bob')).toBe('[REDACTED:env_secret]&user=bob');
    expect(scrubSecrets('cd failed: OLDPWD=/home/me')).toBe('cd failed: OLDPWD=/home/me');
    // (bound 5 s: the fixed code takes < 0.6 s; the quadratic code took 12-43 s on these inputs, e.g. 43 s for the eyJ- run)
    for (const evil of ['a'.repeat(160_000), 'a-'.repeat(80_000), 'FOO_KEY'.repeat(23_000), 'password'.repeat(20_000), 'eyJ-'.repeat(40_000)]) {
      const t0 = Date.now();
      scrubSecrets(evil);
      expect(Date.now() - t0).toBeLessThan(5_000);
    }
  });

  it('gh_body_goes_on_stdin_with_a_long_timeout_and_spawn_failures_report_their_real_cause (L-1..L-4)', async () => {
    // Harm prevented: ENAMETOOLONG on long bodies, a timeout reported as a clean failure (duplicate issue on retry),
    // "not authenticated" masking a spawn error, and "unknown" project names in every report.
    let seen;
    const ok = (cmd, args, opts) => { seen = { args, opts }; return { status: 0, stdout: 'https://github.com/lordiwa/halphy/issues/1\n', stderr: '' }; };
    const big = 'x'.repeat(500_000);
    ghIssueCreate({ title: 't', body: big, repo: 'lordiwa/halphy' }, ok);
    expect(seen.args.join(' ')).not.toContain('xxxx');
    expect(seen.args).toContain('--body-file');
    expect(seen.opts.input).toBe(big);
    expect(seen.opts.timeout).toBeGreaterThanOrEqual(30_000);
    const timedOut = () => ({ status: null, signal: 'SIGTERM', stdout: '', stderr: '', error: Object.assign(new Error('spawnSync gh ETIMEDOUT'), { code: 'ETIMEDOUT' }) });
    expect(() => ghIssueCreate({ title: 't', body: 'b', repo: 'r' }, timedOut)).toThrow(/MAY have been created/);
    // N-8: the async path gives the same result/errors, and the real async spawn feeds stdin without blocking the event loop.
    expect((await ghIssueCreateAsync({ title: 't', body: 'b', repo: 'r' }, async () => ({ status: 0, stdout: 'https://github.com/x/y/issues/2\n', stderr: '' }))).url).toBe('https://github.com/x/y/issues/2');
    await expect(ghIssueCreateAsync({ title: 't', body: 'b', repo: 'r' }, async () => timedOut())).rejects.toThrow(/MAY have been created/);
    // Ordering, not wall-clock: a timer set while the child runs must fire BEFORE the child's result (spawnSync could not).
    let timerFired = false;
    setTimeout(() => { timerFired = true; }, 20);
    const echo = await asyncRunner(process.execPath, ['-e', "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>setTimeout(()=>console.log(d),800))"], { input: 'body-on-stdin', timeout: 20_000 });
    expect(echo.stdout.trim()).toBe('body-on-stdin');
    expect(timerFired).toBe(true);
    // L-4: detection is async too, with the same verdicts; fileFrameworkBug must AWAIT a runner that returns promises (a sync detectGh would read a Promise as "gh missing")
    const asyncGh = async (cmd, args) => (args[0] === 'issue' ? { status: 0, stdout: 'https://github.com/x/y/issues/3\n', stderr: '' } : { status: 0, stdout: 'gh', stderr: '' });
    expect(await fileFrameworkBug({ title: 't', body: 'b', pluginRoot: '/p', projectDir: '/d', runner: asyncGh, fallbackWriter: () => {} })).toMatchObject({ filed: 'github', url: 'https://github.com/x/y/issues/3' });
    expect(await detectGhAsync(async (c, a) => (a[0] === '--version' ? { status: 0 } : { status: 0, stderr: '' }))).toEqual({ available: true, authenticated: true });
    expect(await detectGhAsync(async () => ({ status: null, error: Object.assign(new Error('x'), { code: 'ENOENT' }) }))).toEqual({ available: false, authenticated: false });
    // L-6: the plugin CLI scrubs --title (and keeps it one line) before it reaches gh or the local file
    const cliDir = mkdtempSync(join(tmpdir(), 'halphy-cli-'));
    const emptyBin = mkdtempSync(join(tmpdir(), 'halphy-emptybin-'));
    const cli = spawnSync(process.execPath, [join(REPO_ROOT, 'bin', 'report-framework-bug.js'), '--title', 'Crash PGPASSWORD=hunter2pw\nline2', '--observed', 'o', '--expected', 'e', '--steps', 's', '--environment', 'env', '--severity', 'low', '--project-dir', cliDir, '--plugin-root', REPO_ROOT],
      { encoding: 'utf8', env: { ...process.env, PATH: emptyBin } }); // empty PATH dir (node is spawned by absolute path): gh can never be reached, local fallback
    expect(cli.status).toBe(0);
    const savedDir = join(cliDir, '.claude', 'framework-bug-reports');
    const saved = readFileSync(join(savedDir, readdirSync(savedDir)[0]), 'utf8');
    expect(saved.split('\n')[0]).toBe('# Crash [REDACTED:env_secret] line2');
    rmSync(cliDir, { recursive: true, force: true });
    rmSync(emptyBin, { recursive: true, force: true });
    const slow = await asyncRunner(process.execPath, ['-e', 'setTimeout(()=>{},5000)'], { timeout: 200 });
    expect(slow.error.code).toBe('ETIMEDOUT');
    const authSpawnFails = (cmd, args) => (args[0] === '--version'
      ? { status: 0, stdout: 'gh', stderr: '' }
      : { status: null, stdout: '', stderr: null, error: new Error('spawn EACCES') });
    expect(detectGh(authSpawnFails).reason).toMatch(/EACCES/);
    const projectMd = '---\nname: my-real-project\ntype: cli-tool\n---\n# my-real-project\n';
    const ctx = collectContext({
      pluginRoot: '/p', projectDir: '/d', exists: (p) => p.endsWith('PROJECT.md'), readFile: () => projectMd,
    });
    expect(ctx).toContain('project: my-real-project');
  });
});

// ---------------------------------------------------------------------------
// TASK-275 — key-named secret forms the key/value passes never saw (CU1-CU14, CU16, CU17, CU19) and the CU18 time bound
// ---------------------------------------------------------------------------
describe('TASK-275 — scrubSecrets: secret-by-key forms', () => {
  const S = 'Zq7rT9xW2mK4';
  const SHA = 'a94a8fe5ccb19ba61c4c0873d391e987982fbbd3';
  // [case, input template ({S} = the secret), text that must survive]
  const MASKED = [
    ['CU1 k8s name/value', '- name: PASSWORD\n  value: {S}\n- name: A\n  value: keepme', 'keepme'],
    ['CU2 flag with space', 'mytool --password {S} --verbose', '--verbose'],
    ['CU3 escaped json', '"{\\"password\\": \\"{S}\\", \\"user\\": \\"bob\\"}"', 'bob'],
    ['CU4 os.environ', 'os.environ["PASSWORD"] = "{S}"\nkeepme', 'keepme'],
    ['CU5 xml attr', '<add key="PASSWORD" value="{S}"/>\n<add key="Other" value="keepme"/>', 'keepme'],
    ['CU6 xml element', '<PASSWORD>{S}</PASSWORD> keepme', 'keepme'],
    ['CU7 table', '| user | bob |\n| PASSWORD | {S} |', 'bob'],
    ['CU8 toml triple', "PASSWORD = '''{S}'''\nTOKEN = '''a\n{S}'''\nkeepme", 'keepme'],
    ['CU9 yaml block |', 'password: |\n  {S}\n  {S}\nkeepme: 1', 'keepme'],
    ['CU9 yaml block >-', 'password: >-\n  {S}\nkeepme: 1', 'keepme'],
    ['CU10 basic auth', 'Authorization: Basic dXNlcjpodW50ZXIy', ''],
    ['CU11 curl -u', 'curl -u admin:{S} https://keepme', 'https://keepme'],
    ['CU12 shell continuation', 'export API_TOKEN=abc\\\n  {S}\\\n  {S}\nkeepme', 'keepme'],
    ['CU13 yaml comment', 'password:\n# comment\n{S}\nkeepme', ''],
    ['CU14 40-hex, k8s', '- name: PASSWORD\n  value: {SHA}', ''],
    ['CU14 40-hex, flag', 'mytool --password {SHA}', ''],
    ['CU14 40-hex, key=value', 'token={SHA}', ''],
    ['CU19 unclosed xml attr', '<add key="PASSWORD" value="{S}\nkeepme', 'keepme'],
    ['CU19 unclosed element', '<PASSWORD>{S}\nkeepme', 'keepme'],
    ['CU19 table without closing |', '| PASSWORD | {S}\nkeepme', 'keepme'],
    // CU15 (rule 1): forms that swallow the key/separator an older pass needed; the old end-of-line / next-line mask must still fire
    ['CU15 flag = value', 'mytool --password = {S}', ''], ['CU15 flag : value', '--password : {S}', ''], ['CU15 flag = "value"', '--token = "{S}"', ''],
    ['CU15 flag =, value next line', '--password =\n{S}', ''], ['CU15 flag + env key', '--token PASSWORD=x {S}', ''],
    ['CU15 flag + kv key', '--password password: {S}', ''], ['CU15 flag := ', '--password := {S}', ''], ['CU15 flag =>', '--password => {S}', ''],
    ['CU15 --api-key :', '--api-key : {S}', ''], ['CU15 -password =', '-password = {S}', ''], ['CU15 --db_password =', 'run --db_password = {S}', ''],
    ['CU15 k8s value + dangling key', '- name: PASSWORD\n  value: abc password:\n{S}', ''], ['CU15 block + dangling env key', 'password: |\n  API_KEY=\n{S}', ''],
    ['CU15 curl -u + key', '-u x:password: {S}', ''], ['CU15 Basic + key', 'Authorization: Basic password: {S}', ''],
    // CU20: a value carrying the form's own delimiter is masked whole
    ['CU20 > in xml attr', '<add key="PASSWORD" value="a>{S}"/>', ''], ['CU20 multiline element', '<password>\n  l1{S}\n  l2{S}\n</password>', ''],
    ['CU20 CDATA', '<password><![CDATA[{S}]]></password>', ''], ['CU20 escaped pipe', '| PASSWORD | ab\\|{S} |', ''],
    ['CU20 escaped quote in flag', 'mytool --password "ab\\"{S}"', ''], ['CU20 escaped quote in json', '"{\\"password\\": \\"ab\\\\\\"{S}\\"}"', ''],
    ['CU20 flag backslash continuation', 'mytool --password \\\n  {S}', ''], ['CU20 curl -u continuation', 'curl -u \\\n  admin:{S}', ''],
    // CU22 (R5)
    ['CU22 Basic quoted/json', '"Authorization": "Basic dXNlcjpodW50ZXIy"', ''], ['CU22 Basic lowercase', 'authorization: "Basic dXNlcjpodW50ZXIy"', ''],
    ['CU22 Basic =', 'Authorization=Basic dXNlcjpodW50ZXIy', ''], ['CU22 Token', 'Authorization: Token {S}', 'Token'],
    ['CU22 ApiKey', 'Authorization: ApiKey {S}', 'ApiKey'], ['CU22 Digest', 'Authorization: Digest username="u", response="{S}"', 'Digest'],
    ['CU22 Negotiate', 'Authorization: Negotiate {S}', 'Negotiate'], ['CU22 k8s name comment', '- name: PASSWORD # the pw\n  value: {S}', ''],
    ['CU22 k8s json lines', '"name": "PASSWORD",\n "value": "{S}"', ''], ['CU22 k8s json one line', '{"name": "PASSWORD", "value": "{S}"}', ''],
    ['CU22 k8s value next line', '- name: PASSWORD\n  value:\n    {S}', ''], ['CU22 comment on key line', 'password: # the pw\n  {S}', ''],
    ['CU22 block my password', 'my password: |\n  {S}', ''], ['CU22 block x: 1 password', 'x: 1 password: |\n  {S}', ''],
    ['CU22 block accented key', 'contraseña_password: |\n  {S}', ''], ['CU22 block long key', 'k'.repeat(90) + ' password: |\n  {S}', ''],
    ['CU22 block !!binary', 'password: !!binary |\n  {S}', ''], ['CU22 block with comment', 'password: | # c\n  {S}', ''],
    ['CU22 table more columns', '| PASSWORD | x | {S} |', ''], ['CU22 table empty cell', '| PASSWORD | | {S} |', ''],
    ['CU22 table no leading pipe', 'PASSWORD | {S} |', ''], ['CU22 table in quote', '> | PASSWORD | {S} |', ''],
    ['CU22 table (prod)', '| PASSWORD (prod) | {S} |', ''], ['CU22 table by columns', '| Name | Password |\n|---|---|\n| bob | {S} |\n| al | {S} |\n\nafter | x', 'bob'],
    ['CU22 xml property', '<property name="password">{S}</property>', ''], ['CU22 xml entry', '<entry key="password">{S}</entry>', ''],
    ['CU22 flag value with dash', 'mytool --password -{S}', ''], ['CU22 curl -su', 'curl -su admin:{S}', ''],
    // round-2 rule-1 leaks (each was masked at 008eea1)
    ['R2-H1 Basic + env key', 'Authorization: Basic API_TOKEN={S}', ''], ['R2-H1 Basic + env key, tab', 'Authorization: Basic\tPASSWORD={S}', ''],
    ['R2-H1 Basic + env key chain', 'Authorization: Basic API_TOKEN=x:{S}', ''], ['R2-H1 Basic + bare key then =', 'Authorization: Basic A_TOKEN\n={S}', ''],
    ['R2-H2 glued scheme', 'Authorization:Basic-{S}', ''], ['R2-H2 glued scheme /', 'Authorization: Digest/{S}', ''],
    ['R2-H3 quoted scheme + dangling key', 'Authorization: "Token abc password:\n{S}', ''], ['R2-H3 single-quoted', "Authorization: 'Digest abc A_KEY=\n{S}", ''],
    ['R2-H4 block head comment key', 'password: | # A_KEY=\n{S}', ''], ['R2-H4 block head comment kv', 'password: |  # token:\n{S}', ''],
    ['R2-H4 block head bare key', 'A_KEY: | # MY_PASSWORD\n={S}', ''],
    // round-3 (union of masks): each was a leak or a rule-1 regression in cc2135d
    ['R3-H1 Basic padding', 'Authorization: Basic dXNlcjpwd2Q=', ''], ['R3-H2 Basic + key quote sep', 'Authorization: Basic password": {S}', ''],
    ['R3-H3 Basic + long token + key', 'Authorization: Basic ' + 'x'.repeat(95) + '_API_TOKEN={S}', ''], ['R3-H4 closed quoted scheme + key', 'Authorization: "Token abc password:" {S}', ''],
    ['R3-H5 run masked whole', 'Authorization: Basic dXNlcjpodW50ZXIy==c2VjcmV0cGFzczEyMzQ1', ''], ['R3-H6 block line ends as key', 'password: |\n  my{S}password\nkeepme: 1', 'keepme'],
    ['R3-H7 glued block marker + comment', 'password:|# c\n  {S}\nkeepme: 1', 'keepme'], ['R3-H8 escaped json quote kinds', '"{\\"password\\": \\"ab\\\'{S}\\"}"', ''],
    ['R3-M2 multi-line xml attr', '<add key="PASSWORD" value="a\nb{S}" other="x"/> keepme', 'keepme'], ['R3-M3 plist value with markup', '<key>password</key><string>a<b>{S}</string> keepme', 'keepme'],
    ['R4-L2 long yaml tag, key not whole line', 'my password: !' + 'x'.repeat(90) + ' |\n  {S}\nkeepme: 1', 'keepme'],
    ['R2-M1 short Basic + prose', 'Authorization: Basic YTpi and more', 'and more'], ['R2-M1 short Basic in backticks', 'see `Authorization: Basic YTpi`', 'see'],
    ['R2-M1 short Basic in parens', '(Authorization: Basic YTpi)', ''],
    // round-4: the legacy unit must stay byte-faithful to 008eea1 (no continuation / comment skip / "#" branch in it); each was masked there
    ['R4-H1 continuation swallows key line', 'export API_KEY=abc123 \\\npassword:\n{S}', ''], ['R4-H1 kv continuation swallows key line', 'token: abcd1234\\\npassword:\n{S}', ''],
    ['R4-H1 env continuation + empty key', 'A_KEY=x\\\nMY_TOKEN=\n{S}', ''], ['R4-H2 lone CR line', 'A_KEY=\n\rabc\n{S}\nnext', ''],
    ['R4-H2 # branch + CR', 'pwd:#\ntoken=\r2\n{S}', ''], ['R4-H2 comment skip + CR', '_KEY=\n#\nPASSWORD=\r2\n{S}', ''],
    ['R4-L3 Basic user:pass', 'Authorization: Basic user:{S}', ''], ['R4-L3 Basic abc:pass', 'Authorization: Basic abc:{S}', ''],
    // round-5: the legacy bearer regex runs as in 008eea1 (the bare scheme word is exempted at union level), and Basic masks the whole run
    ['R5-H1 Token : key', 'Authorization: Token : password:\rx\n{S}', ''], ['R5-H1 Token = key', 'Authorization: Token = token:\r1\n{S}', ''],
    ['R5-H1 Api-Key = key', 'Authorization: Api-Key = pwd:\r1\n{S}', ''], ['R5-H1 glued scheme', 'Authorization:Token =token:\r1\n{S}', ''],
    ['R5-L1 Basic email user', 'Authorization: Basic user@example.com:{S}', ''], ['R5-L1 Basic DOMAIN\\user', 'Authorization: Basic DOMAIN\\user:{S}', ''],
    ['R5-L1 Basic semicolon', 'Authorization: Basic admin;{S}', ''], ['R5-L1 Basic quoted pair', 'Authorization: Basic "user:{S}"', ''],
    ['R5-L2 Basic in JSON keeps the rest', '{"Authorization":"Basic user:{S}","keep":"visible"}', ',"keep":"visible"}'],
    ['R5-L2 Basic in curl -H keeps the rest', "curl -H 'Authorization: Basic user:{S}' https://x", "' https://x"],
    ['R6-M1 Basic escaped quote in JSON', '{"Authorization":"Basic user:ab\\"{S}"}', '"}'],
    ['R6-M1 Basic escaped quote in curl -H', 'curl -H "Authorization: Basic user:ab\\"{S}" https://x', '" https://x'],
    ['R6-M1 Basic escaped backslash keeps the rest', '{"Authorization":"Basic user:{S}\\\\","keep":"visible"}', ',"keep":"visible"}'],
    ['R6-L1 Basic quoted run with a space', 'Authorization: Basic "user name:{S}"', ''],
    // round-2 partial leaks
    ['R2-H8 escaped quote in scheme', '{"Authorization": "Digest username=\\"bob\\", response=\\"{S}\\""}', ''],
    ['R2-H8 escaped single quote', "'Authorization': 'Token abc\\'{S}'", ''],
    ['R2-H9 unclosed element, nested tag', '<PASSWORD>abc<b>{S}</b>', ''], ['R2-H9 unclosed element, CDATA', '<password>abc<![CDATA[{S}]]>', ''],
    ['R2-H9 unclosed property', '<property name="password">a<b>{S}</b>', ''], ['R2-M2 attr value with newline', '<add key="PASSWORD" value="a\n{S}"/>', ''],
  ];
  // prevents: a credential written in one of the 13 forms (or as a 40-hex value) being published to the public issue tracker
  it('CU1-CU22: no secret value survives in any listed form, unrelated text does, and nothing 008eea1 masked leaks (rule-1 corpus)', async () => {
    for (const [name, tpl, keep] of MASKED) {
      const out = scrubSecrets(tpl.replaceAll('{SHA}', SHA).replaceAll('{S}', S));
      for (const leak of [S, SHA, 'dXNlcjpodW50ZXIy', 'dXNlcjpwd2Q', 'c2VjcmV0cGFzczEyMzQ1', 'YTpi']) expect(out, name).not.toContain(leak);
      expect(out, name).toContain('[REDACTED');
      if (keep) expect(out, name).toContain(keep);
    }
    // CLASS GUARD, rule 1 (R3-M1, union of masks): CHARACTER-level subset. A frozen copy of 008eea1's scrubSecrets and a generated corpus (the
    // fixtures above, key/separator/quote/delimiter fragments, base64/hex/JWT runs). Every character the OLD version masked must be masked by the
    // NEW one, whatever form it sits in; the only intended exception is the "Authorization: <scheme>" prefix of a credentialed header, left legible by CU17.
    // Visible characters are recovered by aligning each output's literal pieces (between [REDACTED:..] markers) with the input, leftmost and
    // rightmost; a violation needs both alignments to agree.
    const MARK = /\[REDACTED:[a-z0-9_]+\]/g;
    const visibleOf = (text, out, rightmost) => {
      const pieces = out.split(MARK), vis = new Uint8Array(text.length);
      if (pieces.length === 1) return vis.fill(1);
      const k = pieces.length - 1, lastStart = text.length - pieces[k].length, pos = [0];
      if (!text.startsWith(pieces[0]) || lastStart < pieces[0].length || !text.endsWith(pieces[k])) return null;
      let p = pieces[0].length;
      if (!rightmost) {
        for (let i = 1; i < k; i++) { const q = text.indexOf(pieces[i], p + 1); if (q < 0) return null; pos.push(q); p = q + pieces[i].length; }
      } else {
        const back = []; let e = lastStart;
        for (let i = k - 1; i >= 1; i--) { const q = text.lastIndexOf(pieces[i], e - 1 - pieces[i].length); if (q < 0) return null; back.push(q); e = q; }
        pos.push(...back.reverse());
      }
      pos.push(lastStart);
      for (let i = 0; i <= k; i++) vis.fill(1, pos[i], pos[i] + pieces[i].length);
      return vis;
    };
    const SCHEME_WORD = /Authorization["']?[^\S\r\n]*[:=][^\S\r\n]*["']?(?:Basic|Token|ApiKey|Api-Key|Digest|Negotiate|NTLM)(?=\s|$)/gi;
    const leakAt = (text, oldOut, newOut) => {
      const exempt = new Uint8Array(text.length);
      for (const m of text.matchAll(SCHEME_WORD)) exempt.fill(1, m.index, m.index + m[0].length);
      for (const rightmost of [false, true]) {
        const vo = visibleOf(text, oldOut, rightmost), vn = visibleOf(text, newOut, rightmost);
        if (!vo || !vn) continue;
        let bad = -1;
        for (let i = 0; i < text.length && bad < 0; i++) if (vn[i] && !vo[i] && !exempt[i] && !/\s/.test(text[i])) bad = i;
        if (bad < 0) return -1;
        if (rightmost) return bad;
      }
      return -1;
    };
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const pick = (a) => a[Math.floor(rnd() * a.length)];
    const frags = ['password', 'PASSWORD', 'token', 'API_TOKEN', 'A_KEY', 'secret', 'name', 'value', 'key', 'Authorization', 'Basic', 'Bearer', 'Token', 'Digest',
      'export', 'curl', '-u', '-su', '--password', '--user', 'admin', 'os.environ', ':', ':', '=', '=', ' ', ' ', ' ', '\n', '\n', '\n', '\t', '"', "'", '\\', '\\"',
      '|', '|', '>', '<', '/', '#', '-', '- ', '[', ']', '{', '}', ',', "'''", '>-', '  ', '!!binary', '<![CDATA[', '</', '.', '_', '\r', '\u2028', '==',
      'dXNlcjpwd2Q=', 'Zq7x1000abcdEFGH2345ijklMNOP6789', SHA, 'eyJhbGciOiJIUzI1NiJ9', '.eyJzdWIiOiIxMjM0NTY3ODkwIn0.', 'abcd1234', 'password"', 'api_key\'', '\\\''];
    const chunks = ['Authorization: ', '"Authorization": "', 'Basic ', 'Token ', 'Digest ', 'API_TOKEN=', 'PASSWORD=', 'A_KEY=', 'A_TOKEN', 'MY_PASSWORD', 'password:', 'password: ',
      'token: ', 'secret=', '--password ', '--token ', '-u ', 'admin:', '| ', ' | ', 'name: ', 'value: ', '- name: PASSWORD', '# c', ' # c', '<password>', '<add key="PASSWORD" value="',
      '"/>', '</password>', 'password: |', ' >-', '\n', '\n', '\n  ', ' ', '\t', '=', ':', '"', "'", '\\\n', 'x', 'abc', '-', '.', '/', '~', '_', '{', '}', ',', '<b>', '!!binary ',
      'dXNlcjpodW50ZXIy==', 'c2VjcmV0cGFzczEyMzQ1', 'password":', 'Authorization: Basic password": '];
    // structured: [head][scheme or key][key or separator][secret][tail]; this is the shape every round-1/2/3 rule-1 leak had
    const SA = ['Authorization: ', 'Authorization:', '"Authorization": "', '-u ', '--password ', '| ', 'name: PASSWORD\n', '- name: PASSWORD\n  value: ', 'password: ', '', '<password>',
      '<add key="PASSWORD" value="', 'x password: ', 'curl -u a:'];
    const SB = ['Basic ', 'Token ', 'Digest ', '"', "'", 'API_TOKEN=', 'A_KEY=', 'password:', 'password: |', 'MY_PASSWORD', '\n', '', '# c\n', 'abc ', '--token ', '|', 'Basic\t', 'Token-', 'Digest/',
      'password": ', 'Basic ' + 'x'.repeat(95), 'Token abc password:" ', 'Basic dXNlcjpwd2Q=', 'Basic YTpi '];
    const SC = ['API_TOKEN=', 'A_TOKEN\n=', 'password:', 'A_KEY=', '# A_KEY=\n', '-', '/', '.', 'x ', '', '\n  ', '\\\n', '<b>', 'PASSWORD=', 'token: ', ' # token:\n', '==', 'dXNlcjpodW50ZXIy==', '"'];
    const SD = ['', '\n', '"', ' next', '</password>', '|', '\n  more', '=', '\u2028', '\r'];
    const oldMod = await import(pathToFileURL(join(REPO_ROOT, 'tests', 'fixtures', 'framework-bug-report-008eea1.mjs')).href);
    const corpus = MASKED.map(([, tpl]) => tpl.replaceAll('{SHA}', SHA).replaceAll('{S}', 'Zq7x1000'));
    // TASK-279 R3-1: a Bearer extension must not hide a glued key head from the later legacy passes (lone CR before the value line)
    corpus.push('Bearer mytoken a1b2c3d4e5_API_KEY=\n\rfoo\nhunter2hunter2', 'Bearer token is a1b2c3d4e5_API_KEY=\n\rfoo\nhunter2hunter2', 'Bearer mytoken a1b2c3d4e5password:\n\rfoo\nhunter2hunter2');
    for (let it = 0; it < 40000; it++) {
      let text = '';
      if (it % 4 === 3) {
        text = pick(SA) + pick(SB) + pick(SC) + 'Zq7x1000' + pick(SD);
        if (rnd() < 0.5) text += pick(SC) + 'Zq7x1001';
      } else {
        const F = it % 2 ? chunks : frags;
        for (let k = 0, len = it % 2 ? 2 + Math.floor(rnd() * 7) : 3 + Math.floor(rnd() * 22); k < len; k++) text += rnd() < 0.2 ? 'Zq7x' + (1000 + k) + (rnd() < 0.3 ? 'Wk' : '') : pick(F);
      }
      corpus.push(text);
    }
    // R4-M2: the shapes of R4-H1/H2 (a "\\"-newline head, a key line, a lone CR / comment between, then the value line) as a full cross product
    const XH = ['export API_KEY=abc123 \\\n', 'token: abcd1234\\\n', 'A_KEY=x\\\n', 'A_KEY=\n\r', 'pwd:#\n', '_KEY=\n#\n', 'password:\r\n', '',
      // R5-M1: a scheme word followed by a separator, then a key whose value hides behind a CR
      'Authorization: Token : ', 'Authorization: Token = ', 'Authorization: Api-Key: ', 'Authorization: ApiKey = '];
    const XK = ['password:', 'MY_TOKEN=', 'token=\r', 'PASSWORD=\r', 'password:\r', 'A_KEY=', 'abc'];
    const XM = ['\n', '\n\r', '\r', '\n#\n', '\n\r\n', '\n \r'];
    for (const h of XH) for (const k of XK) for (const m of XM) corpus.push(h + k + m + 'Zq7x1000\nnext', h + k + m + '\rZq7x1000\nnext', h + k + '1' + m + 'Zq7x1000\nnext');
    const regress = [];
    for (const text of corpus) {
      const at = leakAt(text, oldMod.scrubSecrets(text), scrubSecrets(text));
      if (at >= 0) regress.push(JSON.stringify(text) + ' @' + at);
    }
    expect(regress.slice(0, 5)).toEqual([]);
  }, 60000);

  // prevents: the new forms over-masking prose a human needs (bare git sha, empty Basic, a plain table, a trailing flag)
  it('CU16/CU17: bare sha, empty Basic, key-less table, and a valueless --password stay readable', () => {
    for (const t of [`fixed in ${SHA} yesterday`, '| a | b |\n|---|---|\n| 1 | 2 |', 'run mytool --password\nnext line',
      'Authorization: Basic', 'Authorization: Basic\nnext', 'Authorization: Basic auth is rejected with 401', 'cat password.txt | grep foo']) {
      expect(scrubSecrets(t)).toBe(t);
    }
    expect(scrubSecrets('password: |\nnext: line')).toContain('next: line');   // CU19 block with no indented lines
    expect(scrubSecrets('Basic auth is rejected with 401')).toBe('Basic auth is rejected with 401');   // R4-L3: the lowercase-word exemption stays
    expect(scrubSecrets('<add key="PASSWORD" value="hunter2"/>')).toBe('<add key="PASSWORD" value="[REDACTED:xml_attr]"/>');   // R4-L1: quotes stay
  });

  // prevents: a quadratic rescan making the issue-body scrub hang on adversarial pasted logs (rule 2, <= 300 ms)
  it('CU18: adversarial input scrubs in <= 300 ms', () => {
    // R4-H3: a header with thousands of secret-named columns followed by thousands of short rows (cost was columns x rows)
    const wide = (size) => '| password '.repeat(Math.floor(size / 20)) + '|\n|-|\n' + '|\n'.repeat(Math.floor(size / 4));
    const t280Units = ['{"msg":"Bearer token is abc123def456ghi789"}', 'Bearer token\\nabc123def456ghi789\\', 'Bearer token is: abc123def456ghi789</b>', 'Bearer mytoken was abc123def456ghi789!', 'Authorization: Bearer\r\nabc123def456ghi789#', 'Bearer token\rabc123def456ghi789}', 'Bearer token\n\nabc123def456ghi789|', 'Bearer\nBearer\n\n', 'Bearer a Bearer is Bearer was: ', 'BearerBearerBearer',
      // CU12: a mask that runs to the end of a long word (no whitespace), and many short ones
      'Bearer token is abc123def456ghi789' + '!x'.repeat(40000) + ' ', 'Bearer token is abc123def456ghi789!extra987zyx ', 'Bearer token is "abc123def456ghi789!rest456" '];
    const inputs = [
      'password:'.repeat(20000), 'password: |\n' + '  block line\n'.repeat(20000), 'export API_TOKEN=a\\\n' + '  more\\\n'.repeat(20000),
      '\\'.repeat(200000), 'password:\n' + '# c\n'.repeat(20000), '<a key="PASSWORD" '.repeat(10000), '| PASSWORD | x |\n'.repeat(10000),
      '--password x '.repeat(10000), '\\"password\\": \\"'.repeat(10000), "PASSWORD = '''x\n".repeat(10000),
      // R1-H2 / R1-H3 shapes and the CU22 column table
      'password:\n#'.repeat(20000), 'A_KEY=\n#'.repeat(20000), '<password>\n#'.repeat(20000), '["password"]=\n#'.repeat(20000),
      '--user='.repeat(20000), '=-u'.repeat(20000), '(-u'.repeat(20000), '--user=x,'.repeat(20000), '| Name | Password |\n|---|---|\n' + '| bob | s |\n'.repeat(20000),
      'Bearer token \u201cx1 '.repeat(4000) + '\u201d' + 'a'.repeat(64000), 'Bearer token <x '.repeat(4000) + '>' + 'a'.repeat(64000),
      'Bearer token <x Bearer token [x '.repeat(2500) + '>' + 'a'.repeat(40000) + ' ]' + 'a'.repeat(40000),   // two closer kinds, each followed by a long word
      'Bearer token <x Bearer token [x Bearer token \u201cx Bearer token \u2018x '.repeat(1200) + '>' + 'a'.repeat(20000) + ' ]' + 'a'.repeat(20000) + ' \u201d' + 'a'.repeat(20000) + ' \u2019' + 'a'.repeat(20000),   // TASK-278: many openers, one far closer
      // TASK-279: the quoted-kv tail look, the is/was and next-line lookaheads, and the scheme-token extension
      'password=\u201cabcd '.repeat(10000), 'A_KEY=\u201cabcd '.repeat(10000), 'password="' + 'token: \u201cabcd '.repeat(10000) + '"', 'password="token: '.repeat(10000) + '"', 'secret:"client_secret: "'.repeat(7000),
      'Bearer token was \u201cx1 '.repeat(8000) + '\u201d' + 'a'.repeat(160000),
      // review R2: a closed quoted value ending in a key head, whose tail value ends in a backslash / dangling key (continuation walked per line)
      'A_KEY="B_KEY="\\\n'.repeat(10000), 'A_KEY="B_KEY="x password:\n'.repeat(6000), 'password="token: "abcd\\\n'.repeat(7000), '{"password":"token: "abcd\\\n'.repeat(6000), 'export A_KEY="B_KEY="\\\n'.repeat(8000), 'Bearer token is '.repeat(10000), 'Bearer token\n'.repeat(12000), 'Bearer mytoken a1b2c3d4e5f6g7 '.repeat(5000),
      // TASK-280 CU11: the shapes of cases 1 to 8 as repeated units (JSON tail, escaped / CR / blank-line breaks, is:, a word before is, a bare head), plus heads sharing one long value run
      ...t280Units.map((u) => u.repeat(Math.ceil(160000 / u.length))),
      'Bearer token is ' + 'a1'.repeat(80000), 'Bearer\n' + 'a1'.repeat(80000) + '}', 'Bearer ' + 'a'.repeat(80000) + ' is a1' + 'b'.repeat(80000),
      wide(160000), 'Authorization: Basic abcdefgh\n'.repeat(20000), '- name: PASSWORD # c\n  value:\n'.repeat(20000), 'my password: !!binary |\n'.repeat(20000),
    ];
    // CLASS GUARD, rule 2: every delimiter / space / short key-separator pattern, as ~160 KB runs on one line and across many lines, alone and
    // behind each key-like prefix, with a tail that cannot match (the shape that exposes a backtracking or rescanning regex).
    const units = [' ', '\t', '|', '-', ':', '=', '\\', '"', "'", '<', '>', '!', '#', '[', ']', ',', '/', '.', '_', '*', '(', '\n', '\r', '\u2028',
      'password:', 'password:\r', 'A_KEY=\r', '["password"]=\r', 'name: PASSWORD, value:\r', 'password:!', 'password:|#', 'password=', 'name: a', '- name: PASSWORD\n', '<a key="x" ', '<pwd0>\n', 'Authorization: Basic ', 'Authorization: "Token ', 'Bearer token (x ', 'Bearer token "x ', '--password ', '-u a:', '| a ', '| - ', '\\"password\\": \\"', '<key>password</key><string>', '<add key="PASSWORD" value="a\n'];
    const prefixes = ['', 'password: ', 'name: ', 'name: a', '\\"password\\": \\"', '| ', '<password>', 'Authorization: Basic ', '"password": "', 'password: | #', 'password:|#'];
    const sweep = [];
    for (const u of units) {
      const run = u.repeat(Math.ceil(160000 / u.length));
      sweep.push(run + 'x', (u + '\n').repeat(Math.ceil(160000 / (u.length + 1))) + 'x');
      for (const pre of prefixes) sweep.push(pre + run + 'x');
    }
    // distinct element names: a per-name search of the text is quadratic here
    const distinct = (size) => [(i) => '<pwd' + i + '>\n', (i) => '<e' + i + ' name="pwd">\n', (i) => '<k_key' + i + '>', (i) => '<key>pwd' + i + '</key><string>'].map((mk) => {
      let t = ''; for (let i = 0; t.length < size; i++) t += mk(i);
      return t;
    });
    sweep.push(...distinct(160000), 'password:|#'.repeat(14546) + '\u2028', 'password:|#'.repeat(7000) + '\rx' + 'password:|#'.repeat(7000));
    // R3-L2: a single timing can fail on a busy machine, so a slow first reading is re-measured and the BEST of five is judged (noise only
    // ever adds time, while a quadratic or rescanning cost raises every reading, the best one included)
    // TASK-279 CU8: CPU time of this process, not wall time: a loaded machine delays the wall clock (the scheduler hands the core away) but not the
    // CPU the scrub itself burns, so the 300 ms budget stops flaking; a quadratic rescan burns CPU and still fails every reading.
    const cpuMs = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };
    const timeOf = (t) => { const t0 = cpuMs(); scrubSecrets(t); return cpuMs() - t0; };
    const best5 = (t, first = timeOf(t)) => Math.min(first, timeOf(t), timeOf(t), timeOf(t), timeOf(t));
    const slow = [], times = new Map();
    for (const t of [...inputs, ...sweep]) {
      const first = timeOf(t);
      const ms = first >= 300 ? best5(t, first) : first;
      times.set(t, ms);
      if (ms >= 300) slow.push(Math.round(ms) + 'ms: ' + JSON.stringify(t.slice(0, 40)));
    }
    expect(slow).toEqual([]);
    // R3-M4: linear, not just fast at 160 KB: the same shapes at 640 KB (4x the text) stay <= 1200 ms and cost under 12x the 160 KB time
    // (linear is ~4x, quadratic is 16x: 12x leaves room for GC noise on the bigger text and still catches a quadratic rescan).
    // Only readings above the noise floor are compared as ratios; a suspicious pair is re-measured, both ends judged by the best of five.
    const big = [];
    const shapes = [(u, size) => u.repeat(Math.ceil(size / u.length)) + 'x', (u, size) => (u + '\n').repeat(Math.ceil(size / (u.length + 1))) + 'x'];
    const pairs = [];
    for (const u of units) for (const shape of shapes) pairs.push([u, shape(u, 160000), shape(u, 640000)]);
    pairs.push(['wide table', wide(160000), wide(640000)]);
    // TASK-280 CU11: the new-pass shapes in the same 160 KB -> 640 KB ratio check (a small-constant quadratic passes the 300 ms bar alone)
    for (const u of t280Units) pairs.push([u, u.repeat(Math.ceil(160000 / u.length)), u.repeat(Math.ceil(640000 / u.length))]);
    for (const [u, t160, t] of pairs) {
      let small = times.get(t160) ?? 0, ms = timeOf(t);
      if (ms >= 1200 || (small >= 25 && ms > small * 12)) {   // suspicious: re-measure both ends (best of five) before calling it
        small = best5(t160); ms = best5(t);
        if (ms >= 1200 || (small >= 25 && ms > small * 12)) big.push(Math.round(small) + 'ms -> ' + Math.round(ms) + 'ms: ' + JSON.stringify(u));
      }
    }
    for (const t of distinct(640000)) { let ms = timeOf(t); if (ms >= 1200) ms = best5(t, ms); if (ms >= 1200) big.push(Math.round(ms) + 'ms: ' + JSON.stringify(t.slice(0, 30))); }
    expect(big).toEqual([]);
  }, 180000);
});

describe('TASK-265 — scrubSecrets does not over-mask diagnostic text', () => {
  // harm: bug reports lose the very words (parser token, cwd, sort_key, code, prose) a maintainer needs to triage
  it.each([
    'SyntaxError: Unexpected token: export', 'token: undefined', 'password: null', 'token: expired', 'token: none',
    'pwd: /home/me/project', 'pwd: C:\\Users\\me\\proj', 'GET /api?sort_key=name&order=asc', 'PRIMARY_KEY=id',
    'const token = getToken(req);', 'Authorization: required for this endpoint', 'The bearer token was rejected',
  ])('keeps %j as written', (t) => { expect(scrubSecrets(t)).toBe(t); });

  // harm: an exemption that is too loose would leak a real credential (CU7 / CU8)
  it.each([
    'token: ghp_abcdefghijklmnopqrstuvwxyz0123', 'password: hunter2', 'API_KEY=abc123def', 'Authorization: Bearer abc.def.ghi',
    'token: nullXyz123', 'pwd: s3cret', 'sort_key=aB3xK9qLm2Pz7Rt4WvQ8LmNp5Zx1Yc2Vb3Nm4', 'Bearer abc123', 'Unexpected token: hunter2',
    'MY_KEY=id', 'token: undefined and more',
    "password: p4ss(w0rd)", "password = hunter(2)", "DB_PASSWORD=abc(123)", "password = encrypt(\"hunter2sup3r\")", "token = login(\"admin\", \"hunter2\")", "AUTH_TOKEN=login(admin,hunter2)", "password: md5(hunter2)", "API_KEY=getenv(\"K\") or \"abcd1234secret\"", "const password = prompt(\"x\") || \"Hunter2Fallback\"", "token = get(x).S3cretValue99", "const token = getToken(req); // old was abc123XYZsecret", "db_pwd: /Xy7kqPass", "ADMIN_PWD=/Passw0rd123", "smtp_pwd=/abc", "mypwd: C:/s3cret", "https://h/login?user=a&pwd=/p4ssw0rd", "Server=x;Uid=u;Pwd=/abc123;", "Pwd=/S3cret;Database=x", "pwd: /p@ss!w0rd#1", "PRIMARY_KEY=hunter2", "cache_key=Passw0rd", "sort_key=abc123de", "export CACHE_KEY=a1b2c3d4", "Unexpected token = swordfish", "Unexpected token:\n  swordfishpassword", "password: empty",
    "status: Unexpected\ntoken: swordfishsecret", "Unexpected\ttoken: swordfishsecret",
    "Unexpected token: password:\n  hunter2secret", "Unexpected token: password:\n  password: hunter2secret", "SyntaxError: Unexpected token: secret:\n    at hunter2secret", "Unexpected token: api_key:\n\n\nhunter2secret", "unexpected token:pwd:\n  Zq7Xw9Kp2", "GET /cb?sort_key=name&code=SplxlOBeZQQYbYS6WxSbIA&state=xyz", "sort_key=name&session=Zq7Xw9Kp2aaaaaaa", "PRIMARY_KEY=id&x=p@ss w0rd! and more", "cache_key=a&b=c d e Passw0rd123", "sort_key=name&a==Passw0rd123", "pwd: /home/me/project2",
    "sort_key=dXNlcjpwYXNz", "Unexpected token: export hunter2secret", "Unexpected token: abc@Passw0rd", "Unexpected token: eyJhbGciOi.eyJzdWIi.sflKxwRJSM", "auth failed. Unexpected token: abcdefgh-1234-5678-9abc", "Unexpected token: sk/AbCd1234EfGh5678", "Unexpected token: abc+9f8e7d6c5b4a==", "CACHE_KEY=sk/AbCd1234EfGh5678", "cache_key=abc:Passw0rd123", "cache_key=abc@Zx9Passw0rd", "cache_key=abc+9f8e7d6c5b4a", "PRIMARY_KEY=id=hunter2", "PRIMARY_KEY=id,hunter2secret", "sort_key=name hunter2hunter2", "Server=x; Uid=u; Pwd=/abc123", "user=admin pwd=/S3cr3tPass", "user:admin,pwd:/S3cr3tPass", "mysql -u root pwd=/Secr3t", "my.pwd=/Secr3tPw", "db:pwd=/Secr3tPw", "$pwd=/Secr3tPw", "user|pwd=/Secr3tPw", "user/pwd: /Secr3tPw",
  ])('still masks %j', (t) => {
    const out = scrubSecrets(t);
    expect(out).toContain('[REDACTED:');
    // the secret part itself must be gone: every digit-bearing token of the input (and the named plain words) is absent from the output
    const secrets = t.split(/[\s:=,;&?|"'()]+/).filter((w) => w.length >= 3 && /\d/.test(w)).concat(['swordfish', 'swordfishpassword', 'swordfishsecret'].filter((w) => t.includes(w)));
    for (const w of secrets.concat(['abc.def.ghi', 'more', 'empty', 'dXNlcjpwYXNz'].filter((x) => t.endsWith(x) || t.includes(x + ' ') ))) expect(out).not.toContain(w);
  });

  // harm: the exemption skipping the rest of the value would unmask a secret that follows an exempt word
  it('masks a real secret that follows an exempted word on the same line', () => {
    expect(scrubSecrets('sort_key=name&token=abc12345')).not.toContain('abc12345');
  });
});

describe('TASK-279 — scrubSecrets Bearer follow-ups', () => {
  const V = 'abc123def456ghi789';
  // harm: a credential after a scheme token / verb / line break, or behind an earlier unclosed quote, is published in a public issue (CU1-CU5)
  it('CU1-CU5: masks the leftover Bearer/Authorization credentials and the nested-quote kv, leaves prose as written', () => {
    for (const t of [`Authorization: Bearer invalid ${V}`, `Bearer mytoken ${V}`, `Bearer token is ${V}`, `Bearer token was ${V}`, `Bearer token\n${V}`,
      'Bearer token is deadbeefcafe0000', 'Bearer token\na1b2c3d4e5_API_KEY=\n\rfoo\nhunter2hunter2', 'Bearer token is /Onlfy3dcP13', 'Bearer mytoken wpOw_sw_5YTnUp_R', 'Bearer mytoken hunter2hunter2', 'Bearer mytoken abcd1234efgh5678ijkl',   // human decision: err toward masking a 10+ char token with a letter and a digit
      'Bearer secret:"Bearer token client_secret: "hunter2hunter2"']) {
      const out = scrubSecrets(t);
      expect(out, t).toContain('[REDACTED');
      expect(out, t).not.toMatch(/abc123def456ghi789|hunter2hunter2|Onlfy3dcP13|wpOw_sw_5YTnUp_R/);
    }
    // review R1: a position-only value must look random (not a kebab word, version, URL, path); a second word after a masked token must too;
    // a quoted kv value does not mask the rest of its line; a pseudo-head inside a quoted value does not hide the real head behind it
    for (const t of ['Bearer token is required', 'Bearer token is invalid', 'Bearer token\nThe server returned an error.', 'Bearer token is 401 again', 'Bearer token\n2026-12-13T10:00:00Z',
      'Bearer token is /v1/users/12345678', 'Bearer token is base64url-encoded', 'Bearer token was v1.2.3-beta1 then', 'Bearer token\nhttps://api.example.com/v1/users', 'Bearer token\nsrc/task-store.js:123']) {
      expect(scrubSecrets(t), t).toBe(t);
    }
    for (const [t, kept] of [['Authorization: Bearer abc123 https://api.example.com/v1/users returned 401', 'https://api.example.com/v1/users returned 401'],
      ['Authorization: Bearer abc123 status=401 path=/v1/users', 'status=401 path=/v1/users'], ['Bearer xyz src/framework-bug-report.js:812 threw', 'src/framework-bug-report.js:812 threw'],
      ['Bearer abc123 x-request-id: 77', 'x-request-id: 77']]) expect(scrubSecrets(t), t).toContain(kept);
    expect(scrubSecrets('password="my token: abc" and the rest of the line is ordinary prose')).toContain('and the rest of the line is ordinary prose');
    for (const t of ['pwd="password": password: #\nhunter2hunter2', 'PASSWORD="token": token: #\nhunter2hunter2', '{"secret":"password": password: #\nhunter2hunter2', "token='password': password: # the pw\nhunter2hunter2"]) {
      expect(scrubSecrets(t), t).not.toContain('hunter2hunter2');
    }
  });

  // harm: the module-level closer cache pins the last report text (a whole issue body) in memory after the scrub returned (CU7)
  it('CU7: no scrub leaves its closer / word-end cache entries behind', async () => {
    const { setFlagsFromString } = await import('node:v8');
    const { runInNewContext } = await import('node:vm');
    setFlagsFromString('--expose-gc');
    const gc = runInNewContext('gc');
    const heap = () => { gc(); gc(); return process.memoryUsage().heapUsed; };
    scrubSecrets('Bearer token (x y) Bearer token "q r"');   // warm-up
    const before = heap();
    scrubSecrets('Bearer token "abc123def456" '.repeat(100000));   // one closer / word-end cache entry per value
    /x/.exec('x');   // flush the engine's own last-match reference to the subject text
    const after = heap();
    expect(after - before).toBeLessThan(1024 * 1024);
  });
});

describe('TASK-280 — scrubSecrets Bearer credentials followed by a non-token character or behind another break', () => {
  const V = 'abc123def456ghi789';
  // harm: a credential published in a public issue because JSON / HTML / punctuation follows it, or a break (escaped, CR, blank line), "is:", an extra word or a bare Bearer line precedes it (CU1-CU8)
  it('CU1-CU8: masks the credential in every shape and tail character', () => {
    const tails = ['', '"}', '</b>', '!', '?', '}', '|', '&', '#', '(', '\u2026', '\x1b[0m', '\\', '<', '@', '%', '$', '^', '[', '{', '\u00bb'];
    const heads = ['Bearer token is ', 'Bearer token was ', 'Bearer mytoken ', 'Authorization: Bearer invalid ', 'Bearer token is: ', 'Bearer token was: ', 'Bearer mytoken is ', 'Bearer mytoken was ',
      'Bearer token\n', 'Bearer token\r\n', 'Bearer token\r', 'Bearer token:\r', 'Bearer token\n\n', 'Bearer token\r\n\r\n', 'Authorization: Bearer\n', 'Authorization: Bearer\r\n', 'Bearer\n', 'Bearer\r\n', 'Authorization: Bearer\n\n', 'Bearer token\\n', 'Bearer token\\r\\n'];
    for (const h of heads) for (const t of tails) {
      const text = h + V + t;
      expect(scrubSecrets(text), JSON.stringify(text)).not.toMatch(/abc123|def456|ghi789/);
    }
    // CU12: a credential that itself holds a non-token character is masked to the end of its word; the text after the whitespace / quote stays
    for (const [t, kept] of [[`Bearer token is ${V}!extra987zyx`, ''], [`Bearer token is ${V}%2Bmore123456`, ''], [`Bearer token is "${V}!rest456"`, '"'], [`Bearer token is ${V}!rest456 and more`, ' and more'],
      [`{"msg":"Bearer mytoken ${V}","code":401}`, ',"code":401}'], [`{"msg":"Bearer token\\n${V}"}`, '"}']]) {
      const out = scrubSecrets(t);
      expect(out, t).not.toMatch(/abc123|def456|ghi789|extra987|2Bmore|rest456/);
      expect(out.endsWith(kept), t).toBe(true);
    }
    for (const t of [`{"msg":"Bearer token is ${V}"}`, `{"msg":"Bearer mytoken ${V}","code":401}`, `{'error':'Authorization: Bearer invalid ${V}'}`, `{"msg":"Bearer token\\n${V}"}`]) {
      expect(scrubSecrets(t), t).not.toMatch(/abc123|def456|ghi789/);
    }
  });

  // harm: masking ordinary diagnostic text (required / invalid / dates / URLs / versions / sentences) makes the bug report unreadable (CU9)
  it('CU9: text that is not a credential reads as written', () => {
    for (const t of ['Bearer token is required', 'Bearer token is invalid', 'Bearer token is required!', 'Bearer token is invalid?', '{"msg":"Bearer token is required"}', '(Bearer token is missing)',
      'Bearer token\nThe header was empty.', 'Bearer token\n\nThe header was empty.', 'Bearer token is 2026-12-14!', 'Bearer token is https://example.com/a1b2c3?x=1', 'Bearer token is v1.2.3"}', 'Bearer token is: required']) {
      expect(scrubSecrets(t), t).toBe(t);
    }
    expect(scrubSecrets('Authorization: Bearer\nThe header was empty.')).toBe('[REDACTED:bearer_token]\nThe header was empty.');
    // non-credential line after the blank line, CRLF and Authorization forms: byte-identical to f69b4a3
    expect(scrubSecrets('Bearer token\r\n\r\nThe header was empty.')).toBe('Bearer token\r\n\r\nThe header was empty.');
    expect(scrubSecrets('Authorization: Bearer\n\nThe header was empty.')).toBe('[REDACTED:bearer_token]\n\nThe header was empty.');
    expect(scrubSecrets('Authorization: Bearer\r\n\r\nThe header was empty.')).toBe('[REDACTED:bearer_token]\r\n\r\nThe header was empty.');
  });
});
