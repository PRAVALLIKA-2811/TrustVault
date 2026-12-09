import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Download,
  Eye,
  FileText,
  FolderLock,
  Loader2,
  Search,
  Share2,
  Trash2,
  UploadCloud
} from 'lucide-react';
import { api, extractErrorMessage, formatBytes, formatDateTime } from '../api/client.js';
import { ConfirmModal } from '../components/ConfirmModal.jsx';
import { DocumentPreviewModal } from '../components/DocumentPreviewModal.jsx';
import { ShareModal } from '../components/ShareModal.jsx';
import { PermissionBadge } from '../components/StatusBadge.jsx';
import { useToast } from '../components/Toast.jsx';

export function MyDocumentsPage() {
  const { notify } = useToast();
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [mimeType, setMimeType] = useState('ALL');
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortOrder, setSortOrder] = useState('desc');

  const [shareDoc, setShareDoc] = useState(null);
  const [previewDoc, setPreviewDoc] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/documents/owned', {
        params: { search, mimeType, sortBy, sortOrder }
      });
      setDocuments(res.data.documents || []);
    } catch (err) {
      notify(extractErrorMessage(err, 'Failed to fetch your documents.'), 'error');
    } finally {
      setLoading(false);
    }
  }, [search, mimeType, sortBy, sortOrder, notify]);

  useEffect(() => {
    const timer = setTimeout(loadDocuments, 200);
    return () => clearTimeout(timer);
  }, [loadDocuments]);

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
      notify(extractErrorMessage(err, 'Download failed.'), 'error');
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/documents/${deleteTarget._id}`);
      notify(`Permanently deleted "${deleteTarget.originalName}".`, 'success');
      setDeleteTarget(null);
      await loadDocuments();
    } catch (err) {
      notify(extractErrorMessage(err, 'Could not delete document.'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#F5F7F2]">My Documents</h1>
          <p className="text-sm text-[#9CA89F] mt-1">
            Files uploaded by you are private by default. Grant or revoke user permissions anytime.
          </p>
        </div>
        <Link to="/upload" className="vault-btn-primary">
          <UploadCloud className="h-4 w-4" />
          Upload File
        </Link>
      </div>

      <div className="vault-card p-4 grid grid-cols-1 sm:grid-cols-12 gap-3">
        <div className="relative sm:col-span-5">
          <Search className="absolute left-3.5 top-3 h-4 w-4 text-[#6B776E]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by document name..."
            className="vault-input pl-10"
            aria-label="Search owned documents"
          />
        </div>
        <div className="sm:col-span-3">
          <select
            value={mimeType}
            onChange={(e) => setMimeType(e.target.value)}
            className="vault-input"
            aria-label="Filter by file type"
          >
            <option value="ALL">All File Types</option>
            <option value="application/pdf">PDF Documents</option>
            <option value="application/vnd.openxmlformats-officedocument.wordprocessingml.document">
              Word (.docx)
            </option>
            <option value="text/plain">Plain Text (.txt)</option>
            <option value="IMAGE">Images</option>
          </select>
        </div>
        <div className="sm:col-span-2">
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="vault-input"
            aria-label="Sort field"
          >
            <option value="createdAt">Upload Date</option>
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
          Loading encrypted document index...
        </div>
      ) : documents.length === 0 ? (
        <div className="vault-card p-12 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#202722] text-[#B7E34A]">
            <FolderLock className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-[#F5F7F2]">No documents found</h2>
            <p className="text-sm text-[#9CA89F] mt-1">
              Upload a PDF, DOCX, TXT, or image to store it securely inside your private vault.
            </p>
          </div>
          <Link to="/upload" className="vault-btn-primary">
            <UploadCloud className="h-4 w-4" />
            Upload First Document
          </Link>
        </div>
      ) : (
        <div className="vault-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#2A342D] text-[11px] uppercase tracking-wider text-[#9CA89F] bg-[#141815]">
                  <th className="px-5 py-3.5 font-medium">Document</th>
                  <th className="px-5 py-3.5 font-medium">Access</th>
                  <th className="px-5 py-3.5 font-medium">Size</th>
                  <th className="px-5 py-3.5 font-medium">Uploaded</th>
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
                          <p className="text-xs text-[#6B776E] font-mono truncate max-w-xs">
                            SHA-256: {doc.sha256?.slice(0, 14)}…
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-2 flex-wrap">
                        <PermissionBadge permission="OWNER" />
                        <span className="text-xs text-[#9CA89F]">
                          {doc.activeShareCount > 0
                            ? `Shared (${doc.activeShareCount})`
                            : 'Private'}
                        </span>
                      </div>
                    </td>
                    <td className="px-5 py-4 text-[#9CA89F] whitespace-nowrap">
                      {formatBytes(doc.size)}
                    </td>
                    <td className="px-5 py-4 text-[#9CA89F] whitespace-nowrap">
                      {formatDateTime(doc.createdAt)}
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setPreviewDoc(doc)}
                          className="vault-btn-secondary px-2.5 py-1.5 text-xs"
                          title="Preview document"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          View
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownload(doc)}
                          className="vault-btn-secondary px-2.5 py-1.5 text-xs"
                          title="Download document"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setShareDoc(doc)}
                          className="vault-btn-secondary px-2.5 py-1.5 text-xs text-[#B7E34A] border-[#B7E34A]/30"
                          title="Manage sharing & revocation"
                        >
                          <Share2 className="h-3.5 w-3.5" />
                          Share
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(doc)}
                          className="vault-btn-danger px-2.5 py-1.5 text-xs"
                          title="Delete document"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {shareDoc && (
        <ShareModal
          document={shareDoc}
          onClose={() => setShareDoc(null)}
          onUpdated={loadDocuments}
        />
      )}

      {previewDoc && (
        <DocumentPreviewModal document={previewDoc} onClose={() => setPreviewDoc(null)} />
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Document Permanently"
        message={`Deleting "${deleteTarget?.originalName}" removes the private file from storage and revokes all active recipient shares immediately. Audit log records remain intact.`}
        confirmLabel="Delete Permanently"
        loading={deleting}
        onConfirm={handleDeleteConfirm}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
