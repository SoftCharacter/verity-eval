let currentActor = localStorage.getItem('verity_actor') || 'linhan';

export function setCurrentActor(username: string) {
  currentActor = username;
  localStorage.setItem('verity_actor', username);
}

export function getCurrentActor(): string {
  return currentActor;
}

export async function apiFetch<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers || {});
  headers.set('X-Verity-User', currentActor);
  if (!(init.body instanceof FormData) && !headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }

  const resp = await fetch(`/api/v1${path}`, { ...init, headers });
  if (!resp.ok) {
    let msg = `请求失败 (${resp.status})`;
    try {
      const err = await resp.json();
      if (err?.error) msg = err.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  const ct = resp.headers.get('content-type') || '';
  if (ct.includes('application/json')) return resp.json();
  return (await resp.text()) as unknown as T;
}

export function formatRelativeTime(iso?: string | null): string {
  if (!iso) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `大约 ${Math.floor(diffSec / 3600)} 小时前`;
  if (diffSec < 86400 * 30) return `${Math.floor(diffSec / 86400)} 天前`;
  return `大约 ${Math.floor(diffSec / (86400 * 30))} 个月前`;
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function formatShortDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatDuration(startIso?: string | null, endIso?: string | null): string {
  if (!startIso) return '—';
  const s = new Date(startIso).getTime();
  const e = endIso ? new Date(endIso).getTime() : Date.now();
  const sec = Math.max(0, Math.floor((e - s) / 1000));
  const m = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

// Lightweight global toast pub-sub
export type ToastKind = 'success' | 'error' | 'info';
export interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}
type Listener = (t: ToastItem) => void;
const toastListeners = new Set<Listener>();
let toastSeq = 1;

export function notify(message: string, kind: ToastKind = 'success') {
  const item: ToastItem = { id: toastSeq++, kind, message };
  toastListeners.forEach((fn) => fn(item));
}

export function subscribeToasts(fn: Listener) {
  toastListeners.add(fn);
  return () => { toastListeners.delete(fn); };
}

export async function downloadTaskReport(taskId: string, fallbackBaseName: string) {
  const resp = await fetch(`/api/v1/tasks/${taskId}/export`, {
    headers: { 'X-Verity-User': currentActor },
  });
  if (!resp.ok) {
    let msg = '导出评测报告失败';
    try {
      const err = await resp.json();
      if (err?.error) msg = err.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  const exportType = resp.headers.get('X-Verity-Export-Type') || (resp.headers.get('Content-Type')?.includes('zip') ? 'zip' : 'xlsx');
  const mediaCount = Number(resp.headers.get('X-Verity-Media-Count') || 0);
  const rawHeaderName = resp.headers.get('X-Verity-Export-Filename');
  let filename = rawHeaderName ? decodeURIComponent(rawHeaderName) : '';
  if (!filename) {
    const cd = resp.headers.get('Content-Disposition') || '';
    const m = cd.match(/filename\*=UTF-8''([^;]+)/i);
    filename = m ? decodeURIComponent(m[1]) : `${fallbackBaseName}.${exportType}`;
  }

  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);

  if (exportType === 'zip') {
    notify(`已导出评测报告与 ${mediaCount} 个多模态媒体文件 (.zip)，解压后可在 Excel 中直接点击相对路径查看原图/视频`);
  } else {
    notify('8-Sheet 评测报告 (.xlsx) 已开始下载');
  }
}
