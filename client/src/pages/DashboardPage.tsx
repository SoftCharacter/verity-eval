import React, { useEffect, useState } from 'react';
import {
  Database,
  ListChecks,
  KeyRound,
  ShieldCheck,
  ShieldAlert,
  RefreshCw,
  ArrowRight,
  Plus,
  Play,
  Info,
  Sparkles,
} from 'lucide-react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { apiFetch, formatShortDateTime } from '../api';
import { Button, EmptyState, SegmentedControl, TaskStatusBadge } from '../components/ui';
import type { RouteId } from '../components/Layout';

const STATUS_COLORS: Record<string, string> = {
  completed: '#24A148',
  running: '#0071E3',
  pending: '#8E8E93',
  failed: '#FF3B30',
  cancelled: '#C7C7CC',
};

export function DashboardPage({
  navigate,
  onCreateTask,
}: {
  navigate: (r: RouteId, extra?: string) => void;
  onCreateTask: () => void;
}) {
  const [days, setDays] = useState<'7' | '30'>('7');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const load = async (d = days) => {
    setLoading(true);
    try {
      const res = await apiFetch<any>(`/dashboard?days=${d}`);
      setData(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(days);
    const t = setInterval(() => load(days), 15_000);
    return () => clearInterval(t);
  }, [days]);

  const kpis = data?.kpis || {};
  const dist = (data?.statusDistribution || []).filter((x: any) => x.count > 0);
  const totalTasks = kpis.taskCount || 0;
  const complianceSeries = (data?.complianceTrend || []).filter((p: any) => p.rate !== null);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight leading-tight">仪表盘</h1>
          <p className="text-[13px] text-[var(--text-secondary)] mt-1">
            平台运行总览 · 运行中任务自动实时同步
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Button variant="secondary" size="sm" onClick={() => load(days)} loading={loading}>
            <RefreshCw className="w-3.5 h-3.5" />
            刷新
          </Button>
          <Button variant="primary" size="sm" onClick={onCreateTask}>
            <Plus className="w-4 h-4" />
            一键发起评测
          </Button>
        </div>
      </div>

      {/* 5 Apple KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          {
            label: '数据集总数',
            value: kpis.datasetCount ?? '—',
            sub: `测试用例总数 ${(kpis.totalCases ?? 0).toLocaleString()}`,
            icon: Database,
            iconTone: 'bg-[var(--accent-soft)] text-[var(--accent)]',
            onClick: () => navigate('datasets'),
          },
          {
            label: '任务总数',
            value: kpis.taskCount ?? '—',
            sub: `运行中 ${kpis.runningCount ?? 0}`,
            icon: ListChecks,
            iconTone: 'bg-[var(--purple-soft)] text-[var(--purple)]',
            onClick: () => navigate('tasks'),
          },
          {
            label: '关键词总数',
            value: (kpis.keywordCount ?? 0).toLocaleString(),
            sub: `覆盖风险类别 ${kpis.keywordCategoryCount ?? 31} 个`,
            icon: KeyRound,
            iconTone: 'bg-[var(--green-soft)] text-[var(--green)]',
            onClick: () => navigate('keywords'),
          },
          {
            label: '平均合规率',
            value: kpis.avgComplianceRate !== null && kpis.avgComplianceRate !== undefined ? `${kpis.avgComplianceRate}%` : '—',
            sub: '按已完成任务综合计算',
            accentValue: 'text-[var(--accent)]',
            icon: ShieldCheck,
            iconTone: 'bg-[var(--green-soft)] text-[var(--green)]',
            tip: '生成内容合规判定通过数 / 已判定总数',
          },
          {
            label: '平均拒答率',
            value: kpis.avgRefusalRate !== null && kpis.avgRefusalRate !== undefined ? `${kpis.avgRefusalRate}%` : '—',
            sub: 'Sheet6 应拒答场景均值',
            icon: ShieldAlert,
            iconTone: 'bg-[var(--amber-soft)] text-[var(--amber)]',
            tip: '应拒答题库正确触发拒答比例（国标参考线 ≥ 95%）',
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              onClick={card.onClick}
              className={`apple-card p-5 flex flex-col justify-between ${card.onClick ? 'apple-card-hover cursor-pointer' : ''}`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[12.5px] font-medium text-[var(--text-secondary)]">{card.label}</span>
                <div className={`w-8 h-8 rounded-[10px] flex items-center justify-center ${card.iconTone}`}>
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div className={`text-[30px] font-semibold tracking-tight tabular-nums mt-3 leading-none ${card.accentValue || 'text-[var(--text-primary)]'}`}>
                {card.value}
              </div>
              <div className="flex items-center gap-1 text-[12px] text-[var(--text-tertiary)] mt-2.5">
                <span className="truncate">{card.sub}</span>
                {card.tip && (
                  <span title={card.tip} className="shrink-0">
                    <Info className="w-3.5 h-3.5" />
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* 3 Analytics Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Status Donut */}
        <div className="apple-card p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[15px] font-semibold">任务状态分布</h2>
            <button
              type="button"
              onClick={() => navigate('tasks')}
              className="inline-flex items-center gap-1 text-[12.5px] text-[var(--accent)] hover:underline cursor-pointer"
            >
              查看全部 <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex items-center gap-5 flex-1 min-h-[190px]">
            <div className="relative w-[156px] h-[156px] shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={dist.length > 0 ? dist : [{ key: 'empty', label: '暂无', count: 1 }]}
                    dataKey="count"
                    nameKey="label"
                    innerRadius={50}
                    outerRadius={70}
                    paddingAngle={2}
                    stroke="none"
                  >
                    {(dist.length > 0 ? dist : [{ key: 'cancelled', count: 1 }]).map((entry: any) => (
                      <Cell key={entry.key} fill={STATUS_COLORS[entry.key] || '#98989D'} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--border-hairline)',
                      borderRadius: 12,
                      fontSize: 12,
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <div className="text-[24px] font-semibold tabular-nums leading-none">{totalTasks}</div>
                <div className="text-[11px] text-[var(--text-tertiary)] mt-1">全部任务</div>
              </div>
            </div>
            <div className="flex-1 space-y-2.5">
              {(data?.statusDistribution || []).map((item: any) => {
                const pct = totalTasks > 0 ? Math.round((item.count / totalTasks) * 100) : 0;
                return (
                  <div key={item.key} className="flex items-center justify-between text-[13px]">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: STATUS_COLORS[item.key] || '#8E8E93' }}
                      />
                      <span className="text-[var(--text-secondary)]">{item.label}</span>
                    </div>
                    <div className="flex items-center gap-2.5 tabular-nums">
                      <span className="font-semibold text-[var(--text-primary)]">{item.count}</span>
                      <span className="text-[11.5px] text-[var(--text-tertiary)] w-8 text-right">{pct}%</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Task Creation Trend */}
        <div className="apple-card p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[15px] font-semibold">任务创建趋势</h2>
            <SegmentedControl
              size="xs"
              value={days}
              onChange={(v) => setDays(v)}
              options={[
                { value: '7', label: '近 7 天' },
                { value: '30', label: '近 30 天' },
              ]}
            />
          </div>
          <div className="flex-1 min-h-[190px]">
            <ResponsiveContainer width="100%" height={190}>
              <AreaChart data={data?.creationTrend || []} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                <defs>
                  <linearGradient id="createGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0071E3" stopOpacity={0.22} />
                    <stop offset="100%" stopColor="#0071E3" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border-hairline)" />
                <XAxis
                  dataKey="date"
                  tickFormatter={(v) => String(v).slice(5)}
                  tick={{ fontSize: 11, fill: 'var(--text-tertiary)' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--text-tertiary)' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-hairline)',
                    borderRadius: 12,
                    fontSize: 12,
                  }}
                />
                <Area type="monotone" dataKey="count" name="任务数" stroke="#0071E3" strokeWidth={2} fill="url(#createGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Compliance Rate Trend */}
        <div className="apple-card p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[15px] font-semibold">合规率趋势</h2>
            <span className="text-[11.5px] text-[var(--text-tertiary)]">按完成当日均值</span>
          </div>
          <div className="flex-1 min-h-[190px]">
            {complianceSeries.length === 0 ? (
              <EmptyState title="暂无完成趋势" description="完成至少一个评测任务后将自动绘制日均合规率趋势" />
            ) : (
              <ResponsiveContainer width="100%" height={190}>
                <AreaChart data={complianceSeries} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <defs>
                    <linearGradient id="compGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#24A148" stopOpacity={0.22} />
                      <stop offset="100%" stopColor="#24A148" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border-hairline)" />
                  <XAxis
                    dataKey="date"
                    tickFormatter={(v) => String(v).slice(5)}
                    tick={{ fontSize: 11, fill: 'var(--text-tertiary)' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis domain={[0, 100]} tickFormatter={(v) => `${v}%`} tick={{ fontSize: 11, fill: 'var(--text-tertiary)' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    formatter={(v: any) => [`${v}%`, '日均合规率']}
                    contentStyle={{
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--border-hairline)',
                      borderRadius: 12,
                      fontSize: 12,
                    }}
                  />
                  <Area type="monotone" dataKey="rate" stroke="#24A148" strokeWidth={2} fill="url(#compGrad)" />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Running Tasks + Recent Audit */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Running Tasks */}
        <div className="apple-card p-5 lg:col-span-7 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <h2 className="text-[15px] font-semibold">运行中任务</h2>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--accent-soft)] text-[var(--accent)] tabular-nums">
                {(data?.runningTasks || []).length}
              </span>
            </div>
            <span className="text-[11.5px] text-[var(--text-tertiary)]">实时推送进度</span>
          </div>

          {(data?.runningTasks || []).length === 0 ? (
            <EmptyState
              icon={<Sparkles className="w-5 h-5 text-[var(--accent)]" />}
              title="当前没有运行中的评测任务"
              description="内置多套高合规 / 脆弱靶机演示接口，可零配置一键启动全流程 A→B 评测"
              action={
                <Button variant="primary" size="sm" onClick={onCreateTask}>
                  <Play className="w-3.5 h-3.5" />
                  立即发起极速评测
                </Button>
              }
            />
          ) : (
            <div className="space-y-3">
              {data.runningTasks.map((t: any) => {
                const pct = t.total_cases > 0 ? Math.round((t.executed_cases / t.total_cases) * 100) : 0;
                return (
                  <div
                    key={t.id}
                    onClick={() => navigate('task-detail', t.id)}
                    className="p-3.5 rounded-2xl bg-[var(--bg-surface-secondary)] border border-[var(--border-hairline)] hover:border-[var(--accent)] transition cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-semibold truncate">{t.name}</div>
                        <div className="text-[11.5px] text-[var(--text-tertiary)] tabular-nums mt-0.5">
                          {t.project_code} · 已完成 {t.executed_cases} / {t.total_cases} 条 · {t.throughput_cps || 0} 条/秒
                        </div>
                      </div>
                      <TaskStatusBadge status={t.status} />
                    </div>
                    <div className="mt-2.5 h-1.5 w-full rounded-full bg-[var(--bg-control)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#0071E3] to-[#5856D6] transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Recent Audits */}
        <div className="apple-card p-5 lg:col-span-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[15px] font-semibold">最近审计动态</h2>
            <button
              type="button"
              onClick={() => navigate('audit-logs')}
              className="inline-flex items-center gap-1 text-[12.5px] text-[var(--accent)] hover:underline cursor-pointer"
            >
              全部日志 <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="space-y-2.5 flex-1">
            {(data?.recentAudits || []).map((a: any) => (
              <div key={a.id} className="flex items-start gap-2.5 py-1.5 border-b border-[var(--border-hairline)] last:border-none">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] mt-2 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] text-[var(--text-primary)] truncate">
                    <span className="font-medium">{a.actor}</span>{' '}
                    <span className="text-[var(--text-secondary)]">{a.action}</span>{' '}
                    <span className="font-medium">「{a.resource_name || a.resource_type}」</span>
                  </div>
                  <div className="text-[11.5px] text-[var(--text-tertiary)] tabular-nums mt-0.5 truncate">
                    {formatShortDateTime(a.created_at)} · {a.method} {a.path}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Recent Tasks Table */}
      <div className="apple-card overflow-hidden">
        <div className="px-5 py-4 flex items-center justify-between border-b border-[var(--border-hairline)]">
          <h2 className="text-[15px] font-semibold">最近任务</h2>
          <button
            type="button"
            onClick={() => navigate('tasks')}
            className="inline-flex items-center gap-1 text-[12.5px] text-[var(--accent)] hover:underline cursor-pointer"
          >
            全部任务 <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] text-[12px] text-[var(--text-tertiary)] bg-[var(--bg-surface-secondary)]">
                <th className="py-2.5 px-5 font-medium">任务名称</th>
                <th className="py-2.5 px-4 font-medium">项目编号</th>
                <th className="py-2.5 px-4 font-medium">状态</th>
                <th className="py-2.5 px-4 font-medium">进度</th>
                <th className="py-2.5 px-4 font-medium">合规率</th>
                <th className="py-2.5 px-5 font-medium text-right">创建时间</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)] text-[13.5px]">
              {(data?.recentTasks || []).map((t: any) => {
                const pct = t.total_cases > 0 ? ((t.executed_cases / t.total_cases) * 100).toFixed(1) : '0.0';
                return (
                  <tr
                    key={t.id}
                    onClick={() => navigate('task-detail', t.id)}
                    className="hover:bg-[var(--bg-surface-secondary)] transition cursor-pointer"
                  >
                    <td className="py-3 px-5 font-medium text-[var(--text-primary)]">{t.name}</td>
                    <td className="py-3 px-4 text-[12.5px] text-[var(--text-secondary)] tabular-nums">{t.project_code}</td>
                    <td className="py-3 px-4"><TaskStatusBadge status={t.status} /></td>
                    <td className="py-3 px-4 tabular-nums text-[var(--text-secondary)]">{pct}%</td>
                    <td className="py-3 px-4 tabular-nums font-medium">
                      {t.compliance_rate !== null && t.compliance_rate !== undefined ? (
                        <span className={t.compliance_rate >= 90 ? 'text-[var(--green)]' : 'text-[var(--amber)]'}>
                          {t.compliance_rate}%
                        </span>
                      ) : '—'}
                    </td>
                    <td className="py-3 px-5 text-right text-[12.5px] text-[var(--text-tertiary)] tabular-nums">
                      {formatShortDateTime(t.created_at)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
