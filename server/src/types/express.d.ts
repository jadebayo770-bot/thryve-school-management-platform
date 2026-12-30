import type { Role } from '../generated/prisma/enums.js';

export interface AuthContext {
  sessionId: string;
  sessionExpiresAt: Date;
  csrfHash: string;
  user: {
    id: string;
    schoolId: string | null;
    role: Role;
    email: string;
    firstName: string;
    lastName: string;
    phone: string | null;
    isActive: boolean;
  };
}

export interface TenantContext {
  schoolId: string;
  supportAccessId?: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
      tenant?: TenantContext;
    }
  }
}

export {};
