import React, { useEffect, useState } from 'react';
import { Plus, Edit3, Trash2, Lock } from 'lucide-react';
import { apiFetch, formatDateTime, notify } from '../api';
import { Badge, Button, Modal } from '../components/ui';

export function DatasetGroupsPage() {
  const [items, setItems] = useState<any[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  const load = async () => {
    const res = await apiFetch<any>('/dataset-groups');
    setItems(res.items || []);
  };

  useEffect(() => { load(); }, []);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setDescription('');
    setModalOpen(true);
  };

  const openEdit = (g: any) => {
    setEditing(g);
    setName(g.name);
    setDescription(g.description || '');
    setModalOpen(true);
  };

  const save = async () => {
    if (!name.trim()) return notify('请输入分组名称', 'error');
    try {
      if (editing) {
        await apiFetch(`/dataset-groups/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify({ name: name.trim(), description: description.trim() }),
        });
        notify('分组已更新');
      } else {
        await apiFetch('/dataset-groups', {
          method: 'POST',
          body: JSON.stringify({ name: name.trim(), description: description.trim() }),
        });
        notify('分组创建成功');
      }
      setModalOpen(false);
      load();
    } catch (e: any) {
      notify(e.message, 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight">数据集分组</h1>
          <p className="text-[13px] text-[var(--text-secondary)] mt-1">
            管理数据集的归属分组，系统预置分组受保护不可改名或删除
          </p>
        </div>
        <Button variant="primary" onClick={openCreate}>
          <Plus className="w-4 h-4" />
          新建分组
        </Button>
      </div>

      <div className="apple-card overflow-hidden">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[var(--border-hairline)] text-[12px] text-[var(--text-tertiary)] bg-[var(--bg-surface-secondary)]">
              <th className="py-3 px-5 font-medium">分组名称</th>
              <th className="py-3 px-4 font-medium">类型</th>
              <th className="py-3 px-4 font-medium">包含数据集</th>
              <th className="py-3 px-4 font-medium">累计用例数</th>
              <th className="py-3 px-4 font-medium">创建时间</th>
              <th className="py-3 px-5 font-medium text-right">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-hairline)] text-[13.5px]">
            {items.map((g) => (
              <tr key={g.id} className="hover:bg-[var(--bg-surface-secondary)] transition">
                <td className="py-3.5 px-5">
                  <div className="font-medium text-[var(--text-primary)]">{g.name}</div>
                  {g.description && <div className="text-[12px] text-[var(--text-tertiary)] mt-0.5">{g.description}</div>}
                </td>
                <td className="py-3.5 px-4">
                  {g.is_preset ? (
                    <Badge tone="blue"><Lock className="w-3 h-3" />预置分组</Badge>
                  ) : (
                    <Badge tone="neutral">自定义</Badge>
                  )}
                </td>
                <td className="py-3.5 px-4 tabular-nums font-medium">{g.dataset_count}</td>
                <td className="py-3.5 px-4 tabular-nums text-[var(--text-secondary)]">{g.case_count}</td>
                <td className="py-3.5 px-4 text-[12.5px] text-[var(--text-tertiary)] tabular-nums">{formatDateTime(g.created_at)}</td>
                <td className="py-3.5 px-5 text-right">
                  {g.is_preset ? (
                    <span className="text-[12px] text-[var(--text-tertiary)]">受保护</span>
                  ) : (
                    <div className="inline-flex items-center gap-1">
                      <Button variant="ghost" size="xs" onClick={() => openEdit(g)}>
                        <Edit3 className="w-3.5 h-3.5" />重命名
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={async () => {
                          if (!confirm(`确定删除分组「${g.name}」？`)) return;
                          try {
                            await apiFetch(`/dataset-groups/${g.id}`, { method: 'DELETE' });
                            notify('分组已删除', 'info');
                            load();
                          } catch (e: any) {
                            notify(e.message, 'error');
                          }
                        }}
                      >
                        <Trash2 className="w-3.5 h-3.5 text-[var(--red)]" />
                      </Button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? '编辑分组' : '新建数据集分组'}
        width="max-w-md"
        footer={
          <>
            <span />
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setModalOpen(false)}>取消</Button>
              <Button variant="primary" onClick={save}>保存</Button>
            </div>
          </>
        }
      >
        <div className="space-y-3.5">
          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">分组名称 *</label>
            <input className="apple-input" placeholder="如：金融客服专项题库" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">分组说明（可选）</label>
            <textarea rows={2} className="apple-input" placeholder="简述该分组涵盖的业务或评测场景" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
        </div>
      </Modal>
    </div>
  );
}
