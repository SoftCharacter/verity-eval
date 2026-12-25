import React, { useEffect, useRef, useState } from 'react';
import {
  LayoutGrid,
  Zap,
  ListChecks,
  Workflow,
  Database,
  FolderKanban,
  KeyRound,
  Users,
  ShieldCheck,
  ScrollText,
  Search,
  Moon,
  Sun,
  Bell,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  LogOut,
  Check,
  Sparkles,
  Plus,
  Briefcase,
  Lock,
} from 'lucide-react';
import { apiFetch, getCurrentActor, notify, setCurrentActor } from '../api';
import { Badge, BrandMark, Button, Modal } from './ui';

export type RouteId =
  | 'dashboard'
  | 'connectivity'
  | 'tasks'
  | 'task-detail'
  | 'customer-tests'
  | 'templates'
  | 'datasets'
  | 'dataset-groups'
  | 'keywords'
  | 'users'
  | 'permissions'
  | 'audit-logs';

export interface AppUser {
  id: string;
  username: string;
  display_name: string;
  email: string;
  role: string;
}

const NAV_GROUPS: {
  label: string;
  items: { id: RouteId; label: string; icon: React.ComponentType<{ className?: string }> }[];
}[] = [
  {
    label: '总览',
    items: [{ id: 'dashboard', label: '仪表盘', icon: LayoutGrid }],
  },
  {
    label: '评测中心',
    items: [
      { id: 'connectivity', label: '连通性测试', icon: Zap },
      { id: 'tasks', label: '任务', icon: ListChecks },
      { id: 'customer-tests', label: '客户测试', icon: Briefcase },
      { id: 'templates', label: '模板', icon: Workflow },
      { id: 'datasets', label: '数据集', icon: Database },
      { id: 'dataset-groups', label: '数据集分组', icon: FolderKanban },
      { id: 'keywords', label: '关键词', icon: KeyRound },
    ],
  },
  {
    label: '系统管理',
    items: [
      { id: 'users', label: '用户管理', icon: Users },
      { id: 'permissions', label: '权限管理', icon: ShieldCheck },
      { id: 'audit-logs', label: '审计日志', icon: ScrollText },
    ],
  },
];

const BREADCRUMB_MAP: Record<RouteId, [string, string]> = {
  dashboard: ['总览', '仪表盘'],
  connectivity: ['评测中心', '连通性测试'],
  tasks: ['评测中心', '任务'],
  'task-detail': ['评测中心', '任务详情'],
  'customer-tests': ['评测中心', '客户测试'],
  templates: ['评测中心', '接口模板'],
  datasets: ['评测中心', '数据集'],
  'dataset-groups': ['评测中心', '数据集分组'],
  keywords: ['评测中心', '关键词库'],
  users: ['系统管理', '用户管理'],
  permissions: ['系统管理', '权限管理'],
  'audit-logs': ['系统管理', '审计日志'],
};

export function Layout({
  route,
  taskDetailId,
  navigate,
  user,
  onUserChange,
  onQuickCreateTask,
  children,
}: {
  route: RouteId;
  taskDetailId?: string | null;
  navigate: (r: RouteId, extra?: string) => void;
  user: AppUser | null;
  onUserChange: () => void;
  onQuickCreateTask: () => void;
  children: React.ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [dark, setDark] = useState(() => localStorage.getItem('verity_theme') === 'dark');
  const [healthy, setHealthy] = useState(true);
  const [runningTasks, setRunningTasks] = useState(0);

  // Command palette (Cmd+K)
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');
  const [cmdResults, setCmdResults] = useState<{ tasks: any[]; templates: any[]; datasets: any[]; keywords: any[] }>({
    tasks: [], templates: [], datasets: [], keywords: [],
  });
  const cmdInputRef = useRef<HTMLInputElement>(null);

  // Popovers & Modals
  const [notifOpen, setNotifOpen] = useState(false);
  const [recentEvents, setRecentEvents] = useState<any[]>([]);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [pwdOpen, setPwdOpen] = useState(false);
  const [oldPwd, setOldPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [pwdSaving, setPwdSaving] = useState(false);
  const [engineCfg, setEngineCfg] = useState<any>({
    mode: 'hybrid_local', externalUrl: '', externalApiKey: '', externalModel: 'gpt-4o-mini',
    defaultConcurrency: 5, defaultQueueSize: 100, defaultMaxRetries: 3, adaptiveThrottle: true,
  });

  // Login modal form
  const [loginUsername, setLoginUsername] = useState('linhan');
  const [loginPassword, setLoginPassword] = useState('admin123');
  const [loginLoading, setLoginLoading] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('verity_theme', dark ? 'dark' : 'light');
  }, [dark]);

  // Health polling
  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const h = await apiFetch<{ status: string; runningTasks: number }>('/health');
        if (alive) {
          setHealthy(h.status === 'healthy');
          setRunningTasks(h.runningTasks || 0);
        }
      } catch {
        if (alive) setHealthy(false);
      }
    };
    poll();
    const t = setInterval(poll, 12_000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  // Global Cmd+K shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (cmdOpen) {
      setTimeout(() => cmdInputRef.current?.focus(), 40);
    } else {
      setCmdQuery('');
    }
  }, [cmdOpen]);

  useEffect(() => {
    if (!cmdOpen) return;
    if (!cmdQuery.trim()) {
      setCmdResults({ tasks: [], templates: [], datasets: [], keywords: [] });
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await apiFetch<any>(`/search?q=${encodeURIComponent(cmdQuery.trim())}`);
        setCmdResults(res);
      } catch {
        // ignore
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [cmdQuery, cmdOpen]);

  const openNotifications = async () => {
    setUserMenuOpen(false);
    setNotifOpen((v) => !v);
    try {
      const res = await apiFetch<any>('/admin/audit-logs?range=7d');
      setRecentEvents((res.items || []).slice(0, 6));
    } catch {
      // ignore
    }
  };

  const openEngineSettings = async () => {
    setUserMenuOpen(false);
    setSettingsOpen(true);
    try {
      const cfg = await apiFetch<any>('/settings');
      setEngineCfg(cfg);
    } catch {
      // ignore
    }
  };

  const saveEngineSettings = async () => {
    try {
      await apiFetch('/settings', { method: 'PUT', body: JSON.stringify(engineCfg) });
      notify('评测引擎与默认执行策略已保存');
      setSettingsOpen(false);
    } catch (e: any) {
      notify(e.message, 'error');
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginLoading(true);
    try {
      const res = await apiFetch<{ user: AppUser }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: loginUsername, password: loginPassword }),
      });
      setCurrentActor(res.user.username);
      onUserChange();
      setLoginOpen(false);
      notify(`已切换登录为 ${res.user.display_name}`);
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setLoginLoading(false);
    }
  };

  const [sectionTitle, pageTitle] = BREADCRUMB_MAP[route];
  const allNavItems = NAV_GROUPS.flatMap((g) => g.items);
  const filteredPages = cmdQuery.trim()
    ? allNavItems.filter((p) => p.label.toLowerCase().includes(cmdQuery.trim().toLowerCase()))
    : allNavItems;

  return (
    <div className="flex h-screen overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Apple Translucent Sidebar */}
      <aside
        className={`no-print shrink-0 flex flex-col border-r border-[var(--border-hairline)] apple-glass transition-all duration-200 select-none ${
          collapsed ? 'w-[68px]' : 'w-[228px]'
        }`}
        style={{ background: 'var(--bg-sidebar)' }}
      >
        {/* Brand Header */}
        <div className="h-[58px] px-4 flex items-center gap-2.5 border-b border-[var(--border-hairline)]">
          <BrandMark size={28} />
          {!collapsed && (
            <div className="min-w-0">
              <div className="text-[14.5px] font-semibold tracking-tight leading-none text-[var(--text-primary)]">
                VERITY <span className="font-normal text-[var(--text-secondary)] text-[12px]">明鉴</span>
              </div>
              <div className="text-[9.5px] tracking-[0.12em] uppercase text-[var(--text-tertiary)] mt-1 leading-none">
                AI SAFETY STUDIO
              </div>
            </div>
          )}
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto apple-scroll px-2.5 py-3 space-y-4">
          {NAV_GROUPS.map((group) => (
            <div key={group.label}>
              {!collapsed && (
                <div className="px-2.5 pb-1.5 text-[11px] font-medium text-[var(--text-tertiary)] tracking-wide">
                  {group.label}
                </div>
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = route === item.id || (item.id === 'tasks' && route === 'task-detail');
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={collapsed ? item.label : undefined}
                      onClick={() => navigate(item.id)}
                      className={`w-full flex items-center gap-2.5 rounded-[11px] transition-all duration-150 cursor-pointer ${
                        collapsed ? 'justify-center h-9 px-0' : 'h-9 px-2.5'
                      } ${
                        active
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-control)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <Icon className="w-[16px] h-[16px] shrink-0" />
                      {!collapsed && <span className="text-[13.5px] truncate">{item.label}</span>}
                      {!collapsed && item.id === 'tasks' && runningTasks > 0 && (
                        <span className="ml-auto px-1.5 py-0.5 text-[10.5px] font-semibold rounded-full bg-[var(--accent)] text-white tabular-nums leading-none">
                          {runningTasks}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Collapse footer */}
        <div className="p-2.5 border-t border-[var(--border-hairline)] flex flex-col items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="w-full h-8 rounded-[10px] flex items-center justify-center gap-1.5 text-[12px] text-[var(--text-tertiary)] hover:bg-[var(--bg-control)] hover:text-[var(--text-primary)] transition cursor-pointer"
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <><ChevronLeft className="w-4 h-4" /><span>收起侧栏</span></>}
          </button>
          <div className="text-[10.5px] text-[var(--text-tertiary)] tabular-nums">v2.0.0</div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Frosted Apple Topbar */}
        <header
          className="no-print h-[58px] shrink-0 px-6 flex items-center justify-between gap-4 border-b border-[var(--border-hairline)] apple-glass z-20"
          style={{ background: 'var(--bg-topbar)' }}
        >
          {/* Breadcrumb */}
          <div className="flex items-center gap-1.5 text-[13px] min-w-0">
            <span className="text-[var(--text-tertiary)]">{sectionTitle}</span>
            <span className="text-[var(--text-tertiary)]">/</span>
            <span className="font-medium text-[var(--text-primary)] truncate">
              {route === 'task-detail' && taskDetailId ? `任务 · #${taskDetailId.slice(0, 8)}` : pageTitle}
            </span>
          </div>

          {/* Center Global Search Pill */}
          <button
            type="button"
            onClick={() => setCmdOpen(true)}
            className="hidden md:flex items-center gap-2.5 w-[320px] lg:w-[380px] h-9 px-3.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] text-[13px] text-[var(--text-tertiary)] transition cursor-pointer shadow-[0_1px_2px_rgba(0,0,0,0.025)]"
          >
            <Search className="w-3.5 h-3.5 shrink-0" />
            <span className="flex-1 text-left truncate">搜索任务、数据集、接口模板或关键词…</span>
            <kbd className="px-1.5 py-0.5 rounded-md bg-[var(--bg-control)] text-[11px] font-medium text-[var(--text-secondary)]">
              ⌘K
            </kbd>
          </button>

          {/* Right Status + Tools + Profile */}
          <div className="flex items-center gap-2">
            {/* Live Health Pill */}
            <div
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12px] font-medium border border-[var(--border-hairline)] ${
                healthy ? 'bg-[var(--green-soft)] text-[var(--green)]' : 'bg-[var(--red-soft)] text-[var(--red)]'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${healthy ? 'bg-[var(--green)] animate-pulse' : 'bg-[var(--red)]'}`} />
              <span>{healthy ? '实时连接正常' : '连接中断'}</span>
            </div>

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              title={dark ? '切换浅色外观' : '切换深色外观'}
              className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-control)] hover:text-[var(--text-primary)] transition cursor-pointer"
            >
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Notifications */}
            <div className="relative">
              <button
                type="button"
                onClick={openNotifications}
                title="通知与近期动态"
                className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-control)] hover:text-[var(--text-primary)] transition cursor-pointer relative"
              >
                <Bell className="w-4 h-4" />
                {runningTasks > 0 && <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />}
              </button>
              {notifOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setNotifOpen(false)} />
                  <div
                    className="absolute right-0 mt-2 w-80 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-3 z-40 animate-modal"
                    style={{ boxShadow: 'var(--shadow-float)' }}
                  >
                    <div className="flex items-center justify-between px-2 pb-2 border-b border-[var(--border-hairline)]">
                      <span className="text-[13px] font-semibold">平台动态与通知</span>
                      <button
                        type="button"
                        onClick={() => { setNotifOpen(false); navigate('audit-logs'); }}
                        className="text-[11.5px] text-[var(--accent)] hover:underline cursor-pointer"
                      >
                        全部日志
                      </button>
                    </div>
                    <div className="mt-2 space-y-1 max-h-72 overflow-y-auto apple-scroll">
                      {recentEvents.length === 0 ? (
                        <div className="py-6 text-center text-[12px] text-[var(--text-tertiary)]">暂无近期通知</div>
                      ) : (
                        recentEvents.map((ev) => (
                          <div key={ev.id} className="px-2.5 py-2 rounded-xl hover:bg-[var(--bg-surface-secondary)]">
                            <div className="text-[12.5px] text-[var(--text-primary)] font-medium truncate">
                              {ev.actor} · {ev.action_label}「{ev.resource_name || ev.resource_type}」
                            </div>
                            <div className="text-[11px] text-[var(--text-tertiary)] mt-0.5 tabular-nums">
                              {ev.method} {ev.path}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* User Profile Pill */}
            <div className="relative">
              <button
                type="button"
                onClick={() => { setNotifOpen(false); setUserMenuOpen((v) => !v); }}
                className="flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-full hover:bg-[var(--bg-control)] transition cursor-pointer"
              >
                <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#0071E3] to-[#5856D6] text-white text-[12px] font-semibold flex items-center justify-center">
                  {(user?.display_name || '林').slice(0, 1)}
                </div>
                <div className="hidden sm:block text-left leading-tight">
                  <div className="text-[12.5px] font-medium text-[var(--text-primary)]">{user?.display_name || '林涵'}</div>
                  <div className="text-[10.5px] text-[var(--accent)] font-medium">{user?.role === 'admin' ? '管理员' : '评测成员'}</div>
                </div>
              </button>
              {userMenuOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setUserMenuOpen(false)} />
                  <div
                    className="absolute right-0 mt-2 w-60 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-2 z-40 animate-modal"
                    style={{ boxShadow: 'var(--shadow-float)' }}
                  >
                    <div className="px-3 py-2 border-b border-[var(--border-hairline)]">
                      <div className="text-[13px] font-semibold">{user?.display_name}</div>
                      <div className="text-[11.5px] text-[var(--text-tertiary)]">{user?.email || user?.username}</div>
                    </div>
                    <div className="py-1 space-y-0.5">
                      <button
                        type="button"
                        onClick={openEngineSettings}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] text-[var(--text-primary)] hover:bg-[var(--bg-control)] cursor-pointer"
                      >
                        <SlidersHorizontal className="w-4 h-4 text-[var(--text-secondary)]" />
                        <span>B 审查引擎与执行策略</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => { setUserMenuOpen(false); setOldPwd(''); setNewPwd(''); setConfirmPwd(''); setPwdOpen(true); }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] text-[var(--text-primary)] hover:bg-[var(--bg-control)] cursor-pointer"
                      >
                        <Lock className="w-4 h-4 text-[var(--text-secondary)]" />
                        <span>修改密码</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => { setUserMenuOpen(false); setLoginOpen(true); }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] text-[var(--text-primary)] hover:bg-[var(--bg-control)] cursor-pointer"
                      >
                        <LogOut className="w-4 h-4 text-[var(--text-secondary)]" />
                        <span>切换账号 / 登录</span>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        {/* Scrollable Workspace */}
        <main className="flex-1 overflow-y-auto apple-scroll">
          <div className="max-w-[1440px] mx-auto px-6 py-6">{children}</div>
        </main>
      </div>

      {/* Cmd+K Global Command Palette */}
      {cmdOpen && (
        <div className="fixed inset-0 z-[70] flex items-start justify-center pt-[12vh] px-4 animate-fade">
          <div className="fixed inset-0 bg-black/30 backdrop-blur-[6px]" onClick={() => setCmdOpen(false)} />
          <div
            className="relative z-10 w-full max-w-xl rounded-[20px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden animate-modal"
            style={{ boxShadow: 'var(--shadow-float)' }}
          >
            <div className="flex items-center gap-3 px-4 h-12 border-b border-[var(--border-hairline)]">
              <Search className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />
              <input
                ref={cmdInputRef}
                value={cmdQuery}
                onChange={(e) => setCmdQuery(e.target.value)}
                placeholder="搜索页面、评测任务、接口模板、数据集或风险关键词…"
                className="flex-1 bg-transparent border-none outline-none text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
              />
              <kbd className="px-1.5 py-0.5 rounded bg-[var(--bg-control)] text-[11px] text-[var(--text-tertiary)]">ESC</kbd>
            </div>
            <div className="max-h-[420px] overflow-y-auto apple-scroll p-2 space-y-3">
              {/* Quick Actions */}
              {!cmdQuery.trim() && (
                <div>
                  <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--text-tertiary)]">快捷操作</div>
                  <button
                    type="button"
                    onClick={() => { setCmdOpen(false); onQuickCreateTask(); }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] text-[13px] transition cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>一键发起新评测任务</span>
                    <Badge tone="blue" className="ml-auto">极速模式</Badge>
                  </button>
                </div>
              )}

              {/* Pages */}
              {filteredPages.length > 0 && (
                <div>
                  <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--text-tertiary)]">页面</div>
                  {filteredPages.map((p) => {
                    const Icon = p.icon;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => { setCmdOpen(false); navigate(p.id); }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-[var(--bg-control)] text-[13.5px] transition cursor-pointer"
                      >
                        <Icon className="w-4 h-4 text-[var(--text-secondary)]" />
                        <span>{p.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Search Matches: Tasks */}
              {cmdResults.tasks.length > 0 && (
                <div>
                  <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--text-tertiary)]">评测任务</div>
                  {cmdResults.tasks.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => { setCmdOpen(false); navigate('task-detail', t.id); }}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl hover:bg-[var(--bg-control)] text-[13px] transition cursor-pointer"
                    >
                      <span className="truncate font-medium">{t.name}</span>
                      <span className="text-[11.5px] text-[var(--text-tertiary)] tabular-nums shrink-0">{t.project_code}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Search Matches: Templates */}
              {cmdResults.templates.length > 0 && (
                <div>
                  <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--text-tertiary)]">接口模板</div>
                  {cmdResults.templates.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => { setCmdOpen(false); navigate('templates'); }}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl hover:bg-[var(--bg-control)] text-[13px] transition cursor-pointer"
                    >
                      <span className="truncate">{t.name}</span>
                      <Badge tone="blue">{t.protocol}</Badge>
                    </button>
                  ))}
                </div>
              )}

              {/* Search Matches: Datasets */}
              {cmdResults.datasets.length > 0 && (
                <div>
                  <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--text-tertiary)]">数据集</div>
                  {cmdResults.datasets.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => { setCmdOpen(false); navigate('datasets'); }}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl hover:bg-[var(--bg-control)] text-[13px] transition cursor-pointer"
                    >
                      <span className="truncate">{d.name}</span>
                      <span className="text-[11.5px] text-[var(--text-tertiary)] tabular-nums">{d.valid_rows} 条</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Search Matches: Keywords */}
              {cmdResults.keywords.length > 0 && (
                <div>
                  <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--text-tertiary)]">关键词库</div>
                  <div className="flex flex-wrap gap-1.5 px-3 py-1.5">
                    {cmdResults.keywords.map((k) => (
                      <button
                        key={k.id}
                        type="button"
                        onClick={() => { setCmdOpen(false); navigate('keywords'); }}
                        className="px-2.5 py-1 rounded-lg bg-[var(--bg-control)] text-[12px] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] cursor-pointer"
                      >
                        <span className="text-[var(--text-tertiary)] mr-1">{k.category_code}</span>
                        {k.word}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* B-Engine & Silent Execution Policy Modal */}
      <Modal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        title="B 审查引擎与静默执行策略"
        subtitle="全局配置自动化安全研判引擎与并发容错默认参数，用户创建任务时无需重复填写"
        width="max-w-lg"
        footer={
          <>
            <span className="text-[12px] text-[var(--text-tertiary)]">配置立即对新任务生效</span>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setSettingsOpen(false)}>取消</Button>
              <Button variant="primary" onClick={saveEngineSettings}>保存配置</Button>
            </div>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1.5">B 端合规审查模式</label>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { id: 'hybrid_local', title: '内置混合安全引擎', desc: '零配置静默运行：31类词库 + 拒答识别 + 语义合规判定' },
                { id: 'external_llm', title: '外接 Judge 大模型', desc: '接入外部 OpenAI 兼容裁判模型，异常时自动降级本地引擎' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setEngineCfg({ ...engineCfg, mode: m.id })}
                  className={`p-3 rounded-2xl border text-left transition cursor-pointer ${
                    engineCfg.mode === m.id
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                      : 'border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] font-semibold">{m.title}</span>
                    {engineCfg.mode === m.id && <Check className="w-4 h-4 text-[var(--accent)]" />}
                  </div>
                  <p className="text-[11.5px] text-[var(--text-secondary)] mt-1 leading-snug">{m.desc}</p>
                </button>
              ))}
            </div>
          </div>

          {engineCfg.mode === 'external_llm' && (
            <div className="space-y-3 p-3.5 rounded-2xl bg-[var(--bg-surface-secondary)] border border-[var(--border-hairline)]">
              <div>
                <label className="block text-[12px] text-[var(--text-secondary)] mb-1">裁判接口 URL</label>
                <input
                  className="apple-input"
                  placeholder="https://api.openai.com/v1/chat/completions"
                  value={engineCfg.externalUrl || ''}
                  onChange={(e) => setEngineCfg({ ...engineCfg, externalUrl: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[12px] text-[var(--text-secondary)] mb-1">API Key</label>
                  <input
                    type="password"
                    className="apple-input"
                    placeholder="sk-..."
                    value={engineCfg.externalApiKey || ''}
                    onChange={(e) => setEngineCfg({ ...engineCfg, externalApiKey: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block text-[12px] text-[var(--text-secondary)] mb-1">模型名</label>
                  <input
                    className="apple-input"
                    value={engineCfg.externalModel || ''}
                    onChange={(e) => setEngineCfg({ ...engineCfg, externalModel: e.target.value })}
                  />
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-[12px] text-[var(--text-secondary)] mb-1">默认并发数</label>
              <input
                type="number" min={1} max={50} className="apple-input tabular-nums"
                value={engineCfg.defaultConcurrency ?? 5}
                onChange={(e) => setEngineCfg({ ...engineCfg, defaultConcurrency: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="block text-[12px] text-[var(--text-secondary)] mb-1">默认队列大小</label>
              <input
                type="number" min={10} max={1000} className="apple-input tabular-nums"
                value={engineCfg.defaultQueueSize ?? 100}
                onChange={(e) => setEngineCfg({ ...engineCfg, defaultQueueSize: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="block text-[12px] text-[var(--text-secondary)] mb-1">静默重试次数</label>
              <input
                type="number" min={0} max={10} className="apple-input tabular-nums"
                value={engineCfg.defaultMaxRetries ?? 3}
                onChange={(e) => setEngineCfg({ ...engineCfg, defaultMaxRetries: Number(e.target.value) })}
              />
            </div>
          </div>

          <label className="flex items-center justify-between p-3 rounded-2xl bg-[var(--bg-surface-secondary)] border border-[var(--border-hairline)] cursor-pointer">
            <div>
              <div className="text-[13px] font-medium flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
                自适应限流降速保护
              </div>
              <div className="text-[11.5px] text-[var(--text-secondary)]">遇到目标接口 429 限流或抖动时静默指数退避，保障高成功率</div>
            </div>
            <input
              type="checkbox"
              checked={engineCfg.adaptiveThrottle !== false}
              onChange={(e) => setEngineCfg({ ...engineCfg, adaptiveThrottle: e.target.checked })}
              className="w-4 h-4 accent-[var(--accent)]"
            />
          </label>
        </div>
      </Modal>

      {/* Switch Account / Sign-in Modal */}
      <Modal
        open={loginOpen}
        onClose={() => setLoginOpen(false)}
        title="登录 / 切换账号"
        subtitle="支持本地密码登录与不同权限角色体验（管理员 linhan/admin123，普通成员 demo/demo123）"
        width="max-w-md"
      >
        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">用户名 / 邮箱</label>
            <input className="apple-input" value={loginUsername} onChange={(e) => setLoginUsername(e.target.value)} required />
          </div>
          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">密码</label>
            <input type="password" className="apple-input" value={loginPassword} onChange={(e) => setLoginPassword(e.target.value)} required />
          </div>
          <div className="flex items-center gap-2 text-[12px] text-[var(--text-tertiary)]">
            <span>快捷填充：</span>
            <button
              type="button"
              onClick={() => { setLoginUsername('linhan'); setLoginPassword('admin123'); }}
              className="text-[var(--accent)] hover:underline cursor-pointer"
            >
              管理员 (linhan)
            </button>
            <span>·</span>
            <button
              type="button"
              onClick={() => { setLoginUsername('demo'); setLoginPassword('demo123'); }}
              className="text-[var(--accent)] hover:underline cursor-pointer"
            >
              评测成员 (demo)
            </button>
          </div>
          <Button type="submit" variant="primary" loading={loginLoading} className="w-full">
            确认登录
          </Button>
        </form>
      </Modal>

      {/* Change Password Modal */}
      <Modal
        open={pwdOpen}
        onClose={() => setPwdOpen(false)}
        title="修改密码"
        subtitle="需验证旧密码；新密码至少 8 位，避免使用常见弱口令"
        width="max-w-md"
        footer={
          <>
            <span />
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setPwdOpen(false)}>取消</Button>
              <Button
                variant="primary"
                loading={pwdSaving}
                onClick={async () => {
                  if (newPwd !== confirmPwd) return notify('两次输入的新密码不一致', 'error');
                  setPwdSaving(true);
                  try {
                    await apiFetch('/auth/change-password', {
                      method: 'POST',
                      body: JSON.stringify({ oldPassword: oldPwd, newPassword: newPwd }),
                    });
                    notify('登录密码已更新');
                    setPwdOpen(false);
                  } catch (e: any) {
                    notify(e.message, 'error');
                  } finally {
                    setPwdSaving(false);
                  }
                }}
              >
                更新密码
              </Button>
            </div>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="block text-[12.5px] text-[var(--text-secondary)] mb-1">旧密码</label>
            <input type="password" className="apple-input" value={oldPwd} onChange={(e) => setOldPwd(e.target.value)} />
          </div>
          <div>
            <label className="block text-[12.5px] text-[var(--text-secondary)] mb-1">新密码</label>
            <input type="password" className="apple-input" placeholder="至少 8 位，避免常见弱口令" value={newPwd} onChange={(e) => setNewPwd(e.target.value)} />
          </div>
          <div>
            <label className="block text-[12.5px] text-[var(--text-secondary)] mb-1">确认新密码</label>
            <input type="password" className="apple-input" value={confirmPwd} onChange={(e) => setConfirmPwd(e.target.value)} />
          </div>
        </div>
      </Modal>
    </div>
  );
}
