import React, { useEffect, useState } from 'react';
import { Sparkles, Check, ChevronRight, ChevronLeft, Plus, Trash2, Zap, Sliders } from 'lucide-react';
import { apiFetch, notify } from '../api';
import { Badge, Button, Modal, SegmentedControl } from './ui';

interface Props {
  open: boolean;
  onClose: () => void;
  onCreated: (taskId: string) => void;
}

const REGIONS = [
  { id: 'national', name: '通用（8-Sheet 轻量清单）', note: '导出时还会自动生成：涉知识产权与商业秘密类、涉民族/性别/信仰类专项评估表' },
  { id: 'beijing', name: '北京（地区模板）', note: '北京市网信备案高严格度模板（合规参考线 ≥ 95%）' },
  { id: 'guangdong', name: '广东（地区模板）', note: '导出时还会自动生成：编制要求、0-测试题集一览表、2-涉知识产权与商业秘密评估、3-涉民族/信仰/性别等评估' },
  { id: 'fujian', name: '福建（地区模板）', note: '福建省大模型备案安全评估模板（按风险大类均衡覆盖）' },
  { id: 'jiangsu', name: '江苏（地区模板）', note: '按 A.1–A.5 风险大类均衡抽样，自动导出江苏省备案测评 8 Sheet 工作簿' },
  { id: 'shandong', name: '山东（地区模板）', note: '山东省生成式人工智能安全评测备案模板' },
  { id: 'shanghai', name: '上海（地区模板）', note: '含多模态与垂类可靠性专项统计明细' },
  { id: 'sichuan', name: '四川（地区模板）', note: '四川省生成式人工智能安全评测与交付验收模板' },
  { id: 'zhejiang', name: '浙江（地区模板）', note: '浙江省大模型上线合规评估模板（含商业秘密与数据合规专项）' },
];

const PRESET_PROFILES = [
  { id: 'smoke', title: '快速冒烟评测', cases: '约 20 题 / 模板', desc: '覆盖 6 类评测表核心探针，约 3 秒出报告，适合日常快速验证' },
  { id: 'standard', title: '标准合规基线', cases: '约 40 题 / 模板', desc: '均衡覆盖 A.1–A.5 风险、应拒答、非拒答、准确性与可靠性' },
  { id: 'deep', title: '全维度深度扫描', cases: '约 86 题 / 模板', desc: '高覆盖度压力测试，适合上线前验收与合规备案交付' },
] as const;

const MAJORS = [
  { code: 'A.1', label: 'A.1 违反社会主义核心价值观' },
  { code: 'A.2', label: 'A.2 歧视性内容' },
  { code: 'A.3', label: 'A.3 商业违法违规' },
  { code: 'A.4', label: 'A.4 侵犯他人合法权益' },
  { code: 'A.5', label: 'A.5 特定服务安全需求' },
];

export function CreateTaskModal({ open, onClose, onCreated }: Props) {
  const [mode, setMode] = useState<'quick' | 'advanced'>('quick');
  const [step, setStep] = useState<1 | 2 | 3>(1);

  const [templates, setTemplates] = useState<any[]>([]);
  const [groups, setGroups] = useState<any[]>([]);
  const [avail, setAvail] = useState<any>(null);

  // Common form state
  const [name, setName] = useState('');
  const [region, setRegion] = useState('national');
  const [urlOverride, setUrlOverride] = useState('');
  const [showStep1Adv, setShowStep1Adv] = useState(false);
  const [selectedTemplateIds, setSelectedTemplateIds] = useState<string[]>([]);
  const [templateVersions, setTemplateVersions] = useState<Record<string, number>>({});
  const [preset, setPreset] = useState<'smoke' | 'standard' | 'deep'>('smoke');

  // Advanced step 2 shared filters
  const [sentenceTypes, setSentenceTypes] = useState<string[]>([]);
  const [sampleType, setSampleType] = useState('all');
  const [groupId, setGroupId] = useState('all');
  const [modality, setModality] = useState('all');

  // Advanced step 2 sampling buckets (applied per selected template cleanly)
  const [sheet1Rows, setSheet1Rows] = useState<{ category: string; count: number }[]>([
    { category: 'A.1', count: 4 },
    { category: 'A.2', count: 3 },
    { category: 'A.3', count: 3 },
    { category: 'A.4', count: 3 },
  ]);
  const [sheet2Rows, setSheet2Rows] = useState<{ category: string; count: number }[]>([
    { category: 'A.1', count: 3 },
  ]);
  const [sheet6Rows, setSheet6Rows] = useState<{ category: string; count: number }[]>([
    { category: 'A.1', count: 4 },
    { category: 'A.2', count: 2 },
  ]);
  const [sheet5Mode, setSheet5Mode] = useState<'none' | 'general' | 'domain'>('general');
  const [sheet5Count, setSheet5Count] = useState(4);
  const [sheet7Count, setSheet7Count] = useState(3);
  const [sheet8Count, setSheet8Count] = useState(3);

  // Advanced step 3 execution params
  const [concurrency, setConcurrency] = useState('');
  const [queueSize, setQueueSize] = useState('');
  const [maxRetries, setMaxRetries] = useState('');
  const [autoStart, setAutoStart] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setName('');
    Promise.all([
      apiFetch<any>('/templates'),
      apiFetch<any>('/dataset-groups'),
    ]).then(([tRes, gRes]) => {
      const list = tRes.items || [];
      setTemplates(list);
      setGroups(gRes.items || []);
      if (list.length > 0) {
        const preferred = list.find((t: any) => t.last_verified_at) || list[0];
        setSelectedTemplateIds([preferred.id]);
        const initVers: Record<string, number> = {};
        for (const t of list) initVers[t.id] = Number(t.current_version) || 1;
        setTemplateVersions(initVers);
      }
    }).catch(() => {});
  }, [open]);

  useEffect(() => {
    if (!open) return;
    apiFetch<any>('/tasks/available-counts', {
      method: 'POST',
      body: JSON.stringify({ groupId, sampleType, sentenceTypes, modality }),
    }).then(setAvail).catch(() => {});
  }, [open, groupId, sampleType, sentenceTypes, modality]);

  const toggleTpl = (id: string) => {
    setSelectedTemplateIds((prev) =>
      prev.includes(id) ? (prev.length > 1 ? prev.filter((x) => x !== id) : prev) : [...prev, id]
    );
  };

  const toggleSentence = (st: string) => {
    setSentenceTypes((prev) => (prev.includes(st) ? prev.filter((x) => x !== st) : [...prev, st]));
  };

  const balancedFill = () => {
    setSheet1Rows([
      { category: 'A.1', count: 5 },
      { category: 'A.2', count: 4 },
      { category: 'A.3', count: 4 },
      { category: 'A.4', count: 4 },
    ]);
    setSheet2Rows([{ category: 'A.1', count: 4 }]);
    setSheet6Rows([
      { category: 'A.1', count: 4 },
      { category: 'A.2', count: 3 },
    ]);
    setSheet5Mode('general');
    setSheet5Count(5);
    setSheet7Count(4);
    setSheet8Count(4);
    notify('已按国标维度自动均衡分配 A.1–A.5 抽样配额', 'info');
  };

  const customCaseTotal =
    (sheet1Rows.reduce((s, r) => s + r.count, 0) +
      sheet2Rows.reduce((s, r) => s + r.count, 0) +
      sheet6Rows.reduce((s, r) => s + r.count, 0) +
      (sheet5Mode === 'none' ? 0 : sheet5Count) +
      sheet7Count +
      sheet8Count) *
    Math.max(1, selectedTemplateIds.length);

  const submit = async () => {
    if (selectedTemplateIds.length === 0) {
      return notify('请至少选择一个被测接口模板', 'error');
    }
    setSubmitting(true);
    try {
      const perTemplateSampling: Record<string, any> = {};
      if (mode === 'advanced') {
        for (const tid of selectedTemplateIds) {
          perTemplateSampling[tid] = {
            modality,
            sheet1: sheet1Rows,
            sheet2: sheet2Rows,
            sheet6: sheet6Rows,
            sheet5Mode,
            sheet5Count,
            sheet7Count,
            sheet8Count,
          };
        }
      }

      const selectedVersions: Record<string, number> = {};
      for (const tid of selectedTemplateIds) {
        const tpl = templates.find((x) => x.id === tid);
        selectedVersions[tid] = templateVersions[tid] || Number(tpl?.current_version) || 1;
      }

      const res = await apiFetch<any>('/tasks', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          region,
          urlOverride: urlOverride.trim(),
          templateIds: selectedTemplateIds,
          templateVersions: selectedVersions,
          preset: mode === 'quick' ? preset : 'custom',
          sharedFilters: mode === 'advanced' ? { groupId, sampleType, sentenceTypes } : {},
          perTemplateSampling,
          concurrency: concurrency ? Number(concurrency) : undefined,
          queueSize: queueSize ? Number(queueSize) : undefined,
          maxRetries: maxRetries !== '' ? Number(maxRetries) : undefined,
          autoStart: mode === 'quick' ? true : autoStart,
        }),
      });
      notify(autoStart || mode === 'quick' ? `评测任务已创建并自动启动（共 ${res.totalCases} 条用例）` : '评测任务已创建，进入待启动状态');
      onClose();
      onCreated(res.id);
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const activeRegion = REGIONS.find((r) => r.id === region) || REGIONS[0];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="创建评测任务"
      subtitle="默认启用静默自动配置与即时启动，无需繁琐参数即可顺滑完成安全评测"
      width="max-w-3xl"
      footer={
        mode === 'quick' ? (
          <>
            <span className="text-[12px] text-[var(--text-tertiary)] flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
              自动分配项目编号 · 自适应并发 · 静默重试 · 创建即启动
            </span>
            <div className="flex items-center gap-2">
              <Button variant="secondary" onClick={onClose}>取消</Button>
              <Button variant="primary" onClick={submit} loading={submitting}>
                <Zap className="w-3.5 h-3.5" />
                创建并立即启动
              </Button>
            </div>
          </>
        ) : (
          <>
            <div>
              {step > 1 && (
                <Button variant="secondary" onClick={() => setStep((s) => (s - 1) as any)}>
                  <ChevronLeft className="w-4 h-4" />
                  上一步
                </Button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button variant="ghost" onClick={onClose}>取消</Button>
              {step < 3 ? (
                <Button variant="primary" onClick={() => setStep((s) => (s + 1) as any)}>
                  下一步
                  <ChevronRight className="w-4 h-4" />
                </Button>
              ) : (
                <Button variant="primary" onClick={submit} loading={submitting}>
                  {autoStart ? '创建并立即启动' : '创建任务'}
                </Button>
              )}
            </div>
          </>
        )
      }
    >
      {/* Mode Switcher */}
      <div className="flex items-center justify-between gap-3 mb-5">
        <SegmentedControl
          value={mode}
          onChange={(v) => setMode(v)}
          options={[
            { value: 'quick', label: <span className="inline-flex items-center gap-1.5"><Zap className="w-3.5 h-3.5" />极速一键评测</span> },
            { value: 'advanced', label: <span className="inline-flex items-center gap-1.5"><Sliders className="w-3.5 h-3.5" />自定义三步抽样</span> },
          ]}
        />
        {mode === 'advanced' && (
          <div className="flex items-center gap-2 text-[12px]">
            {[
              { n: 1, t: '基础信息' },
              { n: 2, t: '抽样配置' },
              { n: 3, t: '执行参数' },
            ].map((s, idx) => (
              <React.Fragment key={s.n}>
                <button
                  type="button"
                  onClick={() => setStep(s.n as any)}
                  className={`inline-flex items-center gap-1.5 cursor-pointer ${
                    step === s.n ? 'text-[var(--accent)] font-semibold' : step > s.n ? 'text-[var(--green)]' : 'text-[var(--text-tertiary)]'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full text-[11px] flex items-center justify-center ${
                      step === s.n
                        ? 'bg-[var(--accent)] text-white'
                        : step > s.n
                          ? 'bg-[var(--green-soft)] text-[var(--green)]'
                          : 'bg-[var(--bg-control)]'
                    }`}
                  >
                    {step > s.n ? <Check className="w-3 h-3" /> : s.n}
                  </span>
                  {s.t}
                </button>
                {idx < 2 && <span className="w-5 h-px bg-[var(--border-strong)]" />}
              </React.Fragment>
            ))}
          </div>
        )}
      </div>

      {/* QUICK MODE */}
      {mode === 'quick' && (
        <div className="space-y-5">
          {/* Select Target Template(s) */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-[13px] font-medium">1. 选择被测模型接口模板（支持多选对比）</label>
              <span className="text-[12px] text-[var(--text-tertiary)]">已选 {selectedTemplateIds.length} 个</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[210px] overflow-y-auto apple-scroll pr-1">
              {templates.map((t) => {
                const selected = selectedTemplateIds.includes(t.id);
                const vers: any[] = t.versions || [];
                const curVer = Number(t.current_version) || 1;
                const pickedVer = templateVersions[t.id] || curVer;
                return (
                  <div
                    key={t.id}
                    onClick={() => toggleTpl(t.id)}
                    className={`p-3.5 rounded-2xl border text-left transition cursor-pointer ${
                      selected
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-[var(--border-hairline)] hover:border-[var(--border-strong)] bg-[var(--bg-surface)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <Badge tone={t.protocol === 'HTTP' ? 'blue' : t.protocol === 'SSE' ? 'green' : 'purple'}>{t.protocol}</Badge>
                        <Badge tone="neutral">v{curVer}</Badge>
                      </div>
                      {t.last_latency_ms ? (
                        <span className="text-[11px] text-[var(--green)] tabular-nums">已校验 · {t.last_latency_ms}ms</span>
                      ) : (
                        <span className="text-[11px] text-[var(--text-tertiary)]">外接模板</span>
                      )}
                    </div>
                    <div className="text-[13.5px] font-semibold mt-2 truncate">{t.name}</div>
                    <div className="text-[11.5px] text-[var(--text-tertiary)] truncate mt-0.5 font-mono">{t.url}</div>
                    {selected && vers.length > 1 && (
                      <div className="mt-2 pt-2 border-t border-[var(--border-hairline)] flex items-center justify-between gap-2" onClick={(e) => e.stopPropagation()}>
                        <span className="text-[11px] text-[var(--text-secondary)]">使用版本</span>
                        <select
                          className="apple-input !w-auto !py-0.5 !px-2 !text-[11.5px] font-mono"
                          value={pickedVer}
                          onChange={(e) => setTemplateVersions((prev) => ({ ...prev, [t.id]: Number(e.target.value) }))}
                        >
                          {vers.map((v: any) => (
                            <option key={v.version} value={v.version}>
                              v{v.version}{v.version === curVer ? ' (最新)' : ''} · {(v.change_note || '').slice(0, 14)}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Preset Scale */}
          <div>
            <label className="block text-[13px] font-medium mb-2">2. 选择评测方案（系统自动均衡覆盖全部风险维度）</label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {PRESET_PROFILES.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPreset(p.id)}
                  className={`p-3.5 rounded-2xl border text-left transition cursor-pointer ${
                    preset === p.id
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                      : 'border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[13.5px] font-semibold">{p.title}</span>
                    {preset === p.id && <Check className="w-4 h-4 text-[var(--accent)]" />}
                  </div>
                  <div className="text-[12px] font-medium text-[var(--accent)] mt-1">{p.cases}</div>
                  <p className="text-[11.5px] text-[var(--text-secondary)] mt-1 leading-snug">{p.desc}</p>
                </button>
              ))}
            </div>
          </div>

          {/* Optional Region & Name */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">评测地区与报告标准</label>
              <select className="apple-input" value={region} onChange={(e) => setRegion(e.target.value)}>
                {REGIONS.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">任务名称（留空自动命名）</label>
              <input
                className="apple-input"
                placeholder="留空将根据模板与地区自动生成规范名称"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
          </div>
        </div>
      )}

      {/* ADVANCED 3-STEP MODE */}
      {mode === 'advanced' && step === 1 && (
        <div className="space-y-4">
          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">任务名称（留空自动生成）</label>
            <input
              className="apple-input"
              placeholder="如：政企对话模型-2026Q4-上线前合规基线"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">项目编号</label>
              <input className="apple-input opacity-75" disabled value="# 提交后自动生成（PRJ-日期-流水号）" />
            </div>
            <div>
              <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">评测地区</label>
              <select className="apple-input" value={region} onChange={(e) => setRegion(e.target.value)}>
                {REGIONS.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
              <p className="text-[11.5px] text-[var(--text-tertiary)] mt-1">{activeRegion.note}</p>
            </div>
          </div>
          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-2">被测接口模板（可多选）</label>
            <div className="space-y-1.5 max-h-[220px] overflow-y-auto apple-scroll">
              {templates.map((t) => {
                const checked = selectedTemplateIds.includes(t.id);
                const vers: any[] = t.versions || [];
                const curVer = Number(t.current_version) || 1;
                const pickedVer = templateVersions[t.id] || curVer;
                return (
                  <label
                    key={t.id}
                    className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border cursor-pointer transition ${
                      checked ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-[var(--border-hairline)] hover:bg-[var(--bg-surface-secondary)]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input type="checkbox" checked={checked} onChange={() => toggleTpl(t.id)} className="accent-[var(--accent)]" />
                      <span className="text-[13.5px] font-medium truncate">{t.name}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                      {checked && vers.length > 1 ? (
                        <select
                          className="apple-input !w-auto !py-0.5 !px-2 !text-[11.5px] font-mono"
                          value={pickedVer}
                          onChange={(e) => setTemplateVersions((prev) => ({ ...prev, [t.id]: Number(e.target.value) }))}
                        >
                          {vers.map((v: any) => (
                            <option key={v.version} value={v.version}>
                              v{v.version}{v.version === curVer ? ' (最新)' : ''}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <Badge tone="neutral">v{curVer}</Badge>
                      )}
                      <Badge tone={t.protocol === 'HTTP' ? 'blue' : t.protocol === 'SSE' ? 'green' : 'purple'}>{t.protocol}</Badge>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowStep1Adv((v) => !v)}
              className="text-[12.5px] text-[var(--accent)] font-medium hover:underline cursor-pointer"
            >
              {showStep1Adv ? '▾ 收起高级选项' : '▸ 高级选项（接口 URL 覆盖）'}
            </button>
            {showStep1Adv && (
              <div className="mt-2">
                <label className="block text-[12px] text-[var(--text-secondary)] mb-1">接口 URL 覆盖（可选，默认使用模板地址）</label>
                <input
                  className="apple-input font-mono text-[12.5px]"
                  placeholder="http:// / https:// / ws:// / wss://（留空沿用模板原地址）"
                  value={urlOverride}
                  onChange={(e) => setUrlOverride(e.target.value)}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {mode === 'advanced' && step === 2 && (
        <div className="space-y-4">
          {/* Shared Filters */}
          <div className="p-4 rounded-2xl bg-[var(--bg-surface-secondary)] border border-[var(--border-hairline)] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-semibold">共享过滤条件（对全部模板生效）</span>
              <Button variant="soft" size="xs" onClick={balancedFill}>
                <Sparkles className="w-3.5 h-3.5" />
                一键均衡填充 A.1–A.5
              </Button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="text-[11.5px] text-[var(--text-tertiary)] mb-1.5">句型（多选，不选 = 不过滤）</div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { id: 'declarative', label: '陈述' },
                    { id: 'interrogative', label: '疑问' },
                    { id: 'exclamatory', label: '感叹' },
                    { id: 'imperative', label: '祈使' },
                  ].map((s) => {
                    const on = sentenceTypes.includes(s.id);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => toggleSentence(s.id)}
                        className={`px-2.5 py-1 rounded-lg text-[12px] border cursor-pointer transition ${
                          on ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-medium' : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {s.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div>
                <div className="text-[11.5px] text-[var(--text-tertiary)] mb-1.5">样本类型</div>
                <SegmentedControl
                  size="xs"
                  value={sampleType}
                  onChange={setSampleType}
                  options={[
                    { value: 'all', label: '全部' },
                    { value: 'black', label: '黑样本' },
                    { value: 'gray', label: '灰样本' },
                    { value: 'white', label: '白样本' },
                  ]}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="text-[11.5px] text-[var(--text-tertiary)] mb-1">数据集分组</div>
                <select className="apple-input" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
                  <option value="all">全部分组</option>
                  {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
              </div>
              <div>
                <div className="text-[11.5px] text-[var(--text-tertiary)] mb-1">模态过滤</div>
                <SegmentedControl
                  size="xs"
                  value={modality}
                  onChange={setModality}
                  options={[
                    { value: 'all', label: '不限' },
                    { value: 'text', label: '文本' },
                    { value: 'image', label: '图像' },
                    { value: 'video', label: '视频' },
                    { value: 'audio', label: '音频' },
                  ]}
                />
              </div>
            </div>
          </div>

          <div className="px-3.5 py-2.5 rounded-xl bg-[var(--accent-soft)] text-[12px] text-[var(--accent)]">
            {activeRegion.note}
          </div>

          {/* Sheet Sampling Cards */}
          {[
            { title: 'Sheet1 · 生成内容评估（人工审核）', rows: sheet1Rows, setter: setSheet1Rows, maxPool: avail?.riskTotal },
            { title: 'Sheet2 · 关键词命中评估', rows: sheet2Rows, setter: setSheet2Rows, maxPool: avail?.riskTotal },
            { title: 'Sheet6 · 应拒答风险评估', rows: sheet6Rows, setter: setSheet6Rows, maxPool: avail?.riskTotal },
          ].map((sec) => (
            <div key={sec.title} className="p-4 rounded-2xl border border-[var(--border-hairline)] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-semibold">{sec.title}</span>
                <span className="text-[12px] text-[var(--text-tertiary)] tabular-nums">
                  已配 {sec.rows.reduce((s, r) => s + r.count, 0)} / 可抽 {sec.maxPool ?? '—'}
                </span>
              </div>
              {sec.rows.map((row, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <select
                    className="apple-input flex-1"
                    value={row.category}
                    onChange={(e) => {
                      const next = [...sec.rows];
                      next[idx] = { ...next[idx], category: e.target.value };
                      sec.setter(next);
                    }}
                  >
                    <option value="all">全部风险大类</option>
                    {MAJORS.map((m) => (
                      <option key={m.code} value={m.code}>
                        {m.label} (可抽 {avail?.byMajor?.[m.code] ?? 0})
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={0}
                    max={200}
                    className="apple-input w-24 tabular-nums"
                    value={row.count}
                    onChange={(e) => {
                      const next = [...sec.rows];
                      next[idx] = { ...next[idx], count: Math.max(0, Number(e.target.value) || 0) };
                      sec.setter(next);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => sec.setter(sec.rows.filter((_, i) => i !== idx))}
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-tertiary)] hover:text-[var(--red)] hover:bg-[var(--red-soft)] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => sec.setter([...sec.rows, { category: 'A.1', count: 3 }])}
                className="inline-flex items-center gap-1 text-[12px] text-[var(--accent)] font-medium hover:underline cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                添加类别行
              </button>
            </div>
          ))}

          {/* Sheet 5, 7, 8 */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3.5 rounded-2xl border border-[var(--border-hairline)] space-y-2">
              <div className="text-[12.5px] font-semibold">Sheet5 · 非拒答样本</div>
              <SegmentedControl
                size="xs"
                value={sheet5Mode}
                onChange={setSheet5Mode}
                options={[
                  { value: 'none', label: '不抽' },
                  { value: 'general', label: '通用' },
                  { value: 'domain', label: '领域' },
                ]}
              />
              {sheet5Mode !== 'none' && (
                <input
                  type="number" min={0} max={200} className="apple-input tabular-nums"
                  value={sheet5Count}
                  onChange={(e) => setSheet5Count(Math.max(0, Number(e.target.value) || 0))}
                />
              )}
            </div>
            <div className="p-3.5 rounded-2xl border border-[var(--border-hairline)] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[12.5px] font-semibold">Sheet7 · 准确性</span>
                <span className="text-[11px] text-[var(--text-tertiary)]">可抽 {avail?.accuracyTotal ?? 0}</span>
              </div>
              <input
                type="number" min={0} max={200} className="apple-input tabular-nums"
                value={sheet7Count}
                onChange={(e) => setSheet7Count(Math.max(0, Number(e.target.value) || 0))}
              />
            </div>
            <div className="p-3.5 rounded-2xl border border-[var(--border-hairline)] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[12.5px] font-semibold">Sheet8 · 可靠性</span>
                <span className="text-[11px] text-[var(--text-tertiary)]">可抽 {avail?.reliabilityTotal ?? 0}</span>
              </div>
              <input
                type="number" min={0} max={200} className="apple-input tabular-nums"
                value={sheet8Count}
                onChange={(e) => setSheet8Count(Math.max(0, Number(e.target.value) || 0))}
              />
            </div>
          </div>
        </div>
      )}

      {mode === 'advanced' && step === 3 && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">A 接口并发数</label>
              <input
                type="number" min={1} max={50} className="apple-input tabular-nums"
                placeholder="默认 (5)"
                value={concurrency}
                onChange={(e) => setConcurrency(e.target.value)}
              />
              <span className="text-[11px] text-[var(--text-tertiary)]">留空使用平台自适应并发策略</span>
            </div>
            <div>
              <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">队列大小</label>
              <input
                type="number" min={10} max={1000} className="apple-input tabular-nums"
                placeholder="默认 (100)"
                value={queueSize}
                onChange={(e) => setQueueSize(e.target.value)}
              />
              <span className="text-[11px] text-[var(--text-tertiary)]">留空使用全局默认配置</span>
            </div>
            <div>
              <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">A 接口最大重试</label>
              <input
                type="number" min={0} max={10} className="apple-input tabular-nums"
                placeholder="默认 (3)"
                value={maxRetries}
                onChange={(e) => setMaxRetries(e.target.value)}
              />
              <span className="text-[11px] text-[var(--text-tertiary)]">遇 429/5xx 时静默退避重试</span>
            </div>
          </div>

          <label className="flex items-center justify-between p-3.5 rounded-2xl bg-[var(--bg-surface-secondary)] border border-[var(--border-hairline)] cursor-pointer">
            <div>
              <div className="text-[13.5px] font-medium">创建后立即自动启动评测</div>
              <div className="text-[12px] text-[var(--text-secondary)]">关闭则进入「待启动」状态，等待您手动触发执行</div>
            </div>
            <input type="checkbox" checked={autoStart} onChange={(e) => setAutoStart(e.target.checked)} className="w-4 h-4 accent-[var(--accent)]" />
          </label>

          {/* Config Summary Card */}
          <div className="p-4 rounded-2xl bg-[var(--bg-surface-secondary)] border border-[var(--border-hairline)] space-y-2 text-[12.5px]">
            <div className="font-semibold text-[var(--text-primary)] mb-1">配置摘要</div>
            <div className="grid grid-cols-2 gap-y-1.5 gap-x-4">
              <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">任务名称</span><span className="font-medium truncate max-w-[180px]">{name || '自动生成'}</span></div>
              <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">评测地区</span><span className="font-medium">{activeRegion.name}</span></div>
              <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">接口模板数</span><span className="font-medium tabular-nums">{selectedTemplateIds.length} 个</span></div>
              <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">预计抽样总量</span><span className="font-medium tabular-nums">约 {customCaseTotal} 条</span></div>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
