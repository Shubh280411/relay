import React from 'react';
import { Ban, Sparkles } from 'lucide-react';
import { VIRTUAL_BACKGROUNDS, type VirtualBackgroundId } from '../shared/types';

interface VirtualBackgroundPickerProps {
  value: VirtualBackgroundId;
  onChange: (next: VirtualBackgroundId) => void;
  variant?: 'adaptive' | 'dark-surface';
}

export const VirtualBackgroundPicker: React.FC<VirtualBackgroundPickerProps> = ({
  value,
  onChange,
  variant = 'adaptive',
}) => {
  const isDark = variant === 'dark-surface';

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span
          className={`text-xs font-medium ${
            isDark ? 'text-slate-300' : 'text-slate-800 dark:text-slate-200'
          }`}
        >
          Virtual background
        </span>
        {value !== 'none' && (
          <button
            type="button"
            onClick={() => onChange('none')}
            className={`text-[11px] font-medium transition-colors ${
              isDark
                ? 'text-blue-400 hover:text-blue-300'
                : 'text-blue-700 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300'
            }`}
          >
            Reset
          </button>
        )}
      </div>

      <div
        className="grid grid-cols-4 gap-1.5"
        role="radiogroup"
        aria-label="Virtual background presets"
      >
        {VIRTUAL_BACKGROUNDS.map((preset) => {
          const selected = value === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(preset.id)}
              className={`group relative flex aspect-[16/10] w-full flex-col items-center justify-center overflow-hidden rounded-lg border text-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                selected
                  ? 'border-blue-500 ring-2 ring-blue-500/40'
                  : isDark
                    ? 'border-white/15 bg-[#0b0f17] hover:border-white/30'
                    : 'border-slate-200 bg-slate-100 hover:border-slate-300 dark:border-white/15 dark:bg-[#0b0f17] dark:hover:border-white/30'
              }`}
              title={preset.label}
            >
              {preset.kind === 'none' && (
                <div
                  className={`flex h-full w-full flex-col items-center justify-center gap-0.5 ${
                    isDark ? 'text-slate-300' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="text-[10px] font-medium leading-none">{preset.label}</span>
                </div>
              )}

              {preset.kind === 'blur' && (
                <div
                  className={`relative flex h-full w-full flex-col items-center justify-center gap-0.5 ${
                    preset.id === 'blur-light'
                      ? 'bg-gradient-to-br from-slate-300 via-slate-200 to-blue-200 text-slate-800 dark:from-slate-700 dark:via-slate-800 dark:to-blue-950 dark:text-slate-100'
                      : 'bg-gradient-to-br from-slate-500 via-slate-600 to-blue-900 text-white'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="text-[10px] font-medium leading-none">
                    {preset.id === 'blur-light' ? 'Soft' : 'Deep'}
                  </span>
                </div>
              )}

              {preset.kind === 'image' && preset.imageUrl && (
                <>
                  <img
                    src={preset.imageUrl}
                    alt={`${preset.label} virtual background`}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                  />
                  <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/35 to-transparent px-1 pb-0.5 pt-2 text-[9px] font-medium text-white">
                    {preset.label}
                  </span>
                </>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};
