import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
  FileText,
  Loader2,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Users
} from 'lucide-react';
import { api, extractErrorMessage, formatBytes, formatDateTime } from '../api/client.js';
import { ResultBadge } from '../components/StatusBadge.jsx';
import { useToast } from '../components/Toast.jsx';

export function AdminPage() {
  const { notify } = useToast();
  const [users, setUsers] = useState([]);
  const [stats, setStats] = useState(null);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [verification, setVerification] = useState(null);

  const loadAdminData = useCallback(async () => {
    setLoading(true);
    try {
      const [usersRes, auditRes] = await Promise.all([
        api.get('/admin/users'),
        api.get('/admin/audit', { params: { limit: 100 } })
      ]);
      setUsers(usersRes.data.users || []);
      setStats(usersRes.data.stats || null);
      setLogs(auditRes.data.logs || []);
    } catch (err) {
      notify(extractErrorMessage(err, 'Failed to load admin telemetry.'), 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  const handleVerifyChain = async () => {
    setVerifying(true);
    try {
      const res = await api.post('/admin/audit/verify');
      const result = res.data.verification;
      setVerification(result);
      if (result.valid) {
        notify(`Audit hash chain verified: ${result.verifiedCount} entries intact.`, 'success');
      } else {
        notify(`TAMPERING DETECTED at sequence #${result.brokenAtSequence}!`, 'error');
      }
      await loadAdminData();
    } catch (err) {
      notify(extractErrorMessage(err, 'Audit chain verification failed.'), 'error');
    } finally {
      setVerifying(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-sm text-[#9CA89F]">
        <Loader2 className="h-6 w-6 animate-spin text-[#B7E34A] mr-3" />
        Loading administrator console...
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#F5F7F2]">Security Admin Console</h1>
          <p className="text-sm text-[#9CA89F] mt-1">
            Platform-wide user inventory, audit oversight, and cryptographic hash-chain integrity verification.
          </p>
        </div>

        <button
          type="button"
          onClick={handleVerifyChain}
          disabled={verifying}
          className="vault-btn-primary"
        >
          {verifying ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <ShieldCheck className="h-4 w-4" />
          )}
          Verify Audit Chain Integrity
        </button>
      </div>

      {verification && (
        <div
          className={`vault-card p-5 flex items-start gap-4 ${
            verification.valid
              ? 'border-[#B7E34A]/40 bg-[#B7E34A]/5'
              : 'border-red-500/50 bg-red-500/10'
          }`}
        >
          {verification.valid ? (
            <CheckCircle2 className="h-6 w-6 text-[#B7E34A] shrink-0 mt-0.5" />
          ) : (
            <ShieldAlert className="h-6 w-6 text-red-400 shrink-0 mt-0.5" />
          )}
          <div className="space-y-1 text-sm">
            <h2 className="font-semibold text-[#F5F7F2]">
              {verification.valid
                ? 'Cryptographic Hash Chain Verified Intact'
                : `Integrity Violation Detected at Sequence #${verification.brokenAtSequence}`}
            </h2>
            <p className="text-xs text-[#9CA89F]">
              {verification.valid
                ? `Verified ${verification.verifiedCount} of ${verification.totalEntries} sequential audit records. Tip hash: ${verification.lastHash?.slice(0, 24)}…`
                : verification.reason}
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Registered Users', value: stats?.totalUsers ?? 0, icon: Users },
          { label: 'Stored Documents', value: stats?.totalDocuments ?? 0, icon: FileText },
          { label: 'Active Shares', value: stats?.totalActiveShares ?? 0, icon: Share2 },
          { label: 'Audit Records', value: stats?.totalAuditLogs ?? 0, icon: Database }
        ].map(({ label, value, icon: Icon }) => (
          <div key={label} className="vault-card p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs uppercase tracking-wider text-[#9CA89F]">{label}</span>
              <Icon className="h-4 w-4 text-[#B7E34A]" />
            </div>
            <div className="mt-2 text-2xl font-bold text-[#F5F7F2]">{value}</div>
          </div>
        ))}
      </div>

      <div className="vault-card overflow-hidden">
        <div className="px-6 py-4 border-b border-[#2A342D]">
          <h2 className="text-base font-semibold text-[#F5F7F2]">Registered Users</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#2A342D] text-[11px] uppercase tracking-wider text-[#9CA89F] bg-[#141815]">
                <th className="px-5 py-3 font-medium">User</th>
                <th className="px-5 py-3 font-medium">Role</th>
                <th className="px-5 py-3 font-medium">Documents</th>
                <th className="px-5 py-3 font-medium">Storage</th>
                <th className="px-5 py-3 font-medium">Joined</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2A342D] text-sm">
              {users.map((u) => (
                <tr key={u._id} className="hover:bg-[#202722]/40">
                  <td className="px-5 py-3.5">
                    <div className="font-medium text-[#F5F7F2]">{u.name}</div>
                    <div className="text-xs text-[#9CA89F]">{u.email}</div>
                  </td>
                  <td className="px-5 py-3.5">
                    <span
                      className={`rounded px-2 py-0.5 text-xs font-mono uppercase ${
                        u.role === 'admin'
                          ? 'bg-[#B7E34A]/15 text-[#B7E34A]'
                          : 'bg-[#202722] text-[#9CA89F]'
                      }`}
                    >
                      {u.role}
                    </span>
                  </td>
                  <td className="px-5 py-3.5 text-[#F5F7F2]">{u.documentCount}</td>
                  <td className="px-5 py-3.5 text-[#9CA89F]">{formatBytes(u.storageBytes)}</td>
                  <td className="px-5 py-3.5 text-[#9CA89F]">{formatDateTime(u.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="vault-card overflow-hidden">
        <div className="px-6 py-4 border-b border-[#2A342D]">
          <h2 className="text-base font-semibold text-[#F5F7F2]">Platform Security Audit Stream</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#2A342D] text-[11px] uppercase tracking-wider text-[#9CA89F] bg-[#141815]">
                <th className="px-4 py-3 font-medium">Seq</th>
                <th className="px-4 py-3 font-medium">Action</th>
                <th className="px-4 py-3 font-medium">Result</th>
                <th className="px-4 py-3 font-medium">Actor</th>
                <th className="px-4 py-3 font-medium">Document</th>
                <th className="px-4 py-3 font-medium">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2A342D] text-xs">
              {logs.map((entry) => (
                <tr key={entry._id} className="hover:bg-[#202722]/40">
                  <td className="px-4 py-3 font-mono text-[#9CA89F]">#{entry.sequence}</td>
                  <td className="px-4 py-3 font-mono font-semibold text-[#F5F7F2]">{entry.action}</td>
                  <td className="px-4 py-3">
                    <ResultBadge result={entry.result} />
                  </td>
                  <td className="px-4 py-3 text-[#9CA89F]">
                    {entry.actorId?.email || entry.metadata?.attemptedEmail || 'Anonymous'}
                  </td>
                  <td className="px-4 py-3 text-[#9CA89F]">{entry.documentName || '—'}</td>
                  <td className="px-4 py-3 text-[#9CA89F] whitespace-nowrap">
                    {formatDateTime(entry.timestamp)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
