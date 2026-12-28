// node --test: the real program, a stand-in AI on stdio and HTTP, and a stand-in game.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import http from 'node:http';
import { createLink } from './blockline-mcp.mjs';

const KEY = 'k'.repeat(43), PORT = 20000 + process.pid % 20000, running = [];
after(() => running.forEach(p => p.kill()));

function start(args = [], key = KEY) {
  const child = spawn(process.execPath, ['blockline-mcp.mjs', '--key', key, '--port', String(PORT), ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
  running.push(child);
  const waiting = new Map(); let id = 0;
  createInterface({ input: child.stdout }).on('line', line => { const m = JSON.parse(line); waiting.get(m.id)?.(m); waiting.delete(m.id); });
  const rpc = (method, params) => new Promise(resolve => { waiting.set(++id, resolve); child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  return { child, rpc, call: (name, args = {}) => rpc('tools/call', { name, arguments: args }).then(m => m.result) };
}
const post = (path, body, headers = {}) => fetch(`http://127.0.0.1:${PORT}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
const game = (answer, key = KEY) => post('/game', { key, answer, ai: true });
/** Like fetch, but with a Host of our choosing. */
const asHost = host => new Promise((resolve, reject) => http.request({ port: PORT, host: '127.0.0.1', path: '/game', method: 'POST', headers: { host } }, res => { res.resume(); resolve(res.statusCode); }).on('error', reject).end('{}'));

test('an AI and a game meet, and only with the key', async () => {
  const ai = start(), hello = await ai.rpc('initialize', { protocolVersion: '2025-06-18' });
  assert.equal(hello.result.protocolVersion, '2025-06-18');
  assert.deepEqual((await ai.rpc('tools/list')).result.tools.map(t => t.name), ['read_plot', 'preview_build', 'look', 'read_game_guide', 'preview_game']);

  const early = await ai.call('read_plot');
  assert.equal(early.isError, true); assert.match(early.content[0].text, /not connected/);

  assert.equal((await game(undefined, 'x'.repeat(43))).status, 401);
  assert.equal((await post('/mcp', {}, {})).status, 401);
  assert.equal((await post('/mcp', {}, { Authorization: 'Bearer ' + KEY, Origin: 'https://evil.example' })).status, 403);
  assert.equal(await asHost('evil.example'), 403, 'a website cannot use a name of its own for this computer');

  assert.deepEqual(await (await post('/game', { key: KEY })).json(), { ai: true }, 'the game hears at once that an AI is there');
  const work = game(), asked = ai.call('preview_build', { name: 'Hut', parts: [['lantern', 0, 0, 0, 100, 0]] });
  const res = await work, job = await res.json();
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.equal(job.tool, 'preview_build'); assert.equal(job.args.name, 'Hut');
  const next = game({ id: job.id, text: 'Done', images: ['QUJD', '<bad>'] });
  assert.deepEqual((await asked).content, [{ type: 'text', text: 'Done' }, { type: 'image', data: 'QUJD', mimeType: 'image/jpeg' }]);

  // A second tab takes over; the first is told.
  const second = game();
  assert.deepEqual(await (await next).json(), { replaced: true });

  // A second AI window passes its calls to the first program.
  const other = start(); const look = other.call('look', { from: 'back' });
  const job2 = await (await second).json(); assert.deepEqual(job2.args, { from: 'back' });
  game({ id: job2.id, error: 'No plot is open.' }).catch(() => {});
  assert.deepEqual(await look, { isError: true, content: [{ type: 'text', text: 'No plot is open.' }] });

  // When the first closes, the second carries on by itself.
  ai.child.kill(); await new Promise(r => ai.child.on('exit', r));
  assert.match((await other.call('read_game_guide')).content[0].text, /Creator v1/);
  assert.match((await other.call('look')).content[0].text, /not connected/);
});

test('waiting ends: no game, a silent game, an old answer', async () => {
  let clock = 0; const link = createLink({ holdMs: 20, answerMs: 30, awayMs: 1000, now: () => clock });
  assert.deepEqual(await link.poll(), { ai: false });
  link.hello(); assert.deepEqual(await link.poll(), { ai: true });
  const slow = link.ask('look', {});
  assert.match((await slow).content[0].text, /did not answer in time/);
  assert.deepEqual(await link.poll({ id: 'gone', text: 'late' }), { ai: true }, 'a late job is not handed out');
  clock = 5000; assert.match((await link.ask('look', {})).content[0].text, /not connected/);
});

test('it refuses to start without a proper key', async () => {
  const { child } = start([], 'short'); let err = ''; child.stderr.on('data', d => err += d);
  assert.equal(await new Promise(r => child.on('exit', r)), 1); assert.match(err, /key from the game/);
});
