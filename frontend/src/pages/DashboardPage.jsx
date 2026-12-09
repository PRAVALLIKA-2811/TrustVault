import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  FileCheck2,
  FolderLock,
  HardDrive,
  Loader2,
  ScrollText,
  Share2,
  ShieldCheck,
  UploadCloud
} from 'lucide-react';
import { api, extractErrorMessage, formatBytes, formatDateTime } from '../api/client.js';
import { ResultBadge } from '../components/StatusBadge.jsx';
import { useAuth } from '../context/AuthContext.jsx';

export function DashboardPage() {
  const { user } = useAuth();
  const [stats, setStats] = useState(null);
  const [recentActivity, setRecentActivity] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function loadDashboard() {
      try {
        const res = await api.get('/dashboard/stats');
        if (!active) return;
        setStats(res.data.stats);
        setRecentActivity(res.data.recentActivity || []);
      } catch (err) {
        if (!active) return;
        setError(extractErrorMessage(err, 'Unable to load dashboard overview.'));
      } finally {
        if (active) setLoading(false);
      }
    }
    loadDashboard();
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-sm text-[#9CA89F]">
        <Loader2 className="h-6 w-6 animate-spin text-[#B7E34A] mr-3" />
        Loading vault telemetry...
      </div>
    );
  }

  const statCards = [
    {
      label: 'My Uploads',
      value: stats?.totalUploads ?? 0,
      icon: FolderLock,
      to: '/my-documents',
      hint: 'Private by default'
    },
    {
      label: 'Active Outgoing Shares',
      value: stats?.sharedDocuments ?? 0,
      icon: Share2,
      to: '/my-documents',
      hint: 'Revocable anytime'
    },
    {
      label: 'Shared With Me',
      value: stats?.receivedDocuments ?? 0,
      icon: FileCheck2,
      to: '/shared-with-me',
      hint: 'Server-enforced permissions'
    },
    {
      label: 'Private Vault Usage',
      value: formatBytes(stats?.totalStorageBytes ?? 0),
      icon: HardDrive,
      to: '/upload',
      hint: 'Non-public storage'
    }
  ];

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#F5F7F2]">
            Welcome back, {user?.name}
          </h1>
          <p className="text-sm text-[#9CA89F] mt-1">
            Security posture active: authenticated streaming, zero-trust RBAC, and SHA-256 audit chaining.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Link to="/upload" className="vault-btn-primary">
            <UploadCloud className="h-4 w-4" />
            Upload Document
          </Link>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-sm text-red-200">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {statCards.map(({ label, value, icon: Icon, to, hint }) => (
          <Link
            key={label}
            to={to}
            className="vault-card p-5 hover:border-[#B7E34A]/50 hover:bg-[#1B221D] group"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-[#9CA89F]">
                {label}
              </span>
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#202722] text-[#B7E34A] group-hover:bg-[#B7E34A] group-hover:text-[#101412] transition-colors">
                <Icon className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-3 text-2xl font-bold text-[#F5F7F2]">{value}</div>
            <p className="mt-1 text-xs text-[#6B776E]">{hint}</p>
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 vault-card overflow-hidden">
          <div className="flex items-center justify-between px-6 py-4 border-b border-[#2A342D]">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-[#B7E34A]" />
              <h2 className="text-base font-semibold text-[#F5F7F2]">Recent Security Activity</h2>
            </div>
            <Link to="/audit-logs" className="text-xs font-medium text-[#B7E34A] hover:underline">
              Full Audit Trail →
            </Link>
          </div>

          {recentActivity.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#9CA89F]">
              No audit events recorded yet. Upload a document to initialize your vault trail.
            </div>
          ) : (
            <div className="divide-y divide-[#2A342D]">
              {recentActivity.map((item) => (
                <div
                  key={item._id}
                  className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-[#202722]/40 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs font-semibold text-[#F5F7F2] bg-[#202722] px-2 py-0.5 rounded">
                        {item.action}
                      </span>
                      <ResultBadge result={item.result} />
                      {item.documentName && (
                        <span className="text-sm text-[#F5F7F2] truncate">{item.documentName}</span>
                      )}
                    </div>
                    <p className="text-xs text-[#9CA89F] mt-1">
                      Actor: {item.actorId?.email || 'System'}
                      {item.targetUserId ? ` · Target: ${item.targetUserId.email}` : ''}
                    </p>
                  </div>
                  <span className="text-xs text-[#6B776E] shrink-0">
                    {formatDateTime(item.timestamp)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="vault-card p-6 space-y-5">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-[#B7E34A]" />
            <h2 className="text-base font-semibold text-[#F5F7F2]">Vault Security Guarantees</h2>
          </div>

          <ul className="space-y-3.5 text-xs text-[#9CA89F]">
            <li className="rounded-xl bg-[#101412] border border-[#2A342D] p-3.5">
              <strong className="block text-[#F5F7F2] mb-1">Private Proxy Streaming</strong>
              Raw storage keys and object URLs are never exposed. Every view and download streams through Express authorization checks.
            </li>
            <li className="rounded-xl bg-[#101412] border border-[#2A342D] p-3.5">
              <strong className="block text-[#F5F7F2] mb-1">Instant Database Revocation</strong>
              Access checks query live MongoDB Share status on every request—revoking access cuts off recipients immediately.
            </li>
            <li className="rounded-xl bg-[#101412] border border-[#2A342D] p-3.5">
              <strong className="block text-[#F5F7F2] mb-1">Cryptographic Audit Chain</strong>
              Every login, upload, share, view, download, and revocation is SHA-256 hash-chained for tamper detection.
            </li>
          </ul>

          <Link to="/audit-logs" className="vault-btn-secondary w-full text-xs">
            <ScrollText className="h-4 w-4 text-[#B7E34A]" />
            Inspect My Document Logs
          </Link>
        </div>
      </div>
    </div>
  );
}
