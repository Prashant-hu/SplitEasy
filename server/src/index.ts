import { app } from './app';
import { env } from './config/env';
import { prisma } from './lib/prisma';

async function start() {
  await prisma.$connect();
  const host = env.NODE_ENV === 'production' ? '0.0.0.0' : 'localhost';
  const server = app.listen(env.PORT, host, () => {
    console.log('SplitEasy API listening on port ' + env.PORT);
  });
  function stop() {
    server.close(() => void prisma.$disconnect());
  }
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

start().catch(() => {
  console.error('Could not start the API. Check PostgreSQL and the server configuration.');
  process.exitCode = 1;
});
