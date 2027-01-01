import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, LogOut, MailWarning, RefreshCw } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { AvatarCircle } from './AvatarCircle';
import { AvatarPicker } from './AvatarPicker';

interface AccountMenuProps {
  onOpenAuth: () => void;
  avatarUrl?: string;
  onAvatarChange?: (url: string) => void;
}

export const AccountMenu: React.FC<AccountMenuProps> = ({
  onOpenAuth,
  avatarUrl = '',
  onAvatarChange,
}) => {
  const { user, needsEmailVerification, resendVerification, refreshVerification, signOutUser } =
    useAuth();
  const [open, setOpen] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  if (!user) {
    return (
      <button
        type="button"
        onClick={onOpenAuth}
        className="shrink-0 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-white/15 dark:bg-[#131a26] dark:text-slate-100 dark:hover:bg-[#1e2736]"
      >
        Sign in
      </button>
    );
  }

  const label = user.displayName || user.email?.split('@')[0] || 'Account';

  const handleResend = async () => {
    setBusy(true);
    setStatusMsg('');
    try {
      await resendVerification();
      setStatusMsg('Verification email sent.');
    } catch {
      setStatusMsg('Please wait a moment before resending.');
    } finally {
      setBusy(false);
    }
  };

  const handleRefresh = async () => {
    setBusy(true);
    setStatusMsg('');
    try {
      const verified = await refreshVerification();
      setStatusMsg(verified ? 'Email verified!' : 'Not verified yet. Check your inbox.');
    } catch {
      setStatusMsg('Could not check verification status.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={menuRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => {
          setOpen((prev) => !prev);
          setStatusMsg('');
        }}
        aria-label="Open account menu"
        aria-expanded={open}
        className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-2 pr-2.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-white/15 dark:bg-[#131a26] dark:text-slate-100 dark:hover:bg-[#1e2736]"
      >
        <AvatarCircle
          name={label}
          color="#1d4ed8"
          avatarUrl={avatarUrl || undefined}
          className="h-6 w-6 text-[10px]"
        />
        <span className="hidden max-w-[110px] truncate sm:inline">{label}</span>
        {needsEmailVerification && (
          <MailWarning className="h-3.5 w-3.5 shrink-0 text-amber-500" aria-label="Email unverified" />
        )}
      </button>

      {open && (
        <div className="glass-surface animate-scale-in absolute right-0 top-11 z-40 w-72 rounded-2xl p-3 shadow-2xl">
          <div className="border-b border-slate-100 pb-2.5 dark:border-white/10">
            <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{label}</p>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400">{user.email}</p>
            <div className="mt-1.5 flex items-center gap-1 text-[11px]">
              {needsEmailVerification ? (
                <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400">
                  <MailWarning className="h-3 w-3" />
                  Verify email to sync profile
                </span>
              ) : (
                <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-3 w-3" />
                  Verified account
                </span>
              )}
            </div>
          </div>

          {onAvatarChange && (
            <div className="border-b border-slate-100 py-2.5 dark:border-white/10">
              <AvatarPicker
                name={label}
                value={avatarUrl}
                onChange={onAvatarChange}
                compact
              />
            </div>
          )}

          {needsEmailVerification && (
            <div className="mt-2.5 space-y-1.5 border-b border-slate-100 pb-2.5 dark:border-white/10">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleResend()}
                className="w-full rounded-lg bg-slate-100 px-2.5 py-1.5 text-left text-xs font-medium text-slate-800 hover:bg-slate-200 disabled:opacity-60 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10"
              >
                Resend verification email
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRefresh()}
                className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-60 dark:text-blue-400 dark:hover:bg-blue-500/10"
              >
                <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} />
                <span>I&apos;ve verified — refresh</span>
              </button>
              {statusMsg && (
                <p className="px-1 text-[11px] text-slate-500 dark:text-slate-400">{statusMsg}</p>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              void signOutUser();
            }}
            className="mt-2 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-red-600 transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      )}
    </div>
  );
};
