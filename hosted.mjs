// Mount at /blockline-ai behind HTTPS and a per-IP rate limiter. No account or wallet credentials.
import { createHash } from 'node:crypto';
import { answer, createLink } from './blockline-mcp.mjs';

const digest = text => createHash('sha256').update(text).digest('base64url');
const keyFormat = /^[\w-]{43}$/;
const maxBytes = 24 * 1024 * 1024;
const maxAge = 120_000; // Longer than a game poll or a tool call. Only games keep rooms alive.

/** One instance per server. The game has a random key; its AI only gets SHA256(key).
 * An AI credential cannot be used to take over the game's end of the connection. */
export function hosted(gameOrigin, { now = Date.now, capacity = 512 } = {}) {
  const rooms = new Map();
  let pending = 0, bytes = 0;
  function room(id, game) {
    const time = now();
    // Ordered by the last game poll. Sweep on access so idle connections need no background timer.
    for (const [k, entry] of rooms) {
      if (time - entry.last < maxAge) break;
      clearTimeout(entry.timer);
      rooms.delete(k);
    }
    let entry = rooms.get(id);
    if (!game) return entry?.link;
    if (!entry && rooms.size >= capacity) return;
    if (entry) {
      rooms.delete(id);
      entry.timer.refresh();
    } else {
      entry = { link: createLink({ now }), timer: setTimeout(() => rooms.delete(id), maxAge).unref() };
    }
    entry.last = time;
    rooms.set(id, entry);
    return entry.link;
  }

  return async function handle(req, res) {
    const send = (status, data) => {
      if (res.destroyed) return;
      const body = data === undefined ? undefined : JSON.stringify(data);
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(body);
    };
    res.setHeader('Cache-Control', 'no-store');
    const game = req.url === '/game';
    if (!game && req.url !== '/mcp') return send(404);
    if (game) {
      if (req.headers.origin !== gameOrigin) return send(403);
      res.setHeader('Access-Control-Allow-Origin', gameOrigin);
      if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', 'POST');
        res.setHeader('Access-Control-Allow-Headers', 'content-type');
        return send(204);
      }
    } else if (req.headers.origin !== undefined) return send(403);
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return send(405);
    }
    const token = !game && /^Bearer ([\w-]{43})$/i.exec(req.headers.authorization ?? '')?.[1];
    const ai = token && room(digest(token), false);
    if (!game && !ai) {
      res.setHeader('WWW-Authenticate', 'Bearer realm="blockline"');
      return send(401, { error: 'Open Connect AI in Blockline and use the key shown there.' });
    }
    const limit = game ? 6 * 1024 * 1024 : 256 * 1024;
    if (Number(req.headers['content-length']) > limit) return send(413);
    if (pending >= 2 * capacity) return send(503);
    pending++;
    let size = 0;
    try {
      const chunks = [];
      for await (const chunk of req) {
        size += chunk.length;
        bytes += chunk.length;
        if (size > limit) return send(413);
        if (bytes > maxBytes) return send(503);
        chunks.push(chunk);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!body || typeof body !== 'object' || Array.isArray(body)) return send(400);
      if (game) {
        if (typeof body.key !== 'string' || !keyFormat.test(body.key)) return send(400);
        const result = body.answer;
        if (result && (typeof result.id !== 'string' || (result.text != null && typeof result.text !== 'string') ||
            (result.error != null && typeof result.error !== 'string'))) return send(400);
        const link = room(digest(digest(body.key)), true);
        if (!link) return send(503);
        // createLink drops an abandoned poll without resolving it. Release our admission slot too.
        if (res.destroyed) return;
        const message = await new Promise(resolve => {
          link.poll(result, gone => res.once('close', () => { gone(); resolve(); }), body.ai === true).then(resolve);
        });
        return send(200, message);
      }
      const reply = await answer(body, ai);
      return reply ? send(200, reply) : send(202);
    } catch {
      return send(400, { error: 'Invalid message.' });
    } finally {
      bytes -= size;
      pending--;
    }
  };
}
