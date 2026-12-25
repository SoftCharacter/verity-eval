import React, { useEffect, useState } from 'react';
import { ShieldCheck, Save, Trash2, Search, RotateCcw, BookOpen, ChevronDown, ChevronUp } from 'lucide-react';
import { apiFetch, formatRelativeTime, notify } from '../api';
import { Badge, Button } from '../components/ui';

export function PermissionsPage({ initialUserId }: { initialUserId?: string | null }) {
  const [catalog, setCatalog] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<string>(initialUserId || '');
  const [checkedPerms, setCheckedPerms] = useState<Set<string>>(new Set());
  const [ledger, setLedger] = useState<any[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [filterUser, setFilterUser] = useState('all');
  const [filterDomain, setFilterDomain] = useState('all');
  const [saving, setSaving] = useState(false);
  const [showCatalog, setShowCatalog] = useState(false);

  const load = async (uid = selectedUserId) => {
    const qs = new URLSearchParams({
      userId: uid,
      filterUser,
      domain: filterDomain,
    });
    const res = await apiFetch<any>(`/admin/permissions?${qs.toString()}`);
    setCatalog(res.catalog || []);
    setUsers(res.users || []);
    setLedger(res.ledger || []);
    if (!uid && res.users?.length > 0) {
      const firstId = initialUserId || res.users[0].id;
      setSelectedUserId(firstId);
      const r2 = await apiFetch<any>(`/admin/permissions?userId=${firstId}&filterUser=${filterUser}&domain=${filterDomain}`);
      setCheckedPerms(new Set(r2.userPerms || []));
    } else {
      setCheckedPerms(new Set(res.userPerms || []));
    }
  };

  useEffect(() => { load(selectedUserId); }, [selectedUserId, filterUser, filterDomain]);

  const togglePerm = (key: string) => {
    setCheckedPerms((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleRow = (domain: string, actions: { action: string }[]) => {
    const keys = actions.map((a) => `${domain}:${a.action}`);
    const allOn = keys.every((k) => checkedPerms.has(k));
    setCheckedPerms((prev) => {
      const next = new Set(prev);
      for (const k of keys) {
        if (allOn) next.delete(k);
        else next.add(k);
      }
      return next;
    });
  };

  const saveMatrix = async () => {
    if (!selectedUserId) return;
    setSaving(true);
    try {
      await apiFetch(`/admin/permissions/${selectedUserId}`, {
        method: 'PUT',
        body: JSON.stringify({ permissions: Array.from(checkedPerms) }),
      });
      notify('权限矩阵变更已保存并生效');
      load(selectedUserId);
    } finally {
      setSaving(false);
    }
  };

  const selectedUser = users.find((u) => u.id === selectedUserId);
  const filteredUsers = users.filter((u) =>
    !userSearch.trim() ? true : `${u.username} ${u.display_name}`.toLowerCase().includes(userSearch.toLowerCase())
  );
  const totalOps = catalog.reduce((s, d) => s + d.actions.length, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight">权限管理</h1>
          <p className="text-[13px] text-[var(--text-secondary)] mt-1">
            按页面域 × 操作维度为用户分配细粒度 RBAC 权限（{catalog.length} 个页面域 × {totalOps} 项操作）
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => document.getElementById('perm-ledger')?.scrollIntoView({ behavior: 'smooth' })}
          >
            <BookOpen className="w-3.5 h-3.5" />
            权限明细
          </Button>
          <Button variant="primary" size="sm" onClick={saveMatrix} loading={saving}>
            <Save className="w-3.5 h-3.5" />
            保存变更
          </Button>
        </div>
      </div>

      {/* Expandable Permission Catalog */}
      <div className="apple-card overflow-hidden">
        <button
          type="button"
          onClick={() => setShowCatalog((v) => !v)}
          className="w-full px-5 py-3 flex items-center justify-between text-[13px] font-medium hover:bg-[var(--bg-surface-secondary)] transition cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[var(--accent)]" />
            权限目录 · {catalog.length} 个页面域 × {totalOps} 项操作
          </span>
          {showCatalog ? <ChevronUp className="w-4 h-4 text-[var(--text-tertiary)]" /> : <ChevronDown className="w-4 h-4 text-[var(--text-tertiary)]" />}
        </button>
        {showCatalog && (
          <div className="px-5 pb-4 pt-2 border-t border-[var(--border-hairline)] grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[12px]">
            {catalog.map((d) => (
              <div key={d.domain} className="p-3 rounded-xl bg-[var(--bg-surface-secondary)]">
                <div className="font-semibold">{d.label} <span className="font-mono text-[var(--text-tertiary)] font-normal">({d.domain})</span></div>
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {d.actions.map((a: any) => <Badge key={a.action} tone="neutral">{a.action} {a.label}</Badge>)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Master-Detail Matrix */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left User Selector */}
        <div className="apple-card p-3.5 lg:col-span-4 xl:col-span-3 flex flex-col gap-2.5 max-h-[600px]">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              className="apple-input !pl-8"
              placeholder="搜索用户…"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
            />
          </div>
          <div className="flex-1 overflow-y-auto apple-scroll space-y-1">
            {filteredUsers.map((u) => {
              const active = u.id === selectedUserId;
              return (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => setSelectedUserId(u.id)}
                  className={`w-full flex items-center justify-between gap-2.5 p-2.5 rounded-xl text-left transition cursor-pointer ${
                    active ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'hover:bg-[var(--bg-control)]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#0071E3] to-[#5856D6] text-white text-[12px] font-semibold flex items-center justify-center shrink-0">
                      {(u.display_name || u.username).slice(0, 1)}
                    </div>
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-medium truncate">{u.display_name}</div>
                      <div className="text-[11.5px] text-[var(--text-tertiary)] truncate">{u.username}</div>
                    </div>
                  </div>
                  {u.role === 'admin' && <ShieldCheck className="w-4 h-4 text-[var(--accent)] shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Permission Matrix */}
        <div className="apple-card p-5 lg:col-span-8 xl:col-span-9 space-y-4">
          {selectedUser && (
            <div className="flex items-center justify-between pb-3.5 border-b border-[var(--border-hairline)]">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#0071E3] to-[#5856D6] text-white font-semibold flex items-center justify-center">
                  {(selectedUser.display_name || selectedUser.username).slice(0, 1)}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[15px] font-semibold">{selectedUser.display_name}</span>
                    <Badge tone={selectedUser.role === 'admin' ? 'blue' : 'neutral'}>
                      {selectedUser.role === 'admin' ? '管理员' : '普通用户'}
                    </Badge>
                  </div>
                  <div className="text-[12px] text-[var(--text-tertiary)]">{selectedUser.username} · 已勾选 {checkedPerms.size} / {totalOps} 项</div>
                </div>
              </div>
            </div>
          )}

          <div className="space-y-2.5">
            {catalog.map((dom) => {
              const allOn = dom.actions.every((a: any) => checkedPerms.has(`${dom.domain}:${a.action}`));
              return (
                <div key={dom.domain} className="p-4 rounded-2xl bg-[var(--bg-surface-secondary)] border border-[var(--border-hairline)] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-[13.5px] font-semibold">{dom.label}</span>
                      <span className="text-[11.5px] font-mono text-[var(--text-tertiary)]">{dom.domain}</span>
                    </div>
                    <label className="inline-flex items-center gap-2 text-[12px] text-[var(--text-secondary)] cursor-pointer">
                      <span>整行</span>
                      <input
                        type="checkbox"
                        checked={allOn}
                        onChange={() => toggleRow(dom.domain, dom.actions)}
                        className="w-4 h-4 accent-[var(--accent)]"
                      />
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {dom.actions.map((act: any) => {
                      const key = `${dom.domain}:${act.action}`;
                      const checked = checkedPerms.has(key);
                      return (
                        <label
                          key={key}
                          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-[12.5px] cursor-pointer transition ${
                            checked
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                              : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                          }`}
                        >
                          <input type="checkbox" checked={checked} onChange={() => togglePerm(key)} className="accent-[var(--accent)]" />
                          <span>{act.action} {act.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between pt-2 text-[12px] text-[var(--text-tertiary)]">
            <span>保存将覆盖该用户全部权限，未勾选的权限将被移除</span>
            <Button variant="primary" size="sm" onClick={saveMatrix} loading={saving}>
              <Save className="w-3.5 h-3.5" />
              保存变更
            </Button>
          </div>
        </div>
      </div>

      {/* Permission Ledger Table */}
      <div id="perm-ledger" className="space-y-3">
        <div>
          <h2 className="text-[16px] font-semibold">权限明细</h2>
          <p className="text-[12.5px] text-[var(--text-tertiary)]">全部用户已授予权限的审计流水，支持按人/按域检索与单条撤销</p>
        </div>
        <div className="apple-card p-3 flex flex-wrap items-center gap-2.5">
          <select className="apple-input !w-44" value={filterUser} onChange={(e) => setFilterUser(e.target.value)}>
            <option value="all">全部用户</option>
            {users.map((u) => <option key={u.id} value={u.id}>{u.display_name} ({u.username})</option>)}
          </select>
          <select className="apple-input !w-44" value={filterDomain} onChange={(e) => setFilterDomain(e.target.value)}>
            <option value="all">全部页面域</option>
            {catalog.map((d) => <option key={d.domain} value={d.domain}>{d.label} ({d.domain})</option>)}
          </select>
          <Button variant="ghost" size="sm" onClick={() => { setFilterUser('all'); setFilterDomain('all'); }}>
            <RotateCcw className="w-3.5 h-3.5" />重置
          </Button>
        </div>

        <div className="apple-card overflow-hidden">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] text-[12px] text-[var(--text-tertiary)] bg-[var(--bg-surface-secondary)]">
                <th className="py-2.5 px-5 font-medium">用户</th>
                <th className="py-2.5 px-4 font-medium">权限</th>
                <th className="py-2.5 px-4 font-medium">权限描述</th>
                <th className="py-2.5 px-4 font-medium">授予人</th>
                <th className="py-2.5 px-4 font-medium">授予时间</th>
                <th className="py-2.5 px-5 font-medium text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)] text-[13px]">
              {ledger.slice(0, 40).map((row) => (
                <tr key={row.id} className="hover:bg-[var(--bg-surface-secondary)]">
                  <td className="py-2.5 px-5 font-medium">{row.display_name} <span className="text-[var(--text-tertiary)] font-normal">({row.username})</span></td>
                  <td className="py-2.5 px-4">
                    <Badge tone={row.action === 'delete' ? 'red' : row.action === 'create' ? 'green' : 'blue'}>
                      {row.domain} : {row.action}
                    </Badge>
                  </td>
                  <td className="py-2.5 px-4 text-[var(--text-secondary)]">可在 {row.domain} 页面执行 {row.action} 操作</td>
                  <td className="py-2.5 px-4 text-[var(--text-secondary)]">{row.granted_by}</td>
                  <td className="py-2.5 px-4 text-[var(--text-tertiary)]">{formatRelativeTime(row.granted_at)}</td>
                  <td className="py-2.5 px-5 text-right">
                    <button
                      title="撤销权限"
                      onClick={async () => {
                        await apiFetch(`/admin/permissions/entry/${row.id}`, { method: 'DELETE' });
                        notify('已撤销该条权限', 'info');
                        load(selectedUserId);
                      }}
                      className="text-[var(--text-tertiary)] hover:text-[var(--red)] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
