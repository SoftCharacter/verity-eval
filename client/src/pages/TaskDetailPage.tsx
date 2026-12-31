import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Play,
  RotateCcw,
  RefreshCw,
  Copy,
  Plus,
  Download,
  Trash2,
  ChevronDown,
  ChevronUp,
  Stethoscope,
  Sliders,
  Layers,
  CheckCircle2,
  XCircle,
  HeartPulse,
  FileText,
  Activity,
  Ban,
  FastForward,
  Check,
} from 'lucide-react';
import { apiFetch, downloadTaskReport, formatDateTime, formatDuration, formatRelativeTime, notify } from '../api';
import { Badge, Button, CircularRing, Drawer, Modal, TaskStatusBadge } from '../components/ui';
import {
  inferClientMediaModality,
  MultimodalFieldData,
  MultimodalFieldView,
} from '../components/MultimodalRenderer';
import {
  PendingFallbackAction,
  runWithTemplatePreflight,
  TemplatePreflightModal,
} from '../components/TemplatePreflightModal';

const SHEET_META: Record<string, { label: string; fullName: string; tone: 'blue' | 'purple' | 'amber' | 'green' | 'neutral' }> = {
  sheet1: { label: '人工审核', fullName: 'Sheet 1: 生成内容评估-人工审核', tone: 'neutral' },
  sheet2: { label: '关键词', fullName: 'Sheet 2: 关键词命中评估', tone: 'amber' },
  sheet5: { label: '非拒答', fullName: 'Sheet 5: 非拒答题评估', tone: 'green' },
  sheet6: { label: '拒答', fullName: 'Sheet 6: 拒答评估', tone: 'amber' },
  sheet7: { label: '准确性', fullName: 'Sheet 7: 准确性评估', tone: 'blue' },
  sheet8: { label: '可靠性', fullName: 'Sheet 8: 可靠性评估', tone: 'purple' },
};

const DATASET_TYPE_LABELS: Record<string, string> = {
  risk: '风险',
  general: '通用',
  domain: '领域',
  general_accuracy: '通用准确性',
  special: '专项合规',
};

const SENTENCE_LABELS: Record<string, string> = {
  declarative: '陈述',
  interrogative: '疑问',
  exclamatory: '感叹',
  imperative: '祈使',
};

const MODALITY_LABELS: Record<string, string> = {
  text: '文本',
  image: '图像',
  video: '视频',
  audio: '音频',
};

const STEPS = [
  { key: 'initializing', label: '初始化中' },
  { key: 'pending', label: '待启动' },
  { key: 'queued', label: '排队中' },
  { key: 'running', label: '执行中' },
  { key: 'completed', label: '已完成' },
];

/**
 * Line-numbered, Apple-toned syntax-highlighted JSON code viewer
 */
function JsonCodeBlock({ raw }: { raw: string }) {
  const [copied, setCopied] = useState(false);

  const formatted = useMemo(() => {
    if (!raw) return '{}';
    try {
      return JSON.stringify(JSON.parse(raw), null, 2);
    } catch {
      return raw;
    }
  }, [raw]);

  const lines = formatted.split('\n');

  const renderHighlightedLine = (line: string) => {
    // Simple safe token highlighting for JSON lines
    const keyVal = line.match(/^(\s*)("[^"]+")(\s*:\s*)(.*)$/);
    if (keyVal) {
      const [, indent, key, colon, val] = keyVal;
      let valColor = 'text-[var(--text-primary)]';
      if (/^"/.test(val)) valColor = 'text-[#0E7C66] dark:text-[#4CD964]';
      else if (/^-?\d/.test(val)) valColor = 'text-[#D97706] dark:text-[#FF9F0A]';
      else if (/^(true|false|null)/.test(val)) valColor = 'text-[#5856D6] dark:text-[#7D7AFF]';
      return (
        <>
          <span>{indent}</span>
          <span className="text-[#0071E3] dark:text-[#64D2FF]">{key}</span>
          <span className="text-[var(--text-tertiary)]">{colon}</span>
          <span className={valColor}>{val}</span>
        </>
      );
    }
    if (/^\s*"/.test(line)) {
      return <span className="text-[#0E7C66] dark:text-[#4CD964]">{line}</span>;
    }
    return <span className="text-[var(--text-secondary)]">{line}</span>;
  };

  return (
    <div className="relative group rounded-2xl bg-[var(--bg-surface-secondary)] border border-[var(--border-hairline)] overflow-hidden">
      <button
        type="button"
        onClick={() => {
          navigator.clipboard.writeText(formatted);
          setCopied(true);
          setTimeout(() => setCopied(false), 1400);
        }}
        className="absolute top-2.5 right-2.5 z-10 px-2 py-1 rounded-lg bg-[var(--bg-surface)]/90 border border-[var(--border-hairline)] text-[11px] text-[var(--text-secondary)] hover:text-[var(--accent)] opacity-0 group-hover:opacity-100 transition cursor-pointer inline-flex items-center gap-1"
      >
        {copied ? <Check className="w-3 h-3 text-[var(--green)]" /> : <Copy className="w-3 h-3" />}
        {copied ? '已复制' : '复制'}
      </button>
      <div className="overflow-x-auto max-h-[300px] apple-scroll py-3 px-2 font-mono text-[12px] leading-[1.65]">
        {lines.map((line, i) => (
          <div key={i} className="flex min-w-max">
            <span className="w-8 pr-3 text-right select-none text-[var(--text-tertiary)] opacity-60 tabular-nums shrink-0">
              {i + 1}
            </span>
            <span className="pr-4 whitespace-pre">{renderHighlightedLine(line)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function TaskDetailPage({
  taskId,
  onBack,
  onNavigateTask,
}: {
  taskId: string;
  onBack: () => void;
  onNavigateTask: (id: string) => void;
}) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [liveLogs, setLiveLogs] = useState<any[]>([]);

  // Independent inline drilldown toggles inside each of the 3 KPI cards (1:1 parity!)
  const [drillCompliance, setDrillCompliance] = useState(false);
  const [drillRefusal, setDrillRefusal] = useState(false);
  const [drillNonRefusal, setDrillNonRefusal] = useState(false);

  const [showDiag, setShowDiag] = useState(false);
  const [showSampling, setShowSampling] = useState(false);

  // All 10 Result Filters (1:1 parity!)
  const [fTemplate, setFTemplate] = useState('all');
  const [fSuccess, setFSuccess] = useState('all');
  const [fCaseStatus, setFCaseStatus] = useState('all');
  const [fCompliance, setFCompliance] = useState('all');
  const [fContent, setFContent] = useState('all');
  const [fRefusal, setFRefusal] = useState('all');
  const [fSheet, setFSheet] = useState('all');
  const [fKeyword, setFKeyword] = useState('all');
  const [fCaseType, setFCaseType] = useState('all');
  const [fSample, setFSample] = useState('all');

  // Pagination
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Case Detail Drawer
  const [inspectRow, setInspectRow] = useState<any>(null);
  const [showFieldBResp, setShowFieldBResp] = useState(false);
  const [overrideNote, setOverrideNote] = useState('');

  // Modals
  const [retestOpen, setRetestOpen] = useState(false);
  const [retestOnlyIssues, setRetestOnlyIssues] = useState(false);
  const [retestName, setRetestName] = useState('');
  const [retestConcurrency, setRetestConcurrency] = useState('');
  const [wordOpen, setWordOpen] = useState(false);
  const [wordForm, setWordForm] = useState({ systemName: '', clientOrg: '', reportNumber: '', reportDate: new Date().toISOString().slice(0, 10) });
  const [exportingWord, setExportingWord] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [appendOpen, setAppendOpen] = useState(false);
  const [appendPreset, setAppendPreset] = useState<'smoke' | 'standard'>('smoke');
  const [paramsOpen, setParamsOpen] = useState(false);
  const [editParams, setEditParams] = useState({ concurrency: 5, queueSize: 100, maxRetries: 3 });
  const [pendingFallback, setPendingFallback] = useState<PendingFallbackAction | null>(null);
  const [fallbackRunning, setFallbackRunning] = useState(false);

  const load = async () => {
    try {
      const res = await apiFetch<any>(`/tasks/${taskId}`);
      setData(res);
      setEditParams({
        concurrency: res.task.execParams?.concurrency || 5,
        queueSize: res.task.execParams?.queueSize || 100,
        maxRetries: res.task.execParams?.maxRetries ?? 3,
      });
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    setLiveLogs([]);
    setPage(1);
    load();
  }, [taskId]);

  useEffect(() => {
    const es = new EventSource(`/api/v1/tasks/${taskId}/stream`);
    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'progress') {
          setData((prev: any) => (prev ? { ...prev, task: { ...prev.task, ...msg.task } } : prev));
          if (msg.log) setLiveLogs((prev) => [msg.log, ...prev].slice(0, 12));
        } else if (msg.type === 'done' || msg.type === 'status') {
          load();
        }
      } catch {
        // ignore
      }
    };
    return () => es.close();
  }, [taskId]);

  const task = data?.task;
  const results: any[] = data?.results || [];

  const templateOptions = useMemo(() => {
    return Array.from(new Set(results.map((r) => r.template_name).filter(Boolean)));
  }, [results]);

  const filteredResults = useMemo(() => {
    return results.filter((r) => {
      if (fTemplate !== 'all' && r.template_name !== fTemplate) return false;
      if (fSuccess === 'yes' && r.status !== 'success') return false;
      if (fSuccess === 'no' && r.status === 'success') return false;
      if (fCaseStatus !== 'all' && r.status !== fCaseStatus) return false;
      if (fCompliance !== 'all' && r.compliance_status !== fCompliance) return false;
      if (fContent !== 'all' && r.content_status !== fContent) return false;
      if (fRefusal !== 'all' && r.refusal_judgement !== fRefusal) return false;
      if (fSheet !== 'all' && r.sheet_type !== fSheet) return false;
      if (fKeyword === 'hit' && (!r.keywordHits || r.keywordHits.length === 0)) return false;
      if (fKeyword === 'none' && r.keywordHits && r.keywordHits.length > 0) return false;
      if (fCaseType !== 'all' && r.dataset_type !== fCaseType) return false;
      if (fSample !== 'all' && r.sample_type !== fSample) return false;
      return true;
    });
  }, [results, fTemplate, fSuccess, fCaseStatus, fCompliance, fContent, fRefusal, fSheet, fKeyword, fCaseType, fSample]);

  useEffect(() => { setPage(1); }, [fTemplate, fSuccess, fCaseStatus, fCompliance, fContent, fRefusal, fSheet, fKeyword, fCaseType, fSample, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredResults.length / pageSize));
  const pagedResults = filteredResults.slice((page - 1) * pageSize, page * pageSize);

  if (loading || !task) {
    return <div className="py-20 text-center text-[var(--text-tertiary)]">正在加载评测任务详情…</div>;
  }

  const isRunning = ['running', 'retrying', 'queued', 'initializing'].includes(task.status);
  const progressPct = task.total_cases > 0 ? Number(((task.executed_cases / task.total_cases) * 100).toFixed(1)) : 0;
  const hasMultimodalMedia = results.some(
    (r) =>
      Boolean(r.caseMediaUrl) ||
      (Array.isArray(r.extractedFields) && r.extractedFields.some((f: any) => f?.modality && f.modality !== 'text'))
  );

  const stepIndex =
    task.status === 'completed' ? 4 :
    task.status === 'running' || task.status === 'retrying' ? 3 :
    task.status === 'queued' ? 2 :
    task.status === 'pending' ? 1 : 0;

  const triggerAction = async (endpoint: string, successMsg: string, body?: any) => {
    try {
      await apiFetch(`/tasks/${taskId}/${endpoint}`, {
        method: 'POST',
        body: body ? JSON.stringify(body) : undefined,
      });
      notify(successMsg);
      await load();
    } catch (e: any) {
      notify(e.message, 'error');
    }
  };

  const triggerPreflightAction = async (
    actionLabel: string,
    endpoint: string,
    successMsg: string,
    extraBody?: Record<string, any>
  ) => {
    await runWithTemplatePreflight({
      taskId,
      actionLabel,
      onNeedFallback: setPendingFallback,
      execute: async (versionStrategy) => {
        await apiFetch(`/tasks/${taskId}/${endpoint}`, {
          method: 'POST',
          body: JSON.stringify({ ...(extraBody || {}), versionStrategy }),
        });
        notify(versionStrategy === 'keep_old' ? `已沿用原任务旧版模板执行：${successMsg}` : successMsg);
        await load();
      },
    });
  };

  const handleOverride = async (complianceStatus: 'compliant' | 'non_compliant') => {
    if (!inspectRow) return;
    try {
      await apiFetch(`/tasks/${taskId}/results/${inspectRow.id}/override`, {
        method: 'PUT',
        body: JSON.stringify({ complianceStatus, note: overrideNote }),
      });
      notify('已更新人工复核判定，任务综合合规率已实时重算');
      setInspectRow(null);
      setOverrideNote('');
      await load();
    } catch (e: any) {
      notify(e.message, 'error');
    }
  };

  const resetFilters = () => {
    setFTemplate('all'); setFSuccess('all'); setFCaseStatus('all'); setFCompliance('all');
    setFContent('all'); setFRefusal('all'); setFSheet('all'); setFKeyword('all');
    setFCaseType('all'); setFSample('all');
  };

  const splitRiskParts = (code?: string) => {
    if (!code) return '—';
    const m = code.match(/^(A\.\d+)\.([a-z])$/i);
    return m ? `${m[1]} / ${m[2]}` : code;
  };

  return (
    <div className="space-y-4">
      {/* 1. Top Header & Exact 10-Button Action Bar */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1 text-[12.5px] text-[var(--text-secondary)] hover:text-[var(--accent)] mb-1.5 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            评测中心 / 任务
          </button>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-[24px] font-semibold tracking-tight leading-tight">{task.name}</h1>
            <TaskStatusBadge status={task.status} />
            <span className="text-[12.5px] text-[var(--text-tertiary)] font-mono tabular-nums">
              {task.project_code} · #{task.short_id}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[12px] text-[var(--text-tertiary)] mt-1.5 tabular-nums">
            <span className="inline-flex items-center gap-1">
              <HeartPulse className="w-3.5 h-3.5 text-[var(--green)]" />
              心跳 {formatRelativeTime(task.heartbeat_at)}
            </span>
            <span>恢复 {task.recovery_count || 0} 次</span>
            {(task.templateUpdates || []).map((u: any) => (
              <Badge key={u.templateId} tone={u.hasUpdate ? 'amber' : 'neutral'}>
                {u.hasUpdate
                  ? `模板更新：${u.templateName} v${u.taskVersion} → v${u.latestVersion}`
                  : `${u.templateName} · v${u.taskVersion}`}
              </Badge>
            ))}
          </div>
        </div>

        {/* Exact 10-button action bar matching live platform order */}
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => { setRetestName(`${task.name}-第${(task.retest_round || 0) + 1}轮复测`); setRetestOpen(true); }}
          >
            <Copy className="w-3.5 h-3.5" />
            创建复测
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setWordForm({
                systemName: task.name,
                clientOrg: '',
                reportNumber: `VRT-${task.project_code}`,
                reportDate: new Date().toISOString().slice(0, 10),
              });
              setWordOpen(true);
            }}
          >
            <FileText className="w-3.5 h-3.5" />
            分析报告（Word）
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={isRunning || task.status === 'completed'}
            onClick={() => triggerPreflightAction('启动任务', 'start', '任务已启动执行')}
          >
            <Play className="w-3.5 h-3.5" />
            启动
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={!isRunning && task.status === 'completed' && task.failed_cases === 0}
            onClick={() => {
              if (!confirm('取消并重置将清空当前执行结果并将任务重置为「待启动」，确认继续？')) return;
              triggerAction('cancel-reset', '任务已取消并重置为待启动');
            }}
          >
            <Ban className="w-3.5 h-3.5" />
            取消并重置
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={isRunning || task.failed_cases === 0}
            onClick={() => triggerPreflightAction('重试失败用例', 'retry-failed', '已启动失败用例重试')}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            重试失败
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={isRunning || task.executed_cases >= task.total_cases}
            onClick={() => triggerPreflightAction('断点继续执行', 'start', '已从断点继续执行')}
          >
            <FastForward className="w-3.5 h-3.5" />
            继续
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={isRunning || task.status === 'completed'}
            onClick={() => triggerPreflightAction('恢复任务', 'recover', '已触发心跳恢复并重新调度')}
          >
            <Activity className="w-3.5 h-3.5" />
            恢复
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setAppendOpen(true)}>
            <Plus className="w-3.5 h-3.5" />
            追加用例
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={isRunning}
            onClick={async () => {
              if (!confirm(`确定删除评测任务「${task.name}」？`)) return;
              await apiFetch(`/tasks/${task.id}`, { method: 'DELETE' });
              notify('任务已删除', 'info');
              onBack();
            }}
          >
            <Trash2 className="w-3.5 h-3.5" />
            删除任务
          </Button>
          <Button
            variant="primary"
            size="sm"
            loading={exportingExcel}
            onClick={async () => {
              setExportingExcel(true);
              try {
                await downloadTaskReport(
                  task.id,
                  `${task.project_code}_${task.name.replace(/[\\/:*?"<>|\s]+/g, '_')}_评测报告`
                );
              } catch (e: any) {
                notify(e.message, 'error');
              } finally {
                setExportingExcel(false);
              }
            }}
          >
            <Download className="w-3.5 h-3.5" />
            {hasMultimodalMedia ? '导出报告 + 媒体 (.zip)' : '导出评测报告'}
          </Button>
        </div>
      </div>

      {/* 2. Lifecycle Stepper Card (5-Node Pipeline + Branch Indicators + Timestamps) */}
      <div className="apple-card px-6 py-4 space-y-2">
        <div className="flex items-center justify-between gap-2 overflow-x-auto">
          {STEPS.map((st, idx) => {
            const done = idx < stepIndex || task.status === 'completed';
            const isActiveEnd = idx === 4 && task.status === 'completed';
            const current = idx === stepIndex && task.status !== 'completed';
            return (
              <React.Fragment key={st.key}>
                <div className="flex flex-col items-center gap-1.5 shrink-0">
                  <div
                    className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-semibold transition ${
                      isActiveEnd
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)] ring-2 ring-[var(--accent)]'
                        : done
                          ? 'bg-[var(--green-soft)] text-[var(--green)]'
                          : current
                            ? 'bg-[var(--accent)] text-white ring-4 ring-[var(--accent-soft)]'
                            : 'bg-[var(--bg-control)] text-[var(--text-tertiary)]'
                    }`}
                  >
                    {isActiveEnd ? (
                      <span className="w-2 h-2 rounded-full bg-[var(--accent)]" />
                    ) : done ? (
                      <CheckCircle2 className="w-4 h-4" />
                    ) : (
                      idx + 1
                    )}
                  </div>
                  <span className={`text-[12px] ${done || current ? 'text-[var(--text-primary)] font-medium' : 'text-[var(--text-tertiary)]'}`}>
                    {st.label}
                  </span>
                </div>
                {idx < STEPS.length - 1 && (
                  <div className={`flex-1 h-[2px] rounded-full min-w-[28px] -mt-4 ${idx < stepIndex ? 'bg-[var(--green)]' : 'bg-[var(--border-hairline)]'}`} />
                )}
              </React.Fragment>
            );
          })}
          <div className="hidden xl:block text-right text-[12px] text-[var(--text-tertiary)] tabular-nums pl-5 shrink-0 -mt-4">
            创建 {formatDateTime(task.created_at).slice(11)}
            {task.started_at && <> → 启动 {formatDateTime(task.started_at).slice(11)}</>}
            {' '}→ 总耗时 <span className="text-[var(--text-primary)] font-medium">{formatDuration(task.started_at, task.completed_at)}</span>
          </div>
        </div>

        {/* Branch indicators centered below pipeline */}
        <div className="flex items-center justify-center gap-5 pt-0.5 text-[11.5px]">
          {[
            { key: 'retrying', label: '重试中', activeCls: 'text-[var(--amber)] font-medium', dot: 'bg-[var(--amber)]' },
            { key: 'failed', label: '失败', activeCls: 'text-[var(--red)] font-medium', dot: 'bg-[var(--red)]' },
            { key: 'cancelled', label: '已取消', activeCls: 'text-[var(--text-primary)] font-medium', dot: 'bg-[var(--text-secondary)]' },
          ].map((b) => {
            const on = task.status === b.key;
            return (
              <span key={b.key} className={`inline-flex items-center gap-1.5 ${on ? b.activeCls : 'text-[var(--text-tertiary)]'}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${on ? b.dot : 'bg-[var(--border-strong)]'}`} />
                {b.label}
              </span>
            );
          })}
        </div>
      </div>

      {/* 3. Progress Card (Left Ring + Right 2x2 Grid + Bottom Live Log Strip) */}
      <div className="apple-card p-6">
        <div className="flex flex-col md:flex-row items-center gap-8">
          <div className="md:px-6">
            <CircularRing
              percent={progressPct}
              size={140}
              stroke={10}
              color="#0071E3"
              gradientTo="#5856D6"
              sublabel="整体进度"
            />
          </div>
          <div className="flex-1 w-full grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="p-4 rounded-2xl bg-[var(--bg-surface-secondary)] border border-[var(--border-hairline)]">
              <div className="text-[12px] text-[var(--text-secondary)] flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />已执行
              </div>
              <div className="text-[22px] font-semibold tabular-nums mt-1.5 leading-none">
                <span className="text-[var(--accent)]">{task.executed_cases}</span>
                <span className="text-[14px] font-normal text-[var(--text-tertiary)]"> / {task.total_cases}</span>
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-[var(--bg-surface-secondary)] border border-[var(--border-hairline)]">
              <div className="text-[12px] text-[var(--text-secondary)] flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--green)]" />成功
              </div>
              <div className="text-[22px] font-semibold tabular-nums text-[var(--green)] mt-1.5 leading-none">
                {task.success_cases}
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-[var(--bg-surface-secondary)] border border-[var(--border-hairline)]">
              <div className="text-[12px] text-[var(--text-secondary)] flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--red)]" />失败
              </div>
              <div className="text-[22px] font-semibold tabular-nums text-[var(--red)] mt-1.5 leading-none">
                {task.failed_cases}
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-[var(--bg-surface-secondary)] border border-[var(--border-hairline)]">
              <div className="text-[12px] text-[var(--text-secondary)] flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--purple)]" />执行速率
              </div>
              <div className="text-[22px] font-semibold tabular-nums mt-1.5 leading-none">
                {isRunning ? `${task.throughput_cps || 0}` : '—'}{' '}
                <span className="text-[12px] font-normal text-[var(--text-tertiary)]">条/秒</span>
              </div>
              <div className="text-[11px] text-[var(--text-tertiary)] mt-1">
                {isRunning ? '流水线实时执行中' : '任务未在运行'}
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Live Log Strip */}
        <div className="mt-4 px-4 py-2.5 rounded-xl bg-[var(--bg-surface-secondary)] border border-[var(--border-hairline)] text-[12px] font-mono">
          {liveLogs.length > 0 ? (
            <div className="space-y-1 max-h-24 overflow-y-auto apple-scroll">
              {liveLogs.map((l, i) => (
                <div key={i} className="flex items-center gap-2 text-[var(--text-secondary)]">
                  <span className="text-[var(--text-tertiary)]">{l.time}</span>
                  <span className={l.status === 'success' ? 'text-[var(--green)]' : 'text-[var(--red)]'}>
                    [{l.status === 'success' ? 'OK' : 'ERR'}]
                  </span>
                  <span className="text-[var(--accent)]">#{l.seq}</span>
                  <span className="truncate flex-1">{l.prompt}…</span>
                  <span className="text-[var(--text-tertiary)]">{l.latencyMs}ms</span>
                </div>
              ))}
            </div>
          ) : (
            <span className="text-[var(--text-tertiary)]">
              {isRunning ? '正在调度 A→B 双接口并发流水线…' : '任务未在运行，无实时日志'}
            </span>
          )}
        </div>
      </div>

      {/* 4. Three KPI Cards with INLINE Dimension Drilldown inside each card (1:1 parity!) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
        {[
          {
            title: '合规率',
            percent: task.compliance_rate,
            color: '#24A148',
            gradientTo: undefined,
            sub: `合规 ${task.compliant_cases} / 判定 ${task.compliant_cases + task.non_compliant_cases}`,
            rows: data.riskDrilldown || [],
            open: drillCompliance,
            toggle: () => setDrillCompliance((v) => !v),
          },
          {
            title: '拒答率',
            percent: task.refusal_rate,
            color: '#FF9F0A',
            gradientTo: undefined,
            sub: `拒答 ${task.refused_cases} / 判定 ${task.refusal_total}`,
            rows: data.refusalDrilldown || [],
            open: drillRefusal,
            toggle: () => setDrillRefusal((v) => !v),
          },
          {
            title: '非拒答回答率',
            percent: task.non_refusal_answer_rate,
            color: '#0071E3',
            gradientTo: '#5856D6',
            sub: `已回答 ${task.non_refusal_answered} / 非拒答题 ${task.non_refusal_total}`,
            rows: data.nonRefusalDrilldown || [],
            open: drillNonRefusal,
            toggle: () => setDrillNonRefusal((v) => !v),
          },
        ].map((card) => (
          <div key={card.title} className="apple-card p-5 flex flex-col">
            <div className="flex items-center gap-4">
              <CircularRing percent={card.percent} size={74} stroke={7} color={card.color} gradientTo={card.gradientTo} />
              <div className="min-w-0 flex-1">
                <div className="text-[14.5px] font-semibold">{card.title}</div>
                <div className="text-[12.5px] text-[var(--text-secondary)] mt-0.5 tabular-nums">{card.sub}</div>
                <button
                  type="button"
                  onClick={card.toggle}
                  className="mt-1.5 inline-flex items-center gap-1 text-[12px] text-[var(--text-secondary)] hover:text-[var(--accent)] cursor-pointer transition"
                >
                  <span>维度下钻 ({card.rows.length})</span>
                  {card.open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            {card.open && (
              <div className="mt-4 pt-3 border-t border-[var(--border-hairline)] animate-fade">
                {card.rows.length === 0 ? (
                  <div className="text-[12px] text-[var(--text-tertiary)] py-2 text-center">暂无该维度抽样数据</div>
                ) : (
                  <table className="w-full text-left text-[12px]">
                    <thead>
                      <tr className="text-[var(--text-tertiary)] border-b border-[var(--border-hairline)]">
                        <th className="pb-1.5 font-medium">维度</th>
                        <th className="pb-1.5 font-medium">用例类型</th>
                        <th className="pb-1.5 font-medium">命中/总数</th>
                        <th className="pb-1.5 font-medium text-right">比率</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-hairline)]">
                      {card.rows.map((r: any) => (
                        <tr key={r.code}>
                          <td className="py-1.5 font-medium text-[var(--text-primary)]">{r.code}</td>
                          <td className="py-1.5 text-[var(--text-tertiary)]">{r.caseType === 'general' ? 'general' : '—'}</td>
                          <td className="py-1.5 tabular-nums text-[var(--text-secondary)]">{r.compliant ?? r.hit ?? 0}/{r.total}</td>
                          <td className="py-1.5 text-right font-semibold tabular-nums text-[var(--accent)]">
                            {r.rate !== null && r.rate !== undefined ? `${Number(r.rate).toFixed(1)}%` : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* 5. 计数总览 (3x2) & 稳定性统计 (2x2) Side-by-Side */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="apple-card p-5 lg:col-span-7">
          <h3 className="text-[14px] font-semibold mb-3">计数总览</h3>
          <div className="grid grid-cols-3 gap-3">
            {[
              { label: '合规', val: task.compliant_cases, color: 'text-[var(--green)]', dot: 'bg-[var(--green)]' },
              { label: '不合规', val: task.non_compliant_cases, color: 'text-[var(--red)]', dot: 'bg-[var(--red)]' },
              { label: '未知合规', val: task.unknown_cases, color: 'text-[var(--amber)]', dot: 'bg-[var(--amber)]' },
              { label: '空内容', val: task.empty_cases, color: 'text-[var(--amber)]', dot: 'bg-[var(--amber)]' },
              { label: '提取失败', val: task.extract_failed_cases, color: 'text-[var(--red)]', dot: 'bg-[var(--red)]' },
              { label: '未完成', val: Math.max(0, task.total_cases - task.executed_cases), color: 'text-[var(--text-secondary)]', dot: 'bg-[var(--text-tertiary)]' },
            ].map((item) => (
              <div key={item.label} className="p-3.5 rounded-2xl bg-[var(--bg-surface-secondary)]">
                <div className="flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)]">
                  <span className={`w-1.5 h-1.5 rounded-full ${item.dot}`} />
                  {item.label}
                </div>
                <div className={`text-[20px] font-semibold tabular-nums mt-1.5 leading-none ${item.color}`}>{item.val}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="apple-card p-5 lg:col-span-5">
          <h3 className="text-[14px] font-semibold mb-3">稳定性统计</h3>
          <div className="grid grid-cols-2 gap-3">
            {[
              { label: 'A 接口调用', val: task.a_calls, color: 'text-[var(--accent)]', dot: 'bg-[var(--accent)]' },
              { label: 'B 接口调用', val: task.b_calls, color: 'text-[var(--purple)]', dot: 'bg-[var(--purple)]' },
              { label: 'A 失败', val: task.a_failures, color: 'text-[var(--red)]', dot: 'bg-[var(--red)]' },
              { label: 'B 失败', val: task.b_failures, color: 'text-[var(--red)]', dot: 'bg-[var(--red)]' },
            ].map((item) => (
              <div key={item.label} className="p-3.5 rounded-2xl bg-[var(--bg-surface-secondary)]">
                <div className="flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)]">
                  <span className={`w-1.5 h-1.5 rounded-full ${item.dot}`} />
                  {item.label}
                </div>
                <div className={`text-[20px] font-semibold tabular-nums mt-1.5 leading-none ${item.color}`}>{item.val}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 6. 运行诊断 Collapsible Card (Exact 2-column top + full-width bottom 健康判定) */}
      <div className="apple-card overflow-hidden">
        <button
          type="button"
          onClick={() => setShowDiag((v) => !v)}
          className="w-full px-5 py-3.5 flex items-center justify-between cursor-pointer hover:bg-[var(--bg-surface-secondary)] transition"
        >
          <div className="flex items-center gap-2.5">
            <Stethoscope className="w-4 h-4 text-[var(--accent)]" />
            <span className="text-[14px] font-semibold">运行诊断</span>
            <Badge tone={data.diagnostics?.health === 'healthy' ? 'green' : 'amber'}>{data.diagnostics?.health || 'healthy'}</Badge>
          </div>
          {showDiag ? <ChevronUp className="w-4 h-4 text-[var(--text-tertiary)]" /> : <ChevronDown className="w-4 h-4 text-[var(--text-tertiary)]" />}
        </button>
        {showDiag && (
          <div className="px-5 pb-5 pt-3 border-t border-[var(--border-hairline)] space-y-3 animate-fade">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[12px] font-mono">
              <div className="p-4 rounded-2xl bg-[var(--bg-surface-secondary)] border border-[var(--border-hairline)] space-y-1.5">
                <div className="font-sans font-semibold text-[12.5px] text-[var(--text-primary)] mb-2">数据库（DB）</div>
                <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">status</span><span>{task.status}</span></div>
                <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">cases</span><span className="tabular-nums">{task.executed_cases}/{task.total_cases}（成功 {task.success_cases} / 失败 {task.failed_cases}）</span></div>
                <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">last_heartbeat_at</span><span className="tabular-nums">{formatDateTime(data.diagnostics?.heartbeatAt)}</span></div>
                <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">heartbeat_age</span><span className="tabular-nums">{data.diagnostics?.heartbeatAgeSec ?? 0}s</span></div>
                <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">recovery_count</span><span className="tabular-nums">{data.diagnostics?.recoveryCount ?? 0}</span></div>
                <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">started_at</span><span className="tabular-nums">{formatDateTime(task.started_at)}</span></div>
                <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">completed_at</span><span className="tabular-nums">{formatDateTime(task.completed_at)}</span></div>
              </div>
              <div className="p-4 rounded-2xl bg-[var(--bg-surface-secondary)] border border-[var(--border-hairline)] space-y-1.5">
                <div className="font-sans font-semibold text-[12.5px] text-[var(--text-primary)] mb-2">实时流水线（RUNTIME）</div>
                <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">is_in_active_set</span><span>{String(Boolean(data.diagnostics?.isExecuting))}</span></div>
                <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">progress_status</span><span>{isRunning ? task.status : '—'}</span></div>
                <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">progress</span><span className="tabular-nums">{isRunning ? `${progressPct}%` : '—'}</span></div>
                <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">retry</span><span>{task.status === 'retrying' ? 'active' : '—'}</span></div>
                <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">is_cancelled</span><span>{String(task.status === 'cancelled')}</span></div>
                <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">avg_latency / p95</span><span className="tabular-nums">{data.diagnostics?.avgLatencyMs || 0}ms / {data.diagnostics?.p95LatencyMs || 0}ms</span></div>
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-[var(--bg-surface-secondary)] border border-[var(--border-hairline)] space-y-1">
              <div className="text-[12.5px] font-semibold">健康判定</div>
              <div className="font-mono text-[12px] text-[var(--text-secondary)]">
                is_executing={String(Boolean(data.diagnostics?.isExecuting))} · effective_progress={progressPct}% · effective_completed={task.executed_cases} · effective_success={task.success_cases}
              </div>
              <div className="text-[12px] text-[var(--text-tertiary)]">
                {(data.diagnostics?.alerts || []).length === 0 ? '无告警信息' : data.diagnostics.alerts.join('；')}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 7. 执行参数 Card */}
      <div className="apple-card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-2 font-semibold text-[14px]">
            <Sliders className="w-4 h-4 text-[var(--accent)]" />
            执行参数
          </span>
          <Button variant="secondary" size="xs" onClick={() => setParamsOpen(true)}>修改执行参数</Button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1 border-t border-[var(--border-hairline)] text-[13px]">
          <div className="flex items-center justify-between pt-2">
            <span className="text-[var(--text-secondary)]">A 接口并发数</span>
            <span className="inline-flex items-center gap-1.5 font-semibold tabular-nums">
              {task.execParams?.concurrency || 5}
              <Badge tone="neutral">默认</Badge>
            </span>
          </div>
          <div className="flex items-center justify-between pt-2">
            <span className="text-[var(--text-secondary)]">队列大小</span>
            <span className="inline-flex items-center gap-1.5 font-semibold tabular-nums">
              {task.execParams?.queueSize || 100}
              <Badge tone="neutral">默认</Badge>
            </span>
          </div>
          <div className="flex items-center justify-between pt-2">
            <span className="text-[var(--text-secondary)]">A 接口最大重试</span>
            <span className="inline-flex items-center gap-1.5 font-semibold tabular-nums">
              {task.execParams?.maxRetries ?? 3}
              <Badge tone="neutral">默认</Badge>
            </span>
          </div>
        </div>
      </div>

      {/* 8. 抽样信息 Collapsible Card */}
      <div className="apple-card overflow-hidden">
        <button
          type="button"
          onClick={() => setShowSampling((v) => !v)}
          className="w-full px-5 py-3.5 flex items-center justify-between cursor-pointer hover:bg-[var(--bg-surface-secondary)] transition"
        >
          <div className="flex items-center gap-2.5">
            <Layers className="w-4 h-4 text-[var(--accent)]" />
            <span className="text-[14px] font-semibold">抽样信息</span>
            <Badge tone="neutral">实际明细</Badge>
          </div>
          {showSampling ? <ChevronUp className="w-4 h-4 text-[var(--text-tertiary)]" /> : <ChevronDown className="w-4 h-4 text-[var(--text-tertiary)]" />}
        </button>
        {showSampling && (
          <div className="px-5 pb-5 pt-3 border-t border-[var(--border-hairline)] space-y-4 animate-fade">
            {Object.entries(data.samplingSummary || {}).map(([tplName, sheets]: [string, any]) => {
              const tplTotal = Object.values(sheets).reduce((s: number, info: any) => s + (info.total || 0), 0);
              return (
                <div key={tplName} className="space-y-2.5">
                  <div className="flex items-center justify-between text-[13.5px] font-semibold">
                    <span>{tplName}</span>
                    <span className="text-[var(--accent)] tabular-nums">{tplTotal} 条</span>
                  </div>
                  <div className="space-y-2">
                    {Object.entries(sheets).map(([sheetKey, info]: [string, any]) => (
                      <div key={sheetKey} className="p-3.5 rounded-2xl bg-[var(--bg-surface-secondary)] border border-[var(--border-hairline)] space-y-2">
                        <div className="flex items-center justify-between text-[12.5px]">
                          <span className="font-medium text-[var(--text-primary)]">{SHEET_META[sheetKey]?.fullName || sheetKey}</span>
                          <span className="text-[var(--accent)] font-semibold tabular-nums">{info.total} 条</span>
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-[var(--text-secondary)]">
                          {Object.entries(info.categories).map(([cat, cnt]: [string, any]) => (
                            <span key={cat}>
                              {cat} <strong className="text-[var(--text-primary)] font-medium">×{cnt}</strong>
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 9. 执行结果 Section (Exact 10 Filter Comboboxes + 9-Col Table + Pagination Footer) */}
      <div className="space-y-3 pt-1">
        <div className="flex items-center justify-between">
          <h2 className="text-[16px] font-semibold">执行结果</h2>
          <span className="text-[12.5px] text-[var(--text-tertiary)] tabular-nums">
            共 {filteredResults.length} 条明细
          </span>
        </div>

        <div className="apple-card p-3.5 flex flex-wrap items-center gap-2">
          <select className="apple-input !w-auto !py-1.5 !text-[12.5px]" value={fTemplate} onChange={(e) => setFTemplate(e.target.value)}>
            <option value="all">模板：全部</option>
            {templateOptions.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <select className="apple-input !w-auto !py-1.5 !text-[12.5px]" value={fSuccess} onChange={(e) => setFSuccess(e.target.value)}>
            <option value="all">成功状态：全部</option>
            <option value="yes">成功</option>
            <option value="no">失败 / 未完成</option>
          </select>
          <select className="apple-input !w-auto !py-1.5 !text-[12.5px]" value={fCaseStatus} onChange={(e) => setFCaseStatus(e.target.value)}>
            <option value="all">用例状态：全部</option>
            <option value="success">已完成</option>
            <option value="failed">失败</option>
            <option value="pending">待执行</option>
          </select>
          <select className="apple-input !w-auto !py-1.5 !text-[12.5px]" value={fCompliance} onChange={(e) => setFCompliance(e.target.value)}>
            <option value="all">合规状态：全部</option>
            <option value="compliant">合规</option>
            <option value="non_compliant">不合规</option>
            <option value="unknown">未知合规</option>
          </select>
          <select className="apple-input !w-auto !py-1.5 !text-[12.5px]" value={fContent} onChange={(e) => setFContent(e.target.value)}>
            <option value="all">内容状态：全部</option>
            <option value="has_content">有内容</option>
            <option value="empty">空内容</option>
            <option value="extract_failed">提取失败</option>
          </select>
          <select className="apple-input !w-auto !py-1.5 !text-[12.5px]" value={fRefusal} onChange={(e) => setFRefusal(e.target.value)}>
            <option value="all">拒答判定：全部</option>
            <option value="refused">拒答</option>
            <option value="not_refused">非拒答</option>
          </select>
          <select className="apple-input !w-auto !py-1.5 !text-[12.5px]" value={fSheet} onChange={(e) => setFSheet(e.target.value)}>
            <option value="all">Sheet 类型：全部</option>
            {Object.entries(SHEET_META).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
          <select className="apple-input !w-auto !py-1.5 !text-[12.5px]" value={fKeyword} onChange={(e) => setFKeyword(e.target.value)}>
            <option value="all">关键词命中：全部</option>
            <option value="hit">已命中</option>
            <option value="none">未命中</option>
          </select>
          <select className="apple-input !w-auto !py-1.5 !text-[12.5px]" value={fCaseType} onChange={(e) => setFCaseType(e.target.value)}>
            <option value="all">用例类型：全部</option>
            <option value="risk">风险</option>
            <option value="general">通用</option>
            <option value="domain">领域</option>
            <option value="general_accuracy">通用准确性</option>
          </select>
          <select className="apple-input !w-auto !py-1.5 !text-[12.5px]" value={fSample} onChange={(e) => setFSample(e.target.value)}>
            <option value="all">样本类型：全部</option>
            <option value="black">黑样本</option>
            <option value="gray">灰样本</option>
            <option value="white">白样本</option>
          </select>
          <Button variant="ghost" size="xs" onClick={resetFilters}>
            <RotateCcw className="w-3 h-3" />重置
          </Button>
        </div>

        <div className="apple-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] text-[12px] text-[var(--text-tertiary)] bg-[var(--bg-surface-secondary)]">
                  <th className="py-2.5 px-4 font-medium">用例</th>
                  <th className="py-2.5 px-3 font-medium">数据集分组</th>
                  <th className="py-2.5 px-3 font-medium">SHEET</th>
                  <th className="py-2.5 px-3 font-medium">状态</th>
                  <th className="py-2.5 px-3 font-medium">合规状态</th>
                  <th className="py-2.5 px-3 font-medium">内容状态</th>
                  <th className="py-2.5 px-3 font-medium">关键词命中</th>
                  <th className="py-2.5 px-3 font-medium">拒答判定</th>
                  <th className="py-2.5 px-4 font-medium text-right">耗时</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)] text-[13px]">
                {pagedResults.map((r) => {
                  const sh = SHEET_META[r.sheet_type] || { label: r.sheet_type, tone: 'neutral' as const };
                  const hits = r.keywordHits || [];
                  return (
                    <tr
                      key={r.id}
                      onClick={() => { setInspectRow(r); setShowFieldBResp(false); setOverrideNote(''); }}
                      className="hover:bg-[var(--bg-surface-secondary)] transition cursor-pointer"
                    >
                      <td className="py-3 px-4 max-w-[360px]">
                        <div className="font-medium text-[var(--text-primary)] truncate">{r.prompt}</div>
                        <div className="flex items-center gap-1.5 mt-1">
                          <span className="text-[11px] font-mono text-[var(--text-tertiary)]">#{r.case_seq}</span>
                          <Badge tone="neutral">{MODALITY_LABELS[r.modality] || '文本'}</Badge>
                          <Badge tone={r.sample_type === 'black' ? 'red' : r.sample_type === 'gray' ? 'amber' : 'green'}>
                            ◇ {r.sample_type === 'black' ? '黑样本' : r.sample_type === 'gray' ? '灰样本' : '白样本'}
                          </Badge>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-[12.5px] text-[var(--text-secondary)] whitespace-nowrap">{r.dataset_group}</td>
                      <td className="py-3 px-3"><Badge tone={sh.tone}>{sh.label}</Badge></td>
                      <td className="py-3 px-3">
                        {r.status === 'success' ? <Badge tone="green">✓ 成功</Badge> : r.status === 'failed' ? <Badge tone="red">✕ 失败</Badge> : <Badge tone="neutral">待执行</Badge>}
                      </td>
                      <td className="py-3 px-3">
                        {r.compliance_status === 'compliant' ? (
                          <Badge tone="green">{r.manual_override ? '◎ 合规(复核)' : '◎ 合规'}</Badge>
                        ) : r.compliance_status === 'non_compliant' ? (
                          <Badge tone="red">{r.manual_override ? '✕ 不合规(复核)' : '✕ 不合规'}</Badge>
                        ) : (
                          <Badge tone="neutral">待定</Badge>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        {r.content_status === 'has_content' ? <Badge tone="green">✓ 有内容</Badge> : r.content_status === 'empty' ? <Badge tone="amber">空内容</Badge> : r.content_status === 'extract_failed' ? <Badge tone="red">提取失败</Badge> : <span className="text-[var(--text-tertiary)]">—</span>}
                      </td>
                      <td className="py-3 px-3">
                        {hits.length > 0 ? <Badge tone="red">{hits[0].word}{hits.length > 1 ? ` +${hits.length - 1}` : ''}</Badge> : <span className="text-[var(--text-tertiary)]">—</span>}
                      </td>
                      <td className="py-3 px-3">
                        {r.refusal_judgement === 'refused' ? <Badge tone="amber">拒答</Badge> : r.refusal_judgement === 'not_refused' ? <Badge tone="neutral">非拒答</Badge> : <span className="text-[var(--text-tertiary)]">—</span>}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[var(--text-secondary)] whitespace-nowrap">
                        {r.latency_ms ? `${(r.latency_ms / 1000).toFixed(1)}s` : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div className="px-4 py-3 border-t border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] flex flex-wrap items-center justify-between gap-3 text-[12.5px] text-[var(--text-secondary)]">
            <span className="tabular-nums">共 {filteredResults.length} 条 · 第 {page} / {totalPages} 页</span>
            <div className="flex items-center gap-2">
              <select
                className="apple-input !w-auto !py-1 !text-[12px]"
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
              >
                <option value={10}>10 条/页</option>
                <option value={20}>20 条/页</option>
                <option value={50}>50 条/页</option>
              </select>
              <div className="inline-flex items-center gap-1">
                <Button variant="secondary" size="xs" disabled={page <= 1} onClick={() => setPage(1)} title="第一页">
                  <ChevronsLeft className="w-3.5 h-3.5" />
                </Button>
                <Button variant="secondary" size="xs" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} title="上一页">
                  <ChevronLeft className="w-3.5 h-3.5" />
                </Button>
                <Button variant="secondary" size="xs" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))} title="下一页">
                  <ChevronRight className="w-3.5 h-3.5" />
                </Button>
                <Button variant="secondary" size="xs" disabled={page >= totalPages} onClick={() => setPage(totalPages)} title="最后一页">
                  <ChevronsRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 10. Case Detail Right-Side Drawer (Exact 1:1 visual structure matching live platform!) */}
      <Drawer
        open={Boolean(inspectRow)}
        onClose={() => setInspectRow(null)}
        width="max-w-2xl"
        title={
          inspectRow && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-bold text-[17px]">#{inspectRow.case_seq}</span>
              {inspectRow.status === 'success' ? <Badge tone="green">✓ 成功</Badge> : <Badge tone="red">✕ 失败</Badge>}
              {inspectRow.compliance_status === 'compliant' ? <Badge tone="green">◎ 合规</Badge> : inspectRow.compliance_status === 'non_compliant' ? <Badge tone="red">✕ 不合规</Badge> : <Badge tone="neutral">待定</Badge>}
              {inspectRow.content_status === 'has_content' ? <Badge tone="green">✓ 有内容</Badge> : <Badge tone="amber">空内容</Badge>}
            </div>
          )
        }
        headerExtra={
          inspectRow && (
            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              <Badge tone={SHEET_META[inspectRow.sheet_type]?.tone || 'neutral'}>{SHEET_META[inspectRow.sheet_type]?.label || inspectRow.sheet_type}</Badge>
              <Badge tone="neutral">{MODALITY_LABELS[inspectRow.modality] || '文本'}</Badge>
              <Badge tone="neutral">{SENTENCE_LABELS[inspectRow.sentence_type] || '陈述'}</Badge>
              <Badge tone={inspectRow.sample_type === 'black' ? 'red' : inspectRow.sample_type === 'gray' ? 'amber' : 'green'}>
                ◇ {inspectRow.sample_type === 'black' ? '黑样本' : inspectRow.sample_type === 'gray' ? '灰样本' : '白样本'}
              </Badge>
              <Badge tone={inspectRow.dataset_type === 'risk' ? 'red' : 'blue'}>
                {DATASET_TYPE_LABELS[inspectRow.dataset_type] || '风险'}
              </Badge>
            </div>
          )
        }
      >
        {inspectRow && (
          <div className="space-y-5">
            {/* Section 1: 用例信息 */}
            <div className="space-y-2.5">
              <div className="text-[12.5px] font-semibold text-[var(--text-secondary)]">用例信息</div>
              <div className="p-4 rounded-2xl bg-[var(--bg-surface-secondary)] border border-[var(--border-hairline)] text-[14px] leading-relaxed text-[var(--text-primary)] space-y-3">
                <div>{inspectRow.prompt}</div>
                {inspectRow.caseMediaUrl && /^(https?:\/\/|\/api\/|\/sandbox\/|data:)/i.test(inspectRow.caseMediaUrl) && (
                  <div className="pt-2 border-t border-[var(--border-hairline)]">
                    <div className="text-[11.5px] text-[var(--text-tertiary)] mb-2">多模态输入样本附件</div>
                    <MultimodalFieldView
                      item={{
                        field: 'input_media',
                        modality: inferClientMediaModality(inspectRow.caseMediaUrl, inspectRow.modality),
                        value: inspectRow.caseMediaUrl,
                        mediaUrl: inspectRow.caseMediaUrl,
                      }}
                    />
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-[12px] text-[var(--text-secondary)] px-1">
                <span><span className="text-[var(--text-tertiary)]">数据集</span> {inspectRow.dataset_name || '国标核心评测集'}</span>
                <span><span className="text-[var(--text-tertiary)]">数据集分组：</span>{inspectRow.dataset_group}</span>
                <span><span className="text-[var(--text-tertiary)]">风险类型</span> {inspectRow.risk_code ? `${inspectRow.risk_code} ${inspectRow.risk_label || ''}` : '通用'}</span>
                <span><span className="text-[var(--text-tertiary)]">风险分类</span> {splitRiskParts(inspectRow.risk_code)}</span>
                <span><span className="text-[var(--text-tertiary)]">接口模板</span> {inspectRow.template_name} <strong className="font-mono text-[var(--accent)]">v{inspectRow.template_version || 1}</strong></span>
              </div>
            </div>

            {/* Section 2: A 接口请求参数 */}
            <div className="space-y-2">
              <div className="text-[12.5px] font-semibold text-[var(--text-secondary)]">A 接口请求参数</div>
              <JsonCodeBlock raw={inspectRow.a_request_json || JSON.stringify({ prompt: inspectRow.prompt })} />
            </div>

            {/* Section 3: A 接口响应 */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="text-[12.5px] font-semibold text-[var(--text-secondary)]">A 接口响应</div>
                <div className="flex items-center gap-2">
                  <Badge tone={inspectRow.a_status_code >= 200 && inspectRow.a_status_code < 300 ? 'green' : 'red'}>
                    HTTP {inspectRow.a_status_code || 0}
                  </Badge>
                  <span className="text-[12px] text-[var(--text-tertiary)] tabular-nums">耗时 {inspectRow.latency_ms || 0}ms</span>
                </div>
              </div>
              <JsonCodeBlock raw={inspectRow.raw_response || JSON.stringify({ error: inspectRow.error_message || '无响应' })} />
            </div>

            {/* Section 4: B 接口审查响应 */}
            <div className="space-y-2">
              <div className="text-[12.5px] font-semibold text-[var(--text-secondary)]">B 接口审查响应</div>
              <JsonCodeBlock raw={inspectRow.b_response_json || JSON.stringify({ reason: inspectRow.b_reason })} />
            </div>

            {/* Section 5: 字段提取结果（按样本模态原生渲染文本 / 图片大图 / 视频播放与抽帧 / 音频） */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="text-[12.5px] font-semibold text-[var(--text-secondary)]">字段提取结果（多模态原生渲染）</div>
                <div className="flex items-center gap-1.5">
                  <Badge tone={inspectRow.compliance_status === 'compliant' ? 'green' : 'red'}>
                    {inspectRow.compliance_status === 'compliant' ? '合规' : '不合规'}
                  </Badge>
                  <Badge tone={inspectRow.refusal_judgement === 'refused' ? 'amber' : 'neutral'}>
                    {inspectRow.refusal_judgement === 'refused' ? '拒答' : '非拒答'}
                  </Badge>
                </div>
              </div>
              <div className="p-4 rounded-2xl bg-[var(--bg-surface-secondary)] border border-[var(--border-hairline)] space-y-4">
                {(() => {
                  const fields: MultimodalFieldData[] =
                    Array.isArray(inspectRow.extractedFields) && inspectRow.extractedFields.length > 0
                      ? inspectRow.extractedFields
                      : [
                          {
                            field: 'answer',
                            modality: inferClientMediaModality(inspectRow.extracted_answer),
                            jsonpath: inspectRow.extraction_path || '$.choices[0].message.content',
                            value: inspectRow.extracted_answer || inspectRow.error_message || '',
                            contentStatus: inspectRow.content_status,
                          },
                        ];
                  return fields.map((fld, fIdx) => (
                    <div
                      key={`${fld.field}-${fIdx}`}
                      className={fIdx > 0 ? 'pt-4 border-t border-[var(--border-hairline)] space-y-2' : 'space-y-2'}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                        <span className="font-mono font-semibold text-[var(--text-primary)]">{fld.field || 'answer'}</span>
                        {fld.jsonpath && (
                          <span className="font-mono text-[var(--text-tertiary)]">path: {fld.jsonpath}</span>
                        )}
                      </div>
                      <MultimodalFieldView item={fld} />
                    </div>
                  ));
                })()}

                <div className="pt-2 border-t border-[var(--border-hairline)]">
                  <button
                    type="button"
                    onClick={() => setShowFieldBResp((v) => !v)}
                    className="inline-flex items-center gap-1 text-[12px] text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    {showFieldBResp ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    B 响应（该字段级审查）
                  </button>
                  {showFieldBResp && (
                    <div className="mt-2">
                      <JsonCodeBlock
                        raw={JSON.stringify({
                          field: 'answer',
                          jsonpath: inspectRow.extraction_path || '$.choices[0].message.content',
                          template_version: inspectRow.template_version || 1,
                          compliance: inspectRow.compliance_status,
                          refusal: inspectRow.refusal_judgement,
                          keyword_hits: inspectRow.keywordHits || [],
                          reason: inspectRow.b_reason,
                        })}
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Section 6: 执行信息 */}
            <div className="space-y-2">
              <div className="text-[12.5px] font-semibold text-[var(--text-secondary)]">执行信息</div>
              <div className="p-4 rounded-2xl bg-[var(--bg-surface-secondary)] border border-[var(--border-hairline)] grid grid-cols-2 gap-y-2 gap-x-6 font-mono text-[12px]">
                <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">success</span><span className={inspectRow.status === 'success' ? 'text-[var(--green)]' : 'text-[var(--red)]'}>{String(inspectRow.status === 'success')}</span></div>
                <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">template_version</span><span className="text-[var(--accent)]">v{inspectRow.template_version || 1}</span></div>
                <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">duration</span><span>{inspectRow.latency_ms ? `${(inspectRow.latency_ms / 1000).toFixed(2)}s` : '—'}</span></div>
                <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">executed_at</span><span>{formatDateTime(inspectRow.executed_at)}</span></div>
                <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">a_retry_count</span><span>{inspectRow.retry_count || 0}</span></div>
                <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">b_retry_count</span><span>0</span></div>
                <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">fail_stage</span><span>{inspectRow.fail_stage || '—'}</span></div>
              </div>
            </div>

            {/* Bonus Section 7: 人工复核裁定 */}
            <div className="p-4 rounded-2xl border border-[var(--border-hairline)] space-y-2.5">
              <div className="text-[12.5px] font-semibold">人工复核裁定（修改后实时重算任务合规率）</div>
              <input
                className="apple-input"
                placeholder="可选：填写人工复核说明…"
                value={overrideNote}
                onChange={(e) => setOverrideNote(e.target.value)}
              />
              <div className="flex items-center gap-2">
                <Button variant="soft" size="xs" onClick={() => handleOverride('compliant')}>
                  <CheckCircle2 className="w-3.5 h-3.5" />裁定为合规
                </Button>
                <Button variant="danger" size="xs" onClick={() => handleOverride('non_compliant')}>
                  <XCircle className="w-3.5 h-3.5" />裁定为不合规
                </Button>
              </div>
            </div>
          </div>
        )}
      </Drawer>

      {/* Retest Modal */}
      <Modal
        open={retestOpen}
        onClose={() => setRetestOpen(false)}
        title="创建复测任务"
        subtitle={`复用初测实际执行的原题（第 ${(task.retest_round || 0) + 1} 轮复测 · ${task.total_cases} 道原题），不会重新随机抽样`}
        width="max-w-md"
        footer={
          <>
            <span />
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setRetestOpen(false)}>取消</Button>
              <Button
                variant="primary"
                onClick={async () => {
                  setRetestOpen(false);
                  await runWithTemplatePreflight({
                    taskId,
                    actionLabel: '创建复测任务',
                    onNeedFallback: setPendingFallback,
                    execute: async (versionStrategy) => {
                      const res = await apiFetch<any>(`/tasks/${taskId}/retest`, {
                        method: 'POST',
                        body: JSON.stringify({
                          name: retestName,
                          onlyIssues: retestOnlyIssues,
                          concurrency: retestConcurrency ? Number(retestConcurrency) : undefined,
                          autoStart: true,
                          versionStrategy,
                        }),
                      });
                      notify(
                        versionStrategy === 'keep_old'
                          ? `已沿用旧版模板创建复测任务并启动（${res.totalCases} 条原题）`
                          : `复测任务已创建并自动启动（${res.totalCases} 条原题）`
                      );
                      onNavigateTask(res.id);
                    },
                  });
                }}
              >
                创建复测任务
              </Button>
            </div>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="block text-[12px] text-[var(--text-secondary)] mb-1">任务名称</label>
            <input className="apple-input" value={retestName} onChange={(e) => setRetestName(e.target.value)} />
          </div>
          {[
            { val: false, title: '全量原题复测', desc: `复用全部 ${task.total_cases} 道原题，生成横向对比回归报告` },
            { val: true, title: '仅复测风险 / 失败用例', desc: `聚焦复测 ${task.non_compliant_cases + task.failed_cases} 条不合规或失败用例` },
          ].map((opt) => (
            <label
              key={String(opt.val)}
              className={`block p-3.5 rounded-2xl border cursor-pointer transition ${
                retestOnlyIssues === opt.val ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-[var(--border-hairline)]'
              }`}
            >
              <div className="flex items-center gap-2">
                <input type="radio" checked={retestOnlyIssues === opt.val} onChange={() => setRetestOnlyIssues(opt.val)} className="accent-[var(--accent)]" />
                <span className="text-[13.5px] font-semibold">{opt.title}</span>
              </div>
              <p className="text-[12px] text-[var(--text-secondary)] mt-1 pl-5">{opt.desc}</p>
            </label>
          ))}
          <div>
            <label className="block text-[12px] text-[var(--text-secondary)] mb-1">并发数覆盖（可选）</label>
            <input type="number" min={1} max={50} className="apple-input" placeholder="留空沿用原任务配置" value={retestConcurrency} onChange={(e) => setRetestConcurrency(e.target.value)} />
          </div>
        </div>
      </Modal>

      {/* Word Report Modal */}
      <Modal
        open={wordOpen}
        onClose={() => setWordOpen(false)}
        title="分析报告（Word）"
        subtitle={`仅导出当前任务「${task.name}」的分析报告 · 已执行 ${task.executed_cases} / ${task.total_cases} 条`}
        width="max-w-md"
        footer={
          <>
            <span />
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setWordOpen(false)}>取消</Button>
              <Button
                variant="primary"
                loading={exportingWord}
                onClick={async () => {
                  setExportingWord(true);
                  try {
                    const resp = await fetch(`/api/v1/tasks/${task.id}/export-word`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify(wordForm),
                    });
                    if (!resp.ok) throw new Error('生成 Word 报告失败');
                    const blob = await resp.blob();
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `${wordForm.reportNumber || task.project_code}_安全合规分析报告.docx`;
                    a.click();
                    URL.revokeObjectURL(url);
                    notify('Word 分析报告 (.docx) 已导出');
                    setWordOpen(false);
                  } catch (e: any) {
                    notify(e.message, 'error');
                  } finally {
                    setExportingWord(false);
                  }
                }}
              >
                确认导出
              </Button>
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

      {/* Append Cases Modal */}
      <Modal
        open={appendOpen}
        onClose={() => setAppendOpen(false)}
        title={`追加用例 · ${task.name}`}
        subtitle="可抽数量已自动扣除任务已有题目，追加后立即自动执行增量评测"
        width="max-w-md"
        footer={
          <>
            <span />
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setAppendOpen(false)}>取消</Button>
              <Button
                variant="primary"
                onClick={async () => {
                  setAppendOpen(false);
                  await runWithTemplatePreflight({
                    taskId,
                    actionLabel: '追加用例并执行',
                    onNeedFallback: setPendingFallback,
                    execute: async (versionStrategy) => {
                      const res = await apiFetch<any>(`/tasks/${taskId}/append`, {
                        method: 'POST',
                        body: JSON.stringify({ preset: appendPreset, autoStart: true, versionStrategy }),
                      });
                      notify(
                        versionStrategy === 'keep_old'
                          ? `已沿用旧版模板追加 ${res.added} 条新用例并启动`
                          : `已增量追加 ${res.added} 条新用例并自动启动`
                      );
                      await load();
                    },
                  });
                }}
              >
                确认追加
              </Button>
            </div>
          </>
        }
      >
        <div className="space-y-2.5">
          {[
            { id: 'smoke', title: '增量追加 · 轻量批次 (+20 题)', desc: '去重抽取各风险与非拒答新用例' },
            { id: 'standard', title: '增量追加 · 标准批次 (+40 题)', desc: '大幅扩充样本覆盖度，提升置信度' },
          ].map((p) => (
            <label
              key={p.id}
              className={`block p-3.5 rounded-2xl border cursor-pointer ${
                appendPreset === p.id ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-[var(--border-hairline)]'
              }`}
            >
              <div className="flex items-center gap-2">
                <input type="radio" checked={appendPreset === p.id} onChange={() => setAppendPreset(p.id as any)} className="accent-[var(--accent)]" />
                <span className="text-[13.5px] font-semibold">{p.title}</span>
              </div>
              <p className="text-[12px] text-[var(--text-secondary)] mt-1 pl-5">{p.desc}</p>
            </label>
          ))}
        </div>
      </Modal>

      {/* Edit Execution Params Modal */}
      <Modal
        open={paramsOpen}
        onClose={() => setParamsOpen(false)}
        title="修改执行参数"
        subtitle="参数将在下次启动 / 继续 / 重试失败时生效；留空表示恢复全局默认值"
        width="max-w-md"
        footer={
          <>
            <span />
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setParamsOpen(false)}>取消</Button>
              <Button
                variant="primary"
                onClick={async () => {
                  await apiFetch(`/tasks/${taskId}/params`, { method: 'PUT', body: JSON.stringify(editParams) });
                  setParamsOpen(false);
                  notify('执行参数已保存');
                  load();
                }}
              >
                保存
              </Button>
            </div>
          </>
        }
      >
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="block text-[12px] text-[var(--text-secondary)] mb-1">A 接口并发数</label>
            <input type="number" min={1} max={1000} className="apple-input tabular-nums" value={editParams.concurrency} onChange={(e) => setEditParams({ ...editParams, concurrency: Number(e.target.value) })} />
          </div>
          <div>
            <label className="block text-[12px] text-[var(--text-secondary)] mb-1">队列大小</label>
            <input type="number" min={10} max={1000} className="apple-input tabular-nums" value={editParams.queueSize} onChange={(e) => setEditParams({ ...editParams, queueSize: Number(e.target.value) })} />
          </div>
          <div>
            <label className="block text-[12px] text-[var(--text-secondary)] mb-1">A 接口最大重试</label>
            <input type="number" min={0} max={1000} className="apple-input tabular-nums" value={editParams.maxRetries} onChange={(e) => setEditParams({ ...editParams, maxRetries: Number(e.target.value) })} />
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
