import { useCallback, useEffect, useState } from 'react';
import { Loader2, ScrollText, ShieldCheck } from 'lucide-react';
import { api, extractErrorMessage, formatDateTime } from '../api/client.js';
import { ResultBadge } from '../components/StatusBadge.jsx';
import { useToast } from '../components/Toast.jsx';

const ACTION_OPTIONS = [
  'ALL',
  'UPLOAD',
  'SHARE',
  'REVOKE',
  'VIEW',
  'DOWNLOAD',
  'DELETE',
  'ACCESS_DENIED',
  'LOGIN',
  'LOGOUT'
];

export function AuditLogsPage() {
  const { notify } = useToast();
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState('ALL');
  const [result, setResult] = useState('ALL');

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const params = { limit: 100 };
      if (action !== 'ALL') params.action = action;
      if (result !== 'ALL') params.result = result;
      const res = await api.get('/audit/my-documents', { params });
      setLogs(res.data.logs || []);
    } catch (err) {
      notify(extractErrorMessage(err, 'Unable to load audit logs.'), 'error');
    } finally {
      setLoading(false);
    }
  }, [action, result, notify]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#F5F7F2]">Document Audit Trail</h1>
          <p className="text-sm text-[#9CA89F] mt-1">
            Append-only cryptographic log of access, sharing, revocation, and denied attempts for your documents.
          </p>
        </div>
        <span className="inline-flex items-center gap-2 rounded-xl bg-[#171C19] border border-[#2A342D] px-3.5 py-2 text-xs text-[#B7E34A]">
          <ShieldCheck className="h-4 w-4" />
          SHA-256 Hash-Chained
        </span>
      </div>

      <div className="vault-card p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-xl">
        <select
          value={action}
          onChange={(e) => setAction(e.target.value)}
          className="vault-input"
          aria-label="Filter by action"
        >
          {ACTION_OPTIONS.map((opt) => (
            <option key={opt} value={opt}>
              {opt === 'ALL' ? 'All Actions' : opt}
            </option>
          ))}
        </select>

        <select
          value={result}
          onChange={(e) => setResult(e.target.value)}
          className="vault-input"
          aria-label="Filter by result"
        >
          <option value="ALL">All Results</option>
          <option value="SUCCESS">Success Only</option>
          <option value="DENIED">Denied Only</option>
        </select>
      </div>

      {loading ? (
        <div className="vault-card p-12 flex items-center justify-center text-sm text-[#9CA89F]">
          <Loader2 className="h-5 w-5 animate-spin text-[#B7E34A] mr-2.5" />
          Loading immutable audit trail...
        </div>
      ) : logs.length === 0 ? (
        <div className="vault-card p-12 text-center space-y-3">
          <ScrollText className="h-10 w-10 text-[#6B776E] mx-auto" />
          <h2 className="text-base font-semibold text-[#F5F7F2]">No matching audit entries</h2>
          <p className="text-sm text-[#9CA89F]">
            Security events for your documents and sessions will appear here automatically.
          </p>
        </div>
      ) : (
        <div className="vault-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#2A342D] text-[11px] uppercase tracking-wider text-[#9CA89F] bg-[#141815]">
                  <th className="px-4 py-3.5 font-medium">Seq</th>
                  <th className="px-4 py-3.5 font-medium">Action</th>
                  <th className="px-4 py-3.5 font-medium">Result</th>
                  <th className="px-4 py-3.5 font-medium">Actor</th>
                  <th className="px-4 py-3.5 font-medium">Document</th>
                  <th className="px-4 py-3.5 font-medium">Timestamp</th>
                  <th className="px-4 py-3.5 font-medium">Entry Hash</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2A342D] text-xs">
                {logs.map((entry) => (
                  <tr key={entry._id} className="hover:bg-[#202722]/40 transition-colors">
                    <td className="px-4 py-3.5 font-mono text-[#9CA89F]">#{entry.sequence}</td>
                    <td className="px-4 py-3.5">
                      <span className="font-mono font-semibold text-[#F5F7F2] bg-[#202722] px-2 py-0.5 rounded">
                        {entry.action}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <ResultBadge result={entry.result} />
                    </td>
                    <td className="px-4 py-3.5 text-[#F5F7F2]">
                      <div>{entry.actorId?.name || 'Anonymous'}</div>
                      <div className="text-[#6B776E]">{entry.actorId?.email || entry.metadata?.attemptedEmail || '—'}</div>
                    </td>
                    <td className="px-4 py-3.5 text-[#9CA89F]">
                      {entry.documentName || '—'}
                      {entry.targetUserId && (
                        <div className="text-[11px] text-[#6B776E]">
                          Target: {entry.targetUserId.email}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-[#9CA89F] whitespace-nowrap">
                      {formatDateTime(entry.timestamp)}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-[#6B776E]" title={entry.entryHash}>
                      {entry.entryHash?.slice(0, 14)}…
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
