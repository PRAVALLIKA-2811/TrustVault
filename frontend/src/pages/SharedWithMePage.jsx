import { useCallback, useEffect, useState } from 'react';
import { Download, Eye, FileCheck2, FileText, Loader2, Lock, Search } from 'lucide-react';
import { api, extractErrorMessage, formatBytes, formatDateTime } from '../api/client.js';
import { DocumentPreviewModal } from '../components/DocumentPreviewModal.jsx';
import { PermissionBadge } from '../components/StatusBadge.jsx';
import { useToast } from '../components/Toast.jsx';

export function SharedWithMePage() {
  const { notify } = useToast();
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [permission, setPermission] = useState('ALL');
  const [sortBy, setSortBy] = useState('sharedAt');
  const [sortOrder, setSortOrder] = useState('desc');
  const [previewDoc, setPreviewDoc] = useState(null);

  const loadShared = useCallback(async () => {
    setLoading(true);
    try {
      const params = { search, sortBy, sortOrder };
      if (permission !== 'ALL') params.permission = permission;
      const res = await api.get('/documents/shared', { params });
      setDocuments(res.data.documents || []);
    } catch (err) {
      notify(extractErrorMessage(err, 'Failed to load shared documents.'), 'error');
    } finally {
      setLoading(false);
    }
  }, [search, permission, sortBy, sortOrder, notify]);

  useEffect(() => {
    const timer = setTimeout(loadShared, 200);
    return () => clearTimeout(timer);
  }, [loadShared]);

  const handleDownload = async (doc) => {
    try {
      const res = await api.get(`/documents/${doc._id}/download`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = window.document.createElement('a');
      a.href = url;
      a.download = doc.originalName;
      window.document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify(`Downloaded "${doc.originalName}".`, 'success');
    } catch (err) {
      notify(extractErrorMessage(err, 'Download denied by server authorization.'), 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#F5F7F2]">Shared With Me</h1>
        <p className="text-sm text-[#9CA89F] mt-1">
          Documents shared with your account. Permissions are validated by the server on every view or download.
        </p>
      </div>

      <div className="vault-card p-4 grid grid-cols-1 sm:grid-cols-12 gap-3">
        <div className="relative sm:col-span-5">
          <Search className="absolute left-3.5 top-3 h-4 w-4 text-[#6B776E]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by document name or owner email..."
            className="vault-input pl-10"
            aria-label="Search shared documents"
          />
        </div>
        <div className="sm:col-span-3">
          <select
            value={permission}
            onChange={(e) => setPermission(e.target.value)}
            className="vault-input"
            aria-label="Filter by permission"
          >
            <option value="ALL">All Permissions</option>
            <option value="VIEW">View Only</option>
            <option value="DOWNLOAD">Download Allowed</option>
          </select>
        </div>
        <div className="sm:col-span-2">
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="vault-input"
            aria-label="Sort field"
          >
            <option value="sharedAt">Shared Date</option>
            <option value="originalName">Name</option>
            <option value="size">File Size</option>
          </select>
        </div>
        <div className="sm:col-span-2">
          <select
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value)}
            className="vault-input"
            aria-label="Sort order"
          >
            <option value="desc">Descending</option>
            <option value="asc">Ascending</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="vault-card p-12 flex items-center justify-center text-sm text-[#9CA89F]">
          <Loader2 className="h-5 w-5 animate-spin text-[#B7E34A] mr-2.5" />
          Checking active document shares...
        </div>
      ) : documents.length === 0 ? (
        <div className="vault-card p-12 text-center space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#202722] text-[#B7E34A]">
            <FileCheck2 className="h-6 w-6" />
          </div>
          <h2 className="text-base font-semibold text-[#F5F7F2]">No shared documents</h2>
          <p className="text-sm text-[#9CA89F]">
            When another user grants you VIEW or DOWNLOAD access, their documents will appear here.
          </p>
        </div>
      ) : (
        <div className="vault-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#2A342D] text-[11px] uppercase tracking-wider text-[#9CA89F] bg-[#141815]">
                  <th className="px-5 py-3.5 font-medium">Document</th>
                  <th className="px-5 py-3.5 font-medium">Owner</th>
                  <th className="px-5 py-3.5 font-medium">Permission</th>
                  <th className="px-5 py-3.5 font-medium">Shared At</th>
                  <th className="px-5 py-3.5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2A342D] text-sm">
                {documents.map((doc) => (
                  <tr key={doc._id} className="hover:bg-[#202722]/40 transition-colors">
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#202722] text-[#B7E34A] shrink-0">
                          <FileText className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="font-medium text-[#F5F7F2] truncate max-w-xs">
                            {doc.originalName}
                          </p>
                          <p className="text-xs text-[#6B776E]">{formatBytes(doc.size)}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-4">
                      <div className="text-sm text-[#F5F7F2]">{doc.owner?.name}</div>
                      <div className="text-xs text-[#9CA89F]">{doc.owner?.email}</div>
                    </td>
                    <td className="px-5 py-4">
                      <PermissionBadge permission={doc.permission} />
                    </td>
                    <td className="px-5 py-4 text-[#9CA89F] whitespace-nowrap">
                      {formatDateTime(doc.sharedAt)}
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setPreviewDoc(doc)}
                          className="vault-btn-secondary px-3 py-1.5 text-xs"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          View
                        </button>
                        {doc.permission === 'DOWNLOAD' ? (
                          <button
                            type="button"
                            onClick={() => handleDownload(doc)}
                            className="vault-btn-primary px-3 py-1.5 text-xs"
                          >
                            <Download className="h-3.5 w-3.5" />
                            Download
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-[#202722] border border-[#2A342D] px-2.5 py-1.5 text-xs text-[#6B776E]">
                            <Lock className="h-3 w-3" />
                            Locked
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {previewDoc && (
        <DocumentPreviewModal document={previewDoc} onClose={() => setPreviewDoc(null)} />
      )}
    </div>
  );
}
