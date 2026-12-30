import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { config } from './config.js';
import { prisma } from './db.js';
import { AppError, errorHandler } from './lib/errors.js';
import { authRouter } from './routes/auth.js';
import { platformRouter } from './routes/platform.js';
import { schoolRouter } from './routes/school.js';
import { studentsRouter } from './routes/students.js';
import { academicsRouter } from './routes/academics.js';
import { teachersRouter } from './routes/teachers.js';
import { parentsRouter } from './routes/parents.js';
import { attendanceRouter } from './routes/attendance.js';
import { resultsRouter } from './routes/results.js';
import { timetableRouter } from './routes/timetable.js';
import { financeRouter } from './routes/finance.js';
import { announcementsRouter, notificationsRouter } from './routes/announcements.js';
import { documentsRouter } from './routes/documents.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (config.isProduction) app.set('trust proxy', 1);

  app.use((req: Request, res: Response, next: NextFunction) => {
    const id = typeof req.headers['x-request-id'] === 'string' ? req.headers['x-request-id'].slice(0, 80) : randomUUID();
    res.setHeader('X-Request-Id', id);
    next();
  });

  app.use(
    helmet({
      contentSecurityPolicy: config.isProduction
        ? {
            directives: {
              defaultSrc: ["'self'"],
              scriptSrc: ["'self'"],
              styleSrc: ["'self'", "'unsafe-inline'"],
              imgSrc: ["'self'", 'data:', 'blob:'],
              fontSrc: ["'self'", 'data:'],
              connectSrc: ["'self'"],
              objectSrc: ["'none'"],
              frameAncestors: ["'none'"],
              baseUri: ["'self'"],
              formAction: ["'self'"],
            },
          }
        : false,
      crossOriginResourcePolicy: { policy: 'same-site' },
      referrerPolicy: { policy: 'no-referrer' },
    }),
  );

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || config.appOrigins.includes(origin)) return callback(null, true);
        if (!config.isProduction && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return callback(null, true);
        return callback(new AppError(403, 'Origin is not allowed', 'CORS_BLOCKED'));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'X-Support-Access-Id', 'X-Request-Id'],
      maxAge: 600,
    }),
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  app.get('/api/health', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: 'ok', database: 'ok', timestamp: new Date().toISOString(), uptimeSeconds: Math.round(process.uptime()) });
    } catch {
      res.status(503).json({ status: 'degraded', database: 'error', timestamp: new Date().toISOString() });
    }
  });

  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 3000,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: () => config.isTest,
    message: { error: { code: 'RATE_LIMITED', message: 'Too many requests. Try again later.' } },
  });
  app.use('/api', apiLimiter);

  app.use('/api/auth', authRouter);
  app.use('/api/platform', platformRouter);
  app.use('/api/school', schoolRouter);
  app.use('/api/students', studentsRouter);
  app.use('/api/teachers', teachersRouter);
  app.use('/api/parents', parentsRouter);
  app.use('/api/attendance', attendanceRouter);
  app.use('/api/results', resultsRouter);
  app.use('/api/timetable', timetableRouter);
  app.use('/api/finance', financeRouter);
  app.use('/api/documents', documentsRouter);
  app.use('/api/announcements', announcementsRouter);
  app.use('/api/notifications', notificationsRouter);
  app.use('/api', academicsRouter);

  app.use('/api', (_req, _res, next) => next(new AppError(404, 'API endpoint not found', 'NOT_FOUND')));

  // In production the API also serves the built single-page application.
  const serverDir = path.dirname(fileURLToPath(import.meta.url));
  const clientDist = path.resolve(serverDir, '..', '..', 'client', 'dist');
  const indexFile = path.join(clientDist, 'index.html');
  if (fs.existsSync(indexFile)) {
    app.use(express.static(clientDist, { index: false, maxAge: '1h' }));
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      if (!req.accepts('html')) return next();
      if (req.path.startsWith('/api')) return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.type('html').send(fs.readFileSync(indexFile, 'utf8'));
    });
    app.use((_req, _res, next) => next(new AppError(404, 'Page not found', 'NOT_FOUND')));
  }

  app.use(errorHandler);
  return app;
}
