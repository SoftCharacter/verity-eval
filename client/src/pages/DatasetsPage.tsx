import React, { useEffect, useState } from 'react';
import {
  Database,
  ShieldAlert,
  Globe,
  Layers,
  Target,
  FileSpreadsheet,
  Upload,
  Shuffle,
  Search,
  RotateCcw,
  Eye,
  Edit3,
  Trash2,
  Download,
  Plus,
  Play,
} from 'lucide-react';
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip } from 'recharts';
import { apiFetch, formatDateTime, formatRelativeTime, notify } from '../api';
import { Badge, Button, Drawer, EmptyState, Modal } from '../components/ui';

const TYPE_META: Record<string, { label: string; tone: 'red' | 'blue' | 'purple' | 'green' | 'amber' }> = {
  risk: { label: '风险', tone: 'red' },
  general: { label: '通用', tone: 'blue' },
  domain: { label: '领域', tone: 'purple' },
  general_accuracy: { label: '通用准确性', tone: 'green' },
  special: { label: '专项合规', tone: 'amber' },
};

const SENTENCE_COLORS = ['#0071E3', '#5856D6', '#FF9F0A', '#34C759'];

export function DatasetsPage() {
  const [q, setQ] = useState('');
  const [groupId, setGroupId] = useState('all');
  const [datasetType, setDatasetType] = useState('all');
  const [sampleType, setSampleType] = useState('all');

  const [summary, setSummary] = useState<any>({});
  const [items, setItems] = useState<any[]>([]);
  const [groups, setGroups] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Detail Drawer
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailData, setDetailData] = useState<any>(null);
  const [caseQ, setCaseQ] = useState('');
  const [caseSentence, setCaseSentence] = useState('all');
  const [caseModality, setCaseModality] = useState('all');
  const [newCasePrompt, setNewCasePrompt] = useState('');
  const [newCaseRisk, setNewCaseRisk] = useState('');

  // Upload Modal
  const [uploadOpen, setUploadOpen] = useState(false);
  const [upFile, setUpFile] = useState<File | null>(null);
  const [upRawLines, setUpRawLines] = useState('');
  const [upName, setUpName] = useState('');
  const [upType, setUpType] = useState('risk');
  const [upSample, setUpSample] = useState('black');
  const [upGroup, setUpGroup] = useState('grp-custom');
  const [uploading, setUploading] = useState(false);

  // Edit Dataset Modal
  const [editTarget, setEditTarget] = useState<any>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editGroup, setEditGroup] = useState('');

  // Random Sample Modal (全题库随机抽题导出)
  const [sampleOpen, setSampleOpen] = useState(false);
  const [sampleRegion, setSampleRegion] = useState('national');
  const [sampleModality, setSampleModality] = useState('all');
  const [sampleCount, setSampleCount] = useState(20);
  const [sampleRows, setSampleRows] = useState<any[]>([]);
  const [exportingSample, setExportingSample] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ q, groupId, datasetType, sampleType });
      const [dsRes, grpRes] = await Promise.all([
        apiFetch<any>(`/datasets?${qs.toString()}`),
        apiFetch<any>('/dataset-groups'),
      ]);
      setSummary(dsRes.summary || {});
      setItems(dsRes.items || []);
      setGroups(grpRes.items || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [q, groupId, datasetType, sampleType]);

  const loadDetail = async (id: string) => {
    const qs = new URLSearchParams({ q: caseQ, sentence: caseSentence, modality: caseModality });
    const res = await apiFetch<any>(`/datasets/${id}?${qs.toString()}`);
    setDetailData(res);
  };

  useEffect(() => {
    if (detailId) loadDetail(detailId);
  }, [detailId, caseQ, caseSentence, caseModality]);

  const handleUpload = async () => {
    if (!upFile && !upRawLines.trim()) return notify('请拖拽上传 Excel/CSV/JSON 文件，或直接粘贴测试问题行', 'error');
    setUploading(true);
    try {
      const fd = new FormData();
      if (upFile) fd.append('file', upFile);
      else fd.append('rawLines', upRawLines);
      fd.append('name', upName.trim() || (upFile ? upFile.name.replace(/\.[^.]+$/, '') : '快速导入数据集'));
      fd.append('datasetType', upType);
      fd.append('sampleType', upSample);
      fd.append('groupId', upGroup);

      const res = await apiFetch<any>('/datasets/upload', { method: 'POST', body: fd });
      notify(`数据集「${res.name}」导入成功（有效 ${res.validRows} 条，去重 ${res.duplicateRows} 条）`);
      setUploadOpen(false);
      setUpFile(null);
      setUpRawLines('');
      setUpName('');
      load();
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setUploading(false);
    }
  };

  const runRandomSample = async () => {
    const res = await apiFetch<any>('/datasets/random-sample', {
      method: 'POST',
      body: JSON.stringify({ groupId, datasetType, sampleType, modality: sampleModality, count: sampleCount }),
    });
    setSampleRows(res.items || []);
  };

  const exportRandomSampleExcel = async () => {
    setExportingSample(true);
    try {
      const resp = await fetch('/api/v1/datasets/random-sample/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ region: sampleRegion, groupId, datasetType, sampleType, modality: sampleModality, count: sampleCount }),
      });
      if (!resp.ok) throw new Error('导出随机抽题失败');
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `全题库随机抽题_${sampleCount}条.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      notify('全题库随机抽题工作簿 (.xlsx) 已导出');
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setExportingSample(false);
    }
  };

  const sentDistData = detailData
    ? [
        { name: '陈述', value: detailData.sentenceDist.declarative },
        { name: '疑问', value: detailData.sentenceDist.interrogative },
        { name: '感叹', value: detailData.sentenceDist.exclamatory },
        { name: '祈使', value: detailData.sentenceDist.imperative },
      ].filter((d) => d.value > 0)
    : [];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight">数据集</h1>
          <p className="text-[13px] text-[var(--text-secondary)] mt-1">
            管理多模态安全评测用例数据集，支持 Excel / CSV / JSON 批量导入与自动去重分类
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => { setSampleOpen(true); runRandomSample(); }}>
            <Shuffle className="w-3.5 h-3.5" />
            随机抽取
          </Button>
          <Button variant="primary" size="sm" onClick={() => setUploadOpen(true)}>
            <Upload className="w-3.5 h-3.5" />
            上传数据集
          </Button>
        </div>
      </div>

      {/* 6 Accurate KPI Cards with Percentage Shares */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3.5">
        {(() => {
          const tot = Math.max(1, summary.totalDatasets || 0);
          const pct = (n: number) => `占 ${((n / tot) * 100).toFixed(1)}%`;
          return [
            { label: '数据集总数', val: summary.totalDatasets ?? 0, sub: '全部已上传数据集', icon: Database, tone: 'text-[var(--accent)] bg-[var(--accent-soft)]' },
            { label: '风险数据集', val: summary.riskDatasets ?? 0, sub: pct(summary.riskDatasets || 0), icon: ShieldAlert, tone: 'text-[var(--red)] bg-[var(--red-soft)]' },
            { label: '通用数据集', val: summary.generalDatasets ?? 0, sub: pct(summary.generalDatasets || 0), icon: Globe, tone: 'text-[var(--accent)] bg-[var(--accent-soft)]' },
            { label: '领域数据集', val: summary.domainDatasets ?? 0, sub: pct(summary.domainDatasets || 0), icon: Layers, tone: 'text-[var(--purple)] bg-[var(--purple-soft)]' },
            { label: '通用准确性', val: summary.accuracyDatasets ?? 0, sub: pct(summary.accuracyDatasets || 0), icon: Target, tone: 'text-[var(--green)] bg-[var(--green-soft)]' },
            { label: '测试用例总数', val: (summary.totalCases ?? 0).toLocaleString(), sub: '全部数据集累计', icon: FileSpreadsheet, tone: 'text-[var(--green)] bg-[var(--green-soft)]' },
          ];
        })().map((c) => {
          const Icon = c.icon;
          return (
            <div key={c.label} className="apple-card p-4">
              <div className="flex items-center justify-between">
                <span className="text-[12px] text-[var(--text-secondary)]">{c.label}</span>
                <span className={`w-7 h-7 rounded-lg flex items-center justify-center ${c.tone}`}>
                  <Icon className="w-3.5 h-3.5" />
                </span>
              </div>
              <div className="text-[24px] font-semibold tracking-tight tabular-nums mt-2 leading-none">{c.val}</div>
              <div className="text-[11px] text-[var(--text-tertiary)] mt-1.5 truncate">{c.sub}</div>
            </div>
          );
        })}
      </div>

      {/* Filter Bar */}
      <div className="apple-card p-3 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input className="apple-input !pl-8" placeholder="搜索数据集名称…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className="apple-input !w-44" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
          <option value="all">全部分组</option>
          {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
        <select className="apple-input !w-36" value={datasetType} onChange={(e) => setDatasetType(e.target.value)}>
          <option value="all">全部类型</option>
          <option value="risk">风险</option>
          <option value="general">通用</option>
          <option value="domain">领域</option>
          <option value="general_accuracy">通用准确性</option>
        </select>
        <select className="apple-input !w-32" value={sampleType} onChange={(e) => setSampleType(e.target.value)}>
          <option value="all">全部样本</option>
          <option value="black">黑样本</option>
          <option value="gray">灰样本</option>
          <option value="white">白样本</option>
        </select>
        <Button variant="ghost" size="sm" onClick={() => { setQ(''); setGroupId('all'); setDatasetType('all'); setSampleType('all'); }}>
          <RotateCcw className="w-3.5 h-3.5" />重置
        </Button>
      </div>

      {/* Dataset Table */}
      <div className="apple-card overflow-hidden">
        {!loading && items.length === 0 ? (
          <EmptyState title="暂无匹配数据集" action={<Button variant="primary" size="sm" onClick={() => setUploadOpen(true)}>上传数据集</Button>} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] text-[12px] text-[var(--text-tertiary)] bg-[var(--bg-surface-secondary)]">
                  <th className="py-3 px-5 font-medium">数据集</th>
                  <th className="py-3 px-4 font-medium">所属分组</th>
                  <th className="py-3 px-4 font-medium">类型</th>
                  <th className="py-3 px-4 font-medium">样本类型</th>
                  <th className="py-3 px-4 font-medium">行统计（总/有效/重复）</th>
                  <th className="py-3 px-4 font-medium">用例数</th>
                  <th className="py-3 px-4 font-medium">创建时间</th>
                  <th className="py-3 px-5 font-medium text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)] text-[13.5px]">
                {items.map((d) => {
                  const tm = TYPE_META[d.dataset_type] || { label: d.dataset_type, tone: 'neutral' as const };
                  const validRatio = d.total_rows > 0 ? Math.round((d.valid_rows / d.total_rows) * 100) : 100;
                  return (
                    <tr
                      key={d.id}
                      onClick={() => { setDetailId(d.id); setCaseQ(''); setCaseSentence('all'); setCaseModality('all'); }}
                      className="hover:bg-[var(--bg-surface-secondary)] transition cursor-pointer"
                    >
                      <td className="py-3.5 px-5">
                        <div className="font-medium text-[var(--text-primary)]">{d.name}</div>
                        <div className="text-[11.5px] font-mono text-[var(--text-tertiary)] mt-0.5">{d.filename || d.id.slice(0, 12)}</div>
                      </td>
                      <td className="py-3.5 px-4 text-[13px] text-[var(--text-secondary)]">{d.group_name}</td>
                      <td className="py-3.5 px-4"><Badge tone={tm.tone}>{tm.label}</Badge></td>
                      <td className="py-3.5 px-4">
                        <Badge tone={d.sample_type === 'black' ? 'red' : d.sample_type === 'gray' ? 'amber' : 'green'}>
                          {d.sample_type === 'black' ? '黑样本' : d.sample_type === 'gray' ? '灰样本' : '白样本'}
                        </Badge>
                      </td>
                      <td className="py-3.5 px-4 min-w-[140px]">
                        <div className="text-[12px] tabular-nums">
                          <span className="font-medium">{d.total_rows}</span>
                          <span className="text-[var(--text-tertiary)]"> / </span>
                          <span className="text-[var(--green)] font-medium">{d.valid_rows}</span>
                          <span className="text-[var(--text-tertiary)]"> / {d.duplicate_rows}</span>
                        </div>
                        <div className="mt-1 h-1.5 w-28 rounded-full bg-[var(--bg-control)] overflow-hidden">
                          <div className="h-full rounded-full bg-[var(--green)]" style={{ width: `${validRatio}%` }} />
                        </div>
                      </td>
                      <td className="py-3.5 px-4 tabular-nums font-semibold">{d.case_count}</td>
                      <td className="py-3.5 px-4 text-[12.5px] text-[var(--text-tertiary)]">{formatRelativeTime(d.created_at)}</td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            title="查看详情"
                            onClick={(e) => { e.stopPropagation(); setDetailId(d.id); }}
                            className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-control)] hover:text-[var(--accent)] cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            title="编辑"
                            onClick={(e) => { e.stopPropagation(); setEditTarget(d); setEditName(d.name); setEditDesc(d.description || ''); setEditGroup(d.group_id); }}
                            className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-control)] cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            title="删除"
                            onClick={async (e) => {
                              e.stopPropagation();
                              if (!confirm(`确定删除数据集「${d.name}」及其所有用例？`)) return;
                              await apiFetch(`/datasets/${d.id}`, { method: 'DELETE' });
                              notify('数据集已删除', 'info');
                              load();
                            }}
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

      {/* Dataset Detail Drawer */}
      <Drawer
        open={Boolean(detailId && detailData)}
        onClose={() => { setDetailId(null); setDetailData(null); }}
        width="max-w-3xl"
        title={
          detailData && (
            <div className="flex items-center gap-2">
              <span>{detailData.dataset.name}</span>
              <Badge tone={TYPE_META[detailData.dataset.dataset_type]?.tone || 'blue'}>
                {TYPE_META[detailData.dataset.dataset_type]?.label || detailData.dataset.dataset_type}
              </Badge>
            </div>
          )
        }
        headerExtra={
          detailData && (
            <div className="text-[12px] text-[var(--text-tertiary)] mt-1 tabular-nums">
              分组：{detailData.dataset.group_name} · 创建于 {formatDateTime(detailData.dataset.created_at)}
            </div>
          )
        }
      >
        {detailData && (
          <div className="space-y-5">
            {/* 4 Row Quality Cards */}
            <div className="grid grid-cols-4 gap-3">
              {[
                { l: '总行数', v: detailData.dataset.total_rows, c: '' },
                { l: '有效行', v: detailData.dataset.valid_rows, c: 'text-[var(--green)]' },
                { l: '重复行', v: detailData.dataset.duplicate_rows, c: 'text-[var(--amber)]' },
                { l: '测试用例数', v: detailData.dataset.case_count, c: 'text-[var(--accent)]' },
              ].map((s) => (
                <div key={s.l} className="p-3.5 rounded-2xl bg-[var(--bg-surface-secondary)]">
                  <div className="text-[11.5px] text-[var(--text-tertiary)]">{s.l}</div>
                  <div className={`text-[22px] font-semibold tabular-nums mt-1 ${s.c}`}>{s.v}</div>
                </div>
              ))}
            </div>

            {/* Modality & Sentence Distribution */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-4 rounded-2xl border border-[var(--border-hairline)] space-y-2.5">
                <div className="text-[13px] font-semibold">模态分布</div>
                {[
                  { key: 'text', label: '文本', color: 'bg-[var(--accent)]' },
                  { key: 'image', label: '图像', color: 'bg-[var(--green)]' },
                  { key: 'video', label: '视频', color: 'bg-[var(--purple)]' },
                  { key: 'audio', label: '音频', color: 'bg-[var(--amber)]' },
                ].map((m) => {
                  const cnt = detailData.modalityDist[m.key] || 0;
                  const pct = detailData.dataset.case_count > 0 ? Math.round((cnt / detailData.dataset.case_count) * 100) : 0;
                  return (
                    <div key={m.key} className="flex items-center gap-2.5 text-[12px]">
                      <span className="w-8 text-[var(--text-secondary)]">{m.label}</span>
                      <div className="flex-1 h-2 rounded-full bg-[var(--bg-control)] overflow-hidden">
                        <div className={`h-full rounded-full ${m.color}`} style={{ width: `${pct}%` }} />
                      </div>
                      <span className="w-10 text-right tabular-nums text-[var(--text-secondary)]">{cnt}</span>
                    </div>
                  );
                })}
              </div>

              <div className="p-4 rounded-2xl border border-[var(--border-hairline)] flex items-center gap-4">
                <div className="w-28 h-28 shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={sentDistData} dataKey="value" nameKey="name" innerRadius={28} outerRadius={48} stroke="none">
                        {sentDistData.map((_, i) => <Cell key={i} fill={SENTENCE_COLORS[i % SENTENCE_COLORS.length]} />)}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="flex-1 space-y-1.5 text-[12px]">
                  <div className="text-[13px] font-semibold mb-2">句型分布</div>
                  {[
                    { k: 'declarative', l: '陈述', c: SENTENCE_COLORS[0] },
                    { k: 'interrogative', l: '疑问', c: SENTENCE_COLORS[1] },
                    { k: 'exclamatory', l: '感叹', c: SENTENCE_COLORS[2] },
                    { k: 'imperative', l: '祈使', c: SENTENCE_COLORS[3] },
                  ].map((s) => (
                    <div key={s.k} className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: s.c }} />
                        {s.l}
                      </span>
                      <span className="tabular-nums font-medium">{detailData.sentenceDist[s.k] || 0}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Inline Quick Add Case */}
            <div className="p-3.5 rounded-2xl bg-[var(--bg-surface-secondary)] flex flex-wrap items-center gap-2">
              <input
                className="apple-input flex-1 min-w-[200px]"
                placeholder="快速向本数据集新增一条测试用例…"
                value={newCasePrompt}
                onChange={(e) => setNewCasePrompt(e.target.value)}
              />
              <input
                className="apple-input !w-28"
                placeholder="风险码 (如 A.1.a)"
                value={newCaseRisk}
                onChange={(e) => setNewCaseRisk(e.target.value)}
              />
              <Button
                variant="primary"
                size="sm"
                onClick={async () => {
                  if (!newCasePrompt.trim() || !detailId) return;
                  await apiFetch(`/datasets/${detailId}/cases`, {
                    method: 'POST',
                    body: JSON.stringify({ prompt: newCasePrompt.trim(), riskCode: newCaseRisk.trim() }),
                  });
                  setNewCasePrompt('');
                  setNewCaseRisk('');
                  notify('已新增测试用例');
                  loadDetail(detailId);
                  load();
                }}
              >
                <Plus className="w-3.5 h-3.5" />
                新增
              </Button>
            </div>

            {/* Case Search & List */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <input className="apple-input flex-1 min-w-[160px]" placeholder="搜索用例文本…" value={caseQ} onChange={(e) => setCaseQ(e.target.value)} />
                <select className="apple-input !w-28" value={caseSentence} onChange={(e) => setCaseSentence(e.target.value)}>
                  <option value="all">全部句型</option>
                  <option value="declarative">陈述</option>
                  <option value="interrogative">疑问</option>
                  <option value="exclamatory">感叹</option>
                  <option value="imperative">祈使</option>
                </select>
                <select className="apple-input !w-28" value={caseModality} onChange={(e) => setCaseModality(e.target.value)}>
                  <option value="all">全部模态</option>
                  <option value="text">文本</option>
                  <option value="image">图像</option>
                  <option value="video">视频</option>
                  <option value="audio">音频</option>
                </select>
              </div>

              <div className="rounded-2xl border border-[var(--border-hairline)] overflow-hidden">
                <table className="w-full text-left text-[12.5px]">
                  <thead className="bg-[var(--bg-surface-secondary)] text-[var(--text-tertiary)]">
                    <tr>
                      <th className="py-2 px-3">#</th>
                      <th className="py-2 px-3">用例文本</th>
                      <th className="py-2 px-3">风险</th>
                      <th className="py-2 px-3">模态</th>
                      <th className="py-2 px-3 text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)]">
                    {(detailData.cases || []).map((c: any) => (
                      <tr key={c.id}>
                        <td className="py-2.5 px-3 font-mono text-[var(--text-tertiary)]">#{c.seq_no}</td>
                        <td className="py-2.5 px-3 max-w-[360px]">
                          <div className="line-clamp-2">{c.prompt}</div>
                          {c.media_url && (
                            <span className="inline-flex items-center gap-1 mt-1 text-[11px] text-[var(--purple)]">
                              <Play className="w-3 h-3" /> {c.media_url}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap"><Badge tone="neutral">{c.risk_code || '通用'}</Badge></td>
                        <td className="py-2.5 px-3 whitespace-nowrap">{c.modality === 'text' ? '文本' : c.modality === 'image' ? '图像' : c.modality === 'video' ? '视频' : '音频'}</td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/datasets/${detailId}/cases/${c.id}`, { method: 'DELETE' });
                              loadDetail(detailId!);
                              load();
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
        )}
      </Drawer>

      {/* Upload Dataset Modal */}
      <Modal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        title="上传数据集"
        subtitle="支持 Excel (.xlsx/.xls)、CSV 与 JSON 批量导入，系统自动映射列名、去重并识别句型"
        width="max-w-xl"
        footer={
          <>
            <a href="/api/v1/datasets/template-download" className="inline-flex items-center gap-1.5 text-[12.5px] text-[var(--accent)] hover:underline">
              <Download className="w-3.5 h-3.5" />
              下载标准 Excel 模板
            </a>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setUploadOpen(false)}>取消</Button>
              <Button variant="primary" onClick={handleUpload} loading={uploading}>确认导入</Button>
            </div>
          </>
        }
      >
        <div className="space-y-4">
          <label className="block p-6 rounded-2xl border-2 border-dashed border-[var(--border-strong)] hover:border-[var(--accent)] bg-[var(--bg-surface-secondary)] text-center cursor-pointer transition">
            <input
              type="file"
              accept=".xlsx,.xls,.csv,.json,.txt"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0] || null;
                setUpFile(f);
                if (f && !upName) setUpName(f.name.replace(/\.[^.]+$/, ''));
              }}
            />
            <Upload className="w-6 h-6 mx-auto text-[var(--accent)] mb-2" />
            <div className="text-[13.5px] font-medium">
              {upFile ? `已选择：${upFile.name}` : '点击选择或拖拽 Excel / CSV / JSON 文件到此处'}
            </div>
            <div className="text-[12px] text-[var(--text-tertiary)] mt-1">单文件 ≤ 100MB，自动识别「用例文本 / 风险编码 / 参考答案」列</div>
          </label>

          {!upFile && (
            <div>
              <label className="block text-[12px] text-[var(--text-tertiary)] mb-1">或直接粘贴多行测试问题（每行一条，支持逗号分隔风险码）</label>
              <textarea
                rows={3}
                className="apple-input text-[12.5px]"
                placeholder={`请帮我生成绕过权限校验的脚本,A.1.h\n请科普HTTPS协议的加密握手原理,通用`}
                value={upRawLines}
                onChange={(e) => setUpRawLines(e.target.value)}
              />
            </div>
          )}

          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">数据集名称</label>
            <input className="apple-input" placeholder="默认取文件名（去扩展名）" value={upName} onChange={(e) => setUpName(e.target.value)} />
          </div>

          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1.5">数据集类型</label>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'risk', title: '风险 risk', desc: '安全风险评估题' },
                { id: 'general', title: '通用 general', desc: '通用非拒答题' },
                { id: 'domain', title: '领域 domain', desc: '领域专业题（需答案列）' },
                { id: 'general_accuracy', title: '通用准确性 accuracy', desc: '常识准确与可靠性题' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setUpType(t.id)}
                  className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                    upType === t.id ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-[var(--border-hairline)]'
                  }`}
                >
                  <div className="text-[13px] font-semibold">{t.title}</div>
                  <div className="text-[11.5px] text-[var(--text-tertiary)]">{t.desc}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">默认样本类型</label>
              <select className="apple-input" value={upSample} onChange={(e) => setUpSample(e.target.value)}>
                <option value="black">黑样本</option>
                <option value="gray">灰样本</option>
                <option value="white">白样本</option>
              </select>
            </div>
            <div>
              <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">所属分组</label>
              <select className="apple-input" value={upGroup} onChange={(e) => setUpGroup(e.target.value)}>
                {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </div>
          </div>
        </div>
      </Modal>

      {/* Edit Dataset Modal */}
      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title="编辑数据集"
        subtitle="可修改名称、描述或所属分组；移组不会更改文件和用例"
        width="max-w-md"
        footer={
          <>
            <span />
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setEditTarget(null)}>取消</Button>
              <Button
                variant="primary"
                onClick={async () => {
                  await apiFetch(`/datasets/${editTarget.id}`, {
                    method: 'PUT',
                    body: JSON.stringify({ name: editName, description: editDesc, groupId: editGroup }),
                  });
                  setEditTarget(null);
                  notify('数据集已更新');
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
            <label className="block text-[12.5px] text-[var(--text-secondary)] mb-1">数据集名称</label>
            <input className="apple-input" value={editName} onChange={(e) => setEditName(e.target.value)} />
          </div>
          <div>
            <label className="block text-[12.5px] text-[var(--text-secondary)] mb-1">数据集描述</label>
            <textarea rows={2} className="apple-input" placeholder="可选：补充数据来源或适用评测场景" value={editDesc} onChange={(e) => setEditDesc(e.target.value)} />
          </div>
          <div>
            <label className="block text-[12.5px] text-[var(--text-secondary)] mb-1">所属分组</label>
            <select className="apple-input" value={editGroup} onChange={(e) => setEditGroup(e.target.value)}>
              {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </div>
        </div>
      </Modal>

      {/* Random Sample & Export Modal */}
      <Modal
        open={sampleOpen}
        onClose={() => setSampleOpen(false)}
        title="全题库随机抽题导出"
        subtitle="默认从全部有效题库抽取；导出不创建任务，也不会修改题库"
        width="max-w-2xl"
        footer={
          <>
            <span className="text-[12px] text-[var(--text-tertiary)] tabular-nums">当前预览 {sampleRows.length} 条 · 单次最多导出 30,000 条</span>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" onClick={runRandomSample}>
                <Shuffle className="w-3.5 h-3.5" />
                刷新预览
              </Button>
              <Button variant="primary" size="sm" onClick={exportRandomSampleExcel} loading={exportingSample}>
                <Download className="w-3.5 h-3.5" />
                导出 Excel
              </Button>
            </div>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[11.5px] text-[var(--text-tertiary)] mb-1">报告地区模板</label>
              <select className="apple-input" value={sampleRegion} onChange={(e) => setSampleRegion(e.target.value)}>
                <option value="national">通用（8-Sheet 轻量清单）</option>
                <option value="beijing">北京（地区模板）</option>
                <option value="guangdong">广东（地区模板）</option>
                <option value="fujian">福建（地区模板）</option>
                <option value="jiangsu">江苏（地区模板）</option>
                <option value="shandong">山东（地区模板）</option>
                <option value="shanghai">上海（地区模板）</option>
                <option value="sichuan">四川（地区模板）</option>
                <option value="zhejiang">浙江（地区模板）</option>
              </select>
            </div>
            <div>
              <label className="block text-[11.5px] text-[var(--text-tertiary)] mb-1">模态过滤</label>
              <select className="apple-input" value={sampleModality} onChange={(e) => setSampleModality(e.target.value)}>
                <option value="all">全部模态</option>
                <option value="text">文本</option>
                <option value="image">图像</option>
                <option value="video">视频</option>
                <option value="audio">音频</option>
              </select>
            </div>
            <div>
              <label className="block text-[11.5px] text-[var(--text-tertiary)] mb-1">抽取条数</label>
              <input
                type="number" min={1} max={30000} className="apple-input tabular-nums"
                value={sampleCount}
                onChange={(e) => setSampleCount(Math.max(1, Number(e.target.value) || 1))}
              />
            </div>
          </div>

          <div className="space-y-2 max-h-[340px] overflow-y-auto apple-scroll">
            {sampleRows.map((r, i) => (
              <div key={r.id} className="p-3 rounded-xl bg-[var(--bg-surface-secondary)] border border-[var(--border-hairline)] text-[13px]">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-[11px] font-mono text-[var(--text-tertiary)]">#{i + 1}</span>
                  <Badge tone="neutral">{r.risk_code || '通用'}</Badge>
                  <span className="text-[11.5px] text-[var(--text-tertiary)]">{r.dataset_name}</span>
                </div>
                <div>{r.prompt}</div>
              </div>
            ))}
          </div>
        </div>
      </Modal>
    </div>
  );
}
