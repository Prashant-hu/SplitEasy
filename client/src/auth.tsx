import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { expired, restore, type User } from './api';

const Context = createContext<{ user: User | null; setUser: (user: User | null) => void }>({
  user: null, setUser: () => {}
});
export const useAuth = () => useContext(Context);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const client = useQueryClient();

  useEffect(() => {
    const endSession = () => { client.clear(); setUser(null); };
    expired.addEventListener('expired', endSession);
    restore().then(setUser, endSession).finally(() => setLoading(false));
    return () => expired.removeEventListener('expired', endSession);
  }, [client]);

  if (loading) return <div role="status" className="loading">Opening SplitEasy…</div>;
  return <Context.Provider value={{ user, setUser }}>{children}</Context.Provider>;
}

export function ProtectedRoute() {
  const { user } = useAuth();
  const location = useLocation();
  return user ? <Outlet /> : <Navigate to="/login" state={{ from: location.pathname }} replace />;
}
