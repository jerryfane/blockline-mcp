import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createHash, randomBytes } from 'node:crypto';
import { hosted } from './hosted.mjs';

const origin = 'https://game.example';
const secret = () => randomBytes(32).toString('base64url');
const token = key => createHash('sha256').update(key).digest('base64url');
async function start(t, opts) {
  const server = createServer(hosted(origin, opts)).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body, headers, signal) => fetch(base + path, { method: 'POST', headers, body: JSON.stringify(body), signal });
  const game = (key, answer, signal) => post('/game', { key, answer, ai: !!answer }, { origin }, signal);
  const rpc = (bearer, method, params, extra) => post('/mcp', { jsonrpc: '2.0', method, id: 1, params }, { authorization: 'Bearer ' + bearer, ...extra });
  // One poll replaces the previous one, giving a deterministic signal that the game is listening.
  async function connect(key) {
    const first = game(key), second = game(key);
    const [ended, live] = await Promise.race([first.then(r => [r, { work: second }]), second.then(r => [r, { work: first }])]);
    assert.deepEqual(await ended.json(), { replaced: true });
    assert.equal(ended.headers.get('access-control-allow-origin'), origin);
    assert.equal((await rpc(token(key), 'initialize')).status, 200);
    assert.deepEqual(await (await live.work).json(), { ai: true });
  }
  return { post, game, rpc, connect };
}

test('each AI gets only its game’s image and cannot poll as that game', { timeout: 5000 }, async t => {
  const { connect, game, rpc, post } = await start(t);
  const a = secret(), b = secret();
  await connect(a); await connect(b);
  assert.equal((await post('/game', { key: a }, { origin: 'https://unrelated.example' })).status, 403);
  assert.equal((await rpc(a, 'tools/list')).status, 401);
  assert.equal((await rpc(token(a), 'tools/list', {}, { origin })).status, 403);
  const other = new AbortController();
  const unrelated = game(token(a), null, other.signal).catch(() => null);
  const calls = [a, b].map(key => rpc(token(key), 'tools/call', { name: 'look', arguments: { from: key === a ? 'front' : 'back' } }));
  for (const [key, side, image] of [[b, 'back', 'YmFjaw=='], [a, 'front', 'ZnJvbnQ=']]) {
    const task = await (await game(key)).json();
    assert.equal(task.args.from, side);
    const abort = new AbortController();
    const next = game(key, { id: task.id, text: side, images: [image] }, abort.signal).catch(() => null);
    const response = await (await calls[key === a ? 0 : 1]).json();
    assert.deepEqual(response.result.content.map(item => item.data ?? item.text), [side, image]);
    abort.abort(); await next;
  }
  other.abort(); await unrelated;
});

test('only game traffic keeps a room alive; capacity recovers after expiry', { timeout: 5000 }, async t => {
  let time = 0;
  const { connect, game, rpc } = await start(t, { capacity: 1, now: () => time });
  const a = secret(), b = secret();
  await connect(a);
  assert.equal((await game(b)).status, 503);
  time = 119_000;
  assert.equal((await rpc(token(a), 'tools/list')).status, 200);
  time += 2000;
  assert.equal((await rpc(token(a), 'tools/list')).status, 401);
  await connect(b);
  assert.equal((await (await rpc(token(b), 'tools/call', { name: 'save' })).json()).error.code, -32602);
  assert.equal((await rpc(token(b), 'tools/call', { name: 'look', arguments: { large: 'x'.repeat(270000) } })).status, 413);
});
