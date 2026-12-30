import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Info, LoaderCircle, X, type LucideIcon } from 'lucide-react';

/* ------------------------------- Buttons ------------------------------- */

interface BtnProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'dark' | 'ghost' | 'outline' | 'danger' | 'soft';
  size?: 'sm' | 'md' | 'lg';
  icon?: LucideIcon;
  loading?: boolean;
}

export function Btn({ variant = 'primary', size = 'md', icon: Icon, loading, children, className = '', disabled, type = 'button', ...rest }: BtnProps) {
  return (
    <button type={type} className={`btn btn-${variant} btn-${size} ${className}`} disabled={disabled || loading} {...rest}>
      {loading ? <LoaderCircle size={16} className="spin" /> : Icon ? <Icon size={size === 'sm' ? 15 : 17} /> : null}
      {children}
    </button>
  );
}

/* ------------------------------- Badge ------------------------------- */

const TONES: Record<string, string> = {
  ACTIVE: 'green', PUBLISHED: 'green', PRESENT: 'green', PAID: 'green', RESOLVED: 'green', APPROVED: 'blue', GRANTED: 'green',
  PENDING: 'amber', SUBMITTED: 'amber', PARTIAL: 'amber', TRIAL: 'amber', LATE: 'amber', OPEN: 'amber', IN_PROGRESS: 'blue',
  SUSPENDED: 'red', ABSENT: 'red', OVERDUE: 'red', UNPAID: 'red', REJECTED: 'red', REVOKED: 'red', CANCELLED: 'red', URGENT: 'red', HIGH: 'red',
  DRAFT: 'neutral', ARCHIVED: 'neutral', GRADUATED: 'blue', TRANSFERRED: 'neutral', EXCUSED: 'blue', NORMAL: 'neutral', LOW: 'neutral', PAST_DUE: 'red',
  ACTIVE_SUB: 'green',
};

export function Badge({ children, tone, dot }: { children: ReactNode; tone?: string; dot?: boolean }) {
  const key = String(children ?? '');
  const resolved = tone ?? TONES[key] ?? 'neutral';
  return (
    <span className={`badge badge-${resolved}`}>
      {dot && <i className="badge-dot" />}
      {children}
    </span>
  );
}

/* ------------------------------- Toasts ------------------------------- */

type ToastTone = 'success' | 'error' | 'info';
interface ToastItem { id: number; message: string; tone: ToastTone }
const ToastContext = createContext<{ notify: (message: string, tone?: ToastTone) => void } | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const notify = useCallback((message: string, tone: ToastTone = 'success') => {
    const id = Date.now() + Math.random();
    setItems((list) => [...list, { id, message, tone }]);
    setTimeout(() => setItems((list) => list.filter((item) => item.id !== id)), 5200);
  }, []);
  const value = useMemo(() => ({ notify }), [notify]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-stack" aria-live="polite">
        {items.map((item) => (
          <div key={item.id} className={`toast toast-${item.tone}`}>
            {item.tone === 'success' ? <CheckCircle2 size={18} /> : item.tone === 'error' ? <AlertCircle size={18} /> : <Info size={18} />}
            <span>{item.message}</span>
            <button aria-label="Dismiss" onClick={() => setItems((list) => list.filter((x) => x.id !== item.id))}><X size={14} /></button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used inside ToastProvider');
  return context;
}

/* ------------------------------- Fields ------------------------------- */

export function Field({ label, error, hint, required, children, className = '' }: { label?: string; error?: string | null; hint?: string; required?: boolean; children: ReactNode; className?: string }) {
  return (
    <label className={`field ${className}`}>
      {label && <span className="field-label">{label}{required && <em>*</em>}</span>}
      {children}
      {hint && !error && <span className="field-hint">{hint}</span>}
      {error && <span className="field-error">{error}</span>}
    </label>
  );
}

/* ------------------------------- Modal ------------------------------- */

export function Modal({ open, title, subtitle, onClose, children, footer, size = 'md' }: { open: boolean; title: string; subtitle?: string; onClose: () => void; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl' }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className={`modal modal-${size}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <div><h3>{title}</h3>{subtitle && <p>{subtitle}</p>}</div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

/* ------------------------------- Page building blocks ------------------------------- */

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`card ${className}`}>{children}</div>;
}

export function PageHeader({ eyebrow, title, subtitle, actions }: { eyebrow?: string; title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="page-header">
      <div>
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export function StatCard({ label, value, hint, icon: Icon, tone = 'lime', trend }: { label: string; value: ReactNode; hint?: string; icon?: LucideIcon; tone?: 'lime' | 'navy' | 'sky' | 'rose' | 'amber'; trend?: string }) {
  return (
    <div className="stat-card">
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        {Icon && <span className={`stat-icon tone-${tone}`}><Icon size={18} /></span>}
      </div>
      <div className="stat-value">{value}</div>
      <div className="stat-foot">{trend && <span className="trend">{trend}</span>}{hint && <span>{hint}</span>}</div>
    </div>
  );
}

export function EmptyState({ icon: Icon, title, text, action }: { icon: LucideIcon; title: string; text: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon"><Icon size={24} /></div>
      <h3>{title}</h3>
      <p>{text}</p>
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return <div className="spinner-block"><LoaderCircle className="spin" size={24} /><span>{label}</span></div>;
}

export function Tabs({ items, active, onChange }: { items: { key: string; label: string; count?: number }[]; active: string; onChange: (key: string) => void }) {
  return (
    <div className="tabs" role="tablist">
      {items.map((item) => (
        <button key={item.key} role="tab" aria-selected={active === item.key} className={active === item.key ? 'active' : ''} onClick={() => onChange(item.key)}>
          {item.label}{item.count !== undefined && <span>{item.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'error' | 'success'; children: ReactNode }) {
  return <div className={`notice notice-${tone}`}>{children}</div>;
}

export function Avatar({ first, last, size = 'md', src }: { first?: string; last?: string; size?: 'sm' | 'md' | 'lg'; src?: string | null }) {
  const initials = `${first?.[0] ?? ''}${last?.[0] ?? ''}`.toUpperCase() || 'T';
  return src ? <img className={`avatar avatar-${size}`} src={src} alt={`${first ?? ''} ${last ?? ''}`} /> : <span className={`avatar avatar-${size}`}>{initials}</span>;
}

export function PageLoading() {
  return <div className="page-loading"><LoaderCircle className="spin" size={28} /><p>Loading your workspace...</p></div>;
}
