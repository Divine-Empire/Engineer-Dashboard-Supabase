import { create } from 'zustand';

const storedUser = localStorage.getItem('user');
let parsedUser = null;
try {
  parsedUser = storedUser ? JSON.parse(storedUser) : null;
} catch {
  parsedUser = null;
}

// Maps the app_login / app_session payload to the persisted user shape.
// `id` stays the login username (used with `name` for ticket scoping).
export function buildUser(payload) {
  const role = String(payload?.role || '').trim().toLowerCase();
  const isAdmin = payload?.is_admin === true || role === 'admin';
  return {
    id: payload.username,
    loginId: payload.login_id,
    name: payload.full_name,
    role: isAdmin ? 'ADMIN' : 'ENGINEER',
    pages: Array.isArray(payload.pages) ? payload.pages : [],
    alternate: Array.isArray(payload.alternate_access) ? payload.alternate_access : [],
    whatsappEnabled: !!payload.whatsapp_enabled,
    services: Array.isArray(payload.services) ? payload.services : [],
    profile: payload.profile || {},
  };
}

// Admins see every page; engineers only their granted page keys.
// Pages only admins may open, whatever page grants an account carries.
const ADMIN_ONLY_PAGES = ['warehouse'];

export function canAccess(user, key) {
  if (!user) return false;
  if (user.role === 'ADMIN') return true;
  if (ADMIN_ONLY_PAGES.includes(key)) return false;
  return Array.isArray(user.pages) && user.pages.includes(key);
}

const useAuthStore = create((set) => ({
  user: parsedUser,
  isAuthenticated: !!parsedUser,

  login: (userData) => {
    set({
      user: userData,
      isAuthenticated: true
    });
    localStorage.setItem('user', JSON.stringify(userData));
  },

  logout: () => {
    set({
      user: null,
      isAuthenticated: false
    });
    localStorage.removeItem('user');
    localStorage.removeItem('currentUsername');
  },

  // Merge fresh session data into the stored user (live session re-check).
  updateUser: (patch) => {
    set((state) => {
      const next = { ...state.user, ...patch };
      localStorage.setItem('user', JSON.stringify(next));
      return { user: next };
    });
  },

  initializeAuth: () => {
    const storedUser = localStorage.getItem('user');
    if (storedUser) {
      set({
        user: JSON.parse(storedUser),
        isAuthenticated: true
      });
    }
  }
}));

export { useAuthStore };
