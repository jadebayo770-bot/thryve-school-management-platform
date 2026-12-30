import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, roleHome, setSupportAccess, setCsrfToken, type SchoolInfo, type User } from './api';

interface AuthContextValue {
  user: User | null;
  school: SchoolInfo | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<User>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  updateUser: (patch: Partial<User>) => void;
  updateSchool: (school: SchoolInfo) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [school, setSchool] = useState<SchoolInfo | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const data = await api<{
        user: User;
        school: SchoolInfo | null;
        csrfToken: string;
      }>('/auth/me');

      setCsrfToken(data.csrfToken);
      setUser(data.user);
      setSchool(data.school);
    } catch {
      setCsrfToken(null);
      setUser(null);
      setSchool(null);
      setSupportAccess(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const login = useCallback(async (email: string, password: string) => {
    const data = await api<{
      user: User;
      school: SchoolInfo | null;
      csrfToken: string;
    }>('/auth/login', {
      method: 'POST',
      body: { email, password },
    });

    setCsrfToken(data.csrfToken);
    setSupportAccess(null);
    setUser(data.user);
    setSchool(data.school);

    return data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', {
        method: 'POST',
        body: {},
      });
    } catch {
      // The session may already be expired.
    }

    setCsrfToken(null);
    setUser(null);
    setSchool(null);
    setSupportAccess(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      school,
      loading,
      login,
      logout,
      refresh,
      updateUser: (patch) =>
        setUser((current) => (current ? { ...current, ...patch } : current)),
      updateSchool: (next) => setSchool(next),
    }),
    [user, school, loading, login, logout, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider');
  }

  return context;
}

export { roleHome };