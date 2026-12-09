import { KeyRound, LogOut, ShieldCheck, UserCheck } from 'lucide-react';
import { formatDateTime } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';

export function SettingsPage() {
  const { user, logout } = useAuth();

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#F5F7F2]">Account & Security Settings</h1>
        <p className="text-sm text-[#9CA89F] mt-1">
          Inspect your active TRUSTVAULT identity, session protections, and zero-trust access guarantees.
        </p>
      </div>

      <div className="vault-card p-6 space-y-5">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#B7E34A]/15 text-[#B7E34A]">
            <UserCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-[#F5F7F2]">{user?.name}</h2>
            <p className="text-xs text-[#9CA89F]">{user?.email}</p>
          </div>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#2A342D] text-sm">
          <div className="rounded-xl bg-[#101412] border border-[#2A342D] p-4">
            <dt className="text-xs text-[#9CA89F]">Assigned Role</dt>
            <dd className="mt-1 font-mono text-sm uppercase text-[#B7E34A]">{user?.role}</dd>
          </div>
          <div className="rounded-xl bg-[#101412] border border-[#2A342D] p-4">
            <dt className="text-xs text-[#9CA89F]">Account Created</dt>
            <dd className="mt-1 text-sm text-[#F5F7F2]">{formatDateTime(user?.createdAt)}</dd>
          </div>
        </dl>
      </div>

      <div className="vault-card p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-5 w-5 text-[#B7E34A]" />
          <h2 className="text-base font-semibold text-[#F5F7F2]">Active Session Architecture</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-[#9CA89F]">
          <div className="rounded-xl bg-[#101412] border border-[#2A342D] p-4 space-y-1">
            <strong className="text-[#F5F7F2] flex items-center gap-1.5">
              <KeyRound className="h-3.5 w-3.5 text-[#B7E34A]" />
              HttpOnly Cookie Authentication
            </strong>
            <p>JWT credentials never touch browser localStorage or JavaScript runtime memory.</p>
          </div>
          <div className="rounded-xl bg-[#101412] border border-[#2A342D] p-4 space-y-1">
            <strong className="text-[#F5F7F2]">Signed Double-Submit CSRF</strong>
            <p>State-changing endpoints verify HMAC-signed CSRF tokens and strict Origin headers.</p>
          </div>
        </div>

        <div className="pt-2">
          <button type="button" onClick={logout} className="vault-btn-danger">
            <LogOut className="h-4 w-4" />
            End Current Session
          </button>
        </div>
      </div>
    </div>
  );
}
