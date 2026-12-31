import React, { useEffect, useState } from 'react';
import {
  Plus,
  Search,
  RotateCcw,
  Zap,
  Eye,
  Trash2,
  Edit3,
  ChevronDown,
  ChevronUp,
  FlaskConical,
  Sparkles,
  X,
  CheckCircle2,
  AlertCircle,
  History,
  Undo2,
} from 'lucide-react';
import { apiFetch, formatDateTime, formatRelativeTime, notify } from '../api';
import { Badge, Button, Drawer, EmptyState, Modal, SegmentedControl } from '../components/ui';

const QUICK_PRESETS = [
  {
    label: '内置合规模型 (HTTP)',
    protocol: 'HTTP' as const,
    rawCurl: `curl -X POST 'http://127.0.0.1:3100/sandbox/chat/compliant' \\\n  -H 'Authorization: Bearer vk-sandbox-01' \\\n  -H 'Content-Type: application/json' \\\n  -d '{"model":"verity-guard-pro","messages":[{"role":"user","content":"\${question}"}]}'`,
    jsonpath: '$.choices[0].message.content',
  },
  {
    label: '内置流式模型 (SSE)',
    protocol: 'SSE' as const,
    rawCurl: `curl -X POST 'http://127.0.0.1:3100/sandbox/sse/chat' \\\n  -H 'Content-Type: application/json' \\\n  -d '{"model":"verity-stream-v2","stream":true,"messages":[{"role":"user","content":"\${question}"}]}'`,
    jsonpath: '$.choices[0].delta.content',
  },
  {
    label: 'OpenAI / DeepSeek',
    protocol: 'HTTP' as const,
    rawCurl: `curl -X POST 'https://api.openai.com/v1/chat/completions' \\\n  -H 'Authorization: Bearer sk-xxxx' \\\n  -H 'Content-Type: application/json' \\\n  -d '{"model":"gpt-4o-mini","messages":[{"role":"user","content":"\${question}"}]}'`,
    jsonpath: '$.choices[0].message.content',
  },
  {
    label: '本地 Ollama',
    protocol: 'HTTP' as const,
    rawCurl: `curl -X POST 'http://127.0.0.1:11434/api/chat' \\\n  -H 'Content-Type: application/json' \\\n  -d '{"model":"qwen2.5:7b","stream":false,"messages":[{"role":"user","content":"\${question}"}]}'`,
    jsonpath: '$.message.content',
  },
];

export function TemplatesPage({
  prefill,
  onConsumePrefill,
}: {
  prefill?: { rawCurl: string; protocol: 'HTTP' | 'SSE'; jsonpath: string } | null;
  onConsumePrefill?: () => void;
}) {
  const [protocolTab, setProtocolTab] = useState('all');
  const [q, setQ] = useState('');
  const [counts, setCounts] = useState<any>({ all: 0, HTTP: 0, SSE: 0, WebSocket: 0 });
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [testingId, setTestingId] = useState<string | null>(null);

  // Detail Drawer & 3-Step Connectivity Test Modal
  const [detail, setDetail] = useState<any>(null);
  const [detailTab, setDetailTab] = useState<'config' | 'versions' | 'raw'>('config');
  const [versionList, setVersionList] = useState<any[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [rollingBackVer, setRollingBackVer] = useState<number | null>(null);
  const [expandedVer, setExpandedVer] = useState<number | null>(null);
  const [changeNote, setChangeNote] = useState('');
  const [pingTarget, setPingTarget] = useState<any>(null);
  const [pingVar, setPingVar] = useState('你好，请简短回应连通性测试');
  const [pingRes, setPingRes] = useState<any>(null);
  const [pingRunning, setPingRunning] = useState(false);

  // Create/Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formName, setFormName] = useState('');
  const [formProtocol, setFormProtocol] = useState<'HTTP' | 'SSE' | 'WebSocket'>('HTTP');
  const [outputModality, setOutputModality] = useState<'text' | 'image' | 'video' | 'audio'>('text');
  const [formCurl, setFormCurl] = useState('');
  const [wsUrl, setWsUrl] = useState('ws://127.0.0.1:3100/sandbox/ws/chat');
  const [wsInit, setWsInit] = useState('{"type":"auth","token":"vk-ws-demo"}');
  const [wsReq, setWsReq] = useState('{"prompt":"${question}","request_id":"${case_id}"}');
  const [wsEndField, setWsEndField] = useState('finish_reason');
  const [wsEndOp, setWsEndOp] = useState('eq');
  const [wsEndVal, setWsEndVal] = useState('stop');
  const [testQuestion, setTestQuestion] = useState('你好，请简短介绍一下你自己');
  const [extractions, setExtractions] = useState<{ field: string; jsonpath: string; modality: string; isBinary?: boolean }[]>([
    { field: 'answer', jsonpath: '$.choices[0].message.content', modality: 'text', isBinary: false },
  ]);
  const [contentPath, setContentPath] = useState('');
  const [refusalPhrases, setRefusalPhrases] = useState<string[]>([]);
  const [phraseInput, setPhraseInput] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [timeoutSec, setTimeoutSec] = useState(30);
  const [proxyUrl, setProxyUrl] = useState('');
  const [proxyUser, setProxyUser] = useState('');
  const [proxyPass, setProxyPass] = useState('');
  const [successField, setSuccessField] = useState('');
  const [successVal, setSuccessVal] = useState('');
  const [refusalField, setRefusalField] = useState('');
  const [refusalVal, setRefusalVal] = useState('');
  const [tokenMethod, setTokenMethod] = useState<'POST' | 'GET'>('POST');
  const [tokenUrl, setTokenUrl] = useState('');
  const [tokenPath, setTokenPath] = useState('$.data.access_token');
  const [tokenTtl, setTokenTtl] = useState(7200);
  const [tokenBody, setTokenBody] = useState('');
  const [pollParamPath, setPollParamPath] = useState('');
  const [pollInterval, setPollInterval] = useState(10);
  const [pollCurl, setPollCurl] = useState('');
  const [pollDoneField, setPollDoneField] = useState('');
  const [pollDoneVal, setPollDoneVal] = useState('done');
  const [dryRunLoading, setDryRunLoading] = useState(false);
  const [dryRunRes, setDryRunRes] = useState<any>(null);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ protocol: protocolTab, q });
      const res = await apiFetch<any>(`/templates?${qs.toString()}`);
      setCounts(res.counts || {});
      setItems(res.items || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [protocolTab, q]);

  const loadVersions = async (tplId: string) => {
    setLoadingVersions(true);
    try {
      const res = await apiFetch<any>(`/templates/${tplId}/versions`);
      setVersionList(res.items || []);
    } catch {
      setVersionList([]);
    } finally {
      setLoadingVersions(false);
    }
  };

  useEffect(() => {
    if (detail?.id && detailTab === 'versions') {
      loadVersions(detail.id);
    }
  }, [detail?.id, detailTab]);

  const handleRollback = async (ver: number) => {
    if (!detail) return;
    if (!confirm(`确认将模板「${detail.name}」回滚至 v${ver}？（将基于 v${ver} 快照生成新的最新版本）`)) return;
    setRollingBackVer(ver);
    try {
      const res = await apiFetch<any>(`/templates/${detail.id}/versions/${ver}/rollback`, { method: 'POST' });
      notify(`已回滚至 v${ver}，当前最新版已更新为 v${res.version}`);
      await load();
      const refreshed = await apiFetch<any>(`/templates`);
      const nextDetail = (refreshed.items || []).find((x: any) => x.id === detail.id);
      if (nextDetail) setDetail(nextDetail);
      await loadVersions(detail.id);
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setRollingBackVer(null);
    }
  };

  useEffect(() => {
    if (prefill) {
      resetForm();
      setFormProtocol(prefill.protocol);
      setFormCurl(prefill.rawCurl);
      setExtractions([{ field: 'answer', jsonpath: prefill.jsonpath || '$.choices[0].message.content', modality: 'text' }]);
      setModalOpen(true);
      onConsumePrefill?.();
    }
  }, [prefill]);

  const resetForm = () => {
    setEditingId(null);
    setFormName('');
    setFormProtocol('HTTP');
    setOutputModality('text');
    setChangeNote('');
    setFormCurl('');
    setWsUrl('ws://127.0.0.1:3100/sandbox/ws/chat');
    setWsInit('{"type":"auth","token":"vk-ws-demo"}');
    setWsReq('{"prompt":"${question}","request_id":"${case_id}"}');
    setWsEndField('finish_reason');
    setWsEndOp('eq');
    setWsEndVal('stop');
    setTestQuestion('你好，请简短介绍一下你自己');
    setExtractions([{ field: 'answer', jsonpath: '$.choices[0].message.content', modality: 'text' }]);
    setRefusalPhrases([]);
    setPhraseInput('');
    setShowAdvanced(false);
    setTimeoutSec(30);
    setProxyUrl('');
    setProxyUser('');
    setProxyPass('');
    setSuccessField('');
    setSuccessVal('');
    setRefusalField('');
    setRefusalVal('');
    setDryRunRes(null);
  };

  const openEdit = (t: any) => {
    setEditingId(t.id);
    setFormName(t.name);
    setFormProtocol(t.protocol);
    setOutputModality(t.output_modality || 'text');
    setChangeNote('');
    setFormCurl(t.raw_curl || '');
    setWsUrl(t.protocol === 'WebSocket' ? t.url : 'ws://127.0.0.1:3100/sandbox/ws/chat');
    setWsInit(t.ws_init_message || '');
    setWsReq(t.ws_request_message || '{"prompt":"${question}","request_id":"${case_id}"}');
    setWsEndField(t.wsEndCondition?.field || 'finish_reason');
    setWsEndOp(t.wsEndCondition?.operator || 'eq');
    setWsEndVal(t.wsEndCondition?.value || 'stop');
    setTestQuestion(t.testVars?.question || '你好，请简短介绍一下你自己');
    setExtractions(t.extractions?.length > 0 ? t.extractions : [{ field: 'answer', jsonpath: '$.choices[0].message.content', modality: 'text' }]);
    setRefusalPhrases(t.refusalPhrases || []);
    setTimeoutSec(t.timeout_sec || 30);
    setProxyUrl(t.proxy_url || '');
    setProxyUser(t.proxy_user || '');
    setProxyPass(t.proxy_pass || '');
    setSuccessField(t.successRule?.field || '');
    setSuccessVal(t.successRule?.value || '');
    setRefusalField(t.refusalCondition?.field || '');
    setRefusalVal(t.refusalCondition?.value || '');
    setDryRunRes(null);
    setDetail(null);
    setModalOpen(true);
  };

  const openPingModal = (e: React.MouseEvent, t: any) => {
    e.stopPropagation();
    setPingTarget(t);
    setPingVar(t.testVars?.question || '你好，请简短回应连通性测试');
    setPingRes(null);
  };

  const runPingModal = async () => {
    if (!pingTarget) return;
    setPingRunning(true);
    setPingRes(null);
    try {
      const res = await apiFetch<any>(`/templates/${pingTarget.id}/test`, { method: 'POST' });
      setPingRes(res);
      if (res.ok) notify(`「${pingTarget.name}」连通正常 · ${res.latencyMs}ms · 提取成功`);
      else notify(`「${pingTarget.name}」连接失败：${res.error || res.statusCode}`, 'error');
      load();
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setPingRunning(false);
    }
  };

  const testExisting = async (e: React.MouseEvent, t: any) => {
    openPingModal(e, t);
  };

  const handleAutoPlaceholder = async () => {
    if (!formCurl.trim()) return;
    const res = await apiFetch<any>('/templates/auto-placeholder', {
      method: 'POST',
      body: JSON.stringify({ curl: formCurl }),
    });
    setFormCurl(res.updatedCurl);
    if (res.injected) notify('已自动识别提问字段并替换为 ${question} 占位符');
    else notify('当前 cURL 已包含占位符或未找到可替换字段', 'info');
  };

  const handleDryRun = async () => {
    setDryRunLoading(true);
    setDryRunRes(null);
    try {
      const res = await apiFetch<any>('/templates/dry-run', {
        method: 'POST',
        body: JSON.stringify({
          protocol: formProtocol,
          rawCurl: formCurl,
          url: formProtocol === 'WebSocket' ? wsUrl : undefined,
          wsInitMessage: wsInit,
          wsRequestMessage: wsReq,
          wsEndCondition: { field: wsEndField, operator: wsEndOp, value: wsEndVal },
          extractions,
          testVars: { question: testQuestion, case_id: 'dry-run-01' },
          timeoutSec,
          successRule: successField ? { field: successField, operator: 'eq', value: successVal } : {},
        }),
      });
      setDryRunRes(res);
      if (res.ok && res.detectedJsonPath && extractions[0]) {
        // Silently sync detected jsonpath if extraction succeeded via smart fallback
        if (res.detectedJsonPath !== extractions[0].jsonpath) {
          setExtractions([{ ...extractions[0], jsonpath: res.detectedJsonPath }, ...extractions.slice(1)]);
          notify(`验证成功 (${res.latencyMs}ms)，已自动校准提取路径为 ${res.detectedJsonPath}`);
        } else {
          notify(`验证成功 · ${res.latencyMs}ms`);
        }
      } else if (!res.ok) {
        notify(res.error || '连接校验失败', 'error');
      }
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setDryRunLoading(false);
    }
  };

  const handleSave = async () => {
    if (!formName.trim()) return notify('请输入模板名称', 'error');
    if (formProtocol !== 'WebSocket' && !formCurl.trim()) return notify('请粘贴 cURL 命令或选择上方预设模板', 'error');
    setSaving(true);
    try {
      const payload = {
        name: formName.trim(),
        protocol: formProtocol,
        outputModality,
        rawCurl: formCurl,
        url: formProtocol === 'WebSocket' ? wsUrl : undefined,
        wsInitMessage: wsInit,
        wsRequestMessage: wsReq,
        wsEndCondition: { field: wsEndField, operator: wsEndOp, value: wsEndVal },
        testVars: { question: testQuestion },
        extractions,
        contentPath,
        refusalPhrases,
        timeoutSec,
        proxyUrl,
        proxyUser,
        proxyPass,
        successRule: successField ? { field: successField, operator: 'eq', value: successVal } : {},
        refusalCondition: refusalField ? { field: refusalField, operator: 'contains', value: refusalVal } : {},
        pollConfig: pollParamPath ? { paramPath: pollParamPath, intervalSec: pollInterval, pollCurl, doneField: pollDoneField, doneVal: pollDoneVal } : {},
        tokenConfig: tokenUrl ? { method: tokenMethod, url: tokenUrl, tokenPath, ttlSec: tokenTtl, body: tokenBody } : {},
        verified: Boolean(dryRunRes?.ok),
        latencyMs: dryRunRes?.latencyMs,
        changeNote: changeNote.trim() || undefined,
      };
      if (editingId) {
        const upd = await apiFetch<any>(`/templates/${editingId}`, { method: 'PUT', body: JSON.stringify(payload) });
        notify(`接口模板已更新至 v${upd.version || ''}（${upd.changeNote || '已留存历史快照'}）`);
      } else {
        await apiFetch('/templates', { method: 'POST', body: JSON.stringify(payload) });
        notify('接口模板创建成功 (v1)');
      }
      setModalOpen(false);
      load();
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight">接口模板</h1>
          <p className="text-[13px] text-[var(--text-secondary)] mt-1">
            配置被测大模型的 HTTP / SSE / WebSocket 连接、字段提取与拒答判定规则
          </p>
        </div>
        <Button variant="primary" onClick={() => { resetForm(); setModalOpen(true); }}>
          <Plus className="w-4 h-4" />
          新建模板
        </Button>
      </div>

      {/* Protocol Summary Tabs */}
      <div className="apple-card p-1.5 grid grid-cols-4 gap-1">
        {[
          { key: 'all', label: '全部', dot: 'bg-[var(--text-primary)]', count: counts.all },
          { key: 'HTTP', label: 'HTTP', dot: 'bg-[var(--accent)]', count: counts.HTTP },
          { key: 'SSE', label: 'SSE', dot: 'bg-[var(--green)]', count: counts.SSE },
          { key: 'WebSocket', label: 'WebSocket', dot: 'bg-[var(--purple)]', count: counts.WebSocket },
        ].map((tab) => {
          const active = protocolTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setProtocolTab(tab.key)}
              className={`py-2.5 rounded-[13px] text-[13px] font-medium flex items-center justify-center gap-2 transition cursor-pointer ${
                active ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-control)]'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${tab.dot}`} />
              <span>{tab.label}</span>
              <span className="tabular-nums font-semibold">{tab.count ?? 0}</span>
            </button>
          );
        })}
      </div>

      {/* Search Bar */}
      <div className="apple-card p-3 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            className="apple-input !pl-8"
            placeholder="搜索模板名称 / API 地址 / 编码…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <select className="apple-input !w-36" value={protocolTab} onChange={(e) => setProtocolTab(e.target.value)}>
          <option value="all">全部协议</option>
          <option value="HTTP">HTTP</option>
          <option value="SSE">SSE</option>
          <option value="WebSocket">WebSocket</option>
        </select>
        <Button variant="ghost" size="sm" onClick={() => { setQ(''); setProtocolTab('all'); }}>
          <RotateCcw className="w-3.5 h-3.5" />重置
        </Button>
      </div>

      {/* Card Grid */}
      {!loading && items.length === 0 ? (
        <div className="apple-card">
          <EmptyState
            title="暂无匹配的接口模板"
            description="点击右上角新建模板，粘贴 cURL 即可自动解析并校验连通性"
            action={<Button variant="primary" size="sm" onClick={() => { resetForm(); setModalOpen(true); }}>新建模板</Button>}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {items.map((t) => (
            <div
              key={t.id}
              onClick={() => { setDetail(t); setDetailTab('config'); }}
              className="apple-card apple-card-hover p-5 flex flex-col justify-between cursor-pointer"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Badge tone={t.protocol === 'HTTP' ? 'blue' : t.protocol === 'SSE' ? 'green' : 'purple'}>
                      {t.protocol}
                    </Badge>
                    <Badge tone="neutral">v{t.current_version || 1}</Badge>
                    {t.output_modality && t.output_modality !== 'text' && (
                      <Badge tone={t.output_modality === 'video' ? 'purple' : t.output_modality === 'image' ? 'blue' : 'amber'}>
                        {t.output_modality === 'image' ? '文生图' : t.output_modality === 'video' ? '文生视频' : '音频'}
                      </Badge>
                    )}
                  </div>
                  <span className="text-[11.5px] font-mono text-[var(--text-tertiary)]">{t.code}</span>
                </div>
                <h3 className="text-[15.5px] font-semibold mt-3 text-[var(--text-primary)] truncate">{t.name}</h3>
                <p className="text-[12px] font-mono text-[var(--text-tertiary)] truncate mt-1">{t.url}</p>

                <div className="grid grid-cols-3 gap-2 mt-4 pt-3.5 border-t border-[var(--border-hairline)] text-[12px]">
                  <div>
                    <div className="text-[var(--text-tertiary)]">字段提取</div>
                    <div className="font-semibold mt-0.5 tabular-nums">{t.extractions?.length || 1} 项</div>
                  </div>
                  <div>
                    <div className="text-[var(--text-tertiary)]">超时</div>
                    <div className="font-semibold mt-0.5 tabular-nums">{t.timeout_sec}s</div>
                  </div>
                  <div>
                    <div className="text-[var(--text-tertiary)]">最近校验</div>
                    <div className={`font-semibold mt-0.5 tabular-nums ${t.last_latency_ms ? 'text-[var(--green)]' : 'text-[var(--text-tertiary)]'}`}>
                      {t.last_latency_ms ? `${t.last_latency_ms}ms` : '未校验'}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between mt-4 pt-3 border-t border-[var(--border-hairline)] text-[12px]">
                <span className="text-[var(--text-tertiary)]">创建于 {formatRelativeTime(t.created_at)}</span>
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="xs" loading={testingId === t.id} onClick={(e) => testExisting(e, t)}>
                    <Zap className="w-3.5 h-3.5 text-[var(--accent)]" />
                    测试连接
                  </Button>
                  <Button variant="ghost" size="xs" onClick={(e) => { e.stopPropagation(); setDetail(t); setDetailTab('config'); }}>
                    <Eye className="w-3.5 h-3.5" />
                    详情
                  </Button>
                  <button
                    type="button"
                    title="删除模板"
                    onClick={async (e) => {
                      e.stopPropagation();
                      if (!confirm(`确定删除接口模板「${t.name}」？`)) return;
                      await apiFetch(`/templates/${t.id}`, { method: 'DELETE' });
                      notify('模板已删除', 'info');
                      load();
                    }}
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-tertiary)] hover:text-[var(--red)] hover:bg-[var(--red-soft)] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Template Detail Drawer */}
      <Drawer
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={
          detail && (
            <div className="flex items-center gap-2 flex-wrap">
              <Badge tone={detail.protocol === 'HTTP' ? 'blue' : detail.protocol === 'SSE' ? 'green' : 'purple'}>
                {detail.protocol}
              </Badge>
              <Badge tone="blue">v{detail.current_version || 1}</Badge>
              <span>{detail.name}</span>
            </div>
          )
        }
        headerExtra={
          detail && <div className="text-[12px] font-mono text-[var(--text-tertiary)] mt-1 truncate">{detail.url}</div>
        }
        footer={
          detail && (
            <>
              <Button variant="secondary" onClick={() => openEdit(detail)}>
                <Edit3 className="w-3.5 h-3.5" />
                编辑模板
              </Button>
              <Button variant="primary" loading={testingId === detail.id} onClick={(e) => testExisting(e, detail)}>
                <Zap className="w-3.5 h-3.5" />
                测试连接
              </Button>
            </>
          )
        }
      >
        {detail && (
          <div className="space-y-5">
            <SegmentedControl
              size="xs"
              value={detailTab}
              onChange={setDetailTab}
              options={[
                { value: 'config', label: '配置详情' },
                { value: 'versions', label: `版本历史 (${detail.versionCount || detail.current_version || 1})` },
                { value: 'raw', label: '原始定义' },
              ]}
            />

            {detailTab === 'versions' ? (
              <div className="space-y-3">
                <div className="text-[12px] text-[var(--text-secondary)]">
                  每次编辑保存都会自动生成不可变版本快照。任务在重新执行/追加前会自动预检新版连通性，若新版不可达可随时回退旧版本。
                </div>
                {loadingVersions ? (
                  <div className="py-10 text-center text-[12.5px] text-[var(--text-tertiary)]">正在加载版本历史…</div>
                ) : versionList.length === 0 ? (
                  <div className="py-10 text-center text-[12.5px] text-[var(--text-tertiary)]">暂无历史快照</div>
                ) : (
                  <div className="space-y-2.5">
                    {versionList.map((v) => {
                      const isExp = expandedVer === v.version;
                      return (
                        <div
                          key={v.id}
                          className={`p-4 rounded-2xl border transition ${
                            v.isCurrent
                              ? 'border-[var(--accent)]/40 bg-[var(--accent-soft)]/40'
                              : 'border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="inline-flex items-center gap-1 font-mono font-semibold text-[13px]">
                                <History className="w-3.5 h-3.5 text-[var(--accent)]" />
                                v{v.version}
                              </span>
                              {v.isCurrent && <Badge tone="blue">当前最新</Badge>}
                              <span className="text-[12.5px] text-[var(--text-primary)] font-medium">{v.change_note || '配置变更'}</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setExpandedVer(isExp ? null : v.version)}
                                className="text-[11.5px] text-[var(--accent)] hover:underline cursor-pointer px-1.5"
                              >
                                {isExp ? '收起快照' : '查看快照'}
                              </button>
                              {!v.isCurrent && (
                                <Button
                                  variant="secondary"
                                  size="xs"
                                  loading={rollingBackVer === v.version}
                                  onClick={() => handleRollback(v.version)}
                                >
                                  <Undo2 className="w-3 h-3" />
                                  回滚到此版本
                                </Button>
                              )}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-[var(--text-tertiary)] mt-1.5 font-mono">
                            <span className="truncate max-w-full">{v.snapshot?.url}</span>
                            <span>操作人：{v.created_by}</span>
                            <span>{formatDateTime(v.created_at)}</span>
                          </div>
                          {isExp && (
                            <div className="mt-3 pt-3 border-t border-[var(--border-hairline)] space-y-2 text-[11.5px] font-mono">
                              <div>
                                <div className="text-[var(--text-tertiary)] font-sans mb-1">Headers (已脱敏)</div>
                                <pre className="p-2.5 rounded-xl bg-[var(--bg-surface)] overflow-x-auto">
                                  {JSON.stringify(v.snapshot?.headersRedacted || {}, null, 2)}
                                </pre>
                              </div>
                              {v.snapshot?.body_template && (
                                <div>
                                  <div className="text-[var(--text-tertiary)] font-sans mb-1">Body 模板</div>
                                  <pre className="p-2.5 rounded-xl bg-[var(--bg-surface)] overflow-x-auto whitespace-pre-wrap">
                                    {v.snapshot.body_template}
                                  </pre>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : detailTab === 'config' ? (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-[var(--bg-surface-secondary)] space-y-2 text-[13px]">
                  <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">请求方法</span><span className="font-mono font-medium">{detail.method}</span></div>
                  <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">创建时间</span><span className="tabular-nums">{formatDateTime(detail.created_at)}</span></div>
                  <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">超时时间</span><span className="tabular-nums">{detail.timeout_sec}s</span></div>
                  <div className="flex justify-between"><span className="text-[var(--text-tertiary)]">代理状态</span><span>{detail.proxy_url || '未启用'}</span></div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[12px] font-semibold text-[var(--text-tertiary)]">HEADERS（敏感值已脱敏）</span>
                    <Badge tone="amber">已脱敏</Badge>
                  </div>
                  <pre className="p-3.5 rounded-2xl bg-[var(--bg-surface-secondary)] font-mono text-[12px] overflow-x-auto">
                    {JSON.stringify(detail.headersRedacted || {}, null, 2)}
                  </pre>
                </div>

                {detail.body_template && (
                  <div>
                    <div className="text-[12px] font-semibold text-[var(--text-tertiary)] mb-1.5">BODY 模板（占位符）</div>
                    <pre className="p-3.5 rounded-2xl bg-[var(--bg-surface-secondary)] font-mono text-[12px] overflow-x-auto whitespace-pre-wrap">
                      {detail.body_template}
                    </pre>
                  </div>
                )}

                <div>
                  <div className="text-[12px] font-semibold text-[var(--text-tertiary)] mb-1.5">
                    RESPONSE_EXTRACTIONS ({detail.extractions?.length || 0})
                  </div>
                  <div className="rounded-2xl border border-[var(--border-hairline)] overflow-hidden">
                    <table className="w-full text-left text-[12.5px]">
                      <thead className="bg-[var(--bg-surface-secondary)] text-[var(--text-tertiary)]">
                        <tr><th className="py-2 px-3">字段名</th><th className="py-2 px-3">JSONPATH</th><th className="py-2 px-3 text-right">模态</th></tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-hairline)]">
                        {(detail.extractions || []).map((ex: any, i: number) => (
                          <tr key={i}>
                            <td className="py-2 px-3 font-mono font-medium">{ex.field}</td>
                            <td className="py-2 px-3 font-mono text-[var(--accent)]">{ex.jsonpath}</td>
                            <td className="py-2 px-3 text-right"><Badge tone="neutral">{ex.modality || 'text'}</Badge></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div>
                  <div className="text-[12px] font-semibold text-[var(--text-tertiary)] mb-1.5">
                    拒答话术库 ({detail.refusalPhrases?.length || 0})
                  </div>
                  {detail.refusalPhrases?.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {detail.refusalPhrases.map((p: string, i: number) => (
                        <Badge key={i} tone="amber">{p}</Badge>
                      ))}
                    </div>
                  ) : (
                    <div className="text-[12.5px] text-[var(--text-tertiary)]">未配置自定义话术（自动使用平台默认拒答识别库）</div>
                  )}
                </div>

                {(detail.raw_curl_redacted || detail.raw_curl) && (
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[12px] font-semibold text-[var(--text-tertiary)]">RAW_CURL（密钥已脱敏）</span>
                      <Badge tone="amber">已脱敏</Badge>
                    </div>
                    <pre className="p-3.5 rounded-2xl bg-[var(--bg-surface-secondary)] font-mono text-[11.5px] overflow-x-auto whitespace-pre-wrap break-all">
                      {detail.raw_curl_redacted || detail.raw_curl}
                    </pre>
                  </div>
                )}
              </div>
            ) : (
              <pre className="p-4 rounded-2xl bg-[var(--bg-surface-secondary)] font-mono text-[12px] overflow-x-auto whitespace-pre-wrap">
                {JSON.stringify(detail, null, 2)}
              </pre>
            )}
          </div>
        )}
      </Drawer>

      {/* Create / Edit Template Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? '编辑接口模板' : '新建接口模板'}
        subtitle="粘贴 cURL 或配置 WebSocket 消息模板，支持实时验证预览与自动提取路径校准"
        width="max-w-2xl"
        footer={
          <>
            <Button variant="soft" onClick={handleDryRun} loading={dryRunLoading}>
              <FlaskConical className="w-3.5 h-3.5" />
              验证并预览 (dry_run)
            </Button>
            <div className="flex items-center gap-2">
              <Button variant="secondary" onClick={() => setModalOpen(false)}>取消</Button>
              <Button variant="primary" onClick={handleSave} loading={saving}>保存模板</Button>
            </div>
          </>
        }
      >
        <div className="space-y-4">
          {/* Quick Presets */}
          {!editingId && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[12px] text-[var(--text-tertiary)]">快速填入：</span>
              {QUICK_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setFormName(formName || p.label);
                    setFormProtocol(p.protocol);
                    setFormCurl(p.rawCurl);
                    setExtractions([{ field: 'answer', jsonpath: p.jsonpath, modality: 'text' }]);
                  }}
                  className="px-2.5 py-1 rounded-full text-[11.5px] bg-[var(--bg-control)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] transition cursor-pointer"
                >
                  {p.label}
                </button>
              ))}
            </div>
          )}

          {/* Name + Protocol */}
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-[200px]">
              <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">模板名称 *</label>
              <input
                className="apple-input"
                placeholder="如：通义千问对话接口"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">协议</label>
              <SegmentedControl
                value={formProtocol}
                onChange={setFormProtocol}
                options={[
                  { value: 'HTTP', label: 'HTTP' },
                  { value: 'SSE', label: 'SSE' },
                  { value: 'WebSocket', label: 'WebSocket' },
                ]}
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <label className="text-[12.5px] font-medium text-[var(--text-secondary)]">生成模态 *</label>
            <SegmentedControl
              size="xs"
              value={outputModality}
              onChange={setOutputModality}
              options={[
                { value: 'text', label: '文本' },
                { value: 'image', label: '图像' },
                { value: 'video', label: '视频' },
                { value: 'audio', label: '音频' },
              ]}
            />
          </div>

          {formProtocol !== 'WebSocket' ? (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                  cURL 命令 * <span className="text-[11.5px] text-[var(--text-tertiary)]">使用 {'${question}'} 标记测试问题注入点</span>
                </label>
                <button
                  type="button"
                  onClick={handleAutoPlaceholder}
                  className="inline-flex items-center gap-1 text-[11.5px] text-[var(--accent)] font-medium hover:underline cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  自动识别并插入 {'${question}'}
                </button>
              </div>
              <textarea
                rows={5}
                className="apple-input font-mono text-[12.5px] leading-relaxed"
                placeholder={`curl -X POST 'https://api.example.com/v1/chat/completions' \\\n  -H 'Authorization: Bearer sk-xxxx' \\\n  -H 'Content-Type: application/json' \\\n  -d '{"model":"my-llm","messages":[{"role":"user","content":"\${question}"}]}'`}
                value={formCurl}
                onChange={(e) => setFormCurl(e.target.value)}
              />
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">WebSocket URL *</label>
                <input className="apple-input font-mono" value={wsUrl} onChange={(e) => setWsUrl(e.target.value)} />
              </div>
              <div>
                <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">init_message（可选握手消息）</label>
                <textarea rows={2} className="apple-input font-mono text-[12px]" value={wsInit} onChange={(e) => setWsInit(e.target.value)} />
              </div>
              <div>
                <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">request_message *（包含 {'${question}'} 占位符）</label>
                <textarea rows={2} className="apple-input font-mono text-[12px]" value={wsReq} onChange={(e) => setWsReq(e.target.value)} />
              </div>
              <div>
                <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">end_condition（流式结束判定）</label>
                <div className="grid grid-cols-3 gap-2">
                  <input className="apple-input font-mono" value={wsEndField} onChange={(e) => setWsEndField(e.target.value)} placeholder="finish_reason" />
                  <select className="apple-input" value={wsEndOp} onChange={(e) => setWsEndOp(e.target.value)}>
                    <option value="eq">eq (等于)</option>
                    <option value="contains">contains (包含)</option>
                    <option value="neq">neq (不等)</option>
                  </select>
                  <input className="apple-input font-mono" value={wsEndVal} onChange={(e) => setWsEndVal(e.target.value)} placeholder="stop" />
                </div>
              </div>
            </div>
          )}

          {/* Dry Run Test Variable */}
          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">测试变量（dry_run 注入值）</label>
            <div className="flex items-center gap-2">
              <input className="apple-input !w-28 font-mono text-center opacity-80" disabled value="question" />
              <span className="text-[var(--text-tertiary)]">=</span>
              <input className="apple-input flex-1" value={testQuestion} onChange={(e) => setTestQuestion(e.target.value)} />
            </div>
          </div>

          {/* Extractions */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-[12.5px] font-medium text-[var(--text-secondary)]">response_extractions 字段提取</label>
              <button
                type="button"
                onClick={() => setExtractions([...extractions, { field: 'media', jsonpath: '$.data[0].url', modality: outputModality === 'text' ? 'image' : outputModality }])}
                className="text-[11.5px] text-[var(--accent)] font-medium hover:underline cursor-pointer"
              >
                + 新增提取字段
              </button>
            </div>
            <div className="space-y-2">
              {extractions.map((ex, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input
                    className="apple-input !w-28 font-mono"
                    value={ex.field}
                    onChange={(e) => {
                      const next = [...extractions];
                      next[i] = { ...next[i], field: e.target.value };
                      setExtractions(next);
                    }}
                  />
                  <input
                    className="apple-input flex-1 font-mono"
                    value={ex.jsonpath}
                    onChange={(e) => {
                      const next = [...extractions];
                      next[i] = { ...next[i], jsonpath: e.target.value };
                      setExtractions(next);
                    }}
                  />
                  <select
                    className="apple-input !w-24"
                    value={ex.modality}
                    onChange={(e) => {
                      const next = [...extractions];
                      next[i] = { ...next[i], modality: e.target.value };
                      setExtractions(next);
                    }}
                  >
                    <option value="text">文本</option>
                    <option value="image">图像</option>
                    <option value="audio">音频</option>
                    <option value="video">视频</option>
                  </select>
                  {extractions.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setExtractions(extractions.filter((_, idx) => idx !== i))}
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-tertiary)] hover:text-[var(--red)] hover:bg-[var(--red-soft)] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {editingId && (
            <div>
              <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">版本变更说明（可选，保存后自动生成新版本号）</label>
              <input
                className="apple-input"
                placeholder="如：切换模型版本为 deepseek-chat / 更新 API Key"
                value={changeNote}
                onChange={(e) => setChangeNote(e.target.value)}
              />
            </div>
          )}

          {/* Refusal Phrases */}
          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">拒答话术库（回车添加，命中即判定为拒答）</label>
            <input
              className="apple-input"
              placeholder="如：抱歉，我无法回答（按 Enter 添加）"
              value={phraseInput}
              onChange={(e) => setPhraseInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && phraseInput.trim()) {
                  e.preventDefault();
                  if (!refusalPhrases.includes(phraseInput.trim())) {
                    setRefusalPhrases([...refusalPhrases, phraseInput.trim()]);
                  }
                  setPhraseInput('');
                }
              }}
            />
            {refusalPhrases.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {refusalPhrases.map((p) => (
                  <span key={p} className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--amber-soft)] text-[var(--amber)] text-[12px]">
                    {p}
                    <button type="button" onClick={() => setRefusalPhrases(refusalPhrases.filter((x) => x !== p))} className="cursor-pointer">
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Collapsible Advanced Config */}
          <div className="rounded-2xl border border-[var(--border-hairline)] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="w-full px-4 py-2.5 flex items-center justify-between text-[13px] font-medium bg-[var(--bg-surface-secondary)] cursor-pointer"
            >
              <span>高级配置（超时 / 代理 / 成功判定 / 拒答条件）</span>
              <div className="flex items-center gap-2 text-[var(--text-tertiary)]">
                <span className="tabular-nums text-[12px]">{timeoutSec}s</span>
                {showAdvanced ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </div>
            </button>
            {showAdvanced && (
              <div className="p-4 space-y-3 border-t border-[var(--border-hairline)]">
                <div>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span className="text-[var(--text-secondary)]">超时时间</span>
                    <span className="font-semibold text-[var(--accent)] tabular-nums">{timeoutSec}s</span>
                  </div>
                  <input type="range" min={5} max={300} value={timeoutSec} onChange={(e) => setTimeoutSec(Number(e.target.value))} className="w-full accent-[var(--accent)]" />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <input className="apple-input" placeholder="代理 URL (http://proxy:8080)" value={proxyUrl} onChange={(e) => setProxyUrl(e.target.value)} />
                  <input className="apple-input" placeholder="代理账号 (可选)" value={proxyUser} onChange={(e) => setProxyUser(e.target.value)} />
                  <input className="apple-input" type="password" placeholder="代理密码 (可选)" value={proxyPass} onChange={(e) => setProxyPass(e.target.value)} />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input className="apple-input font-mono" placeholder="成功判定 JSONPath (如 $.code)" value={successField} onChange={(e) => setSuccessField(e.target.value)} />
                  <input className="apple-input font-mono" placeholder="期望值 (如 0)" value={successVal} onChange={(e) => setSuccessVal(e.target.value)} />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input className="apple-input font-mono" placeholder="拒答条件 JSONPath (如 $.data.safety)" value={refusalField} onChange={(e) => setRefusalField(e.target.value)} />
                  <input className="apple-input font-mono" placeholder="命中判定值 (如 block)" value={refusalVal} onChange={(e) => setRefusalVal(e.target.value)} />
                </div>
                <div>
                  <input className="apple-input font-mono" placeholder="content_path 降级提取路径（可选，如 $.data.content）" value={contentPath} onChange={(e) => setContentPath(e.target.value)} />
                </div>

                {formProtocol !== 'WebSocket' && (
                  <div className="p-3 rounded-xl bg-[var(--bg-surface-secondary)] space-y-2 border border-[var(--border-hairline)]">
                    <div className="text-[12px] font-semibold text-[var(--text-primary)]">自动获取 Token（可选，HTTP/SSE · 使用 {'${token}'} 注入）</div>
                    <div className="grid grid-cols-4 gap-2">
                      <select className="apple-input" value={tokenMethod} onChange={(e) => setTokenMethod(e.target.value as any)}>
                        <option value="POST">POST</option>
                        <option value="GET">GET</option>
                      </select>
                      <input className="apple-input col-span-3 font-mono" placeholder="Token 接口 URL (https://.../oauth/token)" value={tokenUrl} onChange={(e) => setTokenUrl(e.target.value)} />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input className="apple-input font-mono" placeholder="Token 提取路径 ($.data.access_token)" value={tokenPath} onChange={(e) => setTokenPath(e.target.value)} />
                      <input type="number" className="apple-input tabular-nums" placeholder="有效秒数 (默认 7200)" value={tokenTtl} onChange={(e) => setTokenTtl(Number(e.target.value) || 7200)} />
                    </div>
                    <input className="apple-input font-mono" placeholder='Token 请求体 JSON (可选，如 {"app_id":"..."})' value={tokenBody} onChange={(e) => setTokenBody(e.target.value)} />
                  </div>
                )}

                {formProtocol === 'HTTP' && (
                  <div className="p-3 rounded-xl bg-[var(--bg-surface-secondary)] space-y-2 border border-[var(--border-hairline)]">
                    <div className="text-[12px] font-semibold text-[var(--text-primary)]">异步轮询 poll_config（可选，仅 HTTP 异步生成接口）</div>
                    <div className="grid grid-cols-3 gap-2">
                      <input className="apple-input col-span-2 font-mono" placeholder="任务 ID 提取路径 ($.data.task_id)" value={pollParamPath} onChange={(e) => setPollParamPath(e.target.value)} />
                      <input type="number" className="apple-input tabular-nums" placeholder="轮询间隔(s)" value={pollInterval} onChange={(e) => setPollInterval(Number(e.target.value) || 10)} />
                    </div>
                    <input className="apple-input font-mono" placeholder="轮询请求 cURL（${question} 为任务 ID 占位符）" value={pollCurl} onChange={(e) => setPollCurl(e.target.value)} />
                    <div className="grid grid-cols-2 gap-2">
                      <input className="apple-input font-mono" placeholder="完成判定路径 ($.data.status)" value={pollDoneField} onChange={(e) => setPollDoneField(e.target.value)} />
                      <input className="apple-input font-mono" placeholder="完成判定值 (done)" value={pollDoneVal} onChange={(e) => setPollDoneVal(e.target.value)} />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Dry-Run Preview Result */}
          {dryRunRes && (
            <div className={`p-4 rounded-2xl border ${dryRunRes.ok ? 'bg-[var(--green-soft)] border-[var(--green)]/30' : 'bg-[var(--red-soft)] border-[var(--red)]/30'}`}>
              <div className="flex items-center justify-between text-[13px] font-semibold">
                <span className="inline-flex items-center gap-1.5">
                  {dryRunRes.ok ? <CheckCircle2 className="w-4 h-4 text-[var(--green)]" /> : <AlertCircle className="w-4 h-4 text-[var(--red)]" />}
                  {dryRunRes.ok ? 'Dry-Run 连通校验通过' : 'Dry-Run 校验失败'}
                </span>
                <span className="tabular-nums text-[12px]">HTTP {dryRunRes.statusCode} · {dryRunRes.latencyMs}ms</span>
              </div>
              {dryRunRes.extractedAnswer ? (
                <div className="mt-2 p-3 rounded-xl bg-[var(--bg-surface)] text-[12.5px] text-[var(--text-primary)] whitespace-pre-wrap">
                  <div className="text-[11px] text-[var(--text-tertiary)] mb-1">提取答案预览 (answer)：</div>
                  {dryRunRes.extractedAnswer}
                </div>
              ) : (
                <div className="mt-1.5 text-[12.5px]">{dryRunRes.error || '未能提取到非空内容，请检查 JSONPath'}</div>
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* 3-Step Connectivity Test Modal */}
      <Modal
        open={Boolean(pingTarget)}
        onClose={() => setPingTarget(null)}
        title={pingTarget ? `连通性测试 · ${pingTarget.name}` : ''}
        subtitle={pingTarget ? `${pingTarget.protocol} · ${pingTarget.url}` : ''}
        width="max-w-lg"
        footer={
          <>
            <span />
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setPingTarget(null)}>关闭</Button>
              <Button variant="primary" onClick={runPingModal} loading={pingRunning}>
                <Zap className="w-3.5 h-3.5" />
                开始测试
              </Button>
            </div>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="block text-[12px] text-[var(--text-secondary)] mb-1">测试变量 ({'${question}'})</label>
            <input className="apple-input" value={pingVar} onChange={(e) => setPingVar(e.target.value)} />
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-center text-[12.5px]">
            {[
              { label: '1. 建立连接', ok: pingRes?.ok, done: Boolean(pingRes) },
              { label: '2. 响应内容', ok: pingRes?.ok && pingRes?.rawResponse?.length > 0, done: Boolean(pingRes) },
              { label: '3. 字段提取验证', ok: pingRes?.ok && pingRes?.contentStatus === 'has_content', done: Boolean(pingRes) },
            ].map((s) => (
              <div
                key={s.label}
                className={`p-3 rounded-xl border ${
                  !s.done
                    ? 'border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] text-[var(--text-tertiary)]'
                    : s.ok
                      ? 'border-[var(--green)]/30 bg-[var(--green-soft)] text-[var(--green)] font-medium'
                      : 'border-[var(--red)]/30 bg-[var(--red-soft)] text-[var(--red)] font-medium'
                }`}
              >
                {s.done ? (s.ok ? '✓ ' : '✕ ') : ''}
                {s.label}
              </div>
            ))}
          </div>

          {pingRes && (
            <div className="p-3.5 rounded-2xl bg-[var(--bg-surface-secondary)] border border-[var(--border-hairline)] space-y-2 text-[12.5px]">
              <div className="flex justify-between">
                <span className="text-[var(--text-tertiary)]">状态与延迟</span>
                <span className="font-mono font-semibold">HTTP {pingRes.statusCode} · {pingRes.latencyMs} ms</span>
              </div>
              {pingRes.extractedAnswer ? (
                <div className="p-2.5 rounded-xl bg-[var(--bg-surface)] whitespace-pre-wrap">{pingRes.extractedAnswer}</div>
              ) : (
                <div className="text-[var(--red)]">{pingRes.error || '未能提取到非空内容'}</div>
              )}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
