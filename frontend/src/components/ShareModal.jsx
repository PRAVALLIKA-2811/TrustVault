import { useCallback, useEffect, useState } from 'react';
import { Loader2, Search, ShieldOff, UserPlus, Users, X } from 'lucide-react';
import { api, extractErrorMessage, formatDateTime } from '../api/client.js';
import { PermissionBadge, ShareStatusBadge } from './StatusBadge.jsx';
import { useToast } from './Toast.jsx';

export function ShareModal({ document, onClose, onUpdated }) {
  const { notify } = useToast();
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [selectedUser, setSelectedUser] = useState(null);
  const [permission, setPermission] = useState('VIEW');
  const [submitting, setSubmitting] = useState(false);
  const [shares, setShares] = useState([]);
  const [loadingShares, setLoadingShares] = useState(true);
  const [revokingId, setRevokingId] = useState(null);

  const loadShares = useCallback(async () => {
    if (!document) return;
    setLoadingShares(true);
    try {
      const res = await api.get(`/documents/${document._id}/shares`);
      setShares(res.data.shares || []);
    } catch (err) {
      notify(extractErrorMessage(err, 'Failed to load shares.'), 'error');
    } finally {
      setLoadingShares(false);
    }
  }, [document, notify]);

  useEffect(() => {
    loadShares();
  }, [loadShares]);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 3 || (selectedUser && selectedUser.email === trimmed)) {
      setSearchResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await api.get('/users/search', { params: { email: trimmed } });
        setSearchResults(res.data.users || []);
      } catch {
        setSearchResults([]);
      } finally {
        setSearching(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [searchQuery, selectedUser]);

  if (!document) return null;

  const handleShare = async (e) => {
    e.preventDefault();
    const targetEmail = selectedUser?.email || searchQuery.trim();
    if (!targetEmail) {
      notify('Please search and select a registered user by email.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      await api.post(`/documents/${document._id}/share`, {
        recipientId: selectedUser?._id,
        recipientEmail: targetEmail,
        permission
      });
      notify(`Granted ${permission} access to ${targetEmail}.`, 'success');
      setSearchQuery('');
      setSelectedUser(null);
      setSearchResults([]);
      await loadShares();
      onUpdated?.();
    } catch (err) {
      notify(extractErrorMessage(err, 'Could not share document.'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = async (shareId, email) => {
    setRevokingId(shareId);
    try {
      await api.delete(`/documents/${document._id}/shares/${shareId}`);
      notify(`Revoked access for ${email || 'recipient'} immediately.`, 'success');
      await loadShares();
      onUpdated?.();
    } catch (err) {
      notify(extractErrorMessage(err, 'Could not revoke access.'), 'error');
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
    >
      <div className="w-full max-w-2xl rounded-2xl bg-[#171C19] border border-[#2A342D] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#2A342D]">
          <div>
            <h2 id="share-modal-title" className="text-lg font-semibold text-[#F5F7F2]">
              Manage Document Access
            </h2>
            <p className="text-xs text-[#9CA89F] mt-0.5 truncate max-w-md">{document.originalName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sharing dialog"
            className="rounded-lg p-1.5 text-[#9CA89F] hover:bg-[#202722] hover:text-[#F5F7F2]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6">
          <form onSubmit={handleShare} className="space-y-4">
            <label className="block text-xs font-medium uppercase tracking-wider text-[#9CA89F]">
              Grant Access to Registered User
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="relative sm:col-span-7">
                <Search className="absolute left-3 top-3 h-4 w-4 text-[#9CA89F]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setSelectedUser(null);
                  }}
                  placeholder="Search registered user by email..."
                  className="vault-input pl-9"
                  aria-label="Search user email"
                />
                {searching && (
                  <Loader2 className="absolute right-3 top-3 h-4 w-4 animate-spin text-[#B7E34A]" />
                )}

                {searchResults.length > 0 && !selectedUser && (
                  <ul className="absolute z-20 mt-1 w-full rounded-xl bg-[#202722] border border-[#2A342D] shadow-xl max-h-48 overflow-y-auto divide-y divide-[#2A342D]">
                    {searchResults.map((u) => (
                      <li key={u._id}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedUser(u);
                            setSearchQuery(u.email);
                            setSearchResults([]);
                          }}
                          className="w-full px-3.5 py-2.5 text-left hover:bg-[#2A342D] transition-colors flex items-center justify-between"
                        >
                          <div>
                            <div className="text-sm font-medium text-[#F5F7F2]">{u.name}</div>
                            <div className="text-xs text-[#9CA89F]">{u.email}</div>
                          </div>
                          <span className="text-xs text-[#B7E34A]">Select</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="sm:col-span-3">
                <select
                  value={permission}
                  onChange={(e) => setPermission(e.target.value)}
                  className="vault-input"
                  aria-label="Permission level"
                >
                  <option value="VIEW">VIEW only</option>
                  <option value="DOWNLOAD">DOWNLOAD</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <button type="submit" disabled={submitting} className="vault-btn-primary w-full">
                  {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
                  Share
                </button>
              </div>
            </div>
            <p className="text-xs text-[#9CA89F]">
              <strong className="text-[#F5F7F2]">VIEW</strong> allows in-app preview only.{' '}
              <strong className="text-[#F5F7F2]">DOWNLOAD</strong> permits preview and file download.
            </p>
          </form>

          <div className="border-t border-[#2A342D] pt-5">
            <div className="flex items-center gap-2 mb-3">
              <Users className="h-4 w-4 text-[#B7E34A]" />
              <h3 className="text-sm font-semibold text-[#F5F7F2]">Access List & Revocation History</h3>
            </div>

            {loadingShares ? (
              <div className="flex items-center justify-center py-8 text-sm text-[#9CA89F]">
                <Loader2 className="h-5 w-5 animate-spin mr-2 text-[#B7E34A]" />
                Loading sharing records...
              </div>
            ) : shares.length === 0 ? (
              <div className="rounded-xl bg-[#101412] border border-[#2A342D] p-6 text-center text-sm text-[#9CA89F]">
                This document is private. No users have been granted access yet.
              </div>
            ) : (
              <div className="space-y-2.5">
                {shares.map((s) => (
                  <div
                    key={s._id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl bg-[#101412] border border-[#2A342D] px-4 py-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium text-[#F5F7F2] truncate">
                          {s.recipient?.name || 'Unknown User'}
                        </span>
                        <PermissionBadge permission={s.permission} />
                        <ShareStatusBadge status={s.status} />
                      </div>
                      <div className="text-xs text-[#9CA89F] mt-0.5 truncate">
                        {s.recipient?.email} · Granted {formatDateTime(s.createdAt)}
                        {s.revokedAt ? ` · Revoked ${formatDateTime(s.revokedAt)}` : ''}
                      </div>
                    </div>

                    {s.status === 'ACTIVE' && (
                      <button
                        type="button"
                        onClick={() => handleRevoke(s._id, s.recipient?.email)}
                        disabled={revokingId === s._id}
                        className="vault-btn-danger shrink-0 text-xs py-1.5"
                      >
                        {revokingId === s._id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <ShieldOff className="h-3.5 w-3.5" />
                        )}
                        Revoke Immediately
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
