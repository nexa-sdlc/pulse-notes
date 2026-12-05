#!/usr/bin/env node
/**
 * The test bed's deploy hook: the only way a Nexa `command` deploy (run in a nexa-runner container, no Docker) can
 * deploy this app on the host. See docs/adr-deploy-hook.md.
 *
 * Rules (Conductor, 2026-11-30):
 * - listens on loopback / the Docker host gateway only, never 0.0.0.0 or ::;
 * - a bearer token from a file (HOOK_TOKEN_FILE), never in the repo, argv or logs;
 * - accepts only POST /deploy or POST /rollback with {"sha": "<40 hex>"} for a commit that is on origin/main (reachable
 *   from it, after a fetch of main only: never the agents' nexa/* branches, so an unmerged commit cannot be deployed);
 *   it runs the clone's own deploy/deploy.sh --sha <sha>, nothing else: no commands, arguments or paths from the caller;
 * - one deploy at a time (409 while busy); every call is logged as one JSON line (HOOK_LOG), without the token.
 *
 * Env: HOOK_TOKEN_FILE (required), HOOK_REPO (the clone to deploy from, required), HOOK_HOST (127.0.0.1),
 *      HOOK_PORT (5451), HOOK_LOG (stderr when unset), HOOK_FETCH (1: fetch origin's main before the sha check),
 *      HOOK_TIMEOUT_MS (1 200 000), PULSE_PROJECT / PULSE_PORT (passed to deploy.sh).
 * The response streams deploy.sh's output as text; the last line is `NEXA-DEPLOY-RESULT ok` or
 * `NEXA-DEPLOY-RESULT failed exit=<n>` (deploy/nexa-deploy.sh reads it).
 */
import { execFile, spawn } from 'node:child_process';
import { createHash, timingSafeEqual } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SHA = /^[0-9a-f]{40}$/;
const ACTIONS = new Set(['deploy', 'rollback']);
const MAX_BODY = 1024;
const FORBIDDEN_HOSTS = new Set(['0.0.0.0', '::', '', '*']);
/** The only branch the hook deploys from. Fetching it alone keeps nexa/* (unmerged agent work) out of the check. */
export const MAIN_REF = 'refs/remotes/origin/main';
const FETCH_MAIN = ['fetch', '--quiet', '--no-tags', 'origin', `+refs/heads/main:${MAIN_REF}`];

const digest = (s) => createHash('sha256').update(s).digest();

/** Constant-time check of an `Authorization: Bearer <token>` header. */
export function authorized(header, token) {
  const m = /^Bearer (\S+)$/.exec(header ?? '');
  return Boolean(m) && timingSafeEqual(digest(m[1]), digest(token));
}

/** Refuses wildcard binds: the hook must never listen on every interface. */
export function checkHost(host) {
  if (FORBIDDEN_HOSTS.has(host)) throw new Error(`refusing to listen on "${host}": use 127.0.0.1 or the Docker host gateway`);
  return host;
}

const run = (cmd, args, opts) =>
  new Promise((resolve) => execFile(cmd, args, opts, (err) => resolve(err ? (err.code ?? 1) : 0)));

/** The real side effects; tests replace them. */
export function realOps({ repo, fetch = true, timeoutMs = 20 * 60_000, env = {} }) {
  return {
    /**
     * 'ok' when the commit is on origin/main; 'unknown_commit' when the clone does not have it; 'not_on_main' otherwise.
     * A failed fetch leaves origin/main as it was: that can only refuse a brand-new merge, never allow an unmerged commit.
     */
    async checkCommit(sha) {
      if (fetch) await run('git', ['-C', repo, ...FETCH_MAIN], { timeout: 60_000 });
      if ((await run('git', ['-C', repo, 'cat-file', '-e', `${sha}^{commit}`], {})) !== 0) return 'unknown_commit';
      const onMain = await run('git', ['-C', repo, 'merge-base', '--is-ancestor', sha, MAIN_REF], {});
      return onMain === 0 ? 'ok' : 'not_on_main';
    },
    deploy(sha, onData) {
      return new Promise((resolve) => {
        const child = spawn('bash', [join(repo, 'deploy', 'deploy.sh'), '--sha', sha], {
          cwd: repo,
          env: { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR ?? '/tmp', ...env },
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        const timer = setTimeout(() => child.kill('SIGTERM'), timeoutMs);
        child.stdout.on('data', onData);
        child.stderr.on('data', onData);
        child.on('close', (code) => {
          clearTimeout(timer);
          resolve(code ?? 1);
        });
      });
    },
  };
}

/**
 * Builds the HTTP server. `ops` = { checkCommit(sha) -> 'ok' | 'unknown_commit' | 'not_on_main',
 * deploy(sha, onData) -> exit code }; `log(entry)`.
 */
export function createHookServer({ token, ops, log }) {
  if (!token || token.length < 32) throw new Error('the hook token must be at least 32 characters');
  let busy = false;

  return createServer((req, res) => {
    const started = Date.now();
    const entry = { at: new Date(started).toISOString(), from: req.socket.remoteAddress, method: req.method, path: req.url };
    const reply = (status, body) => {
      log({ ...entry, status, ms: Date.now() - started });
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    };

    if (req.method === 'GET' && req.url === '/health') return reply(200, { status: 'ok', busy });
    const action = req.method === 'POST' ? /^\/(deploy|rollback)$/.exec(req.url ?? '')?.[1] : undefined;
    if (!action || !ACTIONS.has(action)) return reply(404, { error: 'not_found' });
    if (!authorized(req.headers.authorization, token)) return reply(401, { error: 'unauthorized' });

    let body = '';
    let tooBig = false;
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > MAX_BODY) {
        tooBig = true;
        req.destroy();
      }
    });
    req.on('end', async () => {
      if (tooBig) return;
      let sha;
      try {
        const parsed = JSON.parse(body);
        const keys = Object.keys(parsed ?? {});
        sha = keys.length === 1 && keys[0] === 'sha' ? parsed.sha : undefined;
      } catch {
        sha = undefined;
      }
      if (typeof sha !== 'string' || !SHA.test(sha)) return reply(400, { error: 'invalid_sha', expect: '{"sha":"<40 hex>"}' });
      entry.action = action;
      entry.sha = sha;
      if (busy) return reply(409, { error: 'busy' });
      busy = true;
      try {
        const check = await ops.checkCommit(sha);
        if (check === 'unknown_commit') return reply(404, { error: 'unknown_commit' });
        if (check !== 'ok') {
          return reply(409, { error: 'not_on_main', detail: 'only commits reachable from origin/main can be deployed' });
        }
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
        res.write(`${action} ${sha}\n`);
        const code = await ops.deploy(sha, (d) => res.write(d));
        const result = code === 0 ? 'ok' : `failed exit=${code}`;
        res.end(`\nNEXA-DEPLOY-RESULT ${result}\n`);
        log({ ...entry, status: 200, result, ms: Date.now() - started });
      } catch (err) {
        log({ ...entry, status: 500, error: String(err?.message ?? err), ms: Date.now() - started });
        if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' }).end('{"error":"internal_error"}');
        else res.end('\nNEXA-DEPLOY-RESULT failed exit=hook\n');
      } finally {
        busy = false;
      }
    });
  });
}

// ---- main -------------------------------------------------------------------------------------------------------------
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const need = (k) => process.env[k] || (console.error(`${k} is required`), process.exit(2));
  const token = readFileSync(need('HOOK_TOKEN_FILE'), 'utf8').trim();
  const host = checkHost(process.env.HOOK_HOST ?? '127.0.0.1');
  const port = Number(process.env.HOOK_PORT ?? 5451);
  const logFile = process.env.HOOK_LOG;
  const log = (e) => {
    const line = `${JSON.stringify(e)}\n`;
    if (logFile) appendFileSync(logFile, line);
    else process.stderr.write(line);
  };
  const env = {};
  for (const k of ['PULSE_PROJECT', 'PULSE_PORT', 'DOCKER_HOST']) if (process.env[k]) env[k] = process.env[k];
  const ops = realOps({
    repo: need('HOOK_REPO'),
    fetch: process.env.HOOK_FETCH !== '0',
    timeoutMs: Number(process.env.HOOK_TIMEOUT_MS ?? 20 * 60_000),
    env,
  });
  createHookServer({ token, ops, log }).listen(port, host, () => {
    log({ at: new Date().toISOString(), event: 'listening', host, port });
  });
}
