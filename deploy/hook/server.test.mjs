import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { authorized, checkHost, createHookServer, realOps } from './server.mjs';

const TOKEN = 't'.repeat(40);
const SHA = 'a'.repeat(40);
const UNMERGED = 'c'.repeat(40);
let server;
let logs;

async function start(ops = {}) {
  logs = [];
  const calls = [];
  const fullOps = {
    checkCommit: async (sha) => (sha === SHA ? 'ok' : sha === UNMERGED ? 'not_on_main' : 'unknown_commit'),
    deploy: async (sha, onData) => {
      calls.push(sha);
      onData('building...\n');
      return 0;
    },
    ...ops,
  };
  server = createHookServer({ token: TOKEN, ops: fullOps, log: (e) => logs.push(e) });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body, token = TOKEN) =>
    fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  return { base, post, calls };
}

afterEach(async () => {
  server?.close();
  server = undefined;
});

describe('deploy hook', () => {
  it('deploys a known sha and streams the result line', async () => {
    const { post, calls } = await start();
    const res = await post('/deploy', { sha: SHA });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('building...');
    expect(text.trim().split('\n').at(-1)).toBe('NEXA-DEPLOY-RESULT ok');
    expect(calls).toEqual([SHA]);
    expect(logs.at(-1)).toMatchObject({ action: 'deploy', sha: SHA, status: 200, result: 'ok' });
  });

  it('reports a failing deploy with its exit code', async () => {
    const { post } = await start({ deploy: async () => 3 });
    const text = await (await post('/rollback', { sha: SHA })).text();
    expect(text.trim().split('\n').at(-1)).toBe('NEXA-DEPLOY-RESULT failed exit=3');
  });

  it('refuses a missing or wrong token, and never logs it', async () => {
    const { post, calls } = await start();
    expect((await post('/deploy', { sha: SHA }, null)).status).toBe(401);
    expect((await post('/deploy', { sha: SHA }, 'x'.repeat(40))).status).toBe(401);
    expect(calls).toEqual([]);
    expect(JSON.stringify(logs)).not.toContain(TOKEN);
  });

  it('accepts only a full lowercase sha and nothing else in the body', async () => {
    const { post, calls } = await start();
    for (const body of [
      { sha: 'main' },
      { sha: SHA.slice(0, 7) },
      { sha: SHA.toUpperCase() },
      { sha: `${SHA}; rm -rf /` },
      { sha: SHA, args: ['--evil'] },
      'not json',
    ]) {
      expect((await post('/deploy', body)).status).toBe(400);
    }
    expect(calls).toEqual([]);
  });

  it('refuses a commit the clone does not have', async () => {
    const { post, calls } = await start();
    expect((await post('/deploy', { sha: 'b'.repeat(40) })).status).toBe(404);
    expect(calls).toEqual([]);
  });

  it('refuses a commit that is not on origin/main with 409, and frees the lock', async () => {
    const { post, calls } = await start();
    const res = await post('/deploy', { sha: UNMERGED });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: 'not_on_main' });
    expect(calls).toEqual([]);
    expect(logs.at(-1)).toMatchObject({ sha: UNMERGED, status: 409 });
    expect((await post('/deploy', { sha: SHA })).status).toBe(200);
  });

  it('runs one deploy at a time', async () => {
    let release;
    const { post } = await start({
      deploy: (_sha, onData) =>
        new Promise((resolve) => {
          onData('working\n');
          release = () => resolve(0);
        }),
    });
    const first = await post('/deploy', { sha: SHA });
    expect(first.status).toBe(200);
    expect((await post('/deploy', { sha: SHA })).status).toBe(409);
    release();
    expect(await first.text()).toContain('NEXA-DEPLOY-RESULT ok');
    expect((await post('/deploy', { sha: SHA })).status).toBe(200);
  });

  it('only knows /deploy, /rollback and /health', async () => {
    const { base, post } = await start();
    expect((await post('/exec', { sha: SHA })).status).toBe(404);
    expect((await fetch(`${base}/deploy`)).status).toBe(404);
    expect(await (await fetch(`${base}/health`)).json()).toEqual({ status: 'ok', busy: false });
  });

  it('refuses wildcard binds and short tokens', () => {
    expect(() => checkHost('0.0.0.0')).toThrow();
    expect(() => checkHost('::')).toThrow();
    expect(checkHost('127.0.0.1')).toBe('127.0.0.1');
    expect(() => createHookServer({ token: 'short', ops: {}, log: () => {} })).toThrow();
    expect(authorized(`Bearer ${TOKEN}`, TOKEN)).toBe(true);
    expect(authorized(`bearer ${TOKEN}`, TOKEN)).toBe(false);
  });
});

describe('realOps.checkCommit (real git, no Docker)', () => {
  let dir;
  let clone;
  const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim();
  const commit = (cwd, msg) => {
    writeFileSync(join(cwd, 'f.txt'), msg);
    git(cwd, 'add', 'f.txt');
    git(cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', msg);
    return git(cwd, 'rev-parse', 'HEAD');
  };
  const shas = {};

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'hook-git-'));
    const origin = join(dir, 'origin.git');
    const work = join(dir, 'work');
    clone = join(dir, 'clone');
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
    execFileSync('git', ['clone', '-q', origin, work], { stdio: 'pipe' });
    git(work, 'checkout', '-qb', 'main');
    shas.first = commit(work, 'first');
    git(work, 'push', '-q', 'origin', 'main');
    execFileSync('git', ['clone', '-q', origin, clone]);
    // After the hook's clone exists: one more merge to main, and an agent branch that is never merged.
    shas.merged = commit(work, 'merged later');
    git(work, 'push', '-q', 'origin', 'main');
    git(work, 'checkout', '-qb', 'nexa/agent-x');
    shas.unmerged = commit(work, 'unmerged agent work');
    git(work, 'push', '-q', 'origin', 'nexa/agent-x');
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('accepts main, including a commit merged after the clone (fetch of main)', async () => {
    const ops = realOps({ repo: clone });
    expect(await ops.checkCommit(shas.first)).toBe('ok');
    expect(await ops.checkCommit(shas.merged)).toBe('ok');
  });

  it('never fetches nexa/* branches, so their commits are unknown', async () => {
    expect(await realOps({ repo: clone }).checkCommit(shas.unmerged)).toBe('unknown_commit');
    expect(git(clone, 'branch', '-r')).not.toContain('nexa/');
  });

  it('refuses a commit the clone has but main does not reach', async () => {
    git(clone, 'fetch', '-q', 'origin', 'nexa/agent-x'); // e.g. an earlier, broader fetch
    expect(await realOps({ repo: clone, fetch: false }).checkCommit(shas.unmerged)).toBe('not_on_main');
    expect(await realOps({ repo: clone }).checkCommit(shas.unmerged)).toBe('not_on_main');
  });
});
