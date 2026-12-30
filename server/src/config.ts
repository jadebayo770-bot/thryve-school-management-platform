import 'dotenv/config';

function envBool(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(raw.toLowerCase());
}

const rawPort = Number(process.env.PORT ?? 4000);
const port = Number.isInteger(rawPort) && rawPort > 0 && rawPort < 65536 ? rawPort : 4000;

export const config = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  isProduction: process.env.NODE_ENV === 'production',
  isTest: process.env.NODE_ENV === 'test',
  port,
  databaseUrl:
    process.env.DATABASE_URL ??
    'postgresql://postgres:postgres@127.0.0.1:5432/thryve_dev?schema=public',
  appOrigins: (process.env.APP_ORIGIN ?? 'http://localhost:5173')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean),
  cookieSecure: envBool('COOKIE_SECURE', process.env.NODE_ENV === 'production'),
  sessionTtlMs: Number(process.env.SESSION_TTL_HOURS ?? 8) * 60 * 60 * 1000,
  bcryptRounds: Number(process.env.BCRYPT_ROUNDS ?? 12),
  exposeDevResetToken: envBool('EXPOSE_DEV_RESET_TOKEN', false),
  uploadDir: process.env.UPLOAD_DIR ?? './uploads',
  paymentGatewayProvider: process.env.PAYMENT_GATEWAY_PROVIDER ?? '',
  paymentGatewaySecretKey: process.env.PAYMENT_GATEWAY_SECRET_KEY ?? '',
};

export const SESSION_COOKIE = 'thryve_session';
export const CSRF_COOKIE = 'thryve_csrf';
