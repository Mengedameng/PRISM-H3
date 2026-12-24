import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { once } from 'node:events';
import { WebSocketServer } from 'ws';

test('two readers and integration polling share one websocket and cancelling a reader retains the stream', async () => {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  const previous = process.env.COMFY_URL;
  process.env.COMFY_URL = `http://127.0.0.1:${server.address().port}`;
  const file = new URL('../lib/h3-progress-broker.ts', import.meta.url);
  let source = readFileSync(file, 'utf8').replace('"./comfy"', JSON.stringify(new URL('../lib/comfy.ts', import.meta.url).href)).replace('"./h3-progress-state"', JSON.stringify(new URL('../lib/h3-progress-state.ts', import.meta.url).href));
  const broker = await import(`data:text/javascript;base64,${Buffer.from(stripTypeScriptTypes(source)).toString('base64')}`);
  let connections = 0; server.on('connection', () => connections++);
  const connected = once(server, 'connection');
  const first = [], second = [];
  const stopFirst = broker.subscribeH3Progress(p => first.push(JSON.parse(p)));
  const stopSecond = broker.subscribeH3Progress(p => second.push(JSON.parse(p)));
  const [socket, request] = await connected;
  try {
    assert.match(request.url, /clientId=h3-local-console/);
    const waitUntil = async predicate => { for (let i = 0; i < 100; i++) { if (predicate()) return; await new Promise(r => setTimeout(r, 5)); } assert.fail('event did not arrive'); };
    socket.send(JSON.stringify({ type: 'progress', data: { prompt_id: 'a', node: '13', value: 10, max: 20 } }));
    await waitUntil(() => first.length === 1 && second.length === 1);
    assert.equal(broker.h3ProgressSnapshot().items[0].percent, 48);
    stopFirst();
    socket.send(JSON.stringify({ type: 'execution_interrupted', data: { prompt_id: 'a' } }));
    await waitUntil(() => second.length === 2);
    assert.equal(first.length, 1); assert.equal(connections, 1);
    assert.equal(broker.h3ProgressSnapshot().items[0].state, 'cancelled');
    socket.close();
    await waitUntil(() => !broker.h3ProgressSnapshot().connected);
    assert.equal(broker.h3ProgressSnapshot().connected, false);
  } finally {
    stopFirst(); stopSecond(); socket.terminate(); server.close();
    if (previous === undefined) delete process.env.COMFY_URL; else process.env.COMFY_URL = previous;
  }
});
