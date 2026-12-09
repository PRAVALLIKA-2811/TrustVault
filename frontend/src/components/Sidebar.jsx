import { NavLink, useNavigate } from 'react-router-dom';
import {
  FileCheck2,
  FolderLock,
  LayoutDashboard,
  LogOut,
  ScrollText,
  Settings,
  Shield,
  ShieldAlert,
  UploadCloud,
  X
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';

export function Sidebar({ open, onClose }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const navItems = [
    { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/my-documents', label: 'My Documents', icon: FolderLock },
    { to: '/shared-with-me', label: 'Shared With Me', icon: FileCheck2 },
    { to: '/upload', label: 'Upload', icon: UploadCloud },
    { to: '/audit-logs', label: 'Audit Logs', icon: ScrollText },
    ...(user?.role === 'admin'
      ? [{ to: '/admin', label: 'Admin Console', icon: ShieldAlert }]
      : []),
    { to: '/settings', label: 'Settings', icon: Settings }
  ];

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-30 bg-black/60 lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-[#171C19] border-r border-[#2A342D] flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between px-5 py-5 border-b border-[#2A342D]">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#B7E34A] text-[#101412] shadow-sm">
              <Shield className="h-5 w-5 stroke-[2.2]" />
            </div>
            <div>
              <span className="text-base font-bold tracking-tight text-[#F5F7F2]">TRUSTVAULT</span>
              <span className="block text-[10px] uppercase tracking-widest text-[#B7E34A]">
                Zero-Trust Vault
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="lg:hidden rounded-lg p-1 text-[#9CA89F] hover:text-[#F5F7F2]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Primary Navigation">
          {navItems.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              onClick={onClose}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all ${
                  isActive
                    ? 'bg-[#B7E34A]/15 text-[#B7E34A] border border-[#B7E34A]/30'
                    : 'text-[#9CA89F] hover:bg-[#202722] hover:text-[#F5F7F2] border border-transparent'
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="p-4 border-t border-[#2A342D] space-y-3">
          <div className="rounded-xl bg-[#101412] border border-[#2A342D] px-3.5 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#F5F7F2] truncate">{user?.name}</span>
              <span className="rounded bg-[#202722] px-1.5 py-0.5 text-[10px] font-mono uppercase text-[#B7E34A]">
                {user?.role}
              </span>
            </div>
            <p className="text-[11px] text-[#9CA89F] truncate mt-0.5">{user?.email}</p>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#202722] border border-[#2A342D] px-3 py-2 text-xs font-medium text-[#9CA89F] hover:text-red-300 hover:border-red-500/30 hover:bg-red-500/10 transition-colors"
          >
            <LogOut className="h-4 w-4" />
            Sign Out Securely
          </button>
        </div>
      </aside>
    </>
  );
}
