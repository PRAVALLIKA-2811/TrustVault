import { Download, Eye, ShieldAlert, ShieldCheck } from 'lucide-react';

export function PermissionBadge({ permission }) {
  if (permission === 'OWNER') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#B7E34A]/15 border border-[#B7E34A]/30 px-2.5 py-0.5 text-xs font-medium text-[#B7E34A]">
        <ShieldCheck className="h-3 w-3" />
        Owner
      </span>
    );
  }
  if (permission === 'DOWNLOAD') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
        <Download className="h-3 w-3" />
        Download
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/15 border border-sky-500/30 px-2.5 py-0.5 text-xs font-medium text-sky-300">
      <Eye className="h-3 w-3" />
      View Only
    </span>
  );
}

export function ResultBadge({ result }) {
  if (result === 'SUCCESS') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#B7E34A]/15 border border-[#B7E34A]/30 px-2.5 py-0.5 text-xs font-medium text-[#B7E34A]">
        Success
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-red-500/15 border border-red-500/30 px-2.5 py-0.5 text-xs font-medium text-red-300">
      <ShieldAlert className="h-3 w-3" />
      Denied
    </span>
  );
}

export function ShareStatusBadge({ status }) {
  if (status === 'ACTIVE') {
    return (
      <span className="inline-flex items-center rounded-full bg-[#B7E34A]/15 border border-[#B7E34A]/30 px-2 py-0.5 text-xs font-medium text-[#B7E34A]">
        Active
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-zinc-700/40 border border-zinc-600/40 px-2 py-0.5 text-xs font-medium text-[#9CA89F]">
      Revoked
    </span>
  );
}
