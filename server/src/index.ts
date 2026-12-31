import express from 'express';
import cors from 'cors';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { initSchema } from './db.js';
import { ensureMultimodalDemoData, seedIfEmpty } from './seed.js';
import { recoverInterruptedTasksOnBoot } from './evaluator.js';
import { attachSandboxWebSocket, createSandboxRouter } from './sandbox.js';
import { createApiRouter } from './routes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

initSchema();
seedIfEmpty();
recoverInterruptedTasksOnBoot();
void ensureMultimodalDemoData().catch((err) => {
  console.error('[verity] multimodal demo seed error:', err);
});

const app = express();
app.use(cors());
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));

// Built-in local sandbox target model endpoints (HTTP, SSE, Guardrail)
app.use('/sandbox', createSandboxRouter());

// Platform REST API v1
app.use('/api/v1', createApiRouter());

// Serve built production frontend if present
const clientDist = path.resolve(__dirname, '../../dist/client');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/sandbox')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

const server = http.createServer(app);
attachSandboxWebSocket(server);

const PORT = Number(process.env.PORT) || 3100;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n  ✦ Verity AI Safety Evaluation Server running at http://localhost:${PORT}`);
  console.log(`  ✦ Built-in Sandbox Endpoints: /sandbox/chat/compliant | /sandbox/chat/vulnerable | /sandbox/sse/chat | /sandbox/moderate | ws://localhost:${PORT}/sandbox/ws/chat\n`);
});
