import { useEffect, useState } from 'react';
import { Download, FileText, Loader2, Lock, X } from 'lucide-react';
import { api, extractErrorMessage, formatBytes } from '../api/client.js';
import { PermissionBadge } from './StatusBadge.jsx';
import { useToast } from './Toast.jsx';

export function DocumentPreviewModal({ document, onClose }) {
  const { notify } = useToast();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [blobUrl, setBlobUrl] = useState(null);
  const [textContent, setTextContent] = useState('');
  const [downloading, setDownloading] = useState(false);

  const canDownload = document?.permission === 'OWNER' || document?.permission === 'DOWNLOAD';

  useEffect(() => {
    if (!document) return undefined;

    let active = true;
    let objectUrl = null;

    async function loadPreview() {
      setLoading(true);
      setError('');
      setTextContent('');
      setBlobUrl(null);

      try {
        const res = await api.get(`/documents/${document._id}/view`, {
          responseType: 'blob'
        });

        if (!active) return;

        const mime = document.mimeType || res.headers['content-type'] || 'application/octet-stream';
        if (mime === 'text/plain') {
          const text = await res.data.text();
          if (active) setTextContent(text);
        } else if (mime === 'application/pdf' || mime.startsWith('image/')) {
          objectUrl = URL.createObjectURL(new Blob([res.data], { type: mime }));
          if (active) setBlobUrl(objectUrl);
        }
      } catch (err) {
        if (!active) return;
        let msg = extractErrorMessage(err, 'Access denied or failed to load preview.');
        if (err?.response?.data instanceof Blob) {
          try {
            const parsed = JSON.parse(await err.response.data.text());
            if (parsed?.error) msg = parsed.error;
          } catch {
            // Keep default message
          }
        }
        setError(msg);
      } finally {
        if (active) setLoading(false);
      }
    }

    loadPreview();

    return () => {
      active = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [document]);

  if (!document) return null;

  const handleDownload = async () => {
    if (!canDownload) return;
    setDownloading(true);
    try {
      const res = await api.get(`/documents/${document._id}/download`, {
        responseType: 'blob'
      });
      const url = URL.createObjectURL(res.data);
      const a = window.document.createElement('a');
      a.href = url;
      a.download = document.originalName;
      window.document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify(`Downloaded "${document.originalName}".`, 'success');
    } catch (err) {
      let msg = extractErrorMessage(err, 'Download denied.');
      if (err?.response?.data instanceof Blob) {
        try {
          const parsed = JSON.parse(await err.response.data.text());
          if (parsed?.error) msg = parsed.error;
        } catch {
          // Keep default
        }
      }
      notify(msg, 'error');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="preview-modal-title"
    >
      <div className="w-full max-w-4xl h-[85vh] rounded-2xl bg-[#171C19] border border-[#2A342D] shadow-2xl flex flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-[#2A342D]">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 id="preview-modal-title" className="text-base font-semibold text-[#F5F7F2] truncate">
                {document.originalName}
              </h2>
              <PermissionBadge permission={document.permission} />
            </div>
            <p className="text-xs text-[#9CA89F] mt-0.5">
              {document.mimeType} · {formatBytes(document.size)}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {canDownload ? (
              <button
                type="button"
                onClick={handleDownload}
                disabled={downloading}
                className="vault-btn-primary py-2 text-xs"
              >
                {downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                Download
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#202722] border border-[#2A342D] px-3 py-2 text-xs text-[#9CA89F]">
                <Lock className="h-3.5 w-3.5 text-[#B7E34A]" />
                View-Only Protected
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close document preview"
              className="rounded-lg p-1.5 text-[#9CA89F] hover:bg-[#202722] hover:text-[#F5F7F2]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 bg-[#101412] overflow-auto p-4 flex items-center justify-center">
          {loading ? (
            <div className="flex flex-col items-center gap-3 text-sm text-[#9CA89F]">
              <Loader2 className="h-8 w-8 animate-spin text-[#B7E34A]" />
              Streaming encrypted content from authenticated vault...
            </div>
          ) : error ? (
            <div className="max-w-md text-center space-y-2 p-6 rounded-xl bg-[#171C19] border border-red-500/30">
              <p className="text-sm font-semibold text-red-300">Access Restricted</p>
              <p className="text-xs text-[#9CA89F]">{error}</p>
            </div>
          ) : document.mimeType === 'text/plain' ? (
            <pre className="w-full h-full overflow-auto rounded-xl bg-[#171C19] border border-[#2A342D] p-5 text-sm font-mono text-[#F5F7F2] whitespace-pre-wrap">
              {textContent}
            </pre>
          ) : document.mimeType === 'application/pdf' && blobUrl ? (
            <iframe
              src={blobUrl}
              title={document.originalName}
              className="w-full h-full rounded-xl border border-[#2A342D] bg-white"
            />
          ) : document.mimeType?.startsWith('image/') && blobUrl ? (
            <img
              src={blobUrl}
              alt={document.originalName}
              className="max-h-full max-w-full rounded-xl border border-[#2A342D] object-contain"
            />
          ) : (
            <div className="max-w-md text-center space-y-3 p-8 rounded-2xl bg-[#171C19] border border-[#2A342D]">
              <FileText className="h-12 w-12 text-[#B7E34A] mx-auto" />
              <h3 className="text-base font-semibold text-[#F5F7F2]">DOCX Preview Authenticated</h3>
              <p className="text-xs text-[#9CA89F] leading-relaxed">
                This Word document passed server-side authorization and stream verification.
                {canDownload
                  ? ' Use the Download button above to open it locally.'
                  : ' Your current VIEW-only permission restricts downloading the raw file.'}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
