import { createApp } from './app.js';
import { config } from './config.js';
import { prisma } from './db.js';

const app = createApp();
const host = process.env.HOST ?? '127.0.0.1';
const server = app.listen(config.port, host, () => {
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : config.port;
  console.log(
    JSON.stringify({
      level: 'info',
      message: 'THRYVE API started',
      url: `http://${host}:${port}`,
      environment: config.nodeEnv,
    }),
  );
});

process.on('unhandledRejection', (reason) => {
  console.error(JSON.stringify({ level: 'error', message: 'Unhandled rejection', reason: reason instanceof Error ? reason.message : String(reason) }));
});

async function shutdown(signal: string) {
  console.log(JSON.stringify({ level: 'info', message: `Received ${signal}. Shutting down.` }));
  server.close(async () => {
    await prisma.$disconnect().catch(() => undefined);
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
