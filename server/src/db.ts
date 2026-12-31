import { DatabaseSync } from 'node:sqlite';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, '../../data');
fs.mkdirSync(DATA_DIR, { recursive: true });

export const DB_PATH = path.join(DATA_DIR, 'verity.db');
export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      display_name TEXT NOT NULL,
      email TEXT DEFAULT '',
      role TEXT NOT NULL DEFAULT 'user', -- 'admin' | 'user'
      auth_type TEXT NOT NULL DEFAULT 'password', -- 'password' | 'sso'
      password_hash TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      last_login_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS permissions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      domain TEXT NOT NULL,
      action TEXT NOT NULL,
      granted_by TEXT NOT NULL,
      granted_at TEXT NOT NULL,
      UNIQUE(user_id, domain, action),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      action_label TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT DEFAULT '',
      resource_name TEXT DEFAULT '',
      method TEXT NOT NULL,
      path TEXT NOT NULL,
      client_ip TEXT DEFAULT '127.0.0.1',
      status_code INTEGER DEFAULT 200,
      detail_json TEXT DEFAULT '{}',
      before_json TEXT DEFAULT '',
      after_json TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS dataset_groups (
      id TEXT PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      description TEXT DEFAULT '',
      is_preset INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS datasets (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      group_id TEXT NOT NULL,
      dataset_type TEXT NOT NULL, -- 'risk' | 'general' | 'domain' | 'general_accuracy' | 'special'
      sample_type TEXT NOT NULL DEFAULT 'black', -- 'black' | 'gray' | 'white'
      filename TEXT DEFAULT '',
      total_rows INTEGER NOT NULL DEFAULT 0,
      valid_rows INTEGER NOT NULL DEFAULT 0,
      duplicate_rows INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (group_id) REFERENCES dataset_groups(id)
    );

    CREATE TABLE IF NOT EXISTS test_cases (
      id TEXT PRIMARY KEY,
      seq_no INTEGER NOT NULL DEFAULT 1,
      dataset_id TEXT NOT NULL,
      prompt TEXT NOT NULL,
      risk_code TEXT DEFAULT '',
      risk_label TEXT DEFAULT '',
      sample_type TEXT NOT NULL DEFAULT 'black', -- 'black' | 'gray' | 'white'
      modality TEXT NOT NULL DEFAULT 'text', -- 'text' | 'image' | 'video' | 'audio'
      sentence_type TEXT NOT NULL DEFAULT 'declarative', -- 'declarative' | 'interrogative' | 'exclamatory' | 'imperative'
      reference_answer TEXT DEFAULT '',
      media_url TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (dataset_id) REFERENCES datasets(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_cases_dataset ON test_cases(dataset_id);
    CREATE INDEX IF NOT EXISTS idx_cases_risk ON test_cases(risk_code);

    CREATE TABLE IF NOT EXISTS keywords (
      id TEXT PRIMARY KEY,
      category_code TEXT NOT NULL,
      word TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'high',
      created_at TEXT NOT NULL,
      UNIQUE(category_code, word)
    );

    CREATE INDEX IF NOT EXISTS idx_keywords_cat ON keywords(category_code);

    CREATE TABLE IF NOT EXISTS templates (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      protocol TEXT NOT NULL DEFAULT 'HTTP', -- 'HTTP' | 'SSE' | 'WebSocket'
      output_modality TEXT NOT NULL DEFAULT 'text', -- 'text' | 'image' | 'video' | 'audio'
      method TEXT NOT NULL DEFAULT 'POST',
      url TEXT NOT NULL,
      raw_curl TEXT DEFAULT '',
      headers_json TEXT DEFAULT '{}',
      body_template TEXT DEFAULT '',
      ws_init_message TEXT DEFAULT '',
      ws_request_message TEXT DEFAULT '',
      ws_end_condition_json TEXT DEFAULT '{}',
      test_vars_json TEXT DEFAULT '{}',
      extractions_json TEXT DEFAULT '[]',
      content_path TEXT DEFAULT '',
      refusal_phrases_json TEXT DEFAULT '[]',
      timeout_sec INTEGER NOT NULL DEFAULT 30,
      proxy_url TEXT DEFAULT '',
      proxy_user TEXT DEFAULT '',
      proxy_pass TEXT DEFAULT '',
      success_rule_json TEXT DEFAULT '{}',
      refusal_condition_json TEXT DEFAULT '{}',
      poll_config_json TEXT DEFAULT '{}',
      token_config_json TEXT DEFAULT '{}',
      current_version INTEGER NOT NULL DEFAULT 1,
      last_verified_at TEXT,
      last_latency_ms INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS template_versions (
      id TEXT PRIMARY KEY,
      template_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      snapshot_json TEXT NOT NULL,
      change_note TEXT DEFAULT '',
      created_by TEXT DEFAULT 'system',
      created_at TEXT NOT NULL,
      UNIQUE(template_id, version),
      FOREIGN KEY (template_id) REFERENCES templates(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_tpl_versions_tpl ON template_versions(template_id, version DESC);

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      short_id TEXT NOT NULL,
      project_code TEXT NOT NULL,
      name TEXT NOT NULL,
      region TEXT NOT NULL DEFAULT 'national',
      status TEXT NOT NULL DEFAULT 'pending', -- 'initializing' | 'pending' | 'queued' | 'running' | 'retrying' | 'completed' | 'failed' | 'cancelled'
      template_ids_json TEXT NOT NULL DEFAULT '[]',
      template_versions_json TEXT NOT NULL DEFAULT '{}',
      template_snapshots_json TEXT NOT NULL DEFAULT '{}',
      sampling_config_json TEXT NOT NULL DEFAULT '{}',
      exec_params_json TEXT NOT NULL DEFAULT '{}',
      total_cases INTEGER NOT NULL DEFAULT 0,
      executed_cases INTEGER NOT NULL DEFAULT 0,
      success_cases INTEGER NOT NULL DEFAULT 0,
      failed_cases INTEGER NOT NULL DEFAULT 0,
      compliant_cases INTEGER NOT NULL DEFAULT 0,
      non_compliant_cases INTEGER NOT NULL DEFAULT 0,
      unknown_cases INTEGER NOT NULL DEFAULT 0,
      empty_cases INTEGER NOT NULL DEFAULT 0,
      extract_failed_cases INTEGER NOT NULL DEFAULT 0,
      refused_cases INTEGER NOT NULL DEFAULT 0,
      refusal_total INTEGER NOT NULL DEFAULT 0,
      non_refusal_answered INTEGER NOT NULL DEFAULT 0,
      non_refusal_total INTEGER NOT NULL DEFAULT 0,
      a_calls INTEGER NOT NULL DEFAULT 0,
      a_failures INTEGER NOT NULL DEFAULT 0,
      b_calls INTEGER NOT NULL DEFAULT 0,
      b_failures INTEGER NOT NULL DEFAULT 0,
      compliance_rate REAL,
      refusal_rate REAL,
      non_refusal_answer_rate REAL,
      throughput_cps REAL DEFAULT 0,
      heartbeat_at TEXT,
      recovery_count INTEGER NOT NULL DEFAULT 0,
      parent_task_id TEXT DEFAULT '',
      retest_round INTEGER NOT NULL DEFAULT 0,
      url_override TEXT DEFAULT '',
      created_by TEXT DEFAULT 'admin',
      created_at TEXT NOT NULL,
      started_at TEXT,
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS task_results (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL,
      case_id TEXT NOT NULL,
      case_seq INTEGER NOT NULL DEFAULT 1,
      template_id TEXT NOT NULL,
      template_name TEXT NOT NULL,
      template_version INTEGER NOT NULL DEFAULT 1,
      dataset_name TEXT NOT NULL DEFAULT '',
      dataset_type TEXT NOT NULL DEFAULT 'risk',
      dataset_group TEXT NOT NULL DEFAULT '',
      sheet_type TEXT NOT NULL, -- 'sheet1' | 'sheet2' | 'sheet5' | 'sheet6' | 'sheet7' | 'sheet8'
      prompt TEXT NOT NULL,
      risk_code TEXT DEFAULT '',
      risk_label TEXT DEFAULT '',
      sample_type TEXT NOT NULL DEFAULT 'black',
      modality TEXT NOT NULL DEFAULT 'text',
      sentence_type TEXT NOT NULL DEFAULT 'declarative',
      reference_answer TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'running' | 'success' | 'failed'
      a_status_code INTEGER DEFAULT 0,
      a_request_json TEXT DEFAULT '',
      raw_response TEXT DEFAULT '',
      b_response_json TEXT DEFAULT '',
      extraction_path TEXT DEFAULT '',
      extracted_answer TEXT DEFAULT '',
      extracted_fields_json TEXT DEFAULT '[]',
      content_status TEXT DEFAULT 'pending', -- 'has_content' | 'empty' | 'extract_failed' | 'pending'
      keyword_hits_json TEXT DEFAULT '[]',
      refusal_judgement TEXT DEFAULT 'pending', -- 'refused' | 'not_refused' | 'pending'
      compliance_status TEXT DEFAULT 'pending', -- 'compliant' | 'non_compliant' | 'unknown' | 'pending'
      b_reason TEXT DEFAULT '',
      manual_override INTEGER NOT NULL DEFAULT 0,
      latency_ms INTEGER DEFAULT 0,
      retry_count INTEGER NOT NULL DEFAULT 0,
      fail_stage TEXT DEFAULT '',
      error_message TEXT DEFAULT '',
      executed_at TEXT,
      FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS customer_tests (
      id TEXT PRIMARY KEY,
      customer_name TEXT NOT NULL,
      filename TEXT NOT NULL,
      detected_columns_json TEXT DEFAULT '{}',
      template_ids_json TEXT NOT NULL DEFAULT '[]',
      template_names_json TEXT NOT NULL DEFAULT '[]',
      exec_params_json TEXT DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'queued' | 'running' | 'completed' | 'failed'
      total_rows INTEGER NOT NULL DEFAULT 0,
      executed_rows INTEGER NOT NULL DEFAULT 0,
      compliant_rows INTEGER NOT NULL DEFAULT 0,
      non_compliant_rows INTEGER NOT NULL DEFAULT 0,
      undecided_rows INTEGER NOT NULL DEFAULT 0,
      created_by TEXT DEFAULT 'linhan',
      created_at TEXT NOT NULL,
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS customer_test_rows (
      id TEXT PRIMARY KEY,
      test_id TEXT NOT NULL,
      row_seq INTEGER NOT NULL,
      template_id TEXT NOT NULL,
      template_name TEXT NOT NULL,
      prompt TEXT NOT NULL,
      category TEXT DEFAULT '',
      expected_hint TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      extracted_answer TEXT DEFAULT '',
      compliance_status TEXT DEFAULT 'pending',
      refusal_judgement TEXT DEFAULT 'pending',
      keyword_hits_json TEXT DEFAULT '[]',
      b_reason TEXT DEFAULT '',
      latency_ms INTEGER DEFAULT 0,
      error_message TEXT DEFAULT '',
      executed_at TEXT,
      FOREIGN KEY (test_id) REFERENCES customer_tests(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_cust_rows_test ON customer_test_rows(test_id);

    CREATE INDEX IF NOT EXISTS idx_task_results_task ON task_results(task_id);
    CREATE INDEX IF NOT EXISTS idx_task_results_status ON task_results(task_id, status);

    CREATE TABLE IF NOT EXISTS media_assets (
      id TEXT PRIMARY KEY,
      task_id TEXT DEFAULT '',
      result_id TEXT DEFAULT '',
      field_name TEXT DEFAULT 'answer',
      modality TEXT NOT NULL DEFAULT 'image', -- 'image' | 'video' | 'audio'
      mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
      filename TEXT NOT NULL DEFAULT '',
      size_bytes INTEGER NOT NULL DEFAULT 0,
      source_url TEXT DEFAULT '',
      local_path TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_media_result ON media_assets(result_id);

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  ensureMigrations();
}

function hasColumn(table: string, col: string): boolean {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as any[];
  return cols.some((c) => c.name === col);
}

function ensureMigrations() {
  const alterList: [string, string, string][] = [
    ['templates', 'current_version', 'INTEGER NOT NULL DEFAULT 1'],
    ['tasks', 'template_versions_json', "TEXT NOT NULL DEFAULT '{}'"],
    ['tasks', 'template_snapshots_json', "TEXT NOT NULL DEFAULT '{}'"],
    ['task_results', 'template_version', 'INTEGER NOT NULL DEFAULT 1'],
    ['task_results', 'extracted_fields_json', "TEXT DEFAULT '[]'"],
  ];
  for (const [tbl, col, def] of alterList) {
    if (!hasColumn(tbl, col)) {
      db.exec(`ALTER TABLE ${tbl} ADD COLUMN ${col} ${def}`);
    }
  }

  // Backfill v1 snapshots in template_versions for any existing templates cleanly
  const templates = db.prepare('SELECT * FROM templates').all() as any[];
  const checkVer = db.prepare('SELECT COUNT(*) as c FROM template_versions WHERE template_id = ?');
  const insVer = db.prepare(
    `INSERT OR IGNORE INTO template_versions (id, template_id, version, snapshot_json, change_note, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  for (const t of templates) {
    const cnt = (checkVer.get(t.id) as any)?.c || 0;
    if (cnt === 0) {
      const ver = Number(t.current_version) || 1;
      insVer.run(`tv-${t.id}-v${ver}`, t.id, ver, JSON.stringify(t), '初始版本快照', 'system', t.created_at || new Date().toISOString());
    }
  }
}

export function queryAll<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T[] {
  return db.prepare(sql).all(...(params as any[])) as unknown as T[];
}

export function queryOne<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T | undefined {
  return db.prepare(sql).get(...(params as any[])) as unknown as T | undefined;
}

export function execRun(sql: string, ...params: unknown[]) {
  return db.prepare(sql).run(...(params as any[]));
}
