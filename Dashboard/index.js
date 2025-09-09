#!/usr/bin/env node
/**
 * Dashboard service entry.
 * Starts the Next.js dev or production server so the orchestrator can manage it like other services.
 * Behavior:
 *  - If NODE_ENV=production and .next exists, serve production build.
 *  - Else start Next dev server.
 *  - PORT env overrides default 3000.
 * Sends simple IPC events on ready/error.
 */
const path = require('path');
const fs = require('fs');
const next = require('next');

const dev = process.env.NODE_ENV !== 'production';
const rootDir = __dirname;
const port = parseInt(process.env.DASHBOARD_PORT || process.env.PORT || '3000', 10);

(async () => {
  try {
    const app = next({ dev, dir: rootDir });
    await app.prepare();
    const handle = app.getRequestHandler();
    const server = require('http').createServer((req,res)=>{
      handle(req,res); 
    });
    server.listen(port, () => {
      console.log(`[dashboard] Listening on port ${port} (dev=${dev})`);
      if (process.send) process.send({ type: 'event', payload: { type: 'listening', port } });
    });
  } catch (err) {
    console.error('[dashboard] Failed to start:', err);
    if (process.send) process.send({ type: 'event', payload: { type: 'error', message: err.message } });
    process.exit(1);
  }
})();
