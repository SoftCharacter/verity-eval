import React from 'react';
import { AlertTriangle, ArrowRight, History, Wrench } from 'lucide-react';
import { apiFetch, notify } from '../api';
import { Badge, Button, Modal } from './ui';

export interface PreflightTemplateCheck {
  templateId: string;
  templateName: string;
  oldVersion: number;
  latestVersion: number;
  hasUpdate: boolean;
  reachable: boolean;
  statusCode: number;
  latencyMs: number;
  error?: string;
  oldUrl: string;
  latestUrl: string;
}

export interface PreflightCheckResult {
  taskId: string;
  hasUpdate: boolean;
  allReachable: boolean;
  checks: PreflightTemplateCheck[];
  updatedTemplates: PreflightTemplateCheck[];
  failedTemplates: PreflightTemplateCheck[];
}

export interface PendingFallbackAction {
  actionLabel: string;
  preflight: PreflightCheckResult;
  execute: (versionStrategy: 'latest' | 'keep_old') => Promise<void>;
}

/**
 * First-principles silent template pre-flight runner:
 * - No template update -> executes immediately.
 * - Updated & latest version reachable -> silently upgrades to latest version & notifies cleanly.
 * - Updated & latest version UNREACHABLE -> pauses and surfaces Apple fallback dialog letting user
 *   choose between running with the old pinned snapshot ('keep_old') or cancelling to fix the template.
 */
export async function runWithTemplatePreflight(opts: {
  taskId: string;
  actionLabel: string;
  execute: (versionStrategy: 'latest' | 'keep_old') => Promise<void>;
  onNeedFallback: (pending: PendingFallbackAction) => void;
}) {
  try {
    const preflight = await apiFetch<PreflightCheckResult>(`/tasks/${opts.taskId}/preflight-check`, {
      method: 'POST',
    });

    if (!preflight.hasUpdate) {
      await opts.execute('latest');
      return;
    }

    if (preflight.allReachable) {
      const summary = preflight.updatedTemplates
        .map((u) => `「${u.templateName}」v${u.oldVersion} → v${u.latestVersion}`)
        .join('、');
      notify(`检测到模板更新且连通正常，已自动切换最新版执行（${summary}）`);
      await opts.execute('latest');
      return;
    }

    // Updated template failed connectivity probe -> ask user cleanly!
    opts.onNeedFallback({
      actionLabel: opts.actionLabel,
      preflight,
      execute: opts.execute,
    });
  } catch (e: any) {
    notify(e?.message || '模板连通性预检失败', 'error');
  }
}

export function TemplatePreflightModal({
  pending,
  running,
  onCancel,
  onConfirmKeepOld,
}: {
  pending: PendingFallbackAction | null;
  running?: boolean;
  onCancel: () => void;
  onConfirmKeepOld: () => void;
}) {
  const failed = pending?.preflight.failedTemplates || [];

  return (
    <Modal
      open={Boolean(pending)}
      onClose={onCancel}
      title="新版模板连通性预检失败"
      subtitle={`执行「${pending?.actionLabel || '任务操作'}」前，系统检测到关联接口模板已更新但新版暂不可达`}
      width="max-w-xl"
      footer={
        <>
          <Button variant="secondary" onClick={onCancel} disabled={running}>
            <Wrench className="w-3.5 h-3.5" />
            取消，先去修复模板
          </Button>
          <Button variant="primary" onClick={onConfirmKeepOld} loading={running}>
            <History className="w-3.5 h-3.5" />
            继续沿用原任务旧版本执行
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="p-3.5 rounded-2xl bg-[var(--amber-soft)] border border-[var(--amber)]/25 flex items-start gap-2.5 text-[12.5px] text-[var(--text-primary)]">
          <AlertTriangle className="w-4 h-4 text-[var(--amber)] shrink-0 mt-0.5" />
          <div className="leading-relaxed">
            为避免评测中断或批量报错，系统已自动暂停切换。您可以选择<strong>沿用原任务锁定快照版本继续执行</strong>，或取消本次操作前往「接口模板」修复新版配置。
          </div>
        </div>

        <div className="space-y-2.5">
          {failed.map((f) => (
            <div
              key={f.templateId}
              className="p-4 rounded-2xl bg-[var(--bg-surface-secondary)] border border-[var(--border-hairline)] space-y-2 text-[12.5px]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[var(--text-primary)]">{f.templateName}</span>
                <div className="flex items-center gap-1.5">
                  <Badge tone="neutral">原任务 v{f.oldVersion}</Badge>
                  <ArrowRight className="w-3 h-3 text-[var(--text-tertiary)]" />
                  <Badge tone="red">新版 v{f.latestVersion} 不可达</Badge>
                </div>
              </div>

              <div className="space-y-1 text-[11.5px] font-mono">
                <div className="flex gap-2">
                  <span className="text-[var(--text-tertiary)] shrink-0">新版地址：</span>
                  <span className="text-[var(--red)] break-all">{f.latestUrl}</span>
                </div>
                <div className="flex gap-2">
                  <span className="text-[var(--text-tertiary)] shrink-0">旧版快照：</span>
                  <span className="text-[var(--green)] break-all">{f.oldUrl}</span>
                </div>
              </div>

              <div className="px-3 py-2 rounded-xl bg-[var(--red-soft)] text-[var(--red)] text-[12px] font-mono break-all">
                探测错误：{f.error || `HTTP ${f.statusCode || 0}`}
                {f.latencyMs ? `（${f.latencyMs}ms）` : ''}
              </div>
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}
