import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase/client';
import { useAuthStore, buildUser } from '../store/authStore';

const INTERVAL_MS = 5 * 60 * 1000;
const FIELDS = ['name', 'role', 'pages', 'alternate', 'whatsappEnabled', 'services', 'profile'];

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// Re-validates the signed-in user against public.login through app_session:
// on mount, when the tab becomes visible/focused, and every 5 minutes.
// Null -> sign out; changed data -> update the stored user; network errors are ignored.
export function useSessionRecheck() {
  const navigate = useNavigate();
  const loginId = useAuthStore((s) => s.user?.loginId);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  useEffect(() => {
    if (!isAuthenticated) return undefined;

    const signOut = () => {
      useAuthStore.getState().logout();
      navigate('/login', { replace: true });
    };

    // Stored by the old app version: no loginId -> sign in again once.
    if (!loginId) {
      signOut();
      return undefined;
    }

    let cancelled = false;
    let running = false;

    const check = async () => {
      if (running) return;
      running = true;
      try {
        const { data, error } = await supabase.rpc('app_session', { p_system: 'eds', p_login_id: loginId });
        if (cancelled || error) return; // never log out on RPC/network errors
        const payload = Array.isArray(data) ? data[0] : data;
        if (!payload) {
          signOut();
          return;
        }
        const fresh = buildUser(payload);
        const current = useAuthStore.getState().user;
        if (!current || current.loginId !== loginId) return;
        const patch = {};
        for (const f of FIELDS) if (!same(current[f], fresh[f])) patch[f] = fresh[f];
        if (Object.keys(patch).length) {
          useAuthStore.getState().updateUser(patch);
          if (patch.name) localStorage.setItem('currentUsername', patch.name);
        }
      } catch {
        /* ignore: transient failure */
      } finally {
        running = false;
      }
    };

    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };

    check();
    const timer = setInterval(check, INTERVAL_MS);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', check);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', check);
    };
  }, [isAuthenticated, loginId, navigate]);
}
