import React from 'react';
import { Menu } from 'lucide-react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';

const PAGE_TITLES = [
  ['/dashboard', 'Dashboard'],
  ['/service-installation', 'Service Installation'],
  ['/video-call', 'Video Call'],
  ['/repair-status', 'Repair Status'],
  ['/material-testing', 'Material Testing'],
  ['/tada', 'TADA'],
  ['/warehouse', 'Warehouse'],
  ['/create-indent', 'Create Indent'],
  ['/site-visit-otp-verification', 'OTP Verification'],
];

const Header = ({ onMenuClick, user }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { logout } = useAuthStore();

  // Keep in sync with the routes in app/routes.jsx and the labels in Sidebar.jsx.
  const getStageName = () => {
    const path = location.pathname;
    const match = PAGE_TITLES.find(([prefix]) => path.startsWith(prefix));
    return match ? match[1] : 'Dashboard';
  };

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  return (
    <header className="sticky top-0 z-30 bg-white border-b border-slate-200 shadow-sm">
      <div className="flex justify-between items-center h-14 px-4 sm:px-6">

        {/* Left: Mobile hamburger */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label="Open menu"
            onClick={onMenuClick}
            className="lg:hidden p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-700 rounded-lg transition-colors"
          >
            <Menu size={20} />
          </button>
          <div className="min-w-0">
            <p className="truncate text-base font-bold text-slate-800 lg:text-xl">{getStageName()}</p>
          </div>
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-2">

          {/* Profile */}
          <button type="button" className="flex items-center gap-2.5 group cursor-pointer" onClick={handleLogout} title="Click to sign out" aria-label={`Sign out ${user?.name || ''}`.trim()}>
            <div className="hidden sm:block text-right">
              <p className="text-xs font-bold text-slate-700">{user?.name || 'Admin'}</p>
              <p className="text-[10px] font-semibold text-indigo-700 uppercase tracking-wider">
                {user?.role === 'ADMIN' ? 'Administrator' : 'Employee'}
              </p>
            </div>
            <div className="w-8 h-8 rounded-full bg-indigo-600 flex items-center justify-center shadow-sm group-hover:bg-indigo-700 transition-colors">
              <span className="text-xs font-bold text-white">{(user?.name || 'A')[0].toUpperCase()}</span>
            </div>
          </button>
        </div>
      </div>
    </header>
  );
};

export default Header;