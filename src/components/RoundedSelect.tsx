import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
  hint?: string;
  liveDot?: boolean;
  liveLabel?: string;
}

interface RoundedSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  searchable?: boolean;
  className?: string;
  menuAlign?: 'left' | 'right';
  ariaLabel?: string;
  active?: boolean;
}

interface MenuCoords {
  top: number;
  left: number;
  minWidth: number;
  openUpward: boolean;
}

/**
 * Custom rounded-rectangle dropdown replacing sharp native OS <select> menus
 * and browser datalist popovers. Renders via a portal so menus never clip
 * inside scrollable tables or modals.
 */
export function RoundedSelect({
  value,
  onChange,
  options,
  placeholder = 'Pilih opsi',
  disabled = false,
  searchable = false,
  className = '',
  menuAlign = 'left',
  ariaLabel,
  active = false,
}: RoundedSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [coords, setCoords] = useState<MenuCoords | null>(null);

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const selectedOption = useMemo(
    () => options.find((o) => o.value === value) || null,
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.hint && o.hint.toLowerCase().includes(q))
    );
  }, [options, query]);

  const updateMenuPosition = () => {
    const btn = buttonRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const viewportHeight = window.innerHeight;
    const viewportWidth = window.innerWidth;
    const estimatedHeight = Math.min(310, Math.max(120, options.length * 36 + (searchable ? 52 : 16)));
    const spaceBelow = viewportHeight - rect.bottom;
    const spaceAbove = rect.top;
    const openUpward = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;

    const minWidth = Math.max(rect.width, 180);
    const maxWidth = 320;
    const menuWidth = Math.min(Math.max(minWidth, rect.width), maxWidth);

    let left = menuAlign === 'right' ? rect.right - menuWidth : rect.left;
    if (left + menuWidth > viewportWidth - 12) {
      left = Math.max(12, viewportWidth - menuWidth - 12);
    }
    if (left < 12) left = 12;

    const top = openUpward ? rect.top - 6 : rect.bottom + 6;
    setCoords({ top, left, minWidth: rect.width, openUpward });
  };

  useLayoutEffect(() => {
    if (!open) {
      setCoords(null);
      return;
    }
    updateMenuPosition();
    const handleReposition = () => updateMenuPosition();
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, options.length, searchable, menuAlign]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    if (searchable) {
      const id = window.setTimeout(() => searchRef.current?.focus(), 25);
      return () => window.clearTimeout(id);
    }
  }, [open, searchable]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        wrapperRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const showSearchInput = searchable && options.length > 4;

  const menuPortal =
    open && coords
      ? createPortal(
          <div
            ref={menuRef}
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              minWidth: coords.minWidth,
              maxWidth: 320,
              transform: coords.openUpward ? 'translateY(-100%)' : undefined,
            }}
            className="z-[90] rounded-xl border border-slate-200 dark:border-slate-700/90 bg-white dark:bg-[#111827] shadow-xl shadow-slate-900/15 dark:shadow-black/50 p-1.5 space-y-1"
          >
            {showSearchInput && (
              <div className="relative px-1 pt-0.5 pb-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Cari..."
                  className="w-full pl-7 pr-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B101B] text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#0284C7]"
                />
              </div>
            )}

            <div className="max-h-60 overflow-y-auto space-y-0.5">
              {filteredOptions.length === 0 ? (
                <p className="px-3 py-2 text-xs text-slate-400 text-center">
                  Tidak ditemukan
                </p>
              ) : (
                filteredOptions.map((opt) => {
                  const isSelected = opt.value === value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        onChange(opt.value);
                        setOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-xs text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#0284C7] text-white font-semibold'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-sky-50/80 dark:hover:bg-slate-800/80'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        {opt.liveDot && (
                          <span
                            className="relative inline-flex h-2 w-2 shrink-0"
                            aria-hidden="true"
                          >
                            <span
                              className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                                isSelected ? 'bg-emerald-200' : 'bg-emerald-400'
                              }`}
                            />
                            <span
                              className={`relative inline-flex rounded-full h-2 w-2 ${
                                isSelected ? 'bg-emerald-300' : 'bg-emerald-500'
                              }`}
                            />
                          </span>
                        )}
                        <span className="truncate">
                          {opt.label}
                          {opt.liveLabel && (
                            <span
                              className={`ml-1.5 text-[11px] font-semibold ${
                                isSelected
                                  ? 'text-emerald-200'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }`}
                            >
                              · {opt.liveLabel}
                            </span>
                          )}
                          {!opt.liveLabel && opt.hint && (
                            <span
                              className={`ml-1.5 text-[11px] ${
                                isSelected ? 'text-sky-100' : 'text-slate-400'
                              }`}
                            >
                              {opt.hint}
                            </span>
                          )}
                        </span>
                      </span>
                      {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div ref={wrapperRef} className={`relative ${className}`}>
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={`w-full inline-flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs font-medium transition-all text-left cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
          open
            ? 'border-[#0284C7] dark:border-sky-400 ring-2 ring-[#0284C7]/15 dark:ring-sky-500/20 bg-white dark:bg-[#111827] text-slate-900 dark:text-white'
            : active
            ? 'border-[#0284C7] dark:border-cyan-400 bg-sky-50/90 dark:bg-sky-950/45 text-[#0369A1] dark:text-cyan-200 font-semibold'
            : 'border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-[#0D1321] hover:border-slate-300 dark:hover:border-slate-600 text-slate-800 dark:text-slate-100'
        }`}
      >
        <span className="inline-flex items-center gap-2 min-w-0">
          {selectedOption?.liveDot ? (
            <span
              className="relative inline-flex h-2 w-2 shrink-0"
              aria-hidden="true"
            >
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
            </span>
          ) : active ? (
            <span
              className="w-1.5 h-1.5 rounded-full bg-[#0284C7] dark:bg-cyan-400 shrink-0"
              aria-hidden="true"
            />
          ) : null}
          <span
            className={`truncate ${
              !selectedOption ? 'text-slate-400 dark:text-slate-500 font-normal' : ''
            }`}
          >
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
            open
              ? 'rotate-180 text-[#0284C7] dark:text-sky-400'
              : active
              ? 'text-[#0284C7] dark:text-cyan-300'
              : 'text-slate-400'
          }`}
        />
      </button>

      {menuPortal}
    </div>
  );
}
