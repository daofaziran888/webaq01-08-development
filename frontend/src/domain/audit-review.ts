/**
 * 数据审核结论的提交与回写（仅数据审核页办理时按需加载）。
 * 核心的版本关联 / 任务视图 / 幂等建任务逻辑在 review-link.ts，
 * 分析报告页只加载核心部分，控制首屏脚本传输量。
 */
import { listRows, saveRows } from '@/data/local-store'
import type { ActionResult, EntryRow } from '@/data/types'
import {
  LK,
  PASS_CONCLUSION,
  REJECT_CONCLUSION,
  RESUBMIT_CONCLUSION,
  appendHistoryExport,
  buildAuditTaskView,
  normalizeVersion,
  nowISO,
  todayISO,
  type HistoryEntry,
  type ReviewConclusion,
} from './review-link'

export type { ReviewConclusion } from './review-link'
export { PASS_CONCLUSION, REJECT_CONCLUSION, RESUBMIT_CONCLUSION } from './review-link'

export type SubmitReviewInput = {
  conclusion: ReviewConclusion
  opinion?: string
  reviewer?: string
  date?: string
}

export type SubmitReviewResult = ActionResult & {
  auditId?: number
  auditNo?: string
  sample?: string
  version?: string
  reportNo?: string
  reportStatus?: string
}

/**
 * 提交版本化审核结论，并把结论精确回写到绑定的那一版分析报告台账。
 * 通过 → 报告「已确认」；驳回 → 报告「已撤回」并标异常。
 * 任何情况下都只更新绑定登记号对应的单条报告，其他样本不受连带影响。
 */
export function submitReportAudit(auditId: number, input: SubmitReviewInput): SubmitReviewResult {
  const conclusion = input.conclusion === REJECT_CONCLUSION ? REJECT_CONCLUSION : PASS_CONCLUSION
  const opinion = String(input.opinion ?? '').trim()
  const date = input.date || todayISO()

  const auditRows = listRows('audit')
  const audit = auditRows.find((r) => Number(r.id) === Number(auditId))
  if (!audit) return { ok: false, message: `没有找到编号为 ${auditId} 的审核任务` }

  const view = buildAuditTaskView(audit)
  if (view.state === 'concluded') {
    return {
      ok: false,
      message: `任务 ${audit['审核编号']} 已办结（${audit['审核结论']}），结论不可重复提交；可在详情中回查`,
    }
  }
  if (view.state === 'returned') {
    return {
      ok: false,
      message: `任务 ${audit['审核编号']} 已退回重新送审，需分析师就同一版本重新生成报告后再办理`,
    }
  }
  if (!view.lab) {
    return { ok: false, message: '该审核任务未绑定可核对的分析报告版本，无法回写台账' }
  }

  // 办理权限与实际报告版本强校验：版本或登记号不一致就拒绝办理。
  const boundLab = view.lab
  const labReportNo = String(boundLab['登记编号'] ?? '').trim()
  const auditReportNo = view.reportNo
  if (auditReportNo && labReportNo && auditReportNo !== labReportNo) {
    return {
      ok: false,
      message: `办理权限与报告版本不符：任务绑定 ${auditReportNo}，台账实际为 ${labReportNo}`,
    }
  }
  const labVersionRaw = String(boundLab['生效版本'] ?? '')
  if (view.version && labVersionRaw && view.version !== normalizeVersion(labVersionRaw)) {
    return {
      ok: false,
      message: `办理权限与报告版本不符：任务绑定 ${view.version}，台账实际为 ${normalizeVersion(labVersionRaw)}`,
    }
  }

  const isReject = conclusion === REJECT_CONCLUSION
  const at = nowISO()
  const historyEntry: HistoryEntry = {
    at,
    action: isReject ? '提交审核驳回' : '提交审核通过',
    conclusion,
    opinion,
    reportNo: labReportNo,
    version: view.version,
  }
  const historyJson = appendHistoryExport(audit, historyEntry)

  const updatedAudit: EntryRow = {
    ...audit,
    status: '已确认',
    pending: false,
    abnormal: isReject,
    审核结论: conclusion,
    审核日期: date,
    [LK.opinion]: opinion,
    [LK.history]: historyJson,
  }
  saveRows('audit', auditRows.map((a) => (Number(a.id) === Number(audit.id) ? updatedAudit : a)))

  const labRows = listRows('lab')
  const labIndex = labRows.findIndex((r) => Number(r.id) === Number(boundLab.id))
  if (labIndex < 0) return { ok: false, message: '回写时未找到对应分析报告台账记录' }
  const labHistory = appendHistoryExport(boundLab, {
    at,
    action: `审核任务 ${audit['审核编号']} 结论回写`,
    conclusion,
    opinion,
    reportNo: labReportNo,
    version: view.version,
  })
  const updatedLab: EntryRow = {
    ...labRows[labIndex],
    status: isReject ? '已撤回' : '已确认',
    pending: false,
    abnormal: isReject,
    审核编号: String(audit['审核编号'] ?? ''),
    审核结论: conclusion,
    审核日期: date,
    [LK.opinion]: opinion,
    审核历史: labHistory,
  }
  saveRows('lab', labRows.map((r, i) => (i === labIndex ? updatedLab : r)))

  const statusText = isReject ? '已撤回' : '已确认'
  return {
    ok: true,
    message: `审核任务 ${audit['审核编号']}（${view.ownerLabel}）已${conclusion}，分析报告 ${labReportNo}（${view.sample} ${view.versionText}）台账状态已回写为「${statusText}」`,
    auditId: Number(audit.id),
    auditNo: String(audit['审核编号'] ?? ''),
    sample: view.sample,
    version: view.version,
    reportNo: labReportNo,
    reportStatus: statusText,
  }
}

/**
 * 旧版初版任务在复测版出现后，审核员选择「初版需重新送审」：
 * 关闭当前审核任务的待办资格（保留结论轨迹），把绑定的初版报告退回待确认；
 * 同版本再次生成时由 createVersionAuditForLab 复用原任务。
 */
export function returnReportAuditForResubmit(auditId: number, opinion = ''): SubmitReviewResult {
  const auditRows = listRows('audit')
  const audit = auditRows.find((r) => Number(r.id) === Number(auditId))
  if (!audit) return { ok: false, message: `没有找到编号为 ${auditId} 的审核任务` }
  const view = buildAuditTaskView(audit)
  if (view.state !== 'pending' || !view.canReturnForResubmit) {
    return { ok: false, message: '该任务当前不支持退回重新送审' }
  }
  if (!view.lab) return { ok: false, message: '该审核任务未绑定分析报告版本' }

  const at = nowISO()
  const historyJson = appendHistoryExport(audit, {
    at,
    action: RESUBMIT_CONCLUSION,
    conclusion: RESUBMIT_CONCLUSION,
    opinion: opinion.trim(),
    reportNo: view.reportNo,
    version: view.version,
  })
  const updatedAudit: EntryRow = {
    ...audit,
    status: '已撤回',
    pending: false,
    abnormal: false,
    审核结论: RESUBMIT_CONCLUSION,
    审核日期: todayISO(),
    [LK.opinion]: opinion.trim(),
    [LK.history]: historyJson,
  }
  saveRows('audit', auditRows.map((a) => (Number(a.id) === Number(audit.id) ? updatedAudit : a)))

  const labRows = listRows('lab')
  const idx = labRows.findIndex((r) => Number(r.id) === Number(view.lab!.id))
  if (idx >= 0) {
    const updatedLab: EntryRow = {
      ...labRows[idx],
      status: '待确认',
      pending: true,
      abnormal: false,
      审核编号: String(audit['审核编号'] ?? ''),
      审核结论: RESUBMIT_CONCLUSION,
      审核日期: todayISO(),
      [LK.opinion]: opinion.trim(),
      审核历史: appendHistoryExport(labRows[idx], {
        at,
        action: `审核任务 ${audit['审核编号']} 退回初版重新送审`,
        conclusion: RESUBMIT_CONCLUSION,
        reportNo: view.reportNo,
        version: view.version,
      }),
    }
    saveRows('lab', labRows.map((r, i) => (i === idx ? updatedLab : r)))
  }

  return {
    ok: true,
    message: `初版任务 ${audit['审核编号']} 已办理为「${RESUBMIT_CONCLUSION}」，报告 ${view.reportNo} 已退回待确认；同版本重新生成将复用该任务`,
    auditId: Number(audit.id),
    auditNo: String(audit['审核编号'] ?? ''),
    sample: view.sample,
    version: view.version,
    reportNo: view.reportNo,
    reportStatus: '待确认',
  }
}
