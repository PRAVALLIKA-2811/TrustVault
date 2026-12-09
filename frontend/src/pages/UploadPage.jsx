import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  FileUp,
  Loader2,
  Lock,
  ShieldCheck,
  UploadCloud,
  X
} from 'lucide-react';
import { api, extractErrorMessage, formatBytes } from '../api/client.js';
import { useToast } from '../components/Toast.jsx';

const ALLOWED_EXTENSIONS = ['.pdf', '.docx', '.txt', '.png', '.jpg', '.jpeg', '.webp', '.gif'];
const MAX_SIZE_BYTES = 10 * 1024 * 1024;

export function UploadPage() {
  const { notify } = useToast();
  const navigate = useNavigate();
  const [selectedFile, setSelectedFile] = useState(null);
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [uploadedDoc, setUploadedDoc] = useState(null);

  const validateClientFile = (file) => {
    setError('');
    setUploadedDoc(null);
    if (!file) return;

    const lower = file.name.toLowerCase();
    const hasAllowedExt = ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
    if (!hasAllowedExt) {
      setError('Unsupported file format. Permitted types: PDF, DOCX, TXT, PNG, JPG, JPEG, WEBP, GIF.');
      return;
    }
    if (file.size <= 0) {
      setError('File cannot be empty.');
      return;
    }
    if (file.size > MAX_SIZE_BYTES) {
      setError('File exceeds the 10 MB maximum upload limit.');
      return;
    }
    setSelectedFile(file);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer?.files?.[0];
    validateClientFile(file);
  };

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!selectedFile) {
      setError('Please select a file to upload.');
      return;
    }

    setUploading(true);
    setError('');
    try {
      const formData = new FormData();
      formData.append('file', selectedFile);

      const res = await api.post('/documents/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      setUploadedDoc(res.data.document);
      setSelectedFile(null);
      notify('Document validated, hashed, and stored privately.', 'success');
    } catch (err) {
      const msg = extractErrorMessage(err, 'Upload rejected by security validation.');
      setError(msg);
      notify(msg, 'error');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#F5F7F2]">Upload Private Document</h1>
        <p className="text-sm text-[#9CA89F] mt-1">
          Every file undergoes MIME, magic-byte signature, filename traversal, and SHA-256 verification before entering private storage.
        </p>
      </div>

      <form onSubmit={handleUpload} className="vault-card p-6 sm:p-8 space-y-6">
        {error && (
          <div
            role="alert"
            className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs text-red-200"
          >
            {error}
          </div>
        )}

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
          className={`relative rounded-2xl border-2 border-dashed p-10 text-center transition-all ${
            dragActive
              ? 'border-[#B7E34A] bg-[#B7E34A]/5'
              : 'border-[#2A342D] bg-[#101412] hover:border-[#3A473E]'
          }`}
        >
          <input
            id="vault-file-input"
            type="file"
            accept={ALLOWED_EXTENSIONS.join(',')}
            onChange={(e) => validateClientFile(e.target.files?.[0])}
            className="sr-only"
          />
          <label htmlFor="vault-file-input" className="cursor-pointer flex flex-col items-center gap-3">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#202722] text-[#B7E34A]">
              <UploadCloud className="h-7 w-7" />
            </div>
            <div>
              <p className="text-sm font-semibold text-[#F5F7F2]">
                Drop your document here, or <span className="text-[#B7E34A] underline">browse files</span>
              </p>
              <p className="text-xs text-[#9CA89F] mt-1">
                PDF, DOCX, TXT, PNG, JPG, WEBP, GIF · Max 10 MB
              </p>
            </div>
          </label>
        </div>

        {selectedFile && (
          <div className="flex items-center justify-between gap-4 rounded-xl bg-[#101412] border border-[#2A342D] px-4 py-3.5">
            <div className="flex items-center gap-3 min-w-0">
              <FileUp className="h-5 w-5 text-[#B7E34A] shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#F5F7F2] truncate">{selectedFile.name}</p>
                <p className="text-xs text-[#9CA89F]">
                  {selectedFile.type || 'Unknown MIME'} · {formatBytes(selectedFile.size)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedFile(null)}
              aria-label="Remove selected file"
              className="text-[#9CA89F] hover:text-[#F5F7F2]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
          <span className="inline-flex items-center gap-2 text-xs text-[#9CA89F]">
            <Lock className="h-4 w-4 text-[#B7E34A]" />
            Private by default · Server-generated storage key
          </span>
          <button type="submit" disabled={!selectedFile || uploading} className="vault-btn-primary">
            {uploading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Validating & Storing...
              </>
            ) : (
              <>
                <ShieldCheck className="h-4 w-4" />
                Upload to Private Vault
              </>
            )}
          </button>
        </div>
      </form>

      {uploadedDoc && (
        <div className="vault-card p-6 border-[#B7E34A]/40 bg-[#171C19] space-y-3">
          <div className="flex items-center gap-2.5 text-[#B7E34A]">
            <CheckCircle2 className="h-5 w-5" />
            <h2 className="text-base font-semibold text-[#F5F7F2]">Document Secured in Vault</h2>
          </div>
          <p className="text-xs text-[#9CA89F]">
            <strong className="text-[#F5F7F2]">{uploadedDoc.originalName}</strong> (
            {formatBytes(uploadedDoc.size)}) was stored privately and logged to the SHA-256 audit chain.
          </p>
          <p className="text-xs font-mono text-[#9CA89F] break-all">
            SHA-256: {uploadedDoc.sha256}
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => navigate('/my-documents')}
              className="vault-btn-secondary text-xs"
            >
              Go to My Documents →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
