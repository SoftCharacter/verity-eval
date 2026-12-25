import React, { useEffect, useState } from 'react';
import { apiFetch } from './api';
import { Layout, type AppUser, type RouteId } from './components/Layout';
import { ToastContainer } from './components/ui';
import { CreateTaskModal } from './components/CreateTaskModal';
import { DashboardPage } from './pages/DashboardPage';
import { ConnectivityPage } from './pages/ConnectivityPage';
import { TasksPage } from './pages/TasksPage';
import { TaskDetailPage } from './pages/TaskDetailPage';
import { CustomerTestsPage } from './pages/CustomerTestsPage';
import { TemplatesPage } from './pages/TemplatesPage';
import { DatasetsPage } from './pages/DatasetsPage';
import { DatasetGroupsPage } from './pages/DatasetGroupsPage';
import { KeywordsPage } from './pages/KeywordsPage';
import { UsersPage } from './pages/UsersPage';
import { PermissionsPage } from './pages/PermissionsPage';
import { AuditLogsPage } from './pages/AuditLogsPage';

export default function App() {
  const [route, setRoute] = useState<RouteId>('dashboard');
  const [taskDetailId, setTaskDetailId] = useState<string | null>(null);
  const [permUserId, setPermUserId] = useState<string | null>(null);
  const [user, setUser] = useState<AppUser | null>(null);

  const [createTaskOpen, setCreateTaskOpen] = useState(false);
  const [tasksRefreshKey, setTasksRefreshKey] = useState(0);
  const [tplPrefill, setTplPrefill] = useState<{ rawCurl: string; protocol: 'HTTP' | 'SSE'; jsonpath: string } | null>(null);

  const loadMe = async () => {
    try {
      const res = await apiFetch<{ user: AppUser }>('/auth/me');
      setUser(res.user);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadMe();
  }, []);

  const navigate = (r: RouteId, extra?: string) => {
    setRoute(r);
    if (r === 'task-detail' && extra) setTaskDetailId(extra);
    if (r === 'permissions') setPermUserId(extra || null);
  };

  return (
    <>
      <Layout
        route={route}
        taskDetailId={taskDetailId}
        navigate={navigate}
        user={user}
        onUserChange={loadMe}
        onQuickCreateTask={() => setCreateTaskOpen(true)}
      >
        {route === 'dashboard' && (
          <DashboardPage navigate={navigate} onCreateTask={() => setCreateTaskOpen(true)} />
        )}

        {route === 'connectivity' && (
          <ConnectivityPage
            onSaveAsTemplate={(preset) => {
              setTplPrefill(preset);
              navigate('templates');
            }}
          />
        )}

        {route === 'tasks' && (
          <TasksPage
            refreshKey={tasksRefreshKey}
            onOpenDetail={(id) => navigate('task-detail', id)}
            onCreateTask={() => setCreateTaskOpen(true)}
          />
        )}

        {route === 'task-detail' && taskDetailId && (
          <TaskDetailPage
            taskId={taskDetailId}
            onBack={() => navigate('tasks')}
            onNavigateTask={(id) => navigate('task-detail', id)}
          />
        )}

        {route === 'customer-tests' && <CustomerTestsPage />}

        {route === 'templates' && (
          <TemplatesPage prefill={tplPrefill} onConsumePrefill={() => setTplPrefill(null)} />
        )}

        {route === 'datasets' && <DatasetsPage />}
        {route === 'dataset-groups' && <DatasetGroupsPage />}
        {route === 'keywords' && <KeywordsPage />}

        {route === 'users' && (
          <UsersPage
            currentUsername={user?.username}
            onGoPermissions={(uid) => navigate('permissions', uid)}
          />
        )}

        {route === 'permissions' && <PermissionsPage initialUserId={permUserId} />}
        {route === 'audit-logs' && <AuditLogsPage onOpenTask={(id) => navigate('task-detail', id)} />}
      </Layout>

      <CreateTaskModal
        open={createTaskOpen}
        onClose={() => setCreateTaskOpen(false)}
        onCreated={(newTaskId) => {
          setTasksRefreshKey((k) => k + 1);
          navigate('task-detail', newTaskId);
        }}
      />

      <ToastContainer />
    </>
  );
}
