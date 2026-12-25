import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Clock,
  Loader2,
  AlertCircle,
  Ban,
  RefreshCw,
  X,
  Inbox,
  Info,
} from 'lucide-react';
import { subscribeToasts, type ToastItem } from '../api';

export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" className="shrink-0">
      <defs>
        <linearGradient id="verityBrandGrad" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0071E3" />
          <stop offset="100%" stopColor="#5856D6" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8.5" fill="url(#verityBrandGrad)" />
      <path
        d="M9.5 11.8L16 22.4L22.5 11.8"
        stroke="white"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="16" cy="10.2" r="1.7" fill="white" fillOpacity="0.92" />
    </svg>
  );
}

export function Button({
  children,
  variant = 'secondary',
  size = 'md',
  className = '',
  disabled,
  loading,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'soft';
  size?: 'xs' | 'sm' | 'md';
  loading?: boolean;
}) {
  const sizeCls =
    size === 'xs'
      ? 'h-7 px-2.5 text-[12px] rounded-lg gap-1.5'
      : size === 'sm'
        ? 'h-8 px-3 text-[13px] rounded-[10px] gap-1.5'
        : 'h-9 px-4 text-[13.5px] rounded-[11px] gap-2';

  const variantCls =
    variant === 'primary'
      ? 'bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] shadow-[0_1px_2px_rgba(0,113,227,0.3)]'
      : variant === 'danger'
        ? 'bg-[var(--red-soft)] text-[var(--red)] hover:bg-[rgba(255,59,48,0.18)] border border-transparent'
        : variant === 'soft'
          ? 'bg-[var(--accent-soft)] text-[var(--accent)] hover:opacity-90'
          : variant === 'ghost'
            ? 'bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-control)] hover:text-[var(--text-primary)]'
            : 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-secondary)] shadow-[0_1px_2px_rgba(0,0,0,0.03)]';

  return (
    <button
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center font-medium transition-all duration-150 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed select-none whitespace-nowrap ${sizeCls} ${variantCls} ${className}`}
      {...rest}
    >
      {loading && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
      {children}
    </button>
  );
}

export function Badge({
  children,
  tone = 'neutral',
  className = '',
}: {
  children: React.ReactNode;
  tone?: 'neutral' | 'blue' | 'green' | 'amber' | 'red' | 'purple';
  className?: string;
}) {
  const styles: Record<string, string> = {
    neutral: 'bg-[var(--bg-control)] text-[var(--text-secondary)]',
    blue: 'bg-[var(--accent-soft)] text-[var(--accent)]',
    green: 'bg-[var(--green-soft)] text-[var(--green)]',
    amber: 'bg-[var(--amber-soft)] text-[var(--amber)]',
    red: 'bg-[var(--red-soft)] text-[var(--red)]',
    purple: 'bg-[var(--purple-soft)] text-[var(--purple)]',
  };
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11.5px] font-medium leading-tight whitespace-nowrap ${styles[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function TaskStatusBadge({ status }: { status: string }) {
  switch (status) {
    case 'completed':
      return <Badge tone="green"><CheckCircle2 className="w-3 h-3" />已完成</Badge>;
    case 'running':
      return <Badge tone="blue"><Loader2 className="w-3 h-3 animate-spin" />执行中</Badge>;
    case 'retrying':
      return <Badge tone="amber"><RefreshCw className="w-3 h-3 animate-spin" />重试中</Badge>;
    case 'queued':
      return <Badge tone="purple"><Clock className="w-3 h-3" />排队中</Badge>;
    case 'initializing':
      return <Badge tone="blue"><Loader2 className="w-3 h-3 animate-spin" />初始化中</Badge>;
    case 'failed':
      return <Badge tone="red"><XCircle className="w-3 h-3" />失败</Badge>;
    case 'cancelled':
      return <Badge tone="neutral"><Ban className="w-3 h-3" />已取消</Badge>;
    default:
      return <Badge tone="neutral"><Clock className="w-3 h-3" />待启动</Badge>;
  }
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  size = 'sm',
}: {
  options: { value: T; label: React.ReactNode; count?: number }[];
  value: T;
  onChange: (val: T) => void;
  size?: 'xs' | 'sm';
}) {
  return (
    <div className="inline-flex items-center p-0.5 rounded-[11px] bg-[var(--bg-control)] border border-[var(--border-hairline)]">
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`inline-flex items-center gap-1.5 rounded-[9px] font-medium transition-all duration-150 cursor-pointer whitespace-nowrap ${
              size === 'xs' ? 'px-2.5 py-1 text-[12px]' : 'px-3 py-1.5 text-[12.5px]'
            } ${
              active
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {opt.label}
            {opt.count !== undefined && (
              <span className={`tabular-nums text-[11px] ${active ? 'text-[var(--accent)] font-semibold' : 'text-[var(--text-tertiary)]'}`}>
                {opt.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function CircularRing({
  percent,
  size = 120,
  stroke = 9,
  color = 'var(--accent)',
  gradientTo,
  label,
  sublabel,
}: {
  percent: number | null;
  size?: number;
  stroke?: number;
  color?: string;
  gradientTo?: string;
  label?: string;
  sublabel?: string;
}) {
  const val = percent === null || Number.isNaN(percent) ? 0 : Math.max(0, Math.min(100, percent));
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ - (val / 100) * circ;
  const gradId = `ring-${Math.round(size)}-${Math.round(val * 10)}-${color.replace(/[^a-z0-9]/gi, '')}`;

  return (
    <div className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        {gradientTo && (
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor={color} />
              <stop offset="100%" stopColor={gradientTo} />
            </linearGradient>
          </defs>
        )}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--bg-control)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={gradientTo ? `url(#${gradId})` : color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={offset}
          style={{ transition: 'stroke-dashoffset 0.55s cubic-bezier(0.22, 1, 0.36, 1)' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2">
        <span
          className="font-semibold tracking-tight tabular-nums text-[var(--text-primary)]"
          style={{ fontSize: size >= 110 ? 22 : size >= 70 ? 15 : 13 }}
        >
          {label ?? (percent === null ? '—' : `${val.toFixed(1)}%`)}
        </span>
        {sublabel && (
          <span className="text-[11px] text-[var(--text-tertiary)] mt-0.5 leading-none">{sublabel}</span>
        )}
      </div>
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  width = 'max-w-2xl',
  footer,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: string;
  width?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-fade">
      <div className="fixed inset-0 bg-black/32 backdrop-blur-[6px]" onClick={onClose} />
      <div
        className={`relative z-10 w-full ${width} max-h-[90vh] flex flex-col rounded-[22px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] animate-modal overflow-hidden`}
        style={{ boxShadow: 'var(--shadow-float)' }}
      >
        <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-4 border-b border-[var(--border-hairline)]">
          <div>
            <h3 className="text-[17px] font-semibold tracking-tight text-[var(--text-primary)]">{title}</h3>
            {subtitle && <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-control)] hover:text-[var(--text-primary)] transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto apple-scroll px-6 py-5">{children}</div>
        {footer && (
          <div className="px-6 py-4 border-t border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] flex items-center justify-between gap-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function Drawer({
  open,
  onClose,
  title,
  headerExtra,
  width = 'max-w-2xl',
  footer,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  headerExtra?: React.ReactNode;
  width?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end animate-fade">
      <div className="fixed inset-0 bg-black/28 backdrop-blur-[4px]" onClick={onClose} />
      <div
        className={`relative z-10 w-full ${width} h-full flex flex-col bg-[var(--bg-surface)] border-l border-[var(--border-hairline)] animate-drawer`}
        style={{ boxShadow: 'var(--shadow-float)' }}
      >
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-[var(--border-hairline)]">
          <div className="min-w-0 flex-1">
            <div className="text-[17px] font-semibold tracking-tight text-[var(--text-primary)]">{title}</div>
            {headerExtra}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-control)] hover:text-[var(--text-primary)] transition cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto apple-scroll px-6 py-5">{children}</div>
        {footer && (
          <div className="px-6 py-4 border-t border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] flex items-center justify-end gap-2.5">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-12 px-4">
      <div className="w-12 h-12 rounded-2xl bg-[var(--bg-control)] text-[var(--text-tertiary)] flex items-center justify-center mb-3">
        {icon || <Inbox className="w-6 h-6" />}
      </div>
      <div className="text-[14.5px] font-medium text-[var(--text-primary)]">{title}</div>
      {description && <p className="text-[12.5px] text-[var(--text-secondary)] mt-1 max-w-sm">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ToastContainer() {
  const [items, setItems] = useState<ToastItem[]>([]);

  useEffect(() => {
    return subscribeToasts((item) => {
      setItems((prev) => [...prev, item]);
      setTimeout(() => {
        setItems((prev) => prev.filter((x) => x.id !== item.id));
      }, 3600);
    });
  }, []);

  if (items.length === 0) return null;
  return (
    <div className="fixed top-4 right-5 z-[100] flex flex-col gap-2 pointer-events-none">
      {items.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto flex items-center gap-2.5 px-4 py-2.5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[13px] font-medium text-[var(--text-primary)] animate-modal"
          style={{ boxShadow: 'var(--shadow-float)' }}
        >
          {t.kind === 'success' && <CheckCircle2 className="w-4 h-4 text-[var(--green)] shrink-0" />}
          {t.kind === 'error' && <AlertCircle className="w-4 h-4 text-[var(--red)] shrink-0" />}
          {t.kind === 'info' && <Info className="w-4 h-4 text-[var(--accent)] shrink-0" />}
          <span>{t.message}</span>
        </div>
      ))}
    </div>
  );
}
