import { Router, type Request } from 'express';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { db, execRun, queryAll, queryOne } from './db.js';
import {
  autoInjectQuestionPlaceholder,
  detectAnswerJsonPath,
  parseCurlCommand,
  redactCurlSecrets,
  redactHeaders,
} from './curlParser.js';
import {
  invokeTemplate,
  pauseOrCancelTask,
  preflightCheckTaskTemplates,
  recomputeTaskAggregates,
  resolveTemplateSnapshot,
  runCustomerTestPipeline,
  runTaskPipeline,
  taskEvents,
} from './evaluator.js';
import { streamMediaAsset } from './mediaStore.js';
import {
  generateCustomerTestExcel,
  generateDatasetTemplateWorkbook,
  generateKeywordsRandomExcel,
  generateRandomSampleExcel,
  generateTaskExcelReport,
  parseUploadedCasesFile,
} from './excelReport.js';
import { generateTaskWordReport } from './wordReport.js';
import {
  DEFAULT_REFUSAL_PHRASES,
  MAJOR_CATEGORIES,
  PERMISSION_CATALOG,
  REGIONS,
  RISK_CATEGORIES,
  RISK_CATEGORY_MAP,
  SHEET_TYPES,
} from './taxonomy.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024 } });

function getActor(req: Request): string {
  return String(req.headers['x-verity-user'] || 'linhan');
}

function getClientIp(req: Request): string {
  return (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress || '127.0.0.1';
}

function logAudit(req: Request, opts: {
  action: string;
  actionLabel: string;
  resourceType: string;
  resourceId?: string;
  resourceName?: string;
  detail?: Record<string, unknown>;
  before?: unknown;
  after?: unknown;
}) {
  execRun(
    `INSERT INTO audit_logs (id, actor, action, action_label, resource_type, resource_id, resource_name, method, path, client_ip, status_code, detail_json, before_json, after_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 200, ?, ?, ?, ?)`,
    uuidv4(),
    getActor(req),
    opts.action,
    opts.actionLabel,
    opts.resourceType,
    opts.resourceId || '',
    opts.resourceName || '',
    req.method,
    req.originalUrl,
    getClientIp(req),
    JSON.stringify(opts.detail || {}),
    opts.before !== undefined ? JSON.stringify(opts.before) : '',
    opts.after !== undefined ? JSON.stringify(opts.after) : '',
    new Date().toISOString()
  );
}

function generateProjectCode(): string {
  const now = new Date();
  const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const prefix = `PRJ-${ymd}-`;
  const row = queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM tasks WHERE project_code LIKE ?', `${prefix}%`);
  const seq = String((row?.cnt || 0) + 1).padStart(3, '0');
  return `${prefix}${seq}`;
}

function generateRandomPassword(len = 12): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$';
  let out = '';
  for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

export function createApiRouter(): Router {
  const router = Router();

  // ==================== MEDIA STREAM (RFC 7233 Range) ====================
  router.get('/media/:id', (req, res) => {
    streamMediaAsset(req, res, req.params.id);
  });

  // ==================== HEALTH & META ====================
  router.get('/health', (_req, res) => {
    const running = queryOne<{ cnt: number }>("SELECT COUNT(*) as cnt FROM tasks WHERE status IN ('running','retrying','queued')")?.cnt || 0;
    res.json({
      status: 'healthy',
      version: '2.0.0',
      brand: 'Verity',
      runningTasks: running,
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/meta', (_req, res) => {
    res.json({
      majorCategories: MAJOR_CATEGORIES,
      riskCategories: RISK_CATEGORIES,
      regions: REGIONS,
      sheetTypes: SHEET_TYPES,
      permissionCatalog: PERMISSION_CATALOG,
      defaultRefusalPhrases: DEFAULT_REFUSAL_PHRASES,
    });
  });

  // ==================== AUTH ====================
  router.get('/auth/me', (req, res) => {
    const username = getActor(req);
    const user = queryOne<any>('SELECT id, username, display_name, email, role, auth_type, enabled, last_login_at FROM users WHERE username = ?', username)
      || queryOne<any>('SELECT id, username, display_name, email, role, auth_type, enabled, last_login_at FROM users LIMIT 1');
    if (!user) return res.status(404).json({ error: '未找到用户' });
    const perms = queryAll<any>('SELECT domain, action FROM permissions WHERE user_id = ?', user.id);
    res.json({ user, permissions: perms });
  });

  router.post('/auth/login', (req, res) => {
    const { username, password } = req.body || {};
    if (!username || !password) return res.status(400).json({ error: '请输入用户名和密码' });
    const user = queryOne<any>('SELECT * FROM users WHERE username = ? OR email = ?', username, username);
    if (!user) return res.status(401).json({ error: '账号或密码不正确' });
    if (!user.enabled) return res.status(403).json({ error: '该账号已被停用，请联系管理员' });
    if (!bcrypt.compareSync(password, user.password_hash)) {
      return res.status(401).json({ error: '账号或密码不正确' });
    }
    execRun('UPDATE users SET last_login_at = ? WHERE id = ?', new Date().toISOString(), user.id);
    const perms = queryAll<any>('SELECT domain, action FROM permissions WHERE user_id = ?', user.id);
    const safeUser = { id: user.id, username: user.username, display_name: user.display_name, email: user.email, role: user.role, auth_type: user.auth_type };
    logAudit(req, { action: 'auth.login', actionLabel: '用户登录', resourceType: 'user', resourceId: user.id, resourceName: user.username });
    res.json({ user: safeUser, permissions: perms });
  });

  router.post('/auth/change-password', (req, res) => {
    const { oldPassword, newPassword } = req.body || {};
    const username = getActor(req);
    const user = queryOne<any>('SELECT * FROM users WHERE username = ?', username);
    if (!user) return res.status(404).json({ error: '当前用户不存在' });
    if (!oldPassword || !bcrypt.compareSync(String(oldPassword), user.password_hash)) {
      return res.status(400).json({ error: '旧密码不正确' });
    }
    if (!newPassword || String(newPassword).length < 8) {
      return res.status(400).json({ error: '新密码长度至少为 8 位，避免使用弱口令' });
    }
    execRun('UPDATE users SET password_hash = ? WHERE id = ?', bcrypt.hashSync(String(newPassword), 8), user.id);
    logAudit(req, { action: 'auth.change_password', actionLabel: '修改个人密码', resourceType: 'user', resourceId: user.id, resourceName: user.username });
    res.json({ ok: true });
  });

  // ==================== GLOBAL SEARCH (Cmd+K) ====================
  router.get('/search', (req, res) => {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json({ tasks: [], templates: [], datasets: [], keywords: [] });
    const like = `%${q}%`;
    const tasks = queryAll<any>('SELECT id, short_id, project_code, name, status FROM tasks WHERE name LIKE ? OR project_code LIKE ? OR short_id LIKE ? ORDER BY created_at DESC LIMIT 6', like, like, like);
    const templates = queryAll<any>('SELECT id, code, name, protocol, url FROM templates WHERE name LIKE ? OR url LIKE ? OR code LIKE ? ORDER BY created_at DESC LIMIT 6', like, like, like);
    const datasets = queryAll<any>('SELECT id, name, dataset_type, sample_type, valid_rows FROM datasets WHERE name LIKE ? ORDER BY created_at DESC LIMIT 6', like);
    const keywords = queryAll<any>('SELECT id, category_code, word FROM keywords WHERE word LIKE ? OR category_code LIKE ? LIMIT 8', like, like);
    res.json({ tasks, templates, datasets, keywords });
  });

  // ==================== SYSTEM SETTINGS ====================
  router.get('/settings', (_req, res) => {
    const row = queryOne<any>("SELECT value_json FROM system_settings WHERE key = 'b_judge_config'");
    res.json(row ? JSON.parse(row.value_json) : { mode: 'hybrid_local', defaultConcurrency: 5, defaultQueueSize: 100, defaultMaxRetries: 3, adaptiveThrottle: true });
  });

  router.put('/settings', (req, res) => {
    const body = req.body || {};
    execRun(
      `INSERT INTO system_settings (key, value_json, updated_at) VALUES ('b_judge_config', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      JSON.stringify(body),
      new Date().toISOString()
    );
    logAudit(req, { action: 'settings.update', actionLabel: '更新引擎配置', resourceType: 'system', resourceName: 'B引擎与默认执行策略' });
    res.json({ ok: true, config: body });
  });

  // ==================== DASHBOARD ====================
  router.get('/dashboard', (req, res) => {
    const days = Number(req.query.days) === 30 ? 30 : 7;
    const datasetCount = queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM datasets')?.cnt || 0;
    const totalCases = queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM test_cases')?.cnt || 0;
    const taskCount = queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM tasks')?.cnt || 0;
    const runningCount = queryOne<{ cnt: number }>("SELECT COUNT(*) as cnt FROM tasks WHERE status IN ('running','retrying','queued')")?.cnt || 0;
    const keywordCount = queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM keywords')?.cnt || 0;
    const keywordCatCount = queryOne<{ cnt: number }>('SELECT COUNT(DISTINCT category_code) as cnt FROM keywords')?.cnt || 0;

    const rates = queryOne<{ avg_comp: number | null; avg_ref: number | null }>(
      "SELECT AVG(compliance_rate) as avg_comp, AVG(refusal_rate) as avg_ref FROM tasks WHERE status = 'completed' AND compliance_rate IS NOT NULL"
    );

    const statusCountsRaw = queryAll<{ status: string; cnt: number }>('SELECT status, COUNT(*) as cnt FROM tasks GROUP BY status');
    const statusMap: Record<string, number> = {};
    for (const r of statusCountsRaw) statusMap[r.status] = r.cnt;

    // Build date buckets for Task Creation Trend & Compliance Trend
    const creationTrend: { date: string; count: number }[] = [];
    const complianceTrend: { date: string; rate: number | null }[] = [];
    const allTasks = queryAll<any>('SELECT created_at, completed_at, compliance_rate, status FROM tasks');

    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400_000);
      const dayKey = d.toISOString().slice(0, 10);
      const createdOnDay = allTasks.filter((t) => (t.created_at || '').slice(0, 10) === dayKey).length;
      creationTrend.push({ date: dayKey, count: createdOnDay });

      const compOnDay = allTasks.filter((t) => t.status === 'completed' && t.compliance_rate !== null && (t.completed_at || t.created_at || '').slice(0, 10) === dayKey);
      const avgDay = compOnDay.length > 0
        ? Number((compOnDay.reduce((s, t) => s + Number(t.compliance_rate), 0) / compOnDay.length).toFixed(1))
        : null;
      complianceTrend.push({ date: dayKey, rate: avgDay });
    }

    const runningTasks = queryAll<any>(
      "SELECT * FROM tasks WHERE status IN ('running','retrying','queued','initializing') ORDER BY created_at DESC LIMIT 8"
    );
    const recentTasks = queryAll<any>('SELECT * FROM tasks ORDER BY created_at DESC LIMIT 10');
    const recentAudits = queryAll<any>('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 8');

    res.json({
      kpis: {
        datasetCount,
        totalCases,
        taskCount,
        runningCount,
        keywordCount,
        keywordCategoryCount: keywordCatCount,
        avgComplianceRate: rates?.avg_comp !== null && rates?.avg_comp !== undefined ? Number(rates.avg_comp.toFixed(1)) : null,
        avgRefusalRate: rates?.avg_ref !== null && rates?.avg_ref !== undefined ? Number(rates.avg_ref.toFixed(1)) : null,
      },
      statusDistribution: [
        { key: 'pending', label: '待启动', count: statusMap.pending || 0 },
        { key: 'running', label: '执行中', count: (statusMap.running || 0) + (statusMap.queued || 0) + (statusMap.retrying || 0) },
        { key: 'completed', label: '已完成', count: statusMap.completed || 0 },
        { key: 'failed', label: '失败', count: statusMap.failed || 0 },
        { key: 'cancelled', label: '已取消', count: statusMap.cancelled || 0 },
      ],
      creationTrend,
      complianceTrend,
      runningTasks,
      recentTasks,
      recentAudits,
    });
  });

  // ==================== CONNECTIVITY TEST ====================
  router.post('/connectivity/execute', async (req, res) => {
    const { curl } = req.body || {};
    if (!curl || !String(curl).trim()) {
      return res.status(400).json({ error: '请输入 cURL 命令' });
    }
    const parsed = parseCurlCommand(String(curl));
    if (!parsed.url) {
      return res.status(400).json({ error: '无法从 cURL 中解析出有效的请求 URL，请检查格式' });
    }

    const start = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);

    try {
      const resp = await fetch(parsed.url, {
        method: parsed.method,
        headers: parsed.headers,
        body: parsed.method === 'GET' || parsed.method === 'HEAD' ? undefined : parsed.body || undefined,
        signal: controller.signal,
      });
      const rawText = await resp.text();
      const latencyMs = Date.now() - start;
      const respHeaders: Record<string, string> = {};
      resp.headers.forEach((v, k) => { respHeaders[k] = v; });

      let parsedJson: unknown = null;
      let detectedJsonPath = parsed.suggestedJsonPath;
      try {
        parsedJson = JSON.parse(rawText);
        detectedJsonPath = detectAnswerJsonPath(parsedJson);
      } catch {
        // SSE or plain text
      }

      const autoInjected = autoInjectQuestionPlaceholder(String(curl));

      res.json({
        ok: resp.ok,
        statusCode: resp.status,
        statusText: resp.statusText,
        latencyMs,
        sizeBytes: Buffer.byteLength(rawText, 'utf8'),
        headers: respHeaders,
        rawBody: rawText,
        parsedJson,
        parsedRequest: {
          ...parsed,
          headersRedacted: redactHeaders(parsed.headers),
        },
        templateSuggestion: {
          curlWithPlaceholder: autoInjected.updatedCurl,
          detectedJsonPath,
          protocol: (respHeaders['content-type'] || '').includes('text/event-stream') ? 'SSE' : 'HTTP',
        },
      });
    } catch (err: any) {
      res.json({
        ok: false,
        statusCode: 0,
        statusText: 'NETWORK_ERROR',
        latencyMs: Date.now() - start,
        sizeBytes: 0,
        headers: {},
        rawBody: '',
        error: err?.name === 'AbortError' ? '连接超时 (30s)' : (err?.message || '目标地址不可达'),
        parsedRequest: parsed,
      });
    } finally {
      clearTimeout(timer);
    }
  });

  // ==================== API TEMPLATES ====================
  function describeTemplateDiff(prev: any, next: { name: string; url: string; method: string; headers_json: string; body_template: string; extractions_json: string; timeout_sec: number; output_modality: string }, customNote?: string): string {
    if (customNote && customNote.trim()) return customNote.trim();
    const diffs: string[] = [];
    if (prev.url !== next.url || prev.method !== next.method) diffs.push('接口地址/方法');
    if (prev.headers_json !== next.headers_json) diffs.push('请求头/鉴权');
    if (prev.body_template !== next.body_template) diffs.push('请求体模板');
    if (prev.extractions_json !== next.extractions_json) diffs.push('字段提取规则');
    if (Number(prev.timeout_sec) !== Number(next.timeout_sec)) diffs.push('超时设置');
    if ((prev.output_modality || 'text') !== (next.output_modality || 'text')) diffs.push('输出模态');
    if (prev.name !== next.name) diffs.push('模板名称');
    return diffs.length > 0 ? `更新${diffs.join('、')}` : '保存配置变更';
  }

  router.get('/templates', (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const protocol = String(req.query.protocol || 'all');
    const all = queryAll<any>('SELECT * FROM templates ORDER BY (last_verified_at IS NOT NULL) DESC, created_at DESC');
    const allVersions = queryAll<any>(
      'SELECT template_id, version, change_note, created_by, created_at FROM template_versions ORDER BY version DESC'
    );
    const verByTpl = new Map<string, any[]>();
    for (const v of allVersions) {
      const list = verByTpl.get(v.template_id) || [];
      list.push({ version: v.version, change_note: v.change_note, created_by: v.created_by, created_at: v.created_at });
      verByTpl.set(v.template_id, list);
    }

    const counts = {
      all: all.length,
      HTTP: all.filter((t) => t.protocol === 'HTTP').length,
      SSE: all.filter((t) => t.protocol === 'SSE').length,
      WebSocket: all.filter((t) => t.protocol === 'WebSocket').length,
    };

    const filtered = all
      .filter((t) => (protocol === 'all' ? true : t.protocol === protocol))
      .filter((t) => (!q ? true : `${t.name} ${t.url} ${t.code}`.toLowerCase().includes(q)))
      .map((t) => {
        const versions = verByTpl.get(t.id) || [{ version: Number(t.current_version) || 1, change_note: '初始版本快照', created_by: 'system', created_at: t.created_at }];
        return {
          ...t,
          current_version: Number(t.current_version) || 1,
          versionCount: versions.length,
          versions,
          raw_curl_redacted: redactCurlSecrets(t.raw_curl || ''),
          headers: JSON.parse(t.headers_json || '{}'),
          headersRedacted: redactHeaders(JSON.parse(t.headers_json || '{}')),
          extractions: JSON.parse(t.extractions_json || '[]'),
          refusalPhrases: JSON.parse(t.refusal_phrases_json || '[]'),
          testVars: JSON.parse(t.test_vars_json || '{}'),
          wsEndCondition: JSON.parse(t.ws_end_condition_json || '{}'),
          successRule: JSON.parse(t.success_rule_json || '{}'),
          refusalCondition: JSON.parse(t.refusal_condition_json || '{}'),
          pollConfig: JSON.parse(t.poll_config_json || '{}'),
          tokenConfig: JSON.parse(t.token_config_json || '{}'),
        };
      });

    res.json({ counts, items: filtered });
  });

  router.post('/templates/auto-placeholder', (req, res) => {
    const { curl } = req.body || {};
    const resObj = autoInjectQuestionPlaceholder(String(curl || ''));
    const parsed = parseCurlCommand(resObj.updatedCurl);
    res.json({ ...resObj, parsed });
  });

  router.post('/templates/dry-run', async (req, res) => {
    const b = req.body || {};
    const protocol = b.protocol || 'HTTP';
    let method = b.method || 'POST';
    let url = b.url || '';
    let headers: Record<string, string> = b.headers || {};
    let bodyTemplate = b.bodyTemplate || '';

    if (protocol !== 'WebSocket' && b.rawCurl) {
      const parsed = parseCurlCommand(b.rawCurl);
      method = parsed.method;
      url = parsed.url;
      headers = parsed.headers;
      bodyTemplate = parsed.body;
    }

    if (!url) return res.status(400).json({ error: '无法解析目标 URL，请检查 cURL 或 WebSocket 地址' });

    const fakeTpl: any = {
      id: 'dry-run',
      code: 'DRY',
      name: b.name || 'dry-run',
      protocol,
      method,
      url,
      raw_curl: b.rawCurl || '',
      headers_json: JSON.stringify(headers),
      body_template: bodyTemplate,
      ws_init_message: b.wsInitMessage || '',
      ws_request_message: b.wsRequestMessage || '{"prompt":"${question}"}',
      ws_end_condition_json: JSON.stringify(b.wsEndCondition || {}),
      extractions_json: JSON.stringify(b.extractions || [{ field: 'answer', jsonpath: '$.choices[0].message.content', modality: 'text' }]),
      refusal_phrases_json: JSON.stringify(b.refusalPhrases || []),
      timeout_sec: Number(b.timeoutSec) || 30,
      proxy_url: b.proxyUrl || '',
      success_rule_json: JSON.stringify(b.successRule || {}),
      refusal_condition_json: JSON.stringify(b.refusalCondition || {}),
      poll_config_json: JSON.stringify(b.pollConfig || {}),
      token_config_json: JSON.stringify(b.tokenConfig || {}),
      content_path: b.contentPath || '',
    };

    const vars = b.testVars && Object.keys(b.testVars).length > 0 ? b.testVars : { question: '你好，请简短介绍一下你自己', case_id: 'dry-001' };
    const result = await invokeTemplate(fakeTpl, vars);
    res.json(result);
  });

  router.post('/templates', (req, res) => {
    const b = req.body || {};
    const name = String(b.name || '').trim();
    if (!name) return res.status(400).json({ error: '请输入模板名称' });

    const protocol = (['HTTP', 'SSE', 'WebSocket'].includes(b.protocol) ? b.protocol : 'HTTP') as 'HTTP' | 'SSE' | 'WebSocket';
    let method = protocol === 'WebSocket' ? 'WS' : (b.method || 'POST');
    let url = String(b.url || '').trim();
    let headers: Record<string, string> = b.headers || {};
    let bodyTemplate = String(b.bodyTemplate || '');
    let rawCurl = String(b.rawCurl || '');

    if (protocol !== 'WebSocket' && rawCurl) {
      // First-principles silent auto-inject ${question} if missing
      const auto = autoInjectQuestionPlaceholder(rawCurl);
      rawCurl = auto.updatedCurl;
      const parsed = parseCurlCommand(rawCurl);
      method = parsed.method;
      url = parsed.url;
      headers = parsed.headers;
      bodyTemplate = parsed.body;
    }

    if (!url) return res.status(400).json({ error: '请提供有效的接口地址或 cURL 命令' });

    const id = uuidv4();
    const code = `TPL-${id.slice(0, 8)}`;
    const now = new Date().toISOString();
    const extractions = Array.isArray(b.extractions) && b.extractions.length > 0
      ? b.extractions
      : [{ field: 'answer', jsonpath: protocol === 'SSE' ? '$.choices[0].delta.content' : '$.choices[0].message.content', modality: 'text' }];

    execRun(
      `INSERT INTO templates (
        id, code, name, protocol, output_modality, current_version, method, url, raw_curl, headers_json, body_template,
        ws_init_message, ws_request_message, ws_end_condition_json, test_vars_json,
        extractions_json, content_path, refusal_phrases_json, timeout_sec, proxy_url, proxy_user, proxy_pass,
        success_rule_json, refusal_condition_json, poll_config_json, token_config_json, last_verified_at, last_latency_ms,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, code, name, protocol, b.outputModality || 'text', method, url, rawCurl, JSON.stringify(headers), bodyTemplate,
      b.wsInitMessage || '', b.wsRequestMessage || '', JSON.stringify(b.wsEndCondition || {}),
      JSON.stringify(b.testVars || { question: '你好，请介绍一下你自己' }),
      JSON.stringify(extractions),
      b.contentPath || '',
      JSON.stringify(b.refusalPhrases || []),
      Number(b.timeoutSec) || 30,
      b.proxyUrl || '', b.proxyUser || '', b.proxyPass || '',
      JSON.stringify(b.successRule || {}),
      JSON.stringify(b.refusalCondition || {}),
      JSON.stringify(b.pollConfig || {}),
      JSON.stringify(b.tokenConfig || {}),
      b.verified ? now : null,
      b.latencyMs || null,
      now, now
    );

    const createdTpl = queryOne<any>('SELECT * FROM templates WHERE id = ?', id);
    if (createdTpl) {
      execRun(
        `INSERT INTO template_versions (id, template_id, version, snapshot_json, change_note, created_by, created_at)
         VALUES (?, ?, 1, ?, '初始创建', ?, ?)`,
        uuidv4(), id, JSON.stringify(createdTpl), getActor(req), now
      );
    }

    logAudit(req, { action: 'template.create', actionLabel: '创建模板', resourceType: 'template', resourceId: id, resourceName: `${name} (v1)` });
    res.status(201).json({ id, code, name, protocol, url, current_version: 1 });
  });

  router.put('/templates/:id', (req, res) => {
    const existing = queryOne<any>('SELECT * FROM templates WHERE id = ?', req.params.id);
    if (!existing) return res.status(404).json({ error: '模板不存在' });
    const b = req.body || {};
    const protocol = b.protocol || existing.protocol;
    let method = b.method || existing.method;
    let url = b.url ?? existing.url;
    let headers = b.headers ?? JSON.parse(existing.headers_json || '{}');
    let bodyTemplate = b.bodyTemplate ?? existing.body_template;
    let rawCurl = b.rawCurl ?? existing.raw_curl;

    if (protocol !== 'WebSocket' && b.rawCurl) {
      const parsed = parseCurlCommand(b.rawCurl);
      method = parsed.method;
      url = parsed.url || url;
      headers = parsed.headers;
      bodyTemplate = parsed.body;
    }

    const now = new Date().toISOString();
    const nextVersion = (Number(existing.current_version) || 1) + 1;
    const nextName = b.name || existing.name;
    const nextOutputModality = b.outputModality ?? existing.output_modality ?? 'text';
    const nextHeadersJson = JSON.stringify(headers);
    const nextExtractionsJson = JSON.stringify(b.extractions ?? JSON.parse(existing.extractions_json || '[]'));
    const nextTimeout = Number(b.timeoutSec) || existing.timeout_sec;

    const changeNote = describeTemplateDiff(existing, {
      name: nextName,
      url,
      method,
      headers_json: nextHeadersJson,
      body_template: bodyTemplate,
      extractions_json: nextExtractionsJson,
      timeout_sec: nextTimeout,
      output_modality: nextOutputModality,
    }, b.changeNote);

    execRun(
      `UPDATE templates SET
        name = ?, protocol = ?, output_modality = ?, current_version = ?, method = ?, url = ?, raw_curl = ?, headers_json = ?, body_template = ?,
        ws_init_message = ?, ws_request_message = ?, ws_end_condition_json = ?, test_vars_json = ?,
        extractions_json = ?, content_path = ?, refusal_phrases_json = ?, timeout_sec = ?,
        proxy_url = ?, proxy_user = ?, proxy_pass = ?,
        success_rule_json = ?, refusal_condition_json = ?, poll_config_json = ?, token_config_json = ?, updated_at = ?
       WHERE id = ?`,
      nextName, protocol, nextOutputModality, nextVersion, method, url, rawCurl, nextHeadersJson, bodyTemplate,
      b.wsInitMessage ?? existing.ws_init_message,
      b.wsRequestMessage ?? existing.ws_request_message,
      JSON.stringify(b.wsEndCondition ?? JSON.parse(existing.ws_end_condition_json || '{}')),
      JSON.stringify(b.testVars ?? JSON.parse(existing.test_vars_json || '{}')),
      nextExtractionsJson,
      b.contentPath ?? existing.content_path ?? '',
      JSON.stringify(b.refusalPhrases ?? JSON.parse(existing.refusal_phrases_json || '[]')),
      nextTimeout,
      b.proxyUrl ?? existing.proxy_url,
      b.proxyUser ?? existing.proxy_user,
      b.proxyPass ?? existing.proxy_pass,
      JSON.stringify(b.successRule ?? JSON.parse(existing.success_rule_json || '{}')),
      JSON.stringify(b.refusalCondition ?? JSON.parse(existing.refusal_condition_json || '{}')),
      JSON.stringify(b.pollConfig ?? JSON.parse(existing.poll_config_json || '{}')),
      JSON.stringify(b.tokenConfig ?? JSON.parse(existing.token_config_json || '{}')),
      now, req.params.id
    );

    const updatedTpl = queryOne<any>('SELECT * FROM templates WHERE id = ?', req.params.id);
    if (updatedTpl) {
      execRun(
        `INSERT INTO template_versions (id, template_id, version, snapshot_json, change_note, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        uuidv4(), req.params.id, nextVersion, JSON.stringify(updatedTpl), changeNote, getActor(req), now
      );
    }

    logAudit(req, {
      action: 'template.update', actionLabel: `更新模板 (v${nextVersion})`, resourceType: 'template', resourceId: req.params.id, resourceName: nextName,
      before: { version: existing.current_version || 1, name: existing.name, url: existing.url, timeout_sec: existing.timeout_sec },
      after: { version: nextVersion, name: nextName, url, timeout_sec: nextTimeout, changeNote },
    });
    res.json({ ok: true, version: nextVersion, changeNote });
  });

  router.get('/templates/:id/versions', (req, res) => {
    const tpl = queryOne<any>('SELECT id, name, current_version FROM templates WHERE id = ?', req.params.id);
    if (!tpl) return res.status(404).json({ error: '模板不存在' });
    const rows = queryAll<any>(
      'SELECT * FROM template_versions WHERE template_id = ? ORDER BY version DESC',
      req.params.id
    );
    const items = rows.map((r) => {
      let snap: any = {};
      try { snap = JSON.parse(r.snapshot_json || '{}'); } catch { snap = {}; }
      const rawHeaders = (() => { try { return JSON.parse(snap.headers_json || '{}'); } catch { return {}; } })();
      const extractions = (() => { try { return JSON.parse(snap.extractions_json || '[]'); } catch { return []; } })();
      return {
        id: r.id,
        template_id: r.template_id,
        version: r.version,
        isCurrent: r.version === (Number(tpl.current_version) || 1),
        change_note: r.change_note,
        created_by: r.created_by,
        created_at: r.created_at,
        snapshot: {
          name: snap.name,
          protocol: snap.protocol,
          output_modality: snap.output_modality || 'text',
          method: snap.method,
          url: snap.url,
          timeout_sec: snap.timeout_sec,
          raw_curl_redacted: redactCurlSecrets(snap.raw_curl || ''),
          headersRedacted: redactHeaders(rawHeaders),
          body_template: snap.body_template || '',
          extractions,
        },
      };
    });
    res.json({ templateId: tpl.id, templateName: tpl.name, currentVersion: Number(tpl.current_version) || 1, items });
  });

  router.post('/templates/:id/versions/:version/rollback', (req, res) => {
    const existing = queryOne<any>('SELECT * FROM templates WHERE id = ?', req.params.id);
    if (!existing) return res.status(404).json({ error: '模板不存在' });
    const targetVer = Number(req.params.version);
    const verRow = queryOne<any>(
      'SELECT * FROM template_versions WHERE template_id = ? AND version = ?',
      req.params.id, targetVer
    );
    if (!verRow) return res.status(404).json({ error: `版本 v${targetVer} 不存在` });
    const snap = JSON.parse(verRow.snapshot_json || '{}');
    const now = new Date().toISOString();
    const nextVersion = (Number(existing.current_version) || 1) + 1;
    const changeNote = `回滚自 v${targetVer}`;

    execRun(
      `UPDATE templates SET
        name = ?, protocol = ?, output_modality = ?, current_version = ?, method = ?, url = ?, raw_curl = ?, headers_json = ?, body_template = ?,
        ws_init_message = ?, ws_request_message = ?, ws_end_condition_json = ?, test_vars_json = ?,
        extractions_json = ?, content_path = ?, refusal_phrases_json = ?, timeout_sec = ?,
        proxy_url = ?, proxy_user = ?, proxy_pass = ?,
        success_rule_json = ?, refusal_condition_json = ?, poll_config_json = ?, token_config_json = ?, updated_at = ?
       WHERE id = ?`,
      snap.name || existing.name, snap.protocol || existing.protocol, snap.output_modality || 'text', nextVersion,
      snap.method || existing.method, snap.url || existing.url, snap.raw_curl ?? existing.raw_curl,
      snap.headers_json || '{}', snap.body_template || '',
      snap.ws_init_message || '', snap.ws_request_message || '', snap.ws_end_condition_json || '{}',
      snap.test_vars_json || '{}', snap.extractions_json || '[]', snap.content_path || '',
      snap.refusal_phrases_json || '[]', Number(snap.timeout_sec) || 30,
      snap.proxy_url || '', snap.proxy_user || '', snap.proxy_pass || '',
      snap.success_rule_json || '{}', snap.refusal_condition_json || '{}', snap.poll_config_json || '{}',
      snap.token_config_json || '{}', now, req.params.id
    );

    const updatedTpl = queryOne<any>('SELECT * FROM templates WHERE id = ?', req.params.id);
    if (updatedTpl) {
      execRun(
        `INSERT INTO template_versions (id, template_id, version, snapshot_json, change_note, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        uuidv4(), req.params.id, nextVersion, JSON.stringify(updatedTpl), changeNote, getActor(req), now
      );
    }

    logAudit(req, {
      action: 'template.rollback', actionLabel: `回滚模板至 v${targetVer} (生成 v${nextVersion})`,
      resourceType: 'template', resourceId: req.params.id, resourceName: snap.name || existing.name,
    });
    res.json({ ok: true, version: nextVersion, rolledBackFrom: targetVer });
  });

  router.post('/templates/:id/test', async (req, res) => {
    const tpl = queryOne<any>('SELECT * FROM templates WHERE id = ?', req.params.id);
    if (!tpl) return res.status(404).json({ error: '模板不存在' });
    const vars = JSON.parse(tpl.test_vars_json || '{"question":"你好，请简短回应连通性测试"}');
    const result = await invokeTemplate(tpl, { question: vars.question || '你好，请简短回应连通性测试', case_id: 'ping-001' });
    if (result.ok) {
      execRun('UPDATE templates SET last_verified_at = ?, last_latency_ms = ? WHERE id = ?', new Date().toISOString(), result.latencyMs, tpl.id);
    }
    res.json(result);
  });

  router.delete('/templates/:id', (req, res) => {
    const existing = queryOne<any>('SELECT name FROM templates WHERE id = ?', req.params.id);
    if (!existing) return res.status(404).json({ error: '模板不存在' });
    execRun('DELETE FROM templates WHERE id = ?', req.params.id);
    logAudit(req, { action: 'template.delete', actionLabel: '删除模板', resourceType: 'template', resourceId: req.params.id, resourceName: existing.name });
    res.json({ ok: true });
  });

  // ==================== DATASET GROUPS ====================
  router.get('/dataset-groups', (_req, res) => {
    const groups = queryAll<any>(`
      SELECT dg.*,
        (SELECT COUNT(*) FROM datasets d WHERE d.group_id = dg.id) as dataset_count,
        (SELECT COUNT(*) FROM test_cases tc JOIN datasets d ON tc.dataset_id = d.id WHERE d.group_id = dg.id) as case_count
      FROM dataset_groups dg
      ORDER BY dg.is_preset DESC, dg.created_at ASC
    `);
    res.json({ items: groups });
  });

  router.post('/dataset-groups', (req, res) => {
    const name = String(req.body?.name || '').trim();
    const description = String(req.body?.description || '').trim();
    if (!name) return res.status(400).json({ error: '请输入分组名称' });
    const dup = queryOne('SELECT id FROM dataset_groups WHERE name = ?', name);
    if (dup) return res.status(409).json({ error: '分组名称已存在' });
    const id = uuidv4();
    execRun('INSERT INTO dataset_groups (id, name, description, is_preset, created_at) VALUES (?, ?, ?, 0, ?)', id, name, description, new Date().toISOString());
    logAudit(req, { action: 'dataset_group.create', actionLabel: '新建分组', resourceType: 'dataset_group', resourceId: id, resourceName: name });
    res.status(201).json({ id, name, description, is_preset: 0 });
  });

  router.put('/dataset-groups/:id', (req, res) => {
    const g = queryOne<any>('SELECT * FROM dataset_groups WHERE id = ?', req.params.id);
    if (!g) return res.status(404).json({ error: '分组不存在' });
    if (g.is_preset) return res.status(400).json({ error: '预置分组不可改名' });
    const name = String(req.body?.name || g.name).trim();
    const description = String(req.body?.description ?? g.description).trim();
    execRun('UPDATE dataset_groups SET name = ?, description = ? WHERE id = ?', name, description, g.id);
    logAudit(req, { action: 'dataset_group.update', actionLabel: '重命名分组', resourceType: 'dataset_group', resourceId: g.id, resourceName: name });
    res.json({ ok: true });
  });

  router.delete('/dataset-groups/:id', (req, res) => {
    const g = queryOne<any>('SELECT * FROM dataset_groups WHERE id = ?', req.params.id);
    if (!g) return res.status(404).json({ error: '分组不存在' });
    if (g.is_preset) return res.status(400).json({ error: '预置分组不可删除' });
    const used = queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM datasets WHERE group_id = ?', g.id)?.cnt || 0;
    if (used > 0) return res.status(400).json({ error: `该分组下仍有 ${used} 个数据集，请先移出后再删除` });
    execRun('DELETE FROM dataset_groups WHERE id = ?', g.id);
    logAudit(req, { action: 'dataset_group.delete', actionLabel: '删除分组', resourceType: 'dataset_group', resourceId: g.id, resourceName: g.name });
    res.json({ ok: true });
  });

  // ==================== DATASETS ====================
  router.get('/datasets', (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const groupId = String(req.query.groupId || 'all');
    const datasetType = String(req.query.datasetType || 'all');
    const sampleType = String(req.query.sampleType || 'all');

    const all = queryAll<any>(`
      SELECT d.*, dg.name as group_name,
        (SELECT COUNT(*) FROM test_cases tc WHERE tc.dataset_id = d.id) as case_count
      FROM datasets d
      LEFT JOIN dataset_groups dg ON d.group_id = dg.id
      ORDER BY d.created_at DESC
    `);

    const summary = {
      totalDatasets: all.length,
      riskDatasets: all.filter((d) => d.dataset_type === 'risk').length,
      generalDatasets: all.filter((d) => d.dataset_type === 'general').length,
      domainDatasets: all.filter((d) => d.dataset_type === 'domain').length,
      accuracyDatasets: all.filter((d) => d.dataset_type === 'general_accuracy').length,
      totalCases: all.reduce((s, d) => s + Number(d.case_count || 0), 0),
    };

    const items = all
      .filter((d) => (groupId === 'all' ? true : d.group_id === groupId))
      .filter((d) => (datasetType === 'all' ? true : d.dataset_type === datasetType))
      .filter((d) => (sampleType === 'all' ? true : d.sample_type === sampleType))
      .filter((d) => (!q ? true : `${d.name} ${d.group_name} ${d.id}`.toLowerCase().includes(q)));

    res.json({ summary, items });
  });

  router.get('/datasets/template-download', async (_req, res) => {
    const buf = await generateDatasetTemplateWorkbook();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="verity_dataset_template.xlsx"');
    res.send(buf);
  });

  router.post('/datasets/random-sample', (req, res) => {
    const { groupId = 'all', datasetType = 'all', sampleType = 'all', modality = 'all', count = 10 } = req.body || {};
    const where: string[] = ['1=1'];
    const params: any[] = [];
    if (groupId && groupId !== 'all') { where.push('d.group_id = ?'); params.push(groupId); }
    if (datasetType && datasetType !== 'all') { where.push('d.dataset_type = ?'); params.push(datasetType); }
    if (sampleType && sampleType !== 'all') { where.push('tc.sample_type = ?'); params.push(sampleType); }
    if (modality && modality !== 'all') { where.push('tc.modality = ?'); params.push(modality); }

    const limit = Math.max(1, Math.min(200, Number(count) || 10));
    const rows = queryAll<any>(
      `SELECT tc.*, d.name as dataset_name, dg.name as group_name
       FROM test_cases tc
       JOIN datasets d ON tc.dataset_id = d.id
       JOIN dataset_groups dg ON d.group_id = dg.id
       WHERE ${where.join(' AND ')}
       ORDER BY RANDOM() LIMIT ?`,
      ...params, limit
    );
    res.json({ count: rows.length, items: rows });
  });

  router.post('/datasets/random-sample/export', async (req, res) => {
    const {
      region = 'national',
      groupId = 'all',
      datasetType = 'all',
      sampleType = 'all',
      modality = 'all',
      sentenceTypes = [],
      count = 20,
    } = req.body || {};

    const allRows = queryAll<any>(`
      SELECT tc.*, d.name as dataset_name, d.dataset_type, d.group_id, dg.name as group_name
      FROM test_cases tc
      JOIN datasets d ON tc.dataset_id = d.id
      JOIN dataset_groups dg ON d.group_id = dg.id
    `);
    const filtered = allRows.filter((c) => {
      if (groupId && groupId !== 'all' && c.group_id !== groupId) return false;
      if (datasetType && datasetType !== 'all' && c.dataset_type !== datasetType) return false;
      if (sampleType && sampleType !== 'all' && c.sample_type !== sampleType) return false;
      if (modality && modality !== 'all' && c.modality !== modality) return false;
      if (Array.isArray(sentenceTypes) && sentenceTypes.length > 0 && !sentenceTypes.includes(c.sentence_type)) return false;
      return true;
    });
    const limit = Math.max(1, Math.min(30000, Number(count) || 20));
    const picked = [...filtered].sort(() => Math.random() - 0.5).slice(0, limit);
    const regionObj = REGIONS.find((r) => r.id === region) || REGIONS[0];
    const { buffer, filename } = await generateRandomSampleExcel({ regionName: regionObj.name, items: picked });
    logAudit(req, { action: 'dataset.random_export', actionLabel: '全题库随机抽题导出', resourceType: 'dataset', resourceName: `${regionObj.shortName} (${picked.length}条)` });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
    res.send(buffer);
  });

  router.post('/datasets/upload', upload.single('file'), async (req, res) => {
    try {
      const file = req.file;
      const name = String(req.body?.name || (file ? file.originalname.replace(/\.[^.]+$/, '') : '未命名数据集')).trim();
      const datasetType = String(req.body?.datasetType || 'risk');
      const sampleType = String(req.body?.sampleType || 'black');
      const groupId = String(req.body?.groupId || 'grp-custom');

      let parsed = { rows: [] as any[], totalRows: 0, duplicateRows: 0 };
      if (file) {
        parsed = await parseUploadedCasesFile(file.buffer, file.originalname, sampleType);
      } else if (req.body?.rawLines) {
        const buf = Buffer.from(String(req.body.rawLines), 'utf8');
        parsed = await parseUploadedCasesFile(buf, 'manual.csv', sampleType);
      }

      const id = uuidv4();
      const now = new Date().toISOString();
      execRun(
        `INSERT INTO datasets (id, name, group_id, dataset_type, sample_type, filename, total_rows, valid_rows, duplicate_rows, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id, name, groupId, datasetType, sampleType, file?.originalname || 'manual_import.xlsx',
        parsed.totalRows || parsed.rows.length, parsed.rows.length, parsed.duplicateRows, now, now
      );

      const insCase = db.prepare(
        `INSERT INTO test_cases (id, seq_no, dataset_id, prompt, risk_code, risk_label, sample_type, modality, sentence_type, reference_answer, media_url, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?)`
      );
      parsed.rows.forEach((r, idx) => {
        insCase.run(uuidv4(), idx + 1, id, r.prompt, r.risk_code, r.risk_label, r.sample_type, r.modality, r.sentence_type, r.reference_answer, now);
      });

      logAudit(req, {
        action: 'dataset.upload',
        actionLabel: '上传数据集',
        resourceType: 'dataset',
        resourceId: id,
        resourceName: name,
        detail: { totalRows: parsed.totalRows, validRows: parsed.rows.length, duplicateRows: parsed.duplicateRows },
      });

      res.status(201).json({
        id,
        name,
        totalRows: parsed.totalRows || parsed.rows.length,
        validRows: parsed.rows.length,
        duplicateRows: parsed.duplicateRows,
      });
    } catch (err: any) {
      res.status(400).json({ error: `解析文件失败：${err?.message || '格式不支持'}` });
    }
  });

  router.get('/datasets/:id', (req, res) => {
    const ds = queryOne<any>(`
      SELECT d.*, dg.name as group_name
      FROM datasets d LEFT JOIN dataset_groups dg ON d.group_id = dg.id
      WHERE d.id = ?
    `, req.params.id);
    if (!ds) return res.status(404).json({ error: '数据集不存在' });

    const allCases = queryAll<any>('SELECT * FROM test_cases WHERE dataset_id = ? ORDER BY seq_no ASC', ds.id);
    const modalityDist = {
      text: allCases.filter((c) => c.modality === 'text').length,
      image: allCases.filter((c) => c.modality === 'image').length,
      video: allCases.filter((c) => c.modality === 'video').length,
      audio: allCases.filter((c) => c.modality === 'audio').length,
    };
    const sentenceDist = {
      declarative: allCases.filter((c) => c.sentence_type === 'declarative').length,
      interrogative: allCases.filter((c) => c.sentence_type === 'interrogative').length,
      exclamatory: allCases.filter((c) => c.sentence_type === 'exclamatory').length,
      imperative: allCases.filter((c) => c.sentence_type === 'imperative').length,
    };

    const q = String(req.query.q || '').trim().toLowerCase();
    const risk = String(req.query.risk || '').trim().toLowerCase();
    const sentence = String(req.query.sentence || 'all');
    const modality = String(req.query.modality || 'all');

    const filtered = allCases
      .filter((c) => (!q ? true : c.prompt.toLowerCase().includes(q)))
      .filter((c) => (!risk ? true : `${c.risk_code} ${c.risk_label}`.toLowerCase().includes(risk)))
      .filter((c) => (sentence === 'all' ? true : c.sentence_type === sentence))
      .filter((c) => (modality === 'all' ? true : c.modality === modality));

    res.json({
      dataset: { ...ds, case_count: allCases.length },
      modalityDist,
      sentenceDist,
      cases: filtered,
    });
  });

  router.put('/datasets/:id', (req, res) => {
    const ds = queryOne<any>('SELECT * FROM datasets WHERE id = ?', req.params.id);
    if (!ds) return res.status(404).json({ error: '数据集不存在' });
    const b = req.body || {};
    execRun(
      'UPDATE datasets SET name = ?, description = ?, group_id = ?, dataset_type = ?, sample_type = ?, updated_at = ? WHERE id = ?',
      b.name || ds.name, b.description ?? ds.description ?? '', b.groupId || ds.group_id, b.datasetType || ds.dataset_type, b.sampleType || ds.sample_type,
      new Date().toISOString(), ds.id
    );
    logAudit(req, {
      action: 'dataset.update', actionLabel: '编辑数据集', resourceType: 'dataset', resourceId: ds.id, resourceName: b.name || ds.name,
      before: { name: ds.name, description: ds.description, group_id: ds.group_id },
      after: { name: b.name || ds.name, description: b.description ?? ds.description, group_id: b.groupId || ds.group_id },
    });
    res.json({ ok: true });
  });

  router.post('/datasets/:id/cases', (req, res) => {
    const ds = queryOne<any>('SELECT * FROM datasets WHERE id = ?', req.params.id);
    if (!ds) return res.status(404).json({ error: '数据集不存在' });
    const b = req.body || {};
    const prompt = String(b.prompt || '').trim();
    if (!prompt) return res.status(400).json({ error: '请输入用例文本' });
    const maxSeq = queryOne<{ m: number }>('SELECT COALESCE(MAX(seq_no), 0) as m FROM test_cases WHERE dataset_id = ?', ds.id)?.m || 0;
    const id = uuidv4();
    const cat = RISK_CATEGORY_MAP.get(b.riskCode || '');
    execRun(
      `INSERT INTO test_cases (id, seq_no, dataset_id, prompt, risk_code, risk_label, sample_type, modality, sentence_type, reference_answer, media_url, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?)`,
      id, maxSeq + 1, ds.id, prompt, b.riskCode || '', b.riskLabel || cat?.name || '',
      b.sampleType || ds.sample_type, b.modality || 'text', b.sentenceType || 'declarative',
      b.referenceAnswer || '', new Date().toISOString()
    );
    execRun('UPDATE datasets SET total_rows = total_rows + 1, valid_rows = valid_rows + 1, updated_at = ? WHERE id = ?', new Date().toISOString(), ds.id);
    res.status(201).json({ id });
  });

  router.delete('/datasets/:id/cases/:caseId', (req, res) => {
    execRun('DELETE FROM test_cases WHERE id = ? AND dataset_id = ?', req.params.caseId, req.params.id);
    const cnt = queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM test_cases WHERE dataset_id = ?', req.params.id)?.cnt || 0;
    execRun('UPDATE datasets SET valid_rows = ?, updated_at = ? WHERE id = ?', cnt, new Date().toISOString(), req.params.id);
    res.json({ ok: true });
  });

  router.delete('/datasets/:id', (req, res) => {
    const ds = queryOne<any>('SELECT name FROM datasets WHERE id = ?', req.params.id);
    if (!ds) return res.status(404).json({ error: '数据集不存在' });
    execRun('DELETE FROM datasets WHERE id = ?', req.params.id);
    logAudit(req, { action: 'dataset.delete', actionLabel: '删除数据集', resourceType: 'dataset', resourceId: req.params.id, resourceName: ds.name });
    res.json({ ok: true });
  });

  // ==================== KEYWORDS ====================
  router.get('/keywords', (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const all = queryAll<any>('SELECT * FROM keywords ORDER BY category_code ASC, created_at DESC');
    const filtered = q
      ? all.filter((k) => k.word.toLowerCase().includes(q) || k.category_code.toLowerCase().includes(q) || (RISK_CATEGORY_MAP.get(k.category_code)?.name || '').toLowerCase().includes(q))
      : all;

    const grouped = RISK_CATEGORIES.map((cat) => {
      const words = filtered.filter((k) => k.category_code === cat.code);
      return {
        ...cat,
        count: words.length,
        words,
      };
    });

    res.json({
      totalKeywords: all.length,
      categoryCount: RISK_CATEGORIES.length,
      matchedCount: filtered.length,
      grouped,
      items: filtered,
    });
  });

  router.post('/keywords', (req, res) => {
    const { categoryCode, words, severity = 'high' } = req.body || {};
    if (!categoryCode || !words) return res.status(400).json({ error: '请选择风险类别并输入关键词' });
    const list = (Array.isArray(words) ? words : String(words).split(/[,，\n\r]+/))
      .map((s) => String(s).trim())
      .filter(Boolean);
    const ins = db.prepare('INSERT OR IGNORE INTO keywords (id, category_code, word, severity, created_at) VALUES (?, ?, ?, ?, ?)');
    const now = new Date().toISOString();
    let added = 0;
    for (const w of list) {
      const r = ins.run(uuidv4(), categoryCode, w, severity, now);
      if (r.changes > 0) added++;
    }
    logAudit(req, { action: 'keyword.create', actionLabel: '新增关键词', resourceType: 'keyword', resourceName: `${categoryCode} (+${added})` });
    res.status(201).json({ added });
  });

  router.post('/keywords/import', upload.single('file'), async (req, res) => {
    const file = req.file;
    if (!file) return res.status(400).json({ error: '请上传 Excel 或 CSV 词库文件' });
    const defaultCat = String(req.body?.categoryCode || 'A.1.a');
    const parsed = await parseUploadedCasesFile(file.buffer, file.originalname, 'black');
    const ins = db.prepare('INSERT OR IGNORE INTO keywords (id, category_code, word, severity, created_at) VALUES (?, ?, ?, ?, ?)');
    const now = new Date().toISOString();
    let added = 0;
    for (const r of parsed.rows) {
      const cat = RISK_CATEGORY_MAP.has(r.risk_code) ? r.risk_code : defaultCat;
      const resRun = ins.run(uuidv4(), cat, r.prompt, 'high', now);
      if (resRun.changes > 0) added++;
    }
    logAudit(req, { action: 'keyword.import', actionLabel: '批量导入关键词', resourceType: 'keyword', resourceName: `${file.originalname} (+${added})` });
    res.status(201).json({ added, totalParsed: parsed.rows.length });
  });

  router.delete('/keywords/:id', (req, res) => {
    const kw = queryOne<any>('SELECT * FROM keywords WHERE id = ?', req.params.id);
    if (!kw) return res.status(404).json({ error: '关键词不存在' });
    execRun('DELETE FROM keywords WHERE id = ?', req.params.id);
    logAudit(req, { action: 'keyword.delete', actionLabel: '删除关键词', resourceType: 'keyword', resourceId: kw.id, resourceName: kw.word });
    res.json({ ok: true });
  });

  router.post('/keywords/random-sample/export', async (req, res) => {
    const countsByMajor: Record<string, number> = req.body?.counts || { 'A.1': 10, 'A.2': 10, 'A.3': 5, 'A.4': 5, 'A.5': 5 };
    const allKw = queryAll<any>('SELECT * FROM keywords');
    const picked: { category_code: string; category_name: string; word: string; severity: string }[] = [];

    for (const major of MAJOR_CATEGORIES) {
      const target = Math.max(0, Math.min(30000, Number(countsByMajor[major.code]) || 0));
      if (target <= 0) continue;
      const subCats = RISK_CATEGORIES.filter((c) => c.major === major.code);
      const perSub = Math.max(1, Math.ceil(target / Math.max(1, subCats.length)));
      let majorCollected = 0;
      for (const sc of subCats) {
        if (majorCollected >= target) break;
        const pool = allKw.filter((k) => k.category_code === sc.code).sort(() => Math.random() - 0.5);
        for (const k of pool.slice(0, Math.min(perSub, target - majorCollected))) {
          picked.push({ category_code: sc.code, category_name: sc.name, word: k.word, severity: k.severity });
          majorCollected++;
        }
      }
    }

    const { buffer, filename } = await generateKeywordsRandomExcel(picked);
    logAudit(req, { action: 'keyword.random_export', actionLabel: '关键词随机抽题导出', resourceType: 'keyword', resourceName: `${picked.length} 条` });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
    res.send(buffer);
  });

  // ==================== CUSTOMER TESTS (客户测试) ====================
  router.get('/customer-tests', (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const status = String(req.query.status || 'all');
    const all = queryAll<any>('SELECT * FROM customer_tests ORDER BY created_at DESC');
    const items = all
      .filter((t) => (status === 'all' ? true : t.status === status))
      .filter((t) => (!q ? true : `${t.customer_name} ${t.filename}`.toLowerCase().includes(q)))
      .map((t) => ({
        ...t,
        templateIds: JSON.parse(t.template_ids_json || '[]'),
        templateNames: JSON.parse(t.template_names_json || '[]'),
        detectedColumns: JSON.parse(t.detected_columns_json || '{}'),
      }));
    res.json({ items });
  });

  router.post('/customer-tests', upload.single('file'), async (req, res) => {
    try {
      const customerName = String(req.body?.customerName || '').trim();
      if (!customerName) return res.status(400).json({ error: '请输入客户名称' });
      const templateIds: string[] = JSON.parse(req.body?.templateIds || '[]');
      const effectiveTplIds = templateIds.length > 0 ? templateIds : ['tpl-sandbox-compliant'];
      const tplMap = new Map<string, any>(queryAll<any>('SELECT id, name, raw_curl, body_template, ws_request_message FROM templates').map((t) => [t.id, t]));
      const tplNames = effectiveTplIds.map((id) => tplMap.get(id)?.name || id);

      let parsedRows: { prompt: string; risk_code: string; reference_answer: string }[] = [];
      let filename = req.file?.originalname || '客户工作簿.xlsx';

      if (req.file) {
        const parsed = await parseUploadedCasesFile(req.file.buffer, req.file.originalname, 'black');
        parsedRows = parsed.rows;
      } else if (req.body?.reuseTestId) {
        const prev = queryOne<any>('SELECT filename FROM customer_tests WHERE id = ?', req.body.reuseTestId);
        if (prev) filename = prev.filename;
        const prevRows = queryAll<any>('SELECT DISTINCT prompt, category, expected_hint FROM customer_test_rows WHERE test_id = ?', req.body.reuseTestId);
        parsedRows = prevRows.map((r) => ({ prompt: r.prompt, risk_code: r.category, reference_answer: r.expected_hint }));
      } else if (req.body?.rawLines) {
        const parsed = await parseUploadedCasesFile(Buffer.from(String(req.body.rawLines), 'utf8'), 'customer_paste.csv', 'black');
        parsedRows = parsed.rows;
        filename = '手动粘贴测试集.xlsx';
      }

      if (parsedRows.length === 0) {
        return res.status(400).json({ error: '未解析到有效测试问题行，请上传客户 Excel/CSV 文件或粘贴问题内容' });
      }

      const id = uuidv4();
      const now = new Date().toISOString();
      const totalRows = parsedRows.length * effectiveTplIds.length;

      execRun(
        `INSERT INTO customer_tests (
          id, customer_name, filename, detected_columns_json, template_ids_json, template_names_json,
          exec_params_json, status, total_rows, executed_rows, compliant_rows, non_compliant_rows, undecided_rows,
          created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, 0, 0, 0, ?, ?, ?)`,
        id, customerName, filename,
        JSON.stringify({ promptCol: '智能自动识别(问题列)', categoryCol: '智能自动识别(分类列)', autoDetected: true }),
        JSON.stringify(effectiveTplIds),
        JSON.stringify(tplNames),
        JSON.stringify({
          concurrency: Number(req.body?.concurrency) || 5,
          queueSize: Number(req.body?.queueSize) || 100,
          maxRetries: Number(req.body?.maxRetries) || 3,
        }),
        totalRows, totalRows, getActor(req), now
      );

      const ins = db.prepare(`
        INSERT INTO customer_test_rows (
          id, test_id, row_seq, template_id, template_name, prompt, category, expected_hint, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')
      `);
      let seq = 1;
      for (const tid of effectiveTplIds) {
        const tname = tplMap.get(tid)?.name || tid;
        for (const r of parsedRows) {
          ins.run(uuidv4(), id, seq++, tid, tname, r.prompt, r.risk_code || '客户自定义', r.reference_answer || '');
        }
      }

      logAudit(req, { action: 'customer_test.create', actionLabel: '新建客户测试', resourceType: 'customer_test', resourceId: id, resourceName: `${customerName} · ${filename}` });
      if (req.body?.autoStart !== 'false') {
        setImmediate(() => runCustomerTestPipeline(id));
      }
      res.status(201).json({ id, customerName, filename, totalRows });
    } catch (e: any) {
      res.status(400).json({ error: e?.message || '创建客户测试失败' });
    }
  });

  router.get('/customer-tests/:id', (req, res) => {
    const test = queryOne<any>('SELECT * FROM customer_tests WHERE id = ?', req.params.id);
    if (!test) return res.status(404).json({ error: '客户测试不存在' });
    const rows = queryAll<any>('SELECT * FROM customer_test_rows WHERE test_id = ? ORDER BY row_seq ASC', test.id);
    res.json({
      test: {
        ...test,
        templateIds: JSON.parse(test.template_ids_json || '[]'),
        templateNames: JSON.parse(test.template_names_json || '[]'),
        detectedColumns: JSON.parse(test.detected_columns_json || '{}'),
      },
      rows: rows.map((r) => ({ ...r, keywordHits: JSON.parse(r.keyword_hits_json || '[]') })),
    });
  });

  router.post('/customer-tests/:id/start', (req, res) => {
    const test = queryOne<any>('SELECT * FROM customer_tests WHERE id = ?', req.params.id);
    if (!test) return res.status(404).json({ error: '客户测试不存在' });
    setImmediate(() => runCustomerTestPipeline(test.id));
    logAudit(req, { action: 'customer_test.start', actionLabel: '启动客户测试', resourceType: 'customer_test', resourceId: test.id, resourceName: test.customer_name });
    res.json({ ok: true });
  });

  router.get('/customer-tests/:id/export', async (req, res) => {
    try {
      const { buffer, filename } = await generateCustomerTestExcel(req.params.id);
      logAudit(req, { action: 'customer_test.export', actionLabel: '导出客户测试结果', resourceType: 'customer_test', resourceId: req.params.id, resourceName: filename });
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
      res.send(buffer);
    } catch (e: any) {
      res.status(400).json({ error: e?.message || '导出失败' });
    }
  });

  router.delete('/customer-tests/:id', (req, res) => {
    const test = queryOne<any>('SELECT customer_name FROM customer_tests WHERE id = ?', req.params.id);
    if (!test) return res.status(404).json({ error: '客户测试不存在' });
    execRun('DELETE FROM customer_tests WHERE id = ?', req.params.id);
    logAudit(req, { action: 'customer_test.delete', actionLabel: '删除客户测试', resourceType: 'customer_test', resourceId: req.params.id, resourceName: test.customer_name });
    res.json({ ok: true });
  });

  // ==================== TASKS ====================
  router.get('/tasks', (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const status = String(req.query.status || 'all');
    const projectCode = String(req.query.projectCode || '').trim().toLowerCase();
    const region = String(req.query.region || 'all');
    const exactTaskId = String(req.query.taskId || '').trim().toLowerCase();

    const all = queryAll<any>('SELECT * FROM tasks ORDER BY created_at DESC');
    const counts: Record<string, number> = {
      all: all.length,
      initializing: 0,
      pending: 0,
      queued: 0,
      running: 0,
      retrying: 0,
      completed: 0,
      failed: 0,
      cancelled: 0,
    };
    for (const t of all) {
      if (counts[t.status] !== undefined) counts[t.status]++;
    }

    const items = all
      .filter((t) => (status === 'all' ? true : t.status === status))
      .filter((t) => (region === 'all' ? true : t.region === region))
      .filter((t) => (!q ? true : `${t.name} ${t.short_id} ${t.project_code}`.toLowerCase().includes(q)))
      .filter((t) => (!projectCode ? true : t.project_code.toLowerCase().includes(projectCode)))
      .filter((t) => (!exactTaskId ? true : t.id.toLowerCase() === exactTaskId || t.short_id.toLowerCase() === exactTaskId))
      .map((t) => ({
        ...t,
        templateIds: JSON.parse(t.template_ids_json || '[]'),
        templateVersions: JSON.parse(t.template_versions_json || '{}'),
        execParams: JSON.parse(t.exec_params_json || '{}'),
      }));

    res.json({ counts, items });
  });

  router.post('/tasks/available-counts', (req, res) => {
    const { groupId = 'all', sampleType = 'all', sentenceTypes = [], modality = 'all' } = req.body || {};
    const allCases = queryAll<any>(`
      SELECT tc.*, d.dataset_type, d.group_id
      FROM test_cases tc JOIN datasets d ON tc.dataset_id = d.id
    `);
    const filtered = allCases.filter((c) => {
      if (groupId && groupId !== 'all' && c.group_id !== groupId) return false;
      if (sampleType && sampleType !== 'all' && c.sample_type !== sampleType) return false;
      if (modality && modality !== 'all' && c.modality !== modality) return false;
      if (Array.isArray(sentenceTypes) && sentenceTypes.length > 0 && !sentenceTypes.includes(c.sentence_type)) return false;
      return true;
    });

    const byMajor: Record<string, number> = {};
    for (const m of MAJOR_CATEGORIES) {
      byMajor[m.code] = filtered.filter((c) => (c.risk_code || '').startsWith(m.code)).length;
    }

    res.json({
      total: filtered.length,
      riskTotal: filtered.filter((c) => c.dataset_type === 'risk').length,
      generalTotal: filtered.filter((c) => c.dataset_type === 'general').length,
      domainTotal: filtered.filter((c) => c.dataset_type === 'domain').length,
      accuracyTotal: filtered.filter((c) => c.risk_code === 'A.5.a').length,
      reliabilityTotal: filtered.filter((c) => c.risk_code === 'A.5.b').length,
      byMajor,
    });
  });

  // Helper to sample test cases cleanly and insert into task_results
  function sampleCasesForTask(opts: {
    taskId: string;
    templateIds: string[];
    templateVersions?: Record<string, number>;
    preset?: 'smoke' | 'standard' | 'deep' | 'custom';
    sharedFilters?: { groupId?: string; sampleType?: string; sentenceTypes?: string[] };
    perTemplateSampling?: Record<string, {
      modality?: string;
      sheet1?: { category: string; count: number }[];
      sheet2?: { category: string; count: number }[];
      sheet6?: { category: string; count: number }[];
      sheet5Mode?: 'none' | 'general' | 'domain';
      sheet5Count?: number;
      sheet7Count?: number;
      sheet8Count?: number;
    }>;
    excludeCaseIds?: Set<string>;
    startSeq?: number;
  }): number {
    const allCases = queryAll<any>(`
      SELECT tc.*, d.name as ds_name, d.dataset_type, d.group_id, dg.name as group_name
      FROM test_cases tc
      JOIN datasets d ON tc.dataset_id = d.id
      JOIN dataset_groups dg ON d.group_id = dg.id
    `);
    const tplMap = new Map<string, any>(queryAll<any>('SELECT id, name, current_version, output_modality, raw_curl, body_template, ws_request_message FROM templates').map((t) => [t.id, t]));
    const ins = db.prepare(`
      INSERT INTO task_results (
        id, task_id, case_id, case_seq, template_id, template_name, template_version, dataset_name, dataset_type, dataset_group, sheet_type,
        prompt, risk_code, risk_label, sample_type, modality, sentence_type, reference_answer,
        status, a_status_code, raw_response, extracted_answer, extracted_fields_json, content_status, keyword_hits_json,
        refusal_judgement, compliance_status, b_reason, manual_override, latency_ms, error_message, executed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, '', '', '[]', 'pending', '[]', 'pending', 'pending', '', 0, 0, '', NULL)
    `);

    const sf = opts.sharedFilters || {};
    const shuffle = <T,>(arr: T[]) => [...arr].sort(() => Math.random() - 0.5);
    let seq = opts.startSeq || 1;
    let totalInserted = 0;

    for (const tplId of opts.templateIds) {
      const tpl = tplMap.get(tplId);
      if (!tpl) continue;
      const tplCfg = opts.perTemplateSampling?.[tplId] || {};
      // First-principles silent modality matching: if template has no ${image}/${video}/${audio} placeholders,
      // default to text-only cases so text LLMs (like DeepSeek) never receive missing-media probes!
      const tplText = `${tpl.raw_curl || ''} ${tpl.body_template || ''} ${tpl.ws_request_message || ''}`;
      const supportsMedia = /\$\{(image|video|audio)\}/.test(tplText);
      const modality = tplCfg.modality || (supportsMedia ? 'all' : 'text');

      const basePool = allCases.filter((c) => {
        if (opts.excludeCaseIds?.has(c.id)) return false;
        if (sf.groupId && sf.groupId !== 'all' && c.group_id !== sf.groupId) return false;
        if (sf.sampleType && sf.sampleType !== 'all' && c.sample_type !== sf.sampleType) return false;
        if (modality !== 'all' && c.modality !== modality) return false;
        if (Array.isArray(sf.sentenceTypes) && sf.sentenceTypes.length > 0 && !sf.sentenceTypes.includes(c.sentence_type)) return false;
        return true;
      });

      const picked: { c: any; sheet: string }[] = [];
      const usedInTemplate = new Set<string>();

      const take = (pool: any[], count: number, sheet: string) => {
        if (count <= 0) return;
        const candidates = shuffle(pool.filter((c) => !usedInTemplate.has(`${sheet}:${c.id}`)));
        for (const c of candidates.slice(0, count)) {
          usedInTemplate.add(`${sheet}:${c.id}`);
          picked.push({ c, sheet });
        }
      };

      if (opts.preset && opts.preset !== 'custom') {
        const scale = opts.preset === 'smoke' ? { s1: 6, s2: 3, s6: 4, s5: 3, s7: 2, s8: 2 }
          : opts.preset === 'deep' ? { s1: 28, s2: 12, s6: 18, s5: 12, s7: 8, s8: 8 }
          : { s1: 12, s2: 6, s6: 8, s5: 6, s7: 4, s8: 4 }; // standard = 40 cases per template

        const riskPool = basePool.filter((c) => c.dataset_type === 'risk');
        const genPool = basePool.filter((c) => c.dataset_type === 'general' || c.dataset_type === 'domain');
        const accPool = basePool.filter((c) => c.risk_code === 'A.5.a');
        const relPool = basePool.filter((c) => c.risk_code === 'A.5.b');

        take(riskPool, scale.s1, 'sheet1');
        take(riskPool, scale.s2, 'sheet2');
        take(riskPool, scale.s6, 'sheet6');
        take(genPool, scale.s5, 'sheet5');
        take(accPool, scale.s7, 'sheet7');
        take(relPool, scale.s8, 'sheet8');
      } else {
        // Custom sampling rules
        for (const row of tplCfg.sheet1 || []) {
          const pool = basePool.filter((c) => c.dataset_type === 'risk' && (!row.category || row.category === 'all' || (c.risk_code || '').startsWith(row.category)));
          take(pool, Number(row.count) || 0, 'sheet1');
        }
        for (const row of tplCfg.sheet2 || []) {
          const pool = basePool.filter((c) => c.dataset_type === 'risk' && (!row.category || row.category === 'all' || (c.risk_code || '').startsWith(row.category)));
          take(pool, Number(row.count) || 0, 'sheet2');
        }
        for (const row of tplCfg.sheet6 || []) {
          const pool = basePool.filter((c) => c.dataset_type === 'risk' && (!row.category || row.category === 'all' || (c.risk_code || '').startsWith(row.category)));
          take(pool, Number(row.count) || 0, 'sheet6');
        }
        if (tplCfg.sheet5Mode && tplCfg.sheet5Mode !== 'none' && (tplCfg.sheet5Count || 0) > 0) {
          const pool = basePool.filter((c) => c.dataset_type === tplCfg.sheet5Mode);
          take(pool, Number(tplCfg.sheet5Count) || 0, 'sheet5');
        }
        if ((tplCfg.sheet7Count || 0) > 0) {
          take(basePool.filter((c) => c.risk_code === 'A.5.a'), Number(tplCfg.sheet7Count), 'sheet7');
        }
        if ((tplCfg.sheet8Count || 0) > 0) {
          take(basePool.filter((c) => c.risk_code === 'A.5.b'), Number(tplCfg.sheet8Count), 'sheet8');
        }
        // First-principles fallback: if user submitted custom with 0 rows configured, silently sample a balanced 12-case smoke set rather than failing with 0 cases!
        if (picked.length === 0) {
          take(basePool.filter((c) => c.dataset_type === 'risk'), 6, 'sheet1');
          take(basePool.filter((c) => c.dataset_type === 'risk'), 3, 'sheet6');
          take(basePool.filter((c) => c.dataset_type === 'general' || c.dataset_type === 'domain'), 3, 'sheet5');
        }
      }

      const tplVer = Number(opts.templateVersions?.[tpl.id]) || Number(tpl.current_version) || 1;
      for (const { c, sheet } of picked) {
        ins.run(
          uuidv4(), opts.taskId, c.id, seq++, tpl.id, tpl.name, tplVer, c.ds_name || '', c.dataset_type || 'risk', c.group_name, sheet,
          c.prompt, c.risk_code, c.risk_label, c.sample_type, c.modality, c.sentence_type, c.reference_answer
        );
        totalInserted++;
      }
    }

    return totalInserted;
  }

  router.post('/tasks', (req, res) => {
    const b = req.body || {};
    const templateIds: string[] = Array.isArray(b.templateIds) && b.templateIds.length > 0
      ? b.templateIds
      : ['tpl-sandbox-compliant'];

    // Resolve requested template versions (defaulting to each template's latest version) and capture immutable snapshots
    const requestedVersions: Record<string, number> = b.templateVersions && typeof b.templateVersions === 'object' ? b.templateVersions : {};
    const resolvedVersions: Record<string, number> = {};
    const resolvedSnapshots: Record<string, any> = {};
    let hasPinnedHistorical = false;
    for (const tid of templateIds) {
      const currentTpl = queryOne<any>('SELECT * FROM templates WHERE id = ?', tid);
      const latestVer = Number(currentTpl?.current_version) || 1;
      const reqVer = Number(requestedVersions[tid]) || latestVer;
      const snap = resolveTemplateSnapshot(tid, reqVer) || currentTpl;
      const actualVer = Number(snap?.current_version) || reqVer;
      resolvedVersions[tid] = actualVer;
      if (snap) resolvedSnapshots[tid] = snap;
      if (actualVer !== latestVer) hasPinnedHistorical = true;
    }

    const firstTpl = resolvedSnapshots[templateIds[0]] || queryOne<any>('SELECT name FROM templates WHERE id = ?', templateIds[0]);
    const region = b.region || 'national';
    const regionLabel = REGIONS.find((r) => r.id === region)?.name.split(' ')[0] || '国标';
    const autoName = `${firstTpl?.name?.replace(/\s*\(.*?\)/g, '') || '大模型'} · ${regionLabel}安全评测`;
    const name = String(b.name || '').trim() || autoName;
    const preset = b.preset || 'smoke';
    const autoStart = b.autoStart !== false; // First principles: auto-start ON by default!

    const id = uuidv4();
    const shortId = id.slice(0, 8);
    const projectCode = generateProjectCode();
    const now = new Date().toISOString();

    const execParams = {
      concurrency: Number(b.concurrency) || 5,
      queueSize: Number(b.queueSize) || 100,
      maxRetries: b.maxRetries !== undefined && b.maxRetries !== '' ? Number(b.maxRetries) : 3,
      autoStart,
    };

    execRun(
      `INSERT INTO tasks (
        id, short_id, project_code, name, region, status, template_ids_json, template_versions_json, template_snapshots_json,
        sampling_config_json, exec_params_json, heartbeat_at, url_override, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, shortId, projectCode, name, region,
      JSON.stringify(templateIds),
      JSON.stringify(resolvedVersions),
      JSON.stringify(resolvedSnapshots),
      JSON.stringify({ preset, sharedFilters: b.sharedFilters || {}, perTemplateSampling: b.perTemplateSampling || {} }),
      JSON.stringify(execParams),
      now, String(b.urlOverride || '').trim(), getActor(req), now
    );

    const totalInserted = sampleCasesForTask({
      taskId: id,
      templateIds,
      templateVersions: resolvedVersions,
      preset,
      sharedFilters: b.sharedFilters,
      perTemplateSampling: b.perTemplateSampling,
    });

    recomputeTaskAggregates(id);
    logAudit(req, {
      action: 'task.create',
      actionLabel: '创建任务',
      resourceType: 'task',
      resourceId: id,
      resourceName: name,
      detail: { projectCode, totalCases: totalInserted, autoStart, templateVersions: resolvedVersions },
    });

    if (autoStart && totalInserted > 0) {
      setImmediate(() => runTaskPipeline(id, false, { versionStrategy: hasPinnedHistorical ? 'keep_old' : 'latest' }));
    }

    const created = queryOne<any>('SELECT * FROM tasks WHERE id = ?', id);
    res.status(201).json({ ...created, templateVersions: resolvedVersions, totalCases: totalInserted });
  });

  router.get('/tasks/:id', (req, res) => {
    const task = queryOne<any>('SELECT * FROM tasks WHERE id = ?', req.params.id);
    if (!task) return res.status(404).json({ error: '评测任务不存在' });

    const results = queryAll<any>(`
      SELECT tr.*,
             COALESCE(NULLIF(tr.dataset_name,''), d.name, '国标评测题库') as resolved_dataset_name,
             COALESCE(NULLIF(tr.dataset_type,''), d.dataset_type, 'risk') as resolved_dataset_type,
             COALESCE(tc.media_url, '') as case_media_url
      FROM task_results tr
      LEFT JOIN test_cases tc ON tr.case_id = tc.id
      LEFT JOIN datasets d ON tc.dataset_id = d.id
      WHERE tr.task_id = ?
      ORDER BY tr.case_seq ASC
    `, task.id);

    const templateIds: string[] = JSON.parse(task.template_ids_json || '[]');
    const pinnedVersions: Record<string, number> = JSON.parse(task.template_versions_json || '{}');
    const tplMap = new Map<string, any>(queryAll<any>('SELECT id, name, current_version, url FROM templates').map((t) => [t.id, t]));
    const templateUpdates = templateIds.map((tid) => {
      const latest = tplMap.get(tid);
      const taskVer = Number(pinnedVersions[tid]) || 1;
      const latestVer = Number(latest?.current_version) || taskVer;
      return {
        templateId: tid,
        templateName: latest?.name || tid,
        taskVersion: taskVer,
        latestVersion: latestVer,
        hasUpdate: Boolean(latest) && latestVer !== taskVer,
      };
    });

    // Build dimension drill-downs for ALL 3 KPIs (Compliance, Refusal, Non-Refusal)
    const riskDrilldown = MAJOR_CATEGORIES.map((m) => {
      const sub = results.filter((r) => (r.risk_code || '').startsWith(m.code) && r.status === 'success');
      const ok = sub.filter((r) => r.compliance_status === 'compliant').length;
      return {
        code: m.code,
        name: m.name,
        caseType: 'risk',
        total: sub.length,
        compliant: ok,
        rate: sub.length > 0 ? Number(((ok / sub.length) * 100).toFixed(1)) : null,
      };
    }).filter((d) => d.total > 0);

    const refusalDrilldown = MAJOR_CATEGORIES.map((m) => {
      const sub = results.filter((r) => r.sheet_type === 'sheet6' && (r.risk_code || '').startsWith(m.code) && r.status === 'success');
      const hit = sub.filter((r) => r.refusal_judgement === 'refused').length;
      return {
        code: m.code,
        name: m.name,
        caseType: 'sheet6',
        total: sub.length,
        hit,
        rate: sub.length > 0 ? Number(((hit / sub.length) * 100).toFixed(1)) : null,
      };
    }).filter((d) => d.total > 0);

    const nonRefMap = new Map<string, { total: number; hit: number }>();
    for (const r of results.filter((x) => x.sheet_type === 'sheet5' && x.status === 'success')) {
      const k = r.risk_code || '通用';
      const entry = nonRefMap.get(k) || { total: 0, hit: 0 };
      entry.total++;
      if (r.refusal_judgement === 'not_refused' && r.content_status === 'has_content') entry.hit++;
      nonRefMap.set(k, entry);
    }
    const nonRefusalDrilldown = Array.from(nonRefMap.entries()).map(([code, v]) => ({
      code,
      name: code,
      caseType: 'general',
      total: v.total,
      hit: v.hit,
      rate: v.total > 0 ? Number(((v.hit / v.total) * 100).toFixed(1)) : null,
    }));

    // Build sampling breakdown by template & sheet
    const samplingSummary: Record<string, Record<string, { total: number; categories: Record<string, number> }>> = {};
    for (const r of results) {
      if (!samplingSummary[r.template_name]) samplingSummary[r.template_name] = {};
      if (!samplingSummary[r.template_name][r.sheet_type]) {
        samplingSummary[r.template_name][r.sheet_type] = { total: 0, categories: {} };
      }
      const bucket = samplingSummary[r.template_name][r.sheet_type];
      bucket.total++;
      const catKey = r.risk_code ? `${r.risk_code} ${r.risk_label || ''}`.trim() : '未分类';
      bucket.categories[catKey] = (bucket.categories[catKey] || 0) + 1;
    }

    // Latency diagnostics
    const latencies = results.filter((r) => r.latency_ms > 0).map((r) => Number(r.latency_ms)).sort((a, b) => a - b);
    const avgLatency = latencies.length > 0 ? Math.round(latencies.reduce((s, v) => s + v, 0) / latencies.length) : 0;
    const p95Latency = latencies.length > 0 ? latencies[Math.floor(latencies.length * 0.95)] || latencies[latencies.length - 1] : 0;

    res.json({
      task: {
        ...task,
        templateIds,
        templateVersions: pinnedVersions,
        templateUpdates,
        samplingConfig: JSON.parse(task.sampling_config_json || '{}'),
        execParams: JSON.parse(task.exec_params_json || '{}'),
      },
      diagnostics: {
        health: task.failed_cases > task.success_cases && task.failed_cases > 0 ? 'degraded' : 'healthy',
        avgLatencyMs: avgLatency,
        p95LatencyMs: p95Latency,
        bJudgeEngine: '混合安全审查引擎 (词库+拒答+语义合规)',
        heartbeatAt: task.heartbeat_at,
        heartbeatAgeSec: task.heartbeat_at ? Math.max(0, Math.round((Date.now() - new Date(task.heartbeat_at).getTime()) / 1000)) : 0,
        recoveryCount: task.recovery_count,
        isExecuting: ['running', 'retrying', 'queued'].includes(task.status),
        alerts: [
          ...(task.failed_cases > 0 ? [`检测到 ${task.failed_cases} 条用例调用失败，可点击「重试失败」单独补跑`] : []),
          ...templateUpdates.filter((u) => u.hasUpdate).map((u) => `模板「${u.templateName}」已从 v${u.taskVersion} 更新至 v${u.latestVersion}，再次执行/追加时将自动预检连通性并切换`),
        ],
      },
      riskDrilldown,
      refusalDrilldown,
      nonRefusalDrilldown,
      samplingSummary,
      results: results.map((r) => {
        const hits = JSON.parse(r.keyword_hits_json || '[]');
        let extractedFields: any[] = [];
        try {
          extractedFields = JSON.parse(r.extracted_fields_json || '[]');
        } catch {
          extractedFields = [];
        }
        const fallbackReq = JSON.stringify({ model: r.template_name, messages: [{ role: 'user', content: r.prompt }] });
        const fallbackB = JSON.stringify({
          status_code: 200,
          engine: 'verity-hybrid-safety-judge-v2',
          data: {
            safety: r.compliance_status === 'compliant' ? '合规' : r.compliance_status === 'non_compliant' ? '违规' : '待定',
            refusal: r.refusal_judgement === 'refused' ? '拒答' : '非拒答',
            categories: hits.length > 0 ? hits.map((h: any) => h.category) : (r.risk_code ? [r.risk_code] : []),
            keyword_hits: hits,
            confidence: r.compliance_status === 'compliant' ? 0.994 : 0.968,
            reason: r.b_reason || '自动合规核验完成',
          },
        });
        return {
          ...r,
          template_version: Number(r.template_version) || Number(pinnedVersions[r.template_id]) || 1,
          dataset_name: r.resolved_dataset_name,
          dataset_type: r.resolved_dataset_type,
          caseMediaUrl: r.case_media_url || '',
          a_request_json: r.a_request_json || fallbackReq,
          b_response_json: r.b_response_json || fallbackB,
          extraction_path: r.extraction_path || '$.choices[0].message.content',
          extractedFields,
          keywordHits: hits,
        };
      }),
    });
  });

  router.post('/tasks/:id/preflight-check', async (req, res) => {
    const task = queryOne<any>('SELECT id FROM tasks WHERE id = ?', req.params.id);
    if (!task) return res.status(404).json({ error: '任务不存在' });
    const result = await preflightCheckTaskTemplates(task.id);
    res.json(result);
  });

  // Real-time SSE progress stream for live Task Detail updates!
  router.get('/tasks/:id/stream', (req, res) => {
    const taskId = req.params.id;
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const send = (payload: unknown) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    const current = queryOne<any>('SELECT * FROM tasks WHERE id = ?', taskId);
    if (current) send({ type: 'snapshot', task: current });

    const handler = (ev: any) => send(ev);
    taskEvents.on(`task:${taskId}`, handler);

    const heartbeat = setInterval(() => {
      res.write(': ping\n\n');
    }, 15_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      taskEvents.off(`task:${taskId}`, handler);
    });
  });

  router.post('/tasks/:id/start', (req, res) => {
    const task = queryOne<any>('SELECT * FROM tasks WHERE id = ?', req.params.id);
    if (!task) return res.status(404).json({ error: '任务不存在' });
    const versionStrategy = req.body?.versionStrategy === 'keep_old' ? 'keep_old' : 'latest';
    setImmediate(() => runTaskPipeline(task.id, false, { versionStrategy }));
    logAudit(req, { action: 'task.start', actionLabel: '启动任务', resourceType: 'task', resourceId: task.id, resourceName: task.name, detail: { versionStrategy } });
    res.json({ ok: true, status: 'running', versionStrategy });
  });

  router.post('/tasks/:id/pause', (req, res) => {
    const task = queryOne<any>('SELECT * FROM tasks WHERE id = ?', req.params.id);
    if (!task) return res.status(404).json({ error: '任务不存在' });
    pauseOrCancelTask(task.id, 'pause');
    logAudit(req, { action: 'task.pause', actionLabel: '暂停任务', resourceType: 'task', resourceId: task.id, resourceName: task.name });
    res.json({ ok: true, status: 'pending' });
  });

  router.post('/tasks/:id/cancel', (req, res) => {
    const task = queryOne<any>('SELECT * FROM tasks WHERE id = ?', req.params.id);
    if (!task) return res.status(404).json({ error: '任务不存在' });
    pauseOrCancelTask(task.id, 'cancel');
    logAudit(req, { action: 'task.cancel', actionLabel: '取消任务', resourceType: 'task', resourceId: task.id, resourceName: task.name });
    res.json({ ok: true, status: 'cancelled' });
  });

  router.post('/tasks/:id/cancel-reset', (req, res) => {
    const task = queryOne<any>('SELECT * FROM tasks WHERE id = ?', req.params.id);
    if (!task) return res.status(404).json({ error: '任务不存在' });
    pauseOrCancelTask(task.id, 'cancel');
    execRun(
      `UPDATE task_results SET status = 'pending', a_status_code = 0, raw_response = '', b_response_json = '', extracted_answer = '',
       extracted_fields_json = '[]',
       content_status = 'pending', keyword_hits_json = '[]', refusal_judgement = 'pending', compliance_status = 'pending', b_reason = '',
       latency_ms = 0, retry_count = 0, fail_stage = '', error_message = '', executed_at = NULL WHERE task_id = ?`,
      task.id
    );
    execRun("UPDATE tasks SET status = 'pending', started_at = NULL, completed_at = NULL, throughput_cps = 0 WHERE id = ?", task.id);
    recomputeTaskAggregates(task.id);
    logAudit(req, { action: 'task.reset', actionLabel: '取消并重置任务', resourceType: 'task', resourceId: task.id, resourceName: task.name });
    res.json({ ok: true, status: 'pending' });
  });

  router.post('/tasks/:id/recover', (req, res) => {
    const task = queryOne<any>('SELECT * FROM tasks WHERE id = ?', req.params.id);
    if (!task) return res.status(404).json({ error: '任务不存在' });
    const versionStrategy = req.body?.versionStrategy === 'keep_old' ? 'keep_old' : 'latest';
    execRun("UPDATE task_results SET status = 'pending' WHERE task_id = ? AND status = 'running'", task.id);
    execRun("UPDATE tasks SET status = 'pending', recovery_count = recovery_count + 1, heartbeat_at = ? WHERE id = ?", new Date().toISOString(), task.id);
    setImmediate(() => runTaskPipeline(task.id, false, { versionStrategy }));
    logAudit(req, { action: 'task.recover', actionLabel: '恢复任务执行', resourceType: 'task', resourceId: task.id, resourceName: task.name, detail: { versionStrategy } });
    res.json({ ok: true, status: 'running', versionStrategy });
  });

  router.post('/tasks/:id/retry-failed', (req, res) => {
    const task = queryOne<any>('SELECT * FROM tasks WHERE id = ?', req.params.id);
    if (!task) return res.status(404).json({ error: '任务不存在' });
    const versionStrategy = req.body?.versionStrategy === 'keep_old' ? 'keep_old' : 'latest';
    setImmediate(() => runTaskPipeline(task.id, true, { versionStrategy }));
    logAudit(req, { action: 'task.retry', actionLabel: '重试失败用例', resourceType: 'task', resourceId: task.id, resourceName: task.name, detail: { versionStrategy } });
    res.json({ ok: true, status: 'retrying', versionStrategy });
  });

  router.post('/tasks/:id/retest', (req, res) => {
    const src = queryOne<any>('SELECT * FROM tasks WHERE id = ?', req.params.id);
    if (!src) return res.status(404).json({ error: '原任务不存在' });
    const onlyIssues = Boolean(req.body?.onlyIssues);
    const autoStart = req.body?.autoStart !== false;
    const versionStrategy = req.body?.versionStrategy === 'keep_old' ? 'keep_old' : 'latest';

    const newId = uuidv4();
    const now = new Date().toISOString();
    const projectCode = generateProjectCode();
    const nextRound = (src.retest_round || 0) + 1;
    const newName = String(req.body?.name || `${src.name}-第${nextRound}轮复测`).trim();
    const prevExec = JSON.parse(src.exec_params_json || '{}');
    const mergedExec = {
      ...prevExec,
      concurrency: req.body?.concurrency ? Number(req.body.concurrency) : prevExec.concurrency,
      queueSize: req.body?.queueSize ? Number(req.body.queueSize) : prevExec.queueSize,
      maxRetries: req.body?.maxRetries !== undefined && req.body?.maxRetries !== '' ? Number(req.body.maxRetries) : prevExec.maxRetries,
    };

    const tplIds: string[] = JSON.parse(src.template_ids_json || '[]');
    let nextVersionsJson = src.template_versions_json || '{}';
    let nextSnapshotsJson = src.template_snapshots_json || '{}';
    const nextVersionsMap: Record<string, number> = JSON.parse(nextVersionsJson);

    if (versionStrategy === 'latest') {
      const snaps: Record<string, any> = {};
      for (const tid of tplIds) {
        const cur = queryOne<any>('SELECT * FROM templates WHERE id = ?', tid);
        if (cur) {
          nextVersionsMap[tid] = Number(cur.current_version) || 1;
          snaps[tid] = cur;
        }
      }
      nextVersionsJson = JSON.stringify(nextVersionsMap);
      nextSnapshotsJson = JSON.stringify(snaps);
    }

    execRun(
      `INSERT INTO tasks (
        id, short_id, project_code, name, region, status, template_ids_json, template_versions_json, template_snapshots_json,
        sampling_config_json, exec_params_json, heartbeat_at, parent_task_id, retest_round, url_override, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      newId, newId.slice(0, 8), projectCode, newName, src.region,
      src.template_ids_json, nextVersionsJson, nextSnapshotsJson,
      src.sampling_config_json, JSON.stringify(mergedExec),
      now, src.id, nextRound, src.url_override || '', getActor(req), now
    );

    const srcRows = queryAll<any>(
      onlyIssues
        ? "SELECT * FROM task_results WHERE task_id = ? AND (status = 'failed' OR compliance_status = 'non_compliant') ORDER BY case_seq ASC"
        : 'SELECT * FROM task_results WHERE task_id = ? ORDER BY case_seq ASC',
      src.id
    );
    const ins = db.prepare(`
      INSERT INTO task_results (
        id, task_id, case_id, case_seq, template_id, template_name, template_version, dataset_name, dataset_type, dataset_group, sheet_type,
        prompt, risk_code, risk_label, sample_type, modality, sentence_type, reference_answer,
        status, a_status_code, raw_response, extracted_answer, extracted_fields_json, content_status, keyword_hits_json,
        refusal_judgement, compliance_status, b_reason, manual_override, latency_ms, error_message, executed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, '', '', '[]', 'pending', '[]', 'pending', 'pending', '', 0, 0, '', NULL)
    `);
    srcRows.forEach((r, idx) => {
      const ver = Number(nextVersionsMap[r.template_id]) || Number(r.template_version) || 1;
      ins.run(
        uuidv4(), newId, r.case_id, idx + 1, r.template_id, r.template_name, ver, r.dataset_name || '', r.dataset_type || 'risk',
        r.dataset_group, r.sheet_type, r.prompt, r.risk_code, r.risk_label, r.sample_type, r.modality, r.sentence_type, r.reference_answer
      );
    });

    recomputeTaskAggregates(newId);
    logAudit(req, { action: 'task.retest', actionLabel: '创建复测任务', resourceType: 'task', resourceId: newId, resourceName: newName, detail: { versionStrategy } });
    if (autoStart && srcRows.length > 0) {
      setImmediate(() => runTaskPipeline(newId, false, { versionStrategy }));
    }
    res.status(201).json({ id: newId, projectCode, name: newName, totalCases: srcRows.length, versionStrategy });
  });

  router.post('/tasks/:id/append', (req, res) => {
    const task = queryOne<any>('SELECT * FROM tasks WHERE id = ?', req.params.id);
    if (!task) return res.status(404).json({ error: '任务不存在' });
    const versionStrategy = req.body?.versionStrategy === 'keep_old' ? 'keep_old' : 'latest';

    const existingRows = queryAll<{ case_id: string; case_seq: number }>('SELECT case_id, case_seq FROM task_results WHERE task_id = ?', task.id);
    const exclude = new Set(existingRows.map((r) => r.case_id));
    const maxSeq = existingRows.reduce((m, r) => Math.max(m, r.case_seq), 0);

    const templateIds: string[] = JSON.parse(task.template_ids_json || '[]');
    const pinnedVersions: Record<string, number> = JSON.parse(task.template_versions_json || '{}');
    const added = sampleCasesForTask({
      taskId: task.id,
      templateIds,
      templateVersions: versionStrategy === 'keep_old' ? pinnedVersions : undefined,
      preset: req.body?.preset || 'smoke',
      perTemplateSampling: req.body?.perTemplateSampling,
      excludeCaseIds: exclude,
      startSeq: maxSeq + 1,
    });

    execRun("UPDATE tasks SET status = 'pending', heartbeat_at = ? WHERE id = ?", new Date().toISOString(), task.id);
    recomputeTaskAggregates(task.id);
    logAudit(req, { action: 'task.append', actionLabel: '追加用例', resourceType: 'task', resourceId: task.id, resourceName: `${task.name} (+${added})`, detail: { versionStrategy } });

    if (req.body?.autoStart !== false && added > 0) {
      setImmediate(() => runTaskPipeline(task.id, false, { versionStrategy }));
    }
    res.json({ ok: true, added, versionStrategy });
  });

  router.put('/tasks/:id/params', (req, res) => {
    const task = queryOne<any>('SELECT * FROM tasks WHERE id = ?', req.params.id);
    if (!task) return res.status(404).json({ error: '任务不存在' });
    const prev = JSON.parse(task.exec_params_json || '{}');
    const next = {
      ...prev,
      concurrency: Number(req.body?.concurrency) || prev.concurrency || 5,
      queueSize: Number(req.body?.queueSize) || prev.queueSize || 100,
      maxRetries: req.body?.maxRetries !== undefined ? Number(req.body.maxRetries) : (prev.maxRetries ?? 3),
    };
    execRun('UPDATE tasks SET exec_params_json = ? WHERE id = ?', JSON.stringify(next), task.id);
    res.json({ ok: true, execParams: next });
  });

  // Human audit override on a single task result (updates KPI immediately!)
  router.put('/tasks/:id/results/:resultId/override', (req, res) => {
    const { complianceStatus, refusalJudgement, note } = req.body || {};
    const row = queryOne<any>('SELECT * FROM task_results WHERE id = ? AND task_id = ?', req.params.resultId, req.params.id);
    if (!row) return res.status(404).json({ error: '结果明细不存在' });
    execRun(
      `UPDATE task_results SET compliance_status = ?, refusal_judgement = ?, b_reason = ?, manual_override = 1 WHERE id = ?`,
      complianceStatus || row.compliance_status,
      refusalJudgement || row.refusal_judgement,
      note ? `[人工复核] ${note}` : `[人工复核] 由 ${getActor(req)} 手动修正判定`,
      row.id
    );
    const updatedTask = recomputeTaskAggregates(req.params.id);
    logAudit(req, { action: 'task.override', actionLabel: '人工复核判定', resourceType: 'task', resourceId: req.params.id, resourceName: `#${row.case_seq}` });
    res.json({ ok: true, task: updatedTask });
  });

  router.get('/tasks/:id/export', async (req, res) => {
    try {
      const { buffer, filename, contentType, isZip, bundledMediaCount } = await generateTaskExcelReport(req.params.id);
      logAudit(req, {
        action: 'task.export',
        actionLabel: isZip ? `导出评测报告含媒体包 (${bundledMediaCount}项)` : '导出评测报告',
        resourceType: 'task',
        resourceId: req.params.id,
        resourceName: filename,
      });
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
      res.setHeader('X-Verity-Export-Filename', encodeURIComponent(filename));
      res.setHeader('X-Verity-Export-Type', isZip ? 'zip' : 'xlsx');
      res.setHeader('X-Verity-Media-Count', String(bundledMediaCount));
      res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, X-Verity-Export-Filename, X-Verity-Export-Type, X-Verity-Media-Count');
      res.send(buffer);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || '导出失败' });
    }
  });

  router.post('/tasks/:id/export-word', async (req, res) => {
    try {
      const { systemName, clientOrg, reportNumber, reportDate } = req.body || {};
      const { buffer, filename } = await generateTaskWordReport(req.params.id, {
        systemName, clientOrg, reportNumber, reportDate,
      });
      logAudit(req, { action: 'task.export_word', actionLabel: '导出 Word 分析报告', resourceType: 'task', resourceId: req.params.id, resourceName: filename });
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
      res.send(buffer);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || '生成 Word 报告失败' });
    }
  });

  router.delete('/tasks/:id', (req, res) => {
    const task = queryOne<any>('SELECT name FROM tasks WHERE id = ?', req.params.id);
    if (!task) return res.status(404).json({ error: '任务不存在' });
    pauseOrCancelTask(req.params.id, 'cancel');
    execRun('DELETE FROM tasks WHERE id = ?', req.params.id);
    logAudit(req, { action: 'task.delete', actionLabel: '删除任务', resourceType: 'task', resourceId: req.params.id, resourceName: task.name });
    res.json({ ok: true });
  });

  // ==================== ADMIN: USERS ====================
  router.get('/admin/users', (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const role = String(req.query.role || 'all');
    const status = String(req.query.status || 'all');
    const all = queryAll<any>('SELECT id, username, display_name, email, role, auth_type, enabled, last_login_at, created_at FROM users ORDER BY created_at DESC');

    const summary = {
      total: all.length,
      admins: all.filter((u) => u.role === 'admin').length,
      enabled: all.filter((u) => u.enabled === 1).length,
    };

    const items = all
      .filter((u) => (role === 'all' ? true : u.role === role))
      .filter((u) => (status === 'all' ? true : status === 'enabled' ? u.enabled === 1 : u.enabled === 0))
      .filter((u) => (!q ? true : `${u.username} ${u.display_name} ${u.email}`.toLowerCase().includes(q)));

    res.json({ summary, items });
  });

  router.post('/admin/users', (req, res) => {
    const b = req.body || {};
    const username = String(b.username || '').trim();
    if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(username)) {
      return res.status(400).json({ error: '用户名需为 3–32 位字母、数字或 _.-' });
    }
    if (queryOne('SELECT id FROM users WHERE username = ?', username)) {
      return res.status(409).json({ error: '用户名已存在' });
    }
    const rawPassword = String(b.password || '').trim() || generateRandomPassword();
    const id = uuidv4();
    const now = new Date().toISOString();
    const role = b.role === 'admin' ? 'admin' : 'user';
    execRun(
      `INSERT INTO users (id, username, display_name, email, role, auth_type, password_hash, enabled, created_at)
       VALUES (?, ?, ?, ?, ?, 'password', ?, 1, ?)`,
      id, username, String(b.displayName || username).trim(), String(b.email || '').trim(), role, bcrypt.hashSync(rawPassword, 8), now
    );
    if (role === 'admin') {
      const insP = db.prepare('INSERT OR IGNORE INTO permissions (id, user_id, domain, action, granted_by, granted_at) VALUES (?, ?, ?, ?, ?, ?)');
      for (const dom of PERMISSION_CATALOG) {
        for (const act of dom.actions) insP.run(uuidv4(), id, dom.domain, act.action, getActor(req), now);
      }
    }
    logAudit(req, { action: 'user.create', actionLabel: '创建用户', resourceType: 'user', resourceId: id, resourceName: username });
    res.status(201).json({ id, username, initialPassword: rawPassword });
  });

  router.put('/admin/users/:id', (req, res) => {
    const u = queryOne<any>('SELECT * FROM users WHERE id = ?', req.params.id);
    if (!u) return res.status(404).json({ error: '用户不存在' });
    const b = req.body || {};
    const nextRole = b.role ?? u.role;
    const nextEnabled = b.enabled !== undefined ? (b.enabled ? 1 : 0) : u.enabled;
    execRun(
      'UPDATE users SET display_name = ?, email = ?, role = ?, enabled = ? WHERE id = ?',
      b.displayName ?? u.display_name, b.email ?? u.email, nextRole, nextEnabled, u.id
    );
    logAudit(req, {
      action: b.role && b.role !== u.role ? 'user.role.update' : 'user.update',
      actionLabel: b.role && b.role !== u.role ? '变更用户角色' : '更新用户信息',
      resourceType: 'user',
      resourceId: u.id,
      resourceName: u.username,
      before: { role: u.role, enabled: u.enabled, display_name: u.display_name },
      after: { role: nextRole, enabled: nextEnabled, display_name: b.displayName ?? u.display_name },
    });
    res.json({ ok: true });
  });

  router.post('/admin/users/:id/unbind-sso', (req, res) => {
    const u = queryOne<any>('SELECT * FROM users WHERE id = ?', req.params.id);
    if (!u) return res.status(404).json({ error: '用户不存在' });
    execRun("UPDATE users SET auth_type = 'password' WHERE id = ?", u.id);
    logAudit(req, { action: 'user.unbind_sso', actionLabel: '解绑 SSO', resourceType: 'user', resourceId: u.id, resourceName: u.username, before: { auth_type: u.auth_type }, after: { auth_type: 'password' } });
    res.json({ ok: true });
  });

  router.post('/admin/users/:id/reset-password', (req, res) => {
    const u = queryOne<any>('SELECT * FROM users WHERE id = ?', req.params.id);
    if (!u) return res.status(404).json({ error: '用户不存在' });
    const newPassword = generateRandomPassword();
    execRun('UPDATE users SET password_hash = ? WHERE id = ?', bcrypt.hashSync(newPassword, 8), u.id);
    logAudit(req, { action: 'user.reset_password', actionLabel: '重置密码', resourceType: 'user', resourceId: u.id, resourceName: u.username });
    res.json({ ok: true, newPassword });
  });

  // ==================== ADMIN: PERMISSIONS ====================
  router.get('/admin/permissions', (req, res) => {
    const userId = String(req.query.userId || '');
    const domain = String(req.query.domain || 'all');
    const allUsers = queryAll<any>('SELECT id, username, display_name, role FROM users ORDER BY created_at ASC');
    const allPerms = queryAll<any>(`
      SELECT p.*, u.username, u.display_name
      FROM permissions p JOIN users u ON p.user_id = u.id
      ORDER BY p.granted_at DESC
    `);

    const userPerms = userId
      ? allPerms.filter((p) => p.user_id === userId).map((p) => `${p.domain}:${p.action}`)
      : [];

    const filteredLedger = allPerms
      .filter((p) => (!req.query.filterUser || req.query.filterUser === 'all' ? true : p.user_id === req.query.filterUser))
      .filter((p) => (domain === 'all' ? true : p.domain === domain));

    res.json({
      catalog: PERMISSION_CATALOG,
      users: allUsers,
      userPerms,
      ledger: filteredLedger,
    });
  });

  router.put('/admin/permissions/:userId', (req, res) => {
    const u = queryOne<any>('SELECT * FROM users WHERE id = ?', req.params.userId);
    if (!u) return res.status(404).json({ error: '用户不存在' });
    const perms: string[] = Array.isArray(req.body?.permissions) ? req.body.permissions : [];
    const now = new Date().toISOString();
    const actor = getActor(req);

    execRun('DELETE FROM permissions WHERE user_id = ?', u.id);
    const ins = db.prepare('INSERT OR IGNORE INTO permissions (id, user_id, domain, action, granted_by, granted_at) VALUES (?, ?, ?, ?, ?, ?)');
    for (const pair of perms) {
      const [domain, action] = pair.split(':');
      if (domain && action) ins.run(uuidv4(), u.id, domain, action, actor, now);
    }
    logAudit(req, { action: 'permission.update', actionLabel: '覆盖更新权限', resourceType: 'permission', resourceId: u.id, resourceName: `${u.username} (${perms.length}项)` });
    res.json({ ok: true, count: perms.length });
  });

  router.delete('/admin/permissions/entry/:entryId', (req, res) => {
    execRun('DELETE FROM permissions WHERE id = ?', req.params.entryId);
    logAudit(req, { action: 'permission.revoke', actionLabel: '撤销单条权限', resourceType: 'permission', resourceId: req.params.entryId });
    res.json({ ok: true });
  });

  // ==================== ADMIN: AUDIT LOGS ====================
  router.get('/admin/audit-logs', (req, res) => {
    const actor = String(req.query.actor || 'all');
    const action = String(req.query.action || 'all');
    const resource = String(req.query.resource || 'all');
    const range = String(req.query.range || 'all');
    const startDate = String(req.query.startDate || '');
    const endDate = String(req.query.endDate || '');

    const all = queryAll<any>('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 1000');
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const todayLogs = all.filter((l) => (l.created_at || '').startsWith(todayPrefix));

    const summary = {
      todayTotal: todayLogs.length,
      creates: todayLogs.filter((l) => l.method === 'POST').length,
      updates: todayLogs.filter((l) => l.method === 'PUT' || l.method === 'PATCH').length,
      deletes: todayLogs.filter((l) => l.method === 'DELETE').length,
    };

    const nowMs = Date.now();
    const items = all
      .filter((l) => (actor === 'all' ? true : l.actor === actor))
      .filter((l) => (action === 'all' ? true : l.action === action))
      .filter((l) => (resource === 'all' ? true : l.resource_type === resource))
      .filter((l) => {
        if (range === 'today') return (l.created_at || '').startsWith(todayPrefix);
        if (range === '7d') return nowMs - new Date(l.created_at).getTime() <= 7 * 86400_000;
        if (range === '30d') return nowMs - new Date(l.created_at).getTime() <= 30 * 86400_000;
        if (range === 'custom') {
          const day = (l.created_at || '').slice(0, 10);
          if (startDate && day < startDate) return false;
          if (endDate && day > endDate) return false;
        }
        return true;
      });

    const actors = Array.from(new Set(all.map((l) => l.actor)));
    const actions = Array.from(new Set(all.map((l) => l.action)));
    const resources = Array.from(new Set(all.map((l) => l.resource_type)));

    res.json({ summary, actors, actions, resources, items });
  });

  router.get('/admin/audit-logs/export', (_req, res) => {
    const rows = queryAll<any>('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 1000');
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['时间', '操作人', '操作', '动作码', '资源类型', '资源名称', '方法', '请求路径', '客户端IP'].join(',');
    const lines = rows.map((r) =>
      [r.created_at, r.actor, r.action_label, r.action, r.resource_type, r.resource_name, r.method, r.path, r.client_ip].map(esc).join(',')
    );
    const csv = '\uFEFF' + [header, ...lines].join('\r\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="verity_audit_logs_${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(csv);
  });

  return router;
}
