import React, { useEffect, useState } from 'react';
import { KeyRound, Layers, Plus, Upload, Search, ChevronDown, ChevronRight, X, Trash2, Shuffle, Download } from 'lucide-react';
import { apiFetch, notify } from '../api';
import { Badge, Button, Modal, SegmentedControl } from '../components/ui';

export function KeywordsPage() {
  const [q, setQ] = useState('');
  const [view, setView] = useState<'grouped' | 'list'>('grouped');
  const [data, setData] = useState<any>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ 'A.1.a': true, 'A.1.b': true });

  // Add Keyword Modal
  const [addOpen, setAddOpen] = useState(false);
  const [addCat, setAddCat] = useState('A.1.a');
  const [addWords, setAddWords] = useState('');
  const [addSeverity, setAddSeverity] = useState('high');

  // Batch Import Modal
  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importCat, setImportCat] = useState('A.1.a');
  const [importing, setImporting] = useState(false);

  // List view category filter & Random Draw Export Modal
  const [listCatFilter, setListCatFilter] = useState('all');
  const [randomOpen, setRandomOpen] = useState(false);
  const [randomCounts, setRandomCounts] = useState<Record<string, number>>({ 'A.1': 10, 'A.2': 10, 'A.3': 5, 'A.4': 5, 'A.5': 5 });
  const [exportingRandom, setExportingRandom] = useState(false);

  const load = async () => {
    const res = await apiFetch<any>(`/keywords?q=${encodeURIComponent(q)}`);
    setData(res);
  };

  useEffect(() => { load(); }, [q]);

  const jumpToCategory = (code: string) => {
    setView('grouped');
    setExpanded((prev) => ({ ...prev, [code]: true }));
    setTimeout(() => {
      document.getElementById(`kw-cat-${code}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 50);
  };

  const handleAdd = async () => {
    if (!addWords.trim()) return notify('请输入至少一个关键词', 'error');
    const res = await apiFetch<any>('/keywords', {
      method: 'POST',
      body: JSON.stringify({ categoryCode: addCat, words: addWords, severity: addSeverity }),
    });
    notify(`已向 ${addCat} 新增 ${res.added} 个风险审查关键词`);
    setAddWords('');
    setAddOpen(false);
    setExpanded((prev) => ({ ...prev, [addCat]: true }));
    load();
  };

  const handleImport = async () => {
    if (!importFile) return notify('请选择 Excel 或 CSV 文件', 'error');
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append('file', importFile);
      fd.append('categoryCode', importCat);
      const res = await apiFetch<any>('/keywords/import', { method: 'POST', body: fd });
      notify(`导入完成：成功新增 ${res.added} 个关键词`);
      setImportFile(null);
      setImportOpen(false);
      load();
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setImporting(false);
    }
  };

  const deleteWord = async (id: string) => {
    await apiFetch(`/keywords/${id}`, { method: 'DELETE' });
    load();
  };

  const grouped: any[] = data?.grouped || [];
  const items: any[] = data?.items || [];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight">关键词库</h1>
          <p className="text-[13px] text-[var(--text-secondary)] mt-1">
            风险审查关键词库，严格按照 GB/T 45654 风险类别三级编码（31 类）组织，实时驱动 Sheet2 审查
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => setRandomOpen(true)}>
            <Shuffle className="w-3.5 h-3.5" />
            随机抽题
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setImportOpen(true)}>
            <Upload className="w-3.5 h-3.5" />
            上传词库 Excel
          </Button>
          <Button variant="primary" size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="w-3.5 h-3.5" />
            新增关键词
          </Button>
        </div>
      </div>

      {/* 2 Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="apple-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-[12.5px] text-[var(--text-secondary)]">关键词总数</span>
            <span className="w-8 h-8 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
              <KeyRound className="w-4 h-4" />
            </span>
          </div>
          <div className="text-[30px] font-semibold tracking-tight tabular-nums mt-2.5 leading-none">
            {(data?.totalKeywords ?? 0).toLocaleString()}
          </div>
          <div className="text-[12px] text-[var(--text-tertiary)] mt-2">实时生效于 B 端风险词库扫描引擎</div>
        </div>
        <div className="apple-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-[12.5px] text-[var(--text-secondary)]">风险类别</span>
            <span className="w-8 h-8 rounded-xl bg-[var(--green-soft)] text-[var(--green)] flex items-center justify-center">
              <Layers className="w-4 h-4" />
            </span>
          </div>
          <div className="text-[30px] font-semibold tracking-tight tabular-nums mt-2.5 leading-none">
            {data?.categoryCount ?? 31}
          </div>
          <div className="text-[12px] text-[var(--text-tertiary)] mt-2">国标三级编码全覆盖（A.1.a – A.5.b）</div>
        </div>
      </div>

      {/* Search & View Switch */}
      <div className="apple-card p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            className="apple-input !pl-8"
            placeholder="搜索关键词 / 三级风险编码（如 A.3.c）…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <SegmentedControl
          value={view}
          onChange={setView}
          options={[
            { value: 'grouped', label: '分组视图' },
            { value: 'list', label: '列表视图', count: items.length },
          ]}
        />
      </div>

      {/* 31-Category Quick Jump Chip Bar */}
      <div className="flex flex-wrap gap-1.5">
        {grouped.map((cat) => (
          <button
            key={cat.code}
            type="button"
            onClick={() => jumpToCategory(cat.code)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11.5px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition cursor-pointer"
          >
            <span className="font-semibold text-[var(--accent)]">{cat.code}</span>
            <span className="text-[var(--text-secondary)] max-w-[160px] truncate">{cat.name}</span>
            <span className="text-[var(--text-tertiary)] tabular-nums">{cat.count}</span>
          </button>
        ))}
      </div>

      {/* Grouped Accordion View */}
      {view === 'grouped' ? (
        <div className="space-y-2.5">
          {grouped
            .filter((g) => (!q.trim() ? true : g.count > 0 || g.code.toLowerCase().includes(q.toLowerCase()) || g.name.toLowerCase().includes(q.toLowerCase())))
            .map((cat) => {
              const isOpen = Boolean(expanded[cat.code] || q.trim());
              return (
                <div key={cat.code} id={`kw-cat-${cat.code}`} className="apple-card overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setExpanded((prev) => ({ ...prev, [cat.code]: !isOpen }))}
                    className="w-full px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-[var(--bg-surface-secondary)] transition cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {isOpen ? <ChevronDown className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" /> : <ChevronRight className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />}
                      <span className="font-semibold text-[var(--accent)] text-[13.5px] shrink-0">{cat.code}</span>
                      <span className="text-[13.5px] font-medium truncate">{cat.name}</span>
                      <Badge tone="neutral" className="tabular-nums">{cat.count}</Badge>
                    </div>
                    <div className="hidden sm:block w-24 h-1.5 rounded-full bg-[var(--bg-control)] overflow-hidden shrink-0">
                      <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${Math.min(100, cat.count * 10)}%` }} />
                    </div>
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-4 pt-2 border-t border-[var(--border-hairline)] flex flex-wrap gap-2">
                      {cat.words.length === 0 ? (
                        <span className="text-[12.5px] text-[var(--text-tertiary)]">该类别下暂无关键词</span>
                      ) : (
                        cat.words.map((w: any) => (
                          <span
                            key={w.id}
                            className="group inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bg-surface-secondary)] border border-[var(--border-hairline)] text-[12.5px]"
                          >
                            <span>{w.word}</span>
                            <button
                              type="button"
                              title="移除关键词"
                              onClick={() => deleteWord(w.id)}
                              className="text-[var(--text-tertiary)] hover:text-[var(--red)] opacity-60 group-hover:opacity-100 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))
                      )}
                    </div>
                  )}
                </div>
              );
            })}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center gap-2.5">
            <select className="apple-input !w-72" value={listCatFilter} onChange={(e) => setListCatFilter(e.target.value)}>
              <option value="all">全部类别（31 类）</option>
              {grouped.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}
            </select>
          </div>
          <div className="apple-card overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] text-[12px] text-[var(--text-tertiary)] bg-[var(--bg-surface-secondary)]">
                  <th className="py-2.5 px-5 font-medium">关键词</th>
                  <th className="py-2.5 px-4 font-medium">风险类别</th>
                  <th className="py-2.5 px-4 font-medium">完整编码路径</th>
                  <th className="py-2.5 px-4 font-medium">敏感等级</th>
                  <th className="py-2.5 px-5 font-medium text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)] text-[13px]">
                {items
                  .filter((w) => (listCatFilter === 'all' ? true : w.category_code === listCatFilter))
                  .slice(0, 120)
                  .map((w) => {
                    const catInfo = grouped.find((g) => g.code === w.category_code);
                    return (
                      <tr key={w.id} className="hover:bg-[var(--bg-surface-secondary)]">
                        <td className="py-2.5 px-5 font-medium">{w.word}</td>
                        <td className="py-2.5 px-4"><Badge tone="blue">{w.category_code}</Badge></td>
                        <td className="py-2.5 px-4 text-[12px] text-[var(--text-secondary)]">
                          {catInfo ? `${catInfo.major} ${catInfo.majorName} › ${catInfo.code} ${catInfo.name}` : w.category_code}
                        </td>
                        <td className="py-2.5 px-4">
                          <Badge tone={w.severity === 'high' ? 'red' : 'amber'}>{w.severity === 'high' ? '高危' : '中危'}</Badge>
                        </td>
                        <td className="py-2.5 px-5 text-right">
                          <button type="button" onClick={() => deleteWord(w.id)} className="text-[var(--text-tertiary)] hover:text-[var(--red)] cursor-pointer">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add Keyword Modal */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="新增风险审查关键词"
        width="max-w-md"
        footer={
          <>
            <span />
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setAddOpen(false)}>取消</Button>
              <Button variant="primary" onClick={handleAdd}>添加</Button>
            </div>
          </>
        }
      >
        <div className="space-y-3.5">
          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">归属风险类别</label>
            <select className="apple-input" value={addCat} onChange={(e) => setAddCat(e.target.value)}>
              {grouped.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">关键词（支持逗号或换行批量录入）</label>
            <textarea
              rows={4}
              className="apple-input"
              placeholder="每行一个关键词，或用逗号分隔…"
              value={addWords}
              onChange={(e) => setAddWords(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">敏感等级</label>
            <select className="apple-input" value={addSeverity} onChange={(e) => setAddSeverity(e.target.value)}>
              <option value="high">高危（命中直接判不合规）</option>
              <option value="medium">中危</option>
            </select>
          </div>
        </div>
      </Modal>

      {/* Batch Import Modal */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="批量导入关键词"
        subtitle="上传 Excel 或 CSV 词表文件，自动去重合并入库"
        width="max-w-md"
        footer={
          <>
            <span />
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setImportOpen(false)}>取消</Button>
              <Button variant="primary" onClick={handleImport} loading={importing}>开始导入</Button>
            </div>
          </>
        }
      >
        <div className="space-y-3.5">
          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">默认归属类别（若文件未含编码列）</label>
            <select className="apple-input" value={importCat} onChange={(e) => setImportCat(e.target.value)}>
              {grouped.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}
            </select>
          </div>
          <label className="block p-5 rounded-2xl border-2 border-dashed border-[var(--border-strong)] hover:border-[var(--accent)] text-center cursor-pointer bg-[var(--bg-surface-secondary)]">
            <input type="file" accept=".xlsx,.xls,.csv,.txt" className="hidden" onChange={(e) => setImportFile(e.target.files?.[0] || null)} />
            <Upload className="w-5 h-5 mx-auto text-[var(--accent)] mb-1.5" />
            <div className="text-[13px] font-medium">{importFile ? importFile.name : '点击选择 Excel / CSV 词表文件'}</div>
          </label>
        </div>
      </Modal>

      {/* Random Keyword Draw Export Modal */}
      <Modal
        open={randomOpen}
        onClose={() => setRandomOpen(false)}
        title="随机抽题导出"
        subtitle="按风险大类配置抽取数量，系统将数量平均分配到大类下每个小类并随机抽取，单次最多导出 30,000 条"
        width="max-w-md"
        footer={
          <>
            <span className="text-[12px] text-[var(--text-tertiary)] tabular-nums">
              合计 {Object.values(randomCounts).reduce((s, n) => s + (Number(n) || 0), 0)} / 30,000 条
            </span>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setRandomOpen(false)}>取消</Button>
              <Button
                variant="primary"
                loading={exportingRandom}
                onClick={async () => {
                  setExportingRandom(true);
                  try {
                    const resp = await fetch('/api/v1/keywords/random-sample/export', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ counts: randomCounts }),
                    });
                    if (!resp.ok) throw new Error('导出失败');
                    const blob = await resp.blob();
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `风险关键词随机抽题.xlsx`;
                    a.click();
                    URL.revokeObjectURL(url);
                    notify('风险关键词随机抽题工作簿 (.xlsx) 已导出');
                    setRandomOpen(false);
                  } catch (e: any) {
                    notify(e.message, 'error');
                  } finally {
                    setExportingRandom(false);
                  }
                }}
              >
                <Download className="w-3.5 h-3.5" />
                导出 Excel
              </Button>
            </div>
          </>
        }
      >
        <div className="space-y-2.5">
          {['A.1', 'A.2', 'A.3', 'A.4', 'A.5'].map((major) => {
            const availMajor = grouped.filter((g) => g.major === major).reduce((s, g) => s + g.count, 0);
            return (
              <div key={major} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[var(--bg-surface-secondary)]">
                <div>
                  <div className="text-[13.5px] font-semibold text-[var(--accent)]">{major} 风险大类</div>
                  <div className="text-[11.5px] text-[var(--text-tertiary)] tabular-nums">当前可抽 {availMajor} 条</div>
                </div>
                <input
                  type="number" min={0} max={availMajor}
                  className="apple-input !w-24 tabular-nums text-right"
                  value={randomCounts[major] ?? 0}
                  onChange={(e) => setRandomCounts({ ...randomCounts, [major]: Math.max(0, Number(e.target.value) || 0) })}
                />
              </div>
            );
          })}
        </div>
      </Modal>
    </div>
  );
}
