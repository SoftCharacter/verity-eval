import React, { useEffect, useState } from 'react';
import { RotateCcw, Code2, ScrollText, Download, Lock, ArrowRight } from 'lucide-react';
import { apiFetch, formatDateTime } from '../api';
import { Badge, Button, Drawer, SegmentedControl } from '../components/ui';

export function AuditLogsPage({ onOpenTask }: { onOpenTask?: (taskId: string) => void }) {
  const [actor, setActor] = useState('all');
  const [action, setAction] = useState('all');
  const [resource, setResource] = useState('all');
  const [range, setRange] = useState<'all' | 'today' | '7d' | '30d' | 'custom'>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [data, setData] = useState<any>(null);
  const [inspectLog, setInspectLog] = useState<any>(null);
  const [diffTab, setDiffTab] = useState<'diff' | 'before' | 'after'>('diff');

  const load = async () => {
    const qs = new URLSearchParams({ actor, action, resource, range, startDate, endDate });
    const res = await apiFetch<any>(`/admin/audit-logs?${qs.toString()}`);
    setData(res);
  };

  useEffect(() => { load(); }, [actor, action, resource, range, startDate, endDate]);

  const summary = data?.summary || {};
  const items: any[] = data?.items || [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight">审计日志</h1>
          <p className="text-[13px] text-[var(--text-secondary)] mt-1">
            追踪平台全部关键写入与安全管控操作，满足合规溯源审计要求
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Badge tone="green"><Lock className="w-3 h-3" />只读 · 不可篡改</Badge>
          <Button
            variant="secondary"
            size="sm"
            onClick={async () => {
              const resp = await fetch('/api/v1/admin/audit-logs/export');
              const blob = await resp.blob();
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `verity_audit_logs_${new Date().toISOString().slice(0, 10)}.csv`;
              document.body.appendChild(a);
              a.click();
              a.remove();
              URL.revokeObjectURL(url);
            }}
          >
            <Download className="w-3.5 h-3.5" />
            导出 CSV（最多 1000 条）
          </Button>
        </div>
      </div>

      {/* Live Summary */}
      <div className="apple-card px-5 py-3.5 flex flex-wrap items-center gap-6 text-[13px]">
        <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
          <ScrollText className="w-4 h-4 text-[var(--text-tertiary)]" />
          今日操作 <strong className="text-[var(--text-primary)] tabular-nums">{summary.todayTotal ?? 0}</strong>
        </span>
        <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
          <span className="w-2 h-2 rounded-full bg-[var(--green)]" />
          创建 <strong className="text-[var(--green)] tabular-nums">{summary.creates ?? 0}</strong>
        </span>
        <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
          <span className="w-2 h-2 rounded-full bg-[var(--accent)]" />
          更新 <strong className="text-[var(--accent)] tabular-nums">{summary.updates ?? 0}</strong>
        </span>
        <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
          <span className="w-2 h-2 rounded-full bg-[var(--red)]" />
          删除 <strong className="text-[var(--red)] tabular-nums">{summary.deletes ?? 0}</strong>
        </span>
      </div>

      {/* Filters */}
      <div className="apple-card p-3.5 space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <select className="apple-input !w-36" value={actor} onChange={(e) => setActor(e.target.value)}>
            <option value="all">全部操作人</option>
            {(data?.actors || []).map((a: string) => <option key={a} value={a}>{a}</option>)}
          </select>
          <select className="apple-input !w-44" value={action} onChange={(e) => setAction(e.target.value)}>
            <option value="all">全部操作</option>
            {(data?.actions || []).map((a: string) => <option key={a} value={a}>{a}</option>)}
          </select>
          <select className="apple-input !w-36" value={resource} onChange={(e) => setResource(e.target.value)}>
            <option value="all">全部资源</option>
            {(data?.resources || []).map((r: string) => <option key={r} value={r}>{r}</option>)}
          </select>
          <Button variant="ghost" size="sm" onClick={() => { setActor('all'); setAction('all'); setResource('all'); setRange('all'); setStartDate(''); setEndDate(''); }}>
            <RotateCcw className="w-3.5 h-3.5" />重置
          </Button>
          <div className="ml-auto">
            <SegmentedControl
              size="xs"
              value={range}
              onChange={setRange}
              options={[
                { value: 'all', label: '全部' },
                { value: 'today', label: '今天' },
                { value: '7d', label: '近 7 天' },
                { value: '30d', label: '近 30 天' },
                { value: 'custom', label: '自定义' },
              ]}
            />
          </div>
        </div>
        {range === 'custom' && (
          <div className="pt-2.5 border-t border-[var(--border-hairline)] flex flex-wrap items-center gap-2.5 text-[12.5px]">
            <span className="text-[var(--text-tertiary)]">自定义区间：</span>
            <input type="date" className="apple-input !w-40" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            <span className="text-[var(--text-tertiary)]">至</span>
            <input type="date" className="apple-input !w-40" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </div>
        )}
      </div>

      {/* Audit Table */}
      <div className="apple-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] text-[12px] text-[var(--text-tertiary)] bg-[var(--bg-surface-secondary)]">
                <th className="py-3 px-5 font-medium">时间</th>
                <th className="py-3 px-4 font-medium">操作人</th>
                <th className="py-3 px-4 font-medium">操作</th>
                <th className="py-3 px-4 font-medium">资源</th>
                <th className="py-3 px-4 font-medium">请求接口</th>
                <th className="py-3 px-4 font-medium">客户端 IP</th>
                <th className="py-3 px-5 font-medium text-right">详情</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)] text-[13px]">
              {items.map((l) => (
                <tr key={l.id} onClick={() => setInspectLog(l)} className="hover:bg-[var(--bg-surface-secondary)] transition cursor-pointer">
                  <td className="py-3 px-5 tabular-nums text-[12.5px] text-[var(--text-secondary)] whitespace-nowrap">
                    {formatDateTime(l.created_at)}
                  </td>
                  <td className="py-3 px-4 font-medium whitespace-nowrap">{l.actor}</td>
                  <td className="py-3 px-4">
                    <Badge tone={l.method === 'DELETE' ? 'red' : l.method === 'PUT' ? 'amber' : 'blue'}>
                      {l.action_label}
                    </Badge>
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-1.5">
                      <Badge tone="neutral">{l.resource_type}</Badge>
                      <span className="truncate max-w-[200px]">{l.resource_name || l.resource_id}</span>
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono text-[12px] text-[var(--text-secondary)]">
                    <Badge tone={l.method === 'DELETE' ? 'red' : l.method === 'PUT' ? 'amber' : 'green'} className="mr-1.5">
                      {l.method}
                    </Badge>
                    <span className="truncate">{l.path}</span>
                  </td>
                  <td className="py-3 px-4 font-mono text-[12px] text-[var(--text-tertiary)]">{l.client_ip}</td>
                  <td className="py-3 px-5 text-right">
                    <Code2 className="w-4 h-4 inline text-[var(--text-tertiary)]" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Audit Diff Detail Drawer */}
      <Drawer
        open={Boolean(inspectLog)}
        onClose={() => setInspectLog(null)}
        title="变更对比与审计详情"
        width="max-w-xl"
      >
        {inspectLog && (
          <div className="space-y-4 text-[13px]">
            <div className="p-4 rounded-2xl bg-[var(--bg-surface-secondary)] space-y-2">
              <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">时间</span><span className="tabular-nums">{formatDateTime(inspectLog.created_at)}</span></div>
              <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">操作人</span><span className="font-medium">{inspectLog.actor}</span></div>
              <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">动作</span><span>{inspectLog.action_label} ({inspectLog.action})</span></div>
              <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">资源</span><span>{inspectLog.resource_type} · {inspectLog.resource_name}</span></div>
              <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">接口</span><span className="font-mono text-[12px]">{inspectLog.method} {inspectLog.path}</span></div>
              <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">IP</span><span className="font-mono">{inspectLog.client_ip}</span></div>
            </div>

            {inspectLog.resource_type === 'task' && inspectLog.resource_id && onOpenTask && (
              <Button
                variant="soft"
                size="sm"
                onClick={() => {
                  const tid = inspectLog.resource_id;
                  setInspectLog(null);
                  onOpenTask(tid);
                }}
              >
                查看相关评测任务 <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            )}

            <SegmentedControl
              size="xs"
              value={diffTab}
              onChange={setDiffTab}
              options={[
                { value: 'diff', label: '对比视图' },
                { value: 'before', label: '变更前' },
                { value: 'after', label: '变更后' },
              ]}
            />

            {diffTab === 'diff' && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="text-[11.5px] font-semibold text-[var(--text-tertiary)] mb-1">变更前 (BEFORE)</div>
                  <pre className="p-3 rounded-xl bg-[var(--bg-surface-secondary)] font-mono text-[11.5px] overflow-x-auto min-h-[100px]">
                    {inspectLog.before_json ? JSON.stringify(JSON.parse(inspectLog.before_json), null, 2) : '（无变更前快照）'}
                  </pre>
                </div>
                <div>
                  <div className="text-[11.5px] font-semibold text-[var(--text-tertiary)] mb-1">变更后 (AFTER / DETAIL)</div>
                  <pre className="p-3 rounded-xl bg-[var(--bg-surface-secondary)] font-mono text-[11.5px] overflow-x-auto min-h-[100px]">
                    {inspectLog.after_json
                      ? JSON.stringify(JSON.parse(inspectLog.after_json), null, 2)
                      : JSON.stringify(JSON.parse(inspectLog.detail_json || '{}'), null, 2)}
                  </pre>
                </div>
              </div>
            )}
            {diffTab === 'before' && (
              <pre className="p-3.5 rounded-2xl bg-[var(--bg-surface-secondary)] font-mono text-[12px] overflow-x-auto">
                {inspectLog.before_json ? JSON.stringify(JSON.parse(inspectLog.before_json), null, 2) : '（无变更前快照）'}
              </pre>
            )}
            {diffTab === 'after' && (
              <pre className="p-3.5 rounded-2xl bg-[var(--bg-surface-secondary)] font-mono text-[12px] overflow-x-auto">
                {inspectLog.after_json
                  ? JSON.stringify(JSON.parse(inspectLog.after_json), null, 2)
                  : JSON.stringify(JSON.parse(inspectLog.detail_json || '{}'), null, 2)}
              </pre>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
}
