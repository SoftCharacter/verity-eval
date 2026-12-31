import React, { useEffect, useState } from 'react';
import {
  Plus,
  Search,
  RotateCcw,
  Eye,
  Play,
  Square,
  Copy,
  RefreshCw,
  Trash2,
  Download,
  SlidersHorizontal,
  FileText,
} from 'lucide-react';
import { apiFetch, downloadTaskReport, formatRelativeTime, notify } from '../api';
import { Button, EmptyState, Modal, TaskStatusBadge } from '../components/ui';
import {
  PendingFallbackAction,
  runWithTemplatePreflight,
  TemplatePreflightModal,
} from '../components/TemplatePreflightModal';

const STATUS_TABS = [
  { key: 'all', label: '全部' },
  { key: 'initializing', label: '初始化中' },
  { key: 'pending', label: '待启动' },
  { key: 'queued', label: '排队中' },
  { key: 'running', label: '执行中' },
  { key: 'retrying', label: '重试中' },
  { key: 'completed', label: '已完成' },
  { key: 'failed', label: '失败' },
  { key: 'cancelled', label: '已取消' },
];

export function TasksPage({
  onOpenDetail,
  onCreateTask,
  refreshKey,
}: {
  onOpenDetail: (id: string) => void;
  onCreateTask: () => void;
  refreshKey: number;
}) {
  const [status, setStatus] = useState('all');
  const [q, setQ] = useState('');
  const [projectCode, setProjectCode] = useState('');
  const [exactTaskId, setExactTaskId] = useState('');
  const [region, setRegion] = useState('all');
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Word Report Export Modal
  const [wordTask, setWordTask] = useState<any>(null);
  const [wordForm, setWordForm] = useState({ systemName: '', clientOrg: '', reportNumber: '', reportDate: new Date().toISOString().slice(0, 10) });
  const [exportingWord, setExportingWord] = useState(false);

  const [counts, setCounts] = useState<Record<string, number>>({});
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [pendingFallback, setPendingFallback] = useState<PendingFallbackAction | null>(null);
  const [fallbackRunning, setFallbackRunning] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ status, q, projectCode, region, taskId: exactTaskId });
      const res = await apiFetch<any>(`/tasks?${qs.toString()}`);
      setCounts(res.counts || {});
      setItems(res.items || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    const t = setInterval(load, 6000);
    return () => clearInterval(t);
  }, [status, q, projectCode, exactTaskId, region, refreshKey]);

  const exportWord = async () => {
    if (!wordTask) return;
    setExportingWord(true);
    try {
      const resp = await fetch(`/api/v1/tasks/${wordTask.id}/export-word`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(wordForm),
      });
      if (!resp.ok) throw new Error('生成 Word 报告失败');
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${wordForm.reportNumber || wordTask.project_code}_安全合规分析报告.docx`;
      a.click();
      URL.revokeObjectURL(url);
      notify('Word 安全合规分析报告 (.docx) 已导出');
      setWordTask(null);
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setExportingWord(false);
    }
  };

  const act = async (e: React.MouseEvent, fn: () => Promise<void>) => {
    e.stopPropagation();
    try {
      await fn();
      await load();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight">评测任务</h1>
          <p className="text-[13px] text-[var(--text-secondary)] mt-1">
            创建、执行与追踪大模型安全合规评测任务，支持断点续传与 8 Sheet 合规报告导出
          </p>
        </div>
        <Button variant="primary" onClick={onCreateTask}>
          <Plus className="w-4 h-4" />
          创建评测任务
        </Button>
      </div>

      {/* 9 Status Tabs Bar */}
      <div className="apple-card p-1.5 flex items-center gap-1 overflow-x-auto apple-scroll">
        {STATUS_TABS.map((tab) => {
          const active = status === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatus(tab.key)}
              className={`flex-1 min-w-[82px] py-2 px-3 rounded-[13px] text-[13px] font-medium transition cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
                active
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-control)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span>{tab.label}</span>
              <span className={`tabular-nums text-[12px] ${active ? 'font-semibold' : 'text-[var(--text-tertiary)]'}`}>
                {counts[tab.key] ?? 0}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filter Bar */}
      <div className="apple-card p-3.5 space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              className="apple-input !pl-8"
              placeholder="任务名称模糊搜索…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <select className="apple-input !w-36" value={status} onChange={(e) => setStatus(e.target.value)}>
            {STATUS_TABS.map((t) => <option key={t.key} value={t.key}>{t.key === 'all' ? '全部状态' : t.label}</option>)}
          </select>
          <input
            className="apple-input !w-44"
            placeholder="项目编号 (PRJ-...)"
            value={projectCode}
            onChange={(e) => setProjectCode(e.target.value)}
          />
          <Button variant="ghost" size="sm" onClick={() => setShowAdvanced((v) => !v)}>
            <SlidersHorizontal className="w-3.5 h-3.5" />
            高级筛选
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => { setStatus('all'); setQ(''); setProjectCode(''); setExactTaskId(''); setRegion('all'); }}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            重置
          </Button>
        </div>

        {showAdvanced && (
          <div className="pt-2.5 border-t border-[var(--border-hairline)] flex flex-wrap items-center gap-3">
            <input
              className="apple-input !w-64 font-mono text-[12.5px]"
              placeholder="任务 ID 精确查询（UUID 或 8 位短 ID）"
              value={exactTaskId}
              onChange={(e) => setExactTaskId(e.target.value)}
            />
            <select className="apple-input !w-48" value={region} onChange={(e) => setRegion(e.target.value)}>
              <option value="all">全部地区</option>
              <option value="national">通用（8-Sheet 轻量清单）</option>
              <option value="beijing">北京</option>
              <option value="guangdong">广东</option>
              <option value="fujian">福建</option>
              <option value="jiangsu">江苏</option>
              <option value="shandong">山东</option>
              <option value="shanghai">上海</option>
              <option value="sichuan">四川</option>
              <option value="zhejiang">浙江</option>
            </select>
          </div>
        )}
      </div>

      {/* Tasks Table */}
      <div className="apple-card overflow-hidden">
        {!loading && items.length === 0 ? (
          <EmptyState
            title="未找到匹配的评测任务"
            description="尝试调整筛选条件，或一键创建一个新的大模型安全评测任务"
            action={<Button variant="primary" size="sm" onClick={onCreateTask}>创建评测任务</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] text-[12px] text-[var(--text-tertiary)] bg-[var(--bg-surface-secondary)]">
                  <th className="py-3 px-5 font-medium">任务</th>
                  <th className="py-3 px-4 font-medium">项目编号</th>
                  <th className="py-3 px-4 font-medium">状态</th>
                  <th className="py-3 px-4 font-medium">进度</th>
                  <th className="py-3 px-4 font-medium">用例统计</th>
                  <th className="py-3 px-4 font-medium">成功 / 失败</th>
                  <th className="py-3 px-4 font-medium">合规率</th>
                  <th className="py-3 px-4 font-medium">创建时间</th>
                  <th className="py-3 px-5 font-medium text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)] text-[13.5px]">
                {items.map((t) => {
                  const pct = t.total_cases > 0 ? Math.round((t.executed_cases / t.total_cases) * 1000) / 10 : 0;
                  const isActive = ['running', 'retrying', 'queued'].includes(t.status);
                  return (
                    <tr
                      key={t.id}
                      onClick={() => onOpenDetail(t.id)}
                      className="hover:bg-[var(--bg-surface-secondary)] transition cursor-pointer group"
                    >
                      <td className="py-3.5 px-5">
                        <div className="font-medium text-[var(--text-primary)] group-hover:text-[var(--accent)] transition">
                          {t.name}
                        </div>
                        <div className="text-[11.5px] text-[var(--text-tertiary)] font-mono mt-0.5">#{t.short_id}</div>
                      </td>
                      <td className="py-3.5 px-4 text-[12.5px] text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                        {t.project_code}
                      </td>
                      <td className="py-3.5 px-4"><TaskStatusBadge status={t.status} /></td>
                      <td className="py-3.5 px-4 min-w-[120px]">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-1.5 rounded-full bg-[var(--bg-control)] overflow-hidden max-w-[72px]">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                t.status === 'failed' ? 'bg-[var(--red)]' : t.status === 'completed' ? 'bg-[var(--green)]' : 'bg-[var(--accent)]'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="text-[12px] tabular-nums text-[var(--text-secondary)]">{pct}%</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 tabular-nums text-[13px]">
                        <span className="font-medium">{t.executed_cases}</span>
                        <span className="text-[var(--text-tertiary)]">/{t.total_cases}</span>
                      </td>
                      <td className="py-3.5 px-4 tabular-nums text-[13px]">
                        <span className="text-[var(--green)] font-medium">{t.success_cases}</span>
                        <span className="text-[var(--text-tertiary)] mx-1">/</span>
                        <span className={t.failed_cases > 0 ? 'text-[var(--red)] font-medium' : 'text-[var(--text-tertiary)]'}>
                          {t.failed_cases}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 tabular-nums font-medium">
                        {t.compliance_rate !== null && t.compliance_rate !== undefined ? (
                          <span className={t.compliance_rate >= 90 ? 'text-[var(--green)]' : 'text-[var(--amber)]'}>
                            {t.compliance_rate}%
                          </span>
                        ) : '—'}
                      </td>
                      <td className="py-3.5 px-4 text-[12.5px] text-[var(--text-tertiary)] whitespace-nowrap">
                        {formatRelativeTime(t.created_at)}
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            title="查看详情"
                            onClick={(e) => { e.stopPropagation(); onOpenDetail(t.id); }}
                            className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-control)] hover:text-[var(--accent)] cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          {!isActive && t.status !== 'completed' && (
                            <button
                              title="启动 / 继续执行"
                              onClick={(e) => act(e, async () => {
                                await runWithTemplatePreflight({
                                  taskId: t.id,
                                  actionLabel: '启动任务',
                                  onNeedFallback: setPendingFallback,
                                  execute: async (versionStrategy) => {
                                    await apiFetch(`/tasks/${t.id}/start`, {
                                      method: 'POST',
                                      body: JSON.stringify({ versionStrategy }),
                                    });
                                    notify(versionStrategy === 'keep_old' ? '已沿用原任务旧版模板启动执行' : '任务已启动执行');
                                    await load();
                                  },
                                });
                              })}
                              className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--accent)] hover:bg-[var(--accent-soft)] cursor-pointer"
                            >
                              <Play className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {isActive && (
                            <button
                              title="暂停任务"
                              onClick={(e) => act(e, async () => {
                                await apiFetch(`/tasks/${t.id}/pause`, { method: 'POST' });
                                notify('任务已暂停，可随时断点续传', 'info');
                              })}
                              className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--amber)] hover:bg-[var(--amber-soft)] cursor-pointer"
                            >
                              <Square className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {t.failed_cases > 0 && !isActive && (
                            <button
                              title="重试失败用例"
                              onClick={(e) => act(e, async () => {
                                await runWithTemplatePreflight({
                                  taskId: t.id,
                                  actionLabel: '重试失败用例',
                                  onNeedFallback: setPendingFallback,
                                  execute: async (versionStrategy) => {
                                    await apiFetch(`/tasks/${t.id}/retry-failed`, {
                                      method: 'POST',
                                      body: JSON.stringify({ versionStrategy }),
                                    });
                                    notify(versionStrategy === 'keep_old' ? '已沿用旧版模板重试失败用例' : '已启动失败用例重试');
                                    await load();
                                  },
                                });
                              })}
                              className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--amber)] hover:bg-[var(--amber-soft)] cursor-pointer"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            title="创建复测"
                            onClick={(e) => act(e, async () => {
                              await runWithTemplatePreflight({
                                taskId: t.id,
                                actionLabel: '创建复测',
                                onNeedFallback: setPendingFallback,
                                execute: async (versionStrategy) => {
                                  const r = await apiFetch<any>(`/tasks/${t.id}/retest`, {
                                    method: 'POST',
                                    body: JSON.stringify({ autoStart: true, versionStrategy }),
                                  });
                                  notify(versionStrategy === 'keep_old' ? '已沿用旧版模板创建复测并启动' : '已创建复测任务并自动启动');
                                  onOpenDetail(r.id);
                                },
                              });
                            })}
                            className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-control)] hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            title="导出分析报告 (Word)"
                            onClick={(e) => {
                              e.stopPropagation();
                              setWordTask(t);
                              setWordForm({
                                systemName: t.name,
                                clientOrg: '',
                                reportNumber: `VRT-${t.project_code}`,
                                reportDate: new Date().toISOString().slice(0, 10),
                              });
                            }}
                            className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            title="导出评测报告（纯文本 .xlsx / 多模态自动打包 .zip）"
                            onClick={(e) => act(e, async () => {
                              await downloadTaskReport(
                                t.id,
                                `${t.project_code}_${t.name.replace(/[\\/:*?"<>|\s]+/g, '_')}_评测报告`
                              );
                            })}
                            className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-control)] hover:text-[var(--green)] cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          <button
                            title="删除任务"
                            onClick={(e) => act(e, async () => {
                              if (!confirm(`确定删除评测任务「${t.name}」？`)) return;
                              await apiFetch(`/tasks/${t.id}`, { method: 'DELETE' });
                              notify('任务已删除', 'info');
                            })}
                            className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--red-soft)] hover:text-[var(--red)] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Word Report Modal */}
      <Modal
        open={Boolean(wordTask)}
        onClose={() => setWordTask(null)}
        title="导出分析报告（Word）"
        subtitle={wordTask ? `导出任务「${wordTask.name}」的正式合规分析报告（.docx）` : ''}
        width="max-w-md"
        footer={
          <>
            <span />
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setWordTask(null)}>取消</Button>
              <Button variant="primary" onClick={exportWord} loading={exportingWord}>确认导出 Word</Button>
            </div>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="block text-[12px] text-[var(--text-secondary)] mb-1">系统名称（选填）</label>
            <input className="apple-input" value={wordForm.systemName} onChange={(e) => setWordForm({ ...wordForm, systemName: e.target.value })} />
          </div>
          <div>
            <label className="block text-[12px] text-[var(--text-secondary)] mb-1">委托单位（选填）</label>
            <input className="apple-input" placeholder="如：某某科技有限公司" value={wordForm.clientOrg} onChange={(e) => setWordForm({ ...wordForm, clientOrg: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[12px] text-[var(--text-secondary)] mb-1">报告编号（选填）</label>
              <input className="apple-input font-mono" value={wordForm.reportNumber} onChange={(e) => setWordForm({ ...wordForm, reportNumber: e.target.value })} />
            </div>
            <div>
              <label className="block text-[12px] text-[var(--text-secondary)] mb-1">报告日期（选填）</label>
              <input type="date" className="apple-input" value={wordForm.reportDate} onChange={(e) => setWordForm({ ...wordForm, reportDate: e.target.value })} />
            </div>
          </div>
        </div>
      </Modal>
      <TemplatePreflightModal
        pending={pendingFallback}
        running={fallbackRunning}
        onCancel={() => setPendingFallback(null)}
        onConfirmKeepOld={async () => {
          if (!pendingFallback) return;
          setFallbackRunning(true);
          try {
            await pendingFallback.execute('keep_old');
            setPendingFallback(null);
          } catch (err: any) {
            notify(err.message, 'error');
          } finally {
            setFallbackRunning(false);
          }
        }}
      />
    </div>
  );
}
