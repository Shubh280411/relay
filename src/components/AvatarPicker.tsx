import React, { useRef, useState } from 'react';
import { Upload, X } from 'lucide-react';
import { AVATAR_PRESETS, compressAvatarFile } from '../data/avatarPresets';
import { AvatarCircle } from './AvatarCircle';

interface AvatarPickerProps {
  name: string;
  value: string;
  onChange: (nextUrl: string) => void;
  compact?: boolean;
}

export const AvatarPicker: React.FC<AvatarPickerProps> = ({
  name,
  value,
  onChange,
  compact = false,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    setBusy(true);
    try {
      const dataUrl = await compressAvatarFile(file, 192);
      onChange(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load image.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={compact ? 'space-y-2' : 'space-y-2.5'}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <AvatarCircle
            name={name || 'Guest'}
            color="#1d4ed8"
            avatarUrl={value || undefined}
            className={compact ? 'h-9 w-9 text-xs ring-2 ring-slate-200 dark:ring-white/15' : 'h-11 w-11 text-sm ring-2 ring-slate-200 dark:ring-white/15'}
          />
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
              Profile photo
            </p>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              Shown when your camera is off
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => void handleFileChange(e)}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
            className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-white/15 dark:bg-[#131a26] dark:text-slate-100 dark:hover:bg-[#1e2736]"
          >
            <Upload className="h-3 w-3" aria-hidden="true" />
            <span>{busy ? 'Loading…' : 'Upload'}</span>
          </button>
          {value && (
            <button
              type="button"
              onClick={() => onChange('')}
              aria-label="Remove profile photo"
              className="inline-flex h-[32px] w-[32px] items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition-colors hover:bg-red-50 hover:text-red-700 dark:border-white/15 dark:text-slate-400 dark:hover:bg-red-950/40 dark:hover:text-red-400"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {AVATAR_PRESETS.map((preset) => {
          const selected = value === preset.url;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => {
                setError('');
                onChange(selected ? '' : preset.url);
              }}
              aria-label={`Choose ${preset.label}`}
              className={`relative h-8 w-8 overflow-hidden rounded-full border-2 transition-transform hover:scale-105 ${
                selected
                  ? 'border-blue-600 ring-2 ring-blue-500/30 dark:border-blue-400'
                  : 'border-transparent hover:border-slate-300 dark:hover:border-white/25'
              }`}
            >
              <img
                src={preset.url}
                alt={preset.label}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </button>
          );
        })}
      </div>

      {error && (
        <p className="text-[11px] text-red-700 dark:text-red-400" role="alert">
          {error}
        </p>
      )}
    </div>
  );
};
