import React, { useEffect, useState } from 'react';
import {
  UserPlus,
  ShieldCheck,
  Search,
  RotateCcw,
  Edit3,
  Power,
  KeyRound,
  Shield,
  Users as UsersIcon,
  Copy,
  Unlink,
} from 'lucide-react';
import { apiFetch, formatRelativeTime, notify } from '../api';
import { Badge, Button, Modal } from '../components/ui';

export function UsersPage({
  currentUsername,
  onGoPermissions,
}: {
  currentUsername?: string;
  onGoPermissions: (userId?: string) => void;
}) {
  const [q, setQ] = useState('');
  const [role, setRole] = useState('all');
  const [status, setStatus] = useState('all');
  const [summary, setSummary] = useState<any>({});
  const [items, setItems] = useState<any[]>([]);

  // Create Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [uName, setUName] = useState('');
  const [uDisplay, setUDisplay] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uRole, setURole] = useState<'user' | 'admin'>('user');
  const [uPass, setUPass] = useState('');
  const [createdSecret, setCreatedSecret] = useState<{ username: string; password: string } | null>(null);

  // Edit Modal
  const [editing, setEditing] = useState<any>(null);
  const [eDisplay, setEDisplay] = useState('');
  const [eEmail, setEEmail] = useState('');
  const [eRole, setERole] = useState<'user' | 'admin'>('user');

  const load = async () => {
    const qs = new URLSearchParams({ q, role, status });
    const res = await apiFetch<any>(`/admin/users?${qs.toString()}`);
    setSummary(res.summary || {});
    setItems(res.items || []);
  };

  useEffect(() => { load(); }, [q, role, status]);

  const handleCreate = async () => {
    try {
      const res = await apiFetch<any>('/admin/users', {
        method: 'POST',
        body: JSON.stringify({ username: uName, displayName: uDisplay, email: uEmail, role: uRole, password: uPass }),
      });
      setCreatedSecret({ username: res.username, password: res.initialPassword });
      setCreateOpen(false);
      setUName(''); setUDisplay(''); setUEmail(''); setUPass('');
      notify(`账号「${res.username}」创建成功`);
      load();
    } catch (e: any) {
      notify(e.message, 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight">用户管理</h1>
          <p className="text-[13px] text-[var(--text-secondary)] mt-1">管理平台账号、角色与启用状态</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => onGoPermissions()}>
            <ShieldCheck className="w-3.5 h-3.5" />
            前往权限矩阵
          </Button>
          <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
            <UserPlus className="w-3.5 h-3.5" />
            创建账号
          </Button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="apple-card px-5 py-3.5 flex flex-wrap items-center gap-6 text-[13px]">
        <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
          <UsersIcon className="w-4 h-4 text-[var(--text-tertiary)]" />
          全部用户 <strong className="text-[var(--text-primary)] tabular-nums">{summary.total ?? 0}</strong>
        </span>
        <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
          <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
          管理员 <strong className="text-[var(--accent)] tabular-nums">{summary.admins ?? 0}</strong>
        </span>
        <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
          <span className="w-2 h-2 rounded-full bg-[var(--green)]" />
          已启用 <strong className="text-[var(--green)] tabular-nums">{summary.enabled ?? 0}</strong>
        </span>
      </div>

      {/* Filter Bar */}
      <div className="apple-card p-3 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input className="apple-input !pl-8" placeholder="搜索用户名 / 邮箱…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className="apple-input !w-32" value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="all">全部角色</option>
          <option value="admin">管理员</option>
          <option value="user">普通用户</option>
        </select>
        <select className="apple-input !w-32" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="all">全部状态</option>
          <option value="enabled">已启用</option>
          <option value="disabled">已停用</option>
        </select>
        <Button variant="ghost" size="sm" onClick={() => { setQ(''); setRole('all'); setStatus('all'); }}>
          <RotateCcw className="w-3.5 h-3.5" />重置
        </Button>
      </div>

      {/* Users Table */}
      <div className="apple-card overflow-hidden">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[var(--border-hairline)] text-[12px] text-[var(--text-tertiary)] bg-[var(--bg-surface-secondary)]">
              <th className="py-3 px-5 font-medium">用户</th>
              <th className="py-3 px-4 font-medium">角色</th>
              <th className="py-3 px-4 font-medium">状态</th>
              <th className="py-3 px-4 font-medium">最后登录</th>
              <th className="py-3 px-4 font-medium">创建时间</th>
              <th className="py-3 px-5 font-medium text-right">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-hairline)] text-[13.5px]">
            {items.map((u) => (
              <tr key={u.id} className="hover:bg-[var(--bg-surface-secondary)] transition">
                <td className="py-3.5 px-5">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#0071E3] to-[#5856D6] text-white text-[12.5px] font-semibold flex items-center justify-center shrink-0">
                      {(u.display_name || u.username).slice(0, 1)}
                    </div>
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium">{u.display_name}</span>
                        {u.username === currentUsername && <Badge tone="blue">我</Badge>}
                        <Badge tone={u.auth_type === 'sso' ? 'neutral' : 'green'}>{u.auth_type === 'sso' ? 'SSO' : '密码'}</Badge>
                      </div>
                      <div className="text-[12px] text-[var(--text-tertiary)]">
                        {u.username} {u.email ? `· ${u.email}` : ''}
                      </div>
                    </div>
                  </div>
                </td>
                <td className="py-3.5 px-4">
                  {u.role === 'admin' ? <Badge tone="blue"><ShieldCheck className="w-3 h-3" />管理员</Badge> : <Badge tone="neutral">普通用户</Badge>}
                </td>
                <td className="py-3.5 px-4">
                  <Badge tone={u.enabled ? 'green' : 'red'}>{u.enabled ? '● 已启用' : '● 已停用'}</Badge>
                </td>
                <td className="py-3.5 px-4 text-[12.5px] text-[var(--text-secondary)]">{formatRelativeTime(u.last_login_at)}</td>
                <td className="py-3.5 px-4 text-[12.5px] text-[var(--text-tertiary)]">{formatRelativeTime(u.created_at)}</td>
                <td className="py-3.5 px-5 text-right whitespace-nowrap">
                  <div className="inline-flex items-center gap-1">
                    <button
                      title="编辑信息与角色"
                      onClick={() => { setEditing(u); setEDisplay(u.display_name); setEEmail(u.email || ''); setERole(u.role); }}
                      className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-control)] cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      title={u.enabled ? '停用账号' : '启用账号'}
                      onClick={async () => {
                        await apiFetch(`/admin/users/${u.id}`, { method: 'PUT', body: JSON.stringify({ enabled: !u.enabled }) });
                        notify(u.enabled ? `已停用 ${u.username}` : `已启用 ${u.username}`, 'info');
                        load();
                      }}
                      className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-control)] cursor-pointer"
                    >
                      <Power className="w-3.5 h-3.5" />
                    </button>
                    <button
                      title="重置密码"
                      onClick={async () => {
                        if (!confirm(`确定重置「${u.username}」的登录密码？`)) return;
                        const r = await apiFetch<any>(`/admin/users/${u.id}/reset-password`, { method: 'POST' });
                        setCreatedSecret({ username: u.username, password: r.newPassword });
                      }}
                      className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-control)] cursor-pointer"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                    </button>
                    {u.auth_type === 'sso' && (
                      <button
                        title="解绑 SSO"
                        onClick={async () => {
                          if (!confirm(`确定为「${u.username}」解绑企业 SSO 并转为本地密码登录？`)) return;
                          await apiFetch(`/admin/users/${u.id}/unbind-sso`, { method: 'POST' });
                          notify(`已为 ${u.username} 解绑 SSO`, 'info');
                          load();
                        }}
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--amber-soft)] hover:text-[var(--amber)] cursor-pointer"
                      >
                        <Unlink className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      title="配置细粒度权限"
                      onClick={() => onGoPermissions(u.id)}
                      className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] cursor-pointer"
                    >
                      <Shield className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Create User Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="创建账号"
        subtitle="本地账号由管理员创建；初始密码留空将自动生成高强度随机密码"
        width="max-w-md"
        footer={
          <>
            <span />
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setCreateOpen(false)}>取消</Button>
              <Button variant="primary" onClick={handleCreate}>创建账号</Button>
            </div>
          </>
        }
      >
        <div className="space-y-3.5">
          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">用户名 *</label>
            <input className="apple-input" placeholder="3–32 位字母 / 数字 / _.-" value={uName} onChange={(e) => setUName(e.target.value)} />
          </div>
          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">显示名</label>
            <input className="apple-input" placeholder="如：张明" value={uDisplay} onChange={(e) => setUDisplay(e.target.value)} />
          </div>
          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">邮箱</label>
            <input className="apple-input" placeholder="可用于登录与 SSO 关联" value={uEmail} onChange={(e) => setUEmail(e.target.value)} />
          </div>
          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1.5">角色</label>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { id: 'user', label: '普通用户' },
                { id: 'admin', label: '管理员' },
              ].map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setURole(r.id as any)}
                  className={`py-2.5 rounded-xl border text-[13px] font-medium cursor-pointer transition ${
                    uRole === r.id ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]' : 'border-[var(--border-hairline)]'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">初始密码</label>
            <input className="apple-input" placeholder="留空自动生成（仅展示一次）" value={uPass} onChange={(e) => setUPass(e.target.value)} />
          </div>
        </div>
      </Modal>

      {/* Edit User Modal */}
      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={`编辑账号 · ${editing?.username}`}
        width="max-w-md"
        footer={
          <>
            <span />
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setEditing(null)}>取消</Button>
              <Button
                variant="primary"
                onClick={async () => {
                  await apiFetch(`/admin/users/${editing.id}`, {
                    method: 'PUT',
                    body: JSON.stringify({ displayName: eDisplay, email: eEmail, role: eRole }),
                  });
                  setEditing(null);
                  notify('用户信息已更新');
                  load();
                }}
              >
                保存
              </Button>
            </div>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="block text-[12.5px] text-[var(--text-secondary)] mb-1">显示名</label>
            <input className="apple-input" value={eDisplay} onChange={(e) => setEDisplay(e.target.value)} />
          </div>
          <div>
            <label className="block text-[12.5px] text-[var(--text-secondary)] mb-1">邮箱</label>
            <input className="apple-input" value={eEmail} onChange={(e) => setEEmail(e.target.value)} />
          </div>
          <div>
            <label className="block text-[12.5px] text-[var(--text-secondary)] mb-1">角色</label>
            <select className="apple-input" value={eRole} onChange={(e) => setERole(e.target.value as any)}>
              <option value="user">普通用户</option>
              <option value="admin">管理员</option>
            </select>
          </div>
        </div>
      </Modal>

      {/* One-time Password Reveal Modal */}
      <Modal
        open={Boolean(createdSecret)}
        onClose={() => setCreatedSecret(null)}
        title="一次性登录凭证"
        subtitle="请立即复制保存，关闭后将不再明文展示"
        width="max-w-sm"
      >
        {createdSecret && (
          <div className="space-y-3">
            <div className="p-4 rounded-2xl bg-[var(--bg-surface-secondary)] font-mono text-[13px] space-y-1.5">
              <div>账号：<strong>{createdSecret.username}</strong></div>
              <div>密码：<strong className="text-[var(--accent)]">{createdSecret.password}</strong></div>
            </div>
            <Button
              variant="primary"
              className="w-full"
              onClick={() => {
                navigator.clipboard.writeText(`账号: ${createdSecret.username}\n密码: ${createdSecret.password}`);
                notify('账号密码已复制到剪贴板');
              }}
            >
              <Copy className="w-3.5 h-3.5" />
              复制凭证
            </Button>
          </div>
        )}
      </Modal>
    </div>
  );
}
