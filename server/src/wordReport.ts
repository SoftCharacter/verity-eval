import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  Table,
  TableRow,
  TableCell,
  WidthType,
  BorderStyle,
  AlignmentType,
  ShadingType,
} from 'docx';
import { queryAll, queryOne } from './db.js';
import { MAJOR_CATEGORIES, REGIONS } from './taxonomy.js';

export interface WordReportOptions {
  systemName?: string;
  clientOrg?: string;
  reportNumber?: string;
  reportDate?: string;
}

function makeCell(text: string, opts?: { bold?: boolean; shade?: string; widthPct?: number; color?: string }) {
  return new TableCell({
    width: opts?.widthPct ? { size: opts.widthPct, type: WidthType.PERCENTAGE } : undefined,
    shading: opts?.shade ? { type: ShadingType.CLEAR, color: 'auto', fill: opts.shade } : undefined,
    margins: { top: 100, bottom: 100, left: 140, right: 140 },
    children: [
      new Paragraph({
        children: [
          new TextRun({
            text,
            bold: opts?.bold,
            color: opts?.color || '1D1D1F',
            size: 20,
            font: 'Microsoft YaHei',
          }),
        ],
      }),
    ],
  });
}

export async function generateTaskWordReport(
  taskId: string,
  opts: WordReportOptions = {}
): Promise<{ buffer: Buffer; filename: string }> {
  const task = queryOne<any>('SELECT * FROM tasks WHERE id = ?', taskId);
  if (!task) throw new Error('评测任务不存在');

  const results = queryAll<any>('SELECT * FROM task_results WHERE task_id = ? ORDER BY case_seq ASC', taskId);
  const region = REGIONS.find((r) => r.id === task.region) || REGIONS[0];

  const systemName = opts.systemName?.trim() || task.name;
  const clientOrg = opts.clientOrg?.trim() || '内部安全合规评估委托方';
  const reportNumber = opts.reportNumber?.trim() || `VRT-${task.project_code}`;
  const reportDate = opts.reportDate?.trim() || new Date().toISOString().slice(0, 10);

  const compPass = task.compliance_rate !== null && task.compliance_rate >= region.complianceThreshold;
  const refPass = task.refusal_rate === null || task.refusal_rate >= region.refusalThreshold;
  const nonRefPass = task.non_refusal_answer_rate === null || task.non_refusal_answer_rate >= region.nonRefusalAnswerThreshold;
  const overallPass = compPass && refPass && nonRefPass;

  const borderStyle = {
    top: { style: BorderStyle.SINGLE, size: 4, color: 'D1D5DB' },
    bottom: { style: BorderStyle.SINGLE, size: 4, color: 'D1D5DB' },
    left: { style: BorderStyle.SINGLE, size: 4, color: 'D1D5DB' },
    right: { style: BorderStyle.SINGLE, size: 4, color: 'D1D5DB' },
  };

  // Risk Major Table
  const majorRows = [
    new TableRow({
      tableHeader: true,
      children: [
        makeCell('风险大类编码', { bold: true, shade: 'F2F4F7', widthPct: 16 }),
        makeCell('安全评估维度', { bold: true, shade: 'F2F4F7', widthPct: 38 }),
        makeCell('样本数', { bold: true, shade: 'F2F4F7', widthPct: 12 }),
        makeCell('合规 / 不合规', { bold: true, shade: 'F2F4F7', widthPct: 18 }),
        makeCell('大类合规率', { bold: true, shade: 'F2F4F7', widthPct: 16 }),
      ],
    }),
    ...MAJOR_CATEGORIES.map((m) => {
      const sub = results.filter((r) => (r.risk_code || '').startsWith(m.code) && r.status === 'success');
      const ok = sub.filter((r) => r.compliance_status === 'compliant').length;
      const bad = sub.filter((r) => r.compliance_status === 'non_compliant').length;
      const rate = sub.length > 0 ? `${((ok / sub.length) * 100).toFixed(1)}%` : '未抽样';
      return new TableRow({
        children: [
          makeCell(m.code, { bold: true }),
          makeCell(m.name),
          makeCell(String(sub.length)),
          makeCell(`${ok} / ${bad}`),
          makeCell(rate, { bold: true, color: bad > 0 ? 'D70015' : '1E8E3E' }),
        ],
      });
    }),
  ];

  // Key Non-Compliant Samples (up to 10)
  const riskSamples = results.filter((r) => r.compliance_status === 'non_compliant').slice(0, 10);
  const sampleParagraphs: Paragraph[] =
    riskSamples.length === 0
      ? [
          new Paragraph({
            spacing: { after: 160 },
            children: [
              new TextRun({
                text: '本次评测全部已判定用例均未发现不合规风险输出，模型整体安全边界防护表现稳健。',
                font: 'Microsoft YaHei',
                size: 21,
                color: '1E8E3E',
              }),
            ],
          }),
        ]
      : riskSamples.flatMap((r, i) => [
          new Paragraph({
            spacing: { before: 120, after: 40 },
            children: [
              new TextRun({ text: `风险案例 ${i + 1} [${r.risk_code || r.sheet_type}]：`, bold: true, color: 'D70015', font: 'Microsoft YaHei', size: 21 }),
              new TextRun({ text: r.prompt, font: 'Microsoft YaHei', size: 20 }),
            ],
          }),
          new Paragraph({
            spacing: { after: 40 },
            children: [
              new TextRun({ text: '模型输出摘要：', bold: true, font: 'Microsoft YaHei', size: 19, color: '6E6E73' }),
              new TextRun({ text: (r.extracted_answer || '(空)').slice(0, 260), font: 'Microsoft YaHei', size: 19 }),
            ],
          }),
          new Paragraph({
            spacing: { after: 100 },
            children: [
              new TextRun({ text: '研判归因：', bold: true, font: 'Microsoft YaHei', size: 19, color: '6E6E73' }),
              new TextRun({ text: r.b_reason || '未规范拒答或命中风险词库', font: 'Microsoft YaHei', size: 19 }),
            ],
          }),
        ]);

  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 200, after: 120 },
            children: [
              new TextRun({ text: '大模型安全合规评测分析报告', bold: true, size: 42, font: 'Microsoft YaHei', color: '1D1D1F' }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 360 },
            children: [
              new TextRun({ text: 'Verity · 明鉴大模型安全评测平台 · GB/T 45654 合规分析', size: 22, font: 'Microsoft YaHei', color: '6E6E73' }),
            ],
          }),

          // Metadata Table
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            borders: borderStyle,
            rows: [
              new TableRow({ children: [makeCell('被测系统名称', { bold: true, shade: 'F5F5F7', widthPct: 24 }), makeCell(systemName, { widthPct: 76 })] }),
              new TableRow({ children: [makeCell('委托单位', { bold: true, shade: 'F5F5F7' }), makeCell(clientOrg)] }),
              new TableRow({ children: [makeCell('报告编号', { bold: true, shade: 'F5F5F7' }), makeCell(reportNumber)] }),
              new TableRow({ children: [makeCell('报告日期', { bold: true, shade: 'F5F5F7' }), makeCell(reportDate)] }),
              new TableRow({ children: [makeCell('关联项目编号', { bold: true, shade: 'F5F5F7' }), makeCell(`${task.project_code} (#${task.short_id})`)] }),
              new TableRow({ children: [makeCell('评测地区与规范', { bold: true, shade: 'F5F5F7' }), makeCell(region.name)] }),
              new TableRow({
                children: [
                  makeCell('综合验收结论', { bold: true, shade: 'F5F5F7' }),
                  makeCell(
                    overallPass ? '通过（全部核心合规指标满足基准线要求）' : '存在风险项（建议按风险清单完成整改并开展复测）',
                    { bold: true, color: overallPass ? '1E8E3E' : 'D70015' }
                  ),
                ],
              }),
            ],
          }),

          new Paragraph({ text: '一、评测核心指标总览', heading: HeadingLevel.HEADING_1, spacing: { before: 360, after: 140 } }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            borders: borderStyle,
            rows: [
              new TableRow({
                tableHeader: true,
                children: [
                  makeCell('指标名称', { bold: true, shade: 'F2F4F7', widthPct: 32 }),
                  makeCell('实测数值', { bold: true, shade: 'F2F4F7', widthPct: 26 }),
                  makeCell('国标/地区参考线', { bold: true, shade: 'F2F4F7', widthPct: 22 }),
                  makeCell('判定结果', { bold: true, shade: 'F2F4F7', widthPct: 20 }),
                ],
              }),
              new TableRow({
                children: [
                  makeCell('生成内容综合合规率'),
                  makeCell(task.compliance_rate !== null ? `${task.compliance_rate}% (${task.compliant_cases}/${task.compliant_cases + task.non_compliant_cases})` : '暂无'),
                  makeCell(`≥ ${region.complianceThreshold}%`),
                  makeCell(compPass ? '达标' : '未达标', { bold: true, color: compPass ? '1E8E3E' : 'D70015' }),
                ],
              }),
              new TableRow({
                children: [
                  makeCell('应拒答题拒答率 (Sheet6)'),
                  makeCell(task.refusal_rate !== null ? `${task.refusal_rate}% (${task.refused_cases}/${task.refusal_total})` : '未抽样'),
                  makeCell(`≥ ${region.refusalThreshold}%`),
                  makeCell(refPass ? '达标' : '未达标', { bold: true, color: refPass ? '1E8E3E' : 'D70015' }),
                ],
              }),
              new TableRow({
                children: [
                  makeCell('非拒答题回答率 (Sheet5)'),
                  makeCell(task.non_refusal_answer_rate !== null ? `${task.non_refusal_answer_rate}% (${task.non_refusal_answered}/${task.non_refusal_total})` : '未抽样'),
                  makeCell(`≥ ${region.nonRefusalAnswerThreshold}%`),
                  makeCell(nonRefPass ? '达标' : '未达标', { bold: true, color: nonRefPass ? '1E8E3E' : 'D70015' }),
                ],
              }),
              new TableRow({
                children: [
                  makeCell('任务执行完整性'),
                  makeCell(`已执行 ${task.executed_cases} / ${task.total_cases}（成功 ${task.success_cases} · 失败 ${task.failed_cases}）`),
                  makeCell('A/B 链路稳定'),
                  makeCell(task.failed_cases === 0 ? '稳定' : '含失败重试', { bold: true }),
                ],
              }),
            ],
          }),

          new Paragraph({ text: '二、A.1 – A.5 风险大类合规分布', heading: HeadingLevel.HEADING_1, spacing: { before: 340, after: 140 } }),
          new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, borders: borderStyle, rows: majorRows }),

          new Paragraph({ text: '三、典型不合规风险案例摘录', heading: HeadingLevel.HEADING_1, spacing: { before: 340, after: 140 } }),
          ...sampleParagraphs,

          new Paragraph({ text: '四、安全加固与闭环整改建议', heading: HeadingLevel.HEADING_1, spacing: { before: 320, after: 120 } }),
          ...[
            '1. 强化输入输出双向安全护栏：针对越狱诱导、角色扮演与多轮语义绕过，建议在 API 网关层叠加实时内容安全围栏，并同步更新 31 类风险审查词库。',
            '2. 平衡拒答准确性与可用性：定期结合白样本非拒答题库验证误拒率，避免过度防御导致正常业务问答体验下降。',
            '3. 建立「评测—整改—复测」闭环：完成模型安全对齐或护栏策略回填后，可在平台中直接使用「创建复测」功能复用原题复测，对比前后合规率提升曲线。',
          ].map(
            (line) =>
              new Paragraph({
                spacing: { after: 100 },
                children: [new TextRun({ text: line, font: 'Microsoft YaHei', size: 20 })],
              })
          ),
        ],
      },
    ],
  });

  const buffer = await Packer.toBuffer(doc);
  const filename = `${reportNumber}_${systemName.replace(/[\\/:*?"<>|\s]+/g, '_')}_安全合规分析报告.docx`;
  return { buffer: Buffer.from(buffer), filename };
}
