import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  JALALI_MONTHS,
  JALALI_WEEKDAYS,
  formatJalaliDate,
  fromJalaliParts,
  jalaliMonthGrid,
  shiftJalaliMonth,
  toJalaliParts,
  todayJalaliParts,
} from '../../lib/jalali';
import { inputClass } from './Field';
import { CalendarIcon } from './Icons';

interface JalaliDatePickerProps {
  id: string;
  /** Gregorian ISO date (YYYY-MM-DD), or '' for no selection. */
  value: string;
  onChange: (iso: string) => void;
  placeholder?: string;
  /** Show a Clear action and allow an empty value. */
  optional?: boolean;
  /** Gregorian ISO bounds, applied to selectable Jalali days. */
  min?: string;
  max?: string;
}

const MIN_YEAR = 1300;
const MAX_YEAR = 1500;
const PANEL_WIDTH = 320;

export function JalaliDatePicker({
  id,
  value,
  onChange,
  placeholder = 'Select a date',
  optional = false,
  min,
  max,
}: JalaliDatePickerProps) {
  const selected = toJalaliParts(value);
  const [view, setView] = useState({
    jy: selected?.jy ?? todayJalaliParts().jy,
    jm: selected?.jm ?? todayJalaliParts().jm,
  });
  const [yearInput, setYearInput] = useState(String(view.jy));
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setYearInput(String(view.jy));
  }, [view.jy]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const close = () => setOpen(false);
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [open]);

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - PANEL_WIDTH - 8));
    const below = rect.bottom + 8;
    const top = below + 360 > window.innerHeight ? Math.max(8, rect.top - 368) : below;
    const today = todayJalaliParts();
    setView({ jy: selected?.jy ?? today.jy, jm: selected?.jm ?? today.jm });
    setAnchor({ top, left });
    setOpen(true);
  };

  const commitYear = () => {
    const year = Number(yearInput);
    if (Number.isInteger(year) && year >= MIN_YEAR && year <= MAX_YEAR) {
      setView((current) => ({ ...current, jy: year }));
    } else {
      setYearInput(String(view.jy));
    }
  };

  const { leading, days } = jalaliMonthGrid(view.jy, view.jm);
  const cells: Array<number | null> = [
    ...Array<null>(leading).fill(null),
    ...Array.from({ length: days }, (_, index) => index + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  const today = todayJalaliParts();

  const selectDay = (day: number) => {
    const iso = fromJalaliParts(view.jy, view.jm, day);
    if (!iso) return;
    if ((min && iso < min) || (max && iso > max)) return;
    onChange(iso);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const onGridKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const steps: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
    };
    const step = steps[event.key];
    if (!step) return;
    const buttons = Array.from(
      gridRef.current?.querySelectorAll<HTMLButtonElement>('button[data-jd]') ?? [],
    );
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0) return;
    const next = buttons[index + step];
    if (next && !next.disabled) {
      event.preventDefault();
      next.focus();
    }
  };

  return (
    <>
      <button
        id={id}
        ref={triggerRef}
        type="button"
        onClick={toggle}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`${inputClass} flex items-center justify-between gap-2 text-left`}
      >
        <span className={value ? '' : 'text-slate-400 dark:text-slate-500'}>
          {value ? formatJalaliDate(value) || placeholder : placeholder}
        </span>
        <CalendarIcon className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />
      </button>

      {open &&
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label="Choose a Jalali date"
            style={
              {
                top: anchor.top,
                left: anchor.left,
                width: PANEL_WIDTH,
                maxWidth: 'calc(100vw - 16px)',
                maxHeight: 'calc(100vh - 16px)',
                overflowY: 'auto',
              } as CSSProperties
            }
            className="fixed z-50 rounded-xl border border-slate-200 bg-white p-3 shadow-xl shadow-slate-950/20 dark:border-slate-700 dark:bg-slate-900"
          >
            <div className="mb-3 flex items-center gap-2">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => setView((current) => shiftJalaliMonth(current.jy, current.jm, -1))}
                className="rounded-lg px-2 py-1 text-lg leading-none text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                ‹
              </button>
              <select
                aria-label="Jalali month"
                value={view.jm}
                onChange={(event) => setView((current) => ({ ...current, jm: Number(event.target.value) }))}
                className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-sm font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {JALALI_MONTHS.map((month, index) => (
                  <option key={month} value={index + 1}>
                    {month}
                  </option>
                ))}
              </select>
              <input
                aria-label="Jalali year"
                type="number"
                min={MIN_YEAR}
                max={MAX_YEAR}
                value={yearInput}
                onChange={(event) => setYearInput(event.target.value)}
                onBlur={commitYear}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    commitYear();
                    event.currentTarget.blur();
                  }
                }}
                className="w-20 rounded-lg border border-slate-200 bg-white px-2 py-1 text-sm font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
              <button
                type="button"
                aria-label="Next month"
                onClick={() => setView((current) => shiftJalaliMonth(current.jy, current.jm, 1))}
                className="rounded-lg px-2 py-1 text-lg leading-none text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                ›
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
              {JALALI_WEEKDAYS.map((day) => (
                <span key={day}>{day}</span>
              ))}
            </div>

            <div ref={gridRef} onKeyDown={onGridKeyDown} className="mt-1 grid grid-cols-7 gap-1">
              {cells.map((day, index) => {
                if (day === null) return <span key={`blank-${index}`} aria-hidden="true" />;
                const iso = fromJalaliParts(view.jy, view.jm, day) ?? '';
                const disabled = Boolean((min && iso < min) || (max && iso > max));
                const isSelected = iso !== '' && iso === value;
                const isToday =
                  view.jy === today.jy && view.jm === today.jm && day === today.jd;
                return (
                  <button
                    key={iso || day}
                    type="button"
                    data-jd={day}
                    disabled={disabled}
                    aria-label={formatJalaliDate(iso, { withYear: true })}
                    aria-pressed={isSelected}
                    onClick={() => selectDay(day)}
                    className={`h-9 rounded-lg text-sm tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300 dark:focus-visible:ring-indigo-700 ${
                      isSelected
                        ? 'bg-indigo-600 font-semibold text-white'
                        : isToday
                          ? 'font-semibold text-indigo-600 ring-1 ring-inset ring-indigo-300 hover:bg-indigo-50 dark:text-indigo-300 dark:ring-indigo-700 dark:hover:bg-indigo-950'
                          : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                    } disabled:cursor-not-allowed disabled:opacity-40`}
                  >
                    {day}
                  </button>
                );
              })}
            </div>

            <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  const iso = fromJalaliParts(today.jy, today.jm, today.jd);
                  if (!iso || (min && iso < min) || (max && iso > max)) return;
                  onChange(iso);
                  setOpen(false);
                }}
                className="rounded-lg px-2 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-950"
              >
                Today
              </button>
              {optional && (
                <button
                  type="button"
                  onClick={() => {
                    onChange('');
                    setOpen(false);
                  }}
                  className="rounded-lg px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                >
                  Clear
                </button>
              )}
              <span className="text-xs text-slate-400 dark:text-slate-500">{view.jy}</span>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
