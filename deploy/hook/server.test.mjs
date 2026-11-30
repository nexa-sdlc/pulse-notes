import { once } from 'node:events';
import { afterEach, describe, expect, it } from 'vitest';
import { authorized, checkHost, createHookServer } from './server.mjs';

const TOKEN = 't'.repeat(40);
const SHA = 'a'.repeat(40);
let server;
let logs;

async function start(ops = {}) {
  logs = [];
  const calls = [];
  const fullOps = {
    commitExists: async (sha) => sha === SHA,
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
