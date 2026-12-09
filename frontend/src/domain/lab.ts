import { listRows, saveRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import { createVersionAuditForLab } from './review-link'

export const MODULE = 'lab'
export const ENTITY = '分析报告'
export const NAME = '分析报告'
export const OPERATION_TERM = "生成报告"
export const FIELDS = ["样本编号", "检测指标", "分析方法", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["样本编号", "检测指标", "分析方法"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"生成报告": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}

// === 跨模块业务逻辑 ===

/** 获取分析报告对应样本的流转记录（消费者：lab→transfer） */
export function getTransferForLabSample(sampleCode: string): EntryRow[] {
  return listRows('transfer').filter((r) =>
    String(r['样品编号']).includes(sampleCode.substring(0, 6))
  )
}

/** 获取分析报告对应样本的水质原始记录（消费者：lab→water） */
export function getWaterRecordsForLabSample(sampleCode: string): EntryRow[] {
  return listRows('water').filter((r) =>
    String(r['登记编号']).includes(sampleCode.substring(1, 5))
  )
}

/**
 * 生成分析报告后触发审核（写入者：lab→audit）。
 * 版本化实现：按「样本 + 报告版本 + 登记编号」绑定审核任务，
 * 同版本重复提交复用已有任务，不重复产生审核资格。
 * 保留旧签名与返回结构（返回审核行，结论为「待审核」、pending=true），
 * 供通用工作台与既有测试使用。
 */
export function createAuditForLabReport(labRow: EntryRow): EntryRow | null {
  if (labRow.status !== '已确认') return null
  const result = createVersionAuditForLab(labRow)
  return result.audit
}

// === 分析报告专用台账操作（供轻量 LabView 使用，避免牵入全模块元数据） ===

const NEGATIVE_ACTIONS = ['撤回', '撤销', '作废', '拒绝', '驳回', '停用', '忽略', '下线', '回滚']

/** 登记一条分析报告草稿（字段与 modules.ts 的 lab 元数据一致）。 */
export function createLabEntry(values: Record<string, string>): EntryRow {
  const rows = listRows(MODULE)
  const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  const entry: EntryRow = {
    id,
    ...Object.fromEntries(FIELDS.map((field) => [field, values[field]?.trim() ?? ''])),
    status: STATUS_ORDER[0],
    pending: true,
    abnormal: false,
  }
  saveRows(MODULE, [...rows, entry])
  return entry
}

export type LabActionResult = { ok: boolean; message: string; row?: EntryRow }

/** 执行分析报告行动作，状态流转规则与通用 local-service.runAction 完全一致。 */
export function runLabAction(id: number, action: string): LabActionResult {
  const target = ACTION_RULES[action]
  if (!target) return { ok: false, message: `分析报告没有登记「${action}」这个动作` }
  const rows = listRows(MODULE)
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) return { ok: false, message: `没有找到编号为 ${id} 的分析报告` }
  const lastStatus = STATUS_ORDER[STATUS_ORDER.length - 1]
  const updated: EntryRow = {
    ...rows[index],
    status: target,
    pending: target !== lastStatus && target !== '已确认',
    abnormal: NEGATIVE_ACTIONS.some((verb) => action.startsWith(verb)),
  }
  saveRows(MODULE, rows.map((row, i) => (i === index ? updated : row)))
  return { ok: true, message: `分析报告已${action}，当前状态「${target}」`, row: updated }
}

/** 按前三字段做包含匹配的台账筛选（与通用 filterRows 语义一致）。 */
export function filterLabRows(
  rows: EntryRow[],
  filters: Record<string, string>,
): EntryRow[] {
  const pairs = Object.entries(filters).filter(([, value]) => value.trim() !== '')
  if (pairs.length === 0) return rows
  return rows.filter((row) =>
    pairs.every(([field, value]) => String(row[field] ?? '').includes(value.trim())),
  )
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value)
  return `"${text.replace(/"/g, '""')}"`
}

/** 导出分析报告清单 CSV（含状态与审核回写字段）。 */
export function exportLabCsv(filters: Record<string, string> = {}): { filename: string; content: string } {
  const header = ['id', ...FIELDS, 'status', '审核编号', '审核结论', '审核日期']
  const lines = [header.map(csvCell).join(',')]
  for (const row of filterLabRows(listRows(MODULE), filters)) {
    lines.push(
      [
        row.id,
        ...FIELDS.map((field) => row[field] ?? ''),
        row.status,
        row['审核编号'] ?? '',
        row['审核结论'] ?? '',
        row['审核日期'] ?? '',
      ]
        .map(csvCell)
        .join(','),
    )
  }
  return { filename: 'lab.csv', content: `﻿${lines.join('\n')}` }
}

