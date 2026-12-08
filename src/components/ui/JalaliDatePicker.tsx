import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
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
  /** Forwarded from Field so validation hints are announced. */
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
}

const MIN_YEAR = 1300;
const MAX_YEAR = 1500;
const PANEL_WIDTH = 320;
const PANEL_MARGIN = 8;
const PANEL_FALLBACK_HEIGHT = 360;

export function JalaliDatePicker({
  id,
  value,
  onChange,
  placeholder = 'Select a date',
  optional = false,
  min,
  max,
  'aria-describedby': describedBy,
  'aria-invalid': ariaInvalid,
}: JalaliDatePickerProps) {
  const selected = toJalaliParts(value);
  const [view, setView] = useState({
    jy: selected?.jy ?? todayJalaliParts().jy,
    jm: selected?.jm ?? todayJalaliParts().jm,
  });
  const [yearInput, setYearInput] = useState(String(view.jy));
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState({
    top: 0,
    left: 0,
    width: PANEL_WIDTH,
    maxHeight: PANEL_FALLBACK_HEIGHT,
  });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  // Placement is recomputed in place (never used as a reason to dismiss), so a
  // keyboard or zoom change keeps the panel usable.
  const placePanel = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const visualViewport = window.visualViewport;
    const vvWidth = visualViewport?.width;
    const vvHeight = visualViewport?.height;
    const viewportWidth =
      typeof vvWidth === 'number' && Number.isFinite(vvWidth) && vvWidth > 0
        ? vvWidth
        : window.innerWidth;
    const viewportHeight =
      typeof vvHeight === 'number' && Number.isFinite(vvHeight) && vvHeight > 0
        ? vvHeight
        : window.innerHeight;
    const offsetLeft =
      visualViewport && Number.isFinite(visualViewport.offsetLeft) ? visualViewport.offsetLeft : 0;
    const offsetTop =
      visualViewport && Number.isFinite(visualViewport.offsetTop) ? visualViewport.offsetTop : 0;

    const width = Math.min(PANEL_WIDTH, Math.max(0, viewportWidth - PANEL_MARGIN * 2));
    const maxHeight = Math.max(0, viewportHeight - PANEL_MARGIN * 2);
    const measured = panelRef.current?.getBoundingClientRect().height ?? 0;
    const panelHeight = measured > 0 ? Math.min(measured, maxHeight) : PANEL_FALLBACK_HEIGHT;

    const minLeft = offsetLeft + PANEL_MARGIN;
    const maxLeft = offsetLeft + viewportWidth - width - PANEL_MARGIN;
    const left = Math.max(minLeft, Math.min(rect.left, maxLeft));
    const below = rect.bottom + PANEL_MARGIN;
    const above = rect.top - panelHeight - PANEL_MARGIN;
    const top =
      below + panelHeight <= offsetTop + viewportHeight
        ? below
        : Math.max(offsetTop + PANEL_MARGIN, above);

    setAnchor({ top, left, width, maxHeight });
  }, []);

  useEffect(() => {
    setYearInput(String(view.jy));
  }, [view.jy]);

  useEffect(() => {
    if (!open) return;
    // The panel is mounted now, so replace the estimated height with a real one.
    placePanel();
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
    const onScroll = (event: Event) => {
      const target = event.target as Node;
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onResize = () => placePanel();
    const visualViewport = window.visualViewport;
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, true);
    // visualViewport covers keyboard and zoom; window resize is its fallback.
    if (visualViewport) visualViewport.addEventListener('resize', onResize);
    else window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, true);
      if (visualViewport) visualViewport.removeEventListener('resize', onResize);
      else window.removeEventListener('resize', onResize);
    };
  }, [open, placePanel, view.jy, view.jm]);

  // Move focus into the portaled panel when it opens. Without this, a picker
  // inside a Modal is unreachable by keyboard: the parent's Tab trap would wrap
  // focus before it ever reaches a dialog appended later in the body.
  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (!panel) return;
    const preferred =
      panel.querySelector<HTMLButtonElement>('button[data-jd][aria-pressed="true"]:not([disabled])') ??
      panel.querySelector<HTMLButtonElement>('button[data-jd]:not([disabled])') ??
      panel.querySelector<HTMLElement>('button:not([disabled]), select, input');
    preferred?.focus();
  }, [open]);

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    if (!triggerRef.current) return;
    const today = todayJalaliParts();
    setView({ jy: selected?.jy ?? today.jy, jm: selected?.jm ?? today.jm });
    placePanel();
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
    // Skip out-of-range days instead of leaving focus stranded when the next
    // cell in that direction is disabled.
    for (let position = index + step; position >= 0 && position < buttons.length; position += step) {
      if (buttons[position].disabled) continue;
      event.preventDefault();
      buttons[position].focus();
      return;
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
        aria-describedby={describedBy}
        aria-invalid={ariaInvalid}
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
                width: anchor.width,
                maxHeight: anchor.maxHeight,
                overflowY: 'auto',
              } as CSSProperties
            }
            className="et-date-panel fixed z-50 rounded-xl border border-slate-200 bg-white p-3 shadow-xl shadow-slate-950/20 dark:border-slate-700 dark:bg-slate-900"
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
                  triggerRef.current?.focus();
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
                    triggerRef.current?.focus();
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
