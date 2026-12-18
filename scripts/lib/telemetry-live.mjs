import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { buildReport } from './execution-telemetry.mjs';
import { page } from './frontend-telemetry/dashboard-page.mjs';
import { detectDevin, devinRequests } from './frontend-telemetry/devin-sampling.mjs';
import { dashboardData } from './telemetry-task-log.mjs';

export async function serveDashboard(common) {
  let checkedAt = -Infinity;
  let checkedCursor;
  let current;
  const probeDevin = (root, pinned, start) => {
    const cursor = JSON.stringify(pinned);
    if (cursor === checkedCursor && Date.now() - checkedAt < 5000) return current;
    checkedAt = Date.now();
    checkedCursor = cursor;
    try {
      const probe = detectDevin(root, pinned);
      current = { status: probe.status, samples: probe.samples, requests: devinRequests(probe, pinned, start) };
    } catch (error) {
      console.error(`execution-telemetry: cannot read local Devin counters (${error.code ?? 'invalid data'})`);
      current = { status: 'unreadable' };
    }
    return current;
  };
  const snapshot = () => ({ ...dashboardData(buildReport({ ...common, probeDevin })), monitor: { project: 'Dev Harness' } });
  snapshot();
  const route = `/${randomUUID()}/`;
  const server = createServer((req, res) => {
    const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' };
    if (req.method !== 'GET' || req.headers.host !== `127.0.0.1:${server.address().port}`) {
      res.writeHead(404, headers).end();
      return;
    }
    if (req.url === route) {
      try {
        const html = page(snapshot(), true);
        res.writeHead(200, { ...headers, 'Content-Type': 'text/html; charset=utf-8' }).end(html);
      } catch (error) {
        console.error(`execution-telemetry: ${error.message}`);
        res.writeHead(500, { ...headers, 'Content-Type': 'text/plain' }).end('Unable to read the private run.');
      }
      return;
    }
    if (req.url !== `${route}events`) {
      res.writeHead(404, headers).end();
      return;
    }
    res.writeHead(200, { ...headers, 'Content-Type': 'text/event-stream; charset=utf-8' });
    let last;
    const send = () => {
      if (res.writableNeedDrain) return;
      try {
        const now = JSON.stringify(snapshot());
        res.write(now === last ? ': heartbeat\n\n' : `data: ${now}\n\n`);
        last = now;
      } catch (error) {
        console.error(`execution-telemetry: ${error.message}`);
        res.end();
      }
    };
    const interval = setInterval(send, 1000);
    res.on('close', () => clearInterval(interval));
    send();
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return { server, url: `http://127.0.0.1:${server.address().port}${route}` };
}
