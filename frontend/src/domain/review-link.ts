/**
 * 分析报告（样本 + 复测版本）与数据审核任务之间的版本化关联。
 *
 * 核心约定：
 * - 同一样本 TX-001 的初版（v1）与复测版（v2）是两份独立的分析依据，
 *   各自拥有稳定的登记编号与各自的审核任务；
 * - 审核任务通过「关联样本 + 关联版本 + 关联报告编号」精确绑定到某一版报告，
 *   审核结论只回写被绑定的那一版台账记录，绝不能套用到复测版；
 * - 同一（样本，版本）重复提交只复用已有审核任务，不重复产生审核资格；
 * - 旧的种子记录 / 旧版生成逻辑只有「关联分析报告 TX-001」附注时，
 *   由 reconcileReportAuditLinks 按编号顺序补全关联，保持向后兼容。
 */
import { listRows, saveRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'

export const REPORT_AUDIT_KIND = '报告版本审核'

/** 审核行上的版本化关联字段（EntryRow 允许任意字符串字段）。 */
export const LK = {
  kind: '审核类型',
  sample: '关联样本',
  version: '关联版本',
  versionSeq: '版本序号',
  reportNo: '关联报告编号',
  method: '关联分析方法',
  ownerLabel: '待办归属',
  opinion: '审核意见',
  history: '审核历史',
} as const

export type ReviewConclusion = '审核通过' | '审核驳回'
export const PASS_CONCLUSION: ReviewConclusion = '审核通过'
export const REJECT_CONCLUSION: ReviewConclusion = '审核驳回'
export const RESUBMIT_CONCLUSION = '初版需重新送审'
export const PENDING_CONCLUSION = '待审核'

export type HistoryEntry = {
  at: string
  action: string
  conclusion?: string
  opinion?: string
  reportNo?: string
  version?: string
}

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10)
}

export function nowISO(): string {
  return new Date().toISOString()
}

/** 把各种写法的版本号归一为 v1 / v2 / v3…；无法识别时保留原文。 */
export function normalizeVersion(raw: unknown): string {
  const text = String(raw ?? '').trim()
  if (!text) return ''
  const lower = text.toLowerCase()
  const matched = lower.match(/v?\s*(\d+)/)
  if (matched) return `v${Number(matched[1])}`
  if (text.includes('初版') || text.includes('第一版') || text === '1' || text === '一') return 'v1'
  if (text.includes('复测') || text.includes('复检') || text.includes('再测') || text.includes('第二版') || text === '2' || text === '二') return 'v2'
  if (text.includes('第三版') || text === '3' || text === '三') return 'v3'
  return text
}

/** 版本序号，用于比较新旧；解析不出数字时回退为 0。 */
export function versionSeq(version: unknown): number {
  const text = String(version ?? '')
  const matched = text.match(/v?\s*(\d+)/i)
  if (matched) return Number(matched[1])
  const chinese: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4 }
  for (const [ch, n] of Object.entries(chinese)) {
    if (text.includes(ch)) return n
  }
  return 0
}

export function versionLabel(version: unknown): string {
  const v = normalizeVersion(version) || String(version ?? '').trim()
  if (!v) return '未标注版本'
  const seq = versionSeq(v)
  if (seq === 1) return `${v}（初版）`
  if (seq === 2) return `${v}（复测版）`
  if (seq >= 3) return `${v}（第${seq}版）`
  return v
}

/** 样本编号转成登记号里安全的片段（保留中文与数字）。 */
export function sampleSlug(sample: string): string {
  return String(sample)
    .trim()
    .replace(/[^A-Za-z0-9一-鿿_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '') || 'SAMPLE'
}

/** 按 样本+版本 生成稳定的报告登记编号，兼容手工登记号（有值时不覆盖）。 */
export function buildReportNo(sample: string, version: string): string {
  const ver = normalizeVersion(version) || 'v1'
  return `LAB-${sampleSlug(sample).toUpperCase()}-${ver.toUpperCase()}`
}

/** 同一样本已有版本中的下一个版本号（表单留空版本时使用）。 */
export function nextVersionForSample(sample: string, excludeLabId?: number): string {
  const same = listRows('lab').filter(
    (r) => String(r['样本编号'] ?? '').trim() === sample && Number(r.id) !== excludeLabId,
  )
  const maxSeq = same.reduce((max, r) => Math.max(max, versionSeq(r['生效版本'])), 0)
  return `v${maxSeq + 1}`
}

export function readHistory(row: EntryRow): HistoryEntry[] {
  const raw = row[LK.history]
  if (!raw) return []
  try {
    const parsed = JSON.parse(String(raw))
    return Array.isArray(parsed) ? (parsed as HistoryEntry[]) : []
  } catch {
    return []
  }
}

export function appendHistoryExport(row: EntryRow, entry: HistoryEntry): string {
  const list = [...readHistory(row), entry]
  return JSON.stringify(list)
}

/** 从旧附注「关联分析报告 TX-001」里提取样本编号。 */
export function sampleFromNote(note: string): string {
  const text = String(note || '')
  const matched = text.match(/关联分析报告\s*([A-Za-z0-9一-鿿_-]+)/)
  return matched ? matched[1].trim() : ''
}

/**
 * 解析审核任务绑定的分析报告：
 * 优先用结构化关联（登记号 → 样本+版本），最后才退回旧附注匹配。
 * 存在歧义（同一样本多版本且无版本关联）时返回 null，避免错绑。
 */
export function resolveLinkedLab(audit: EntryRow): EntryRow | null {
  const labRows = listRows('lab')
  const reportNo = String(audit[LK.reportNo] ?? '').trim()
  if (reportNo) {
    const byNo = labRows.find((r) => String(r['登记编号'] ?? '').trim() === reportNo)
    if (byNo) return byNo
  }

  const sample = String(audit[LK.sample] ?? '').trim() || sampleFromNote(String(audit['附注'] ?? ''))
  const version = normalizeVersion(audit[LK.version])
  if (sample) {
    const sameSample = labRows.filter((r) => String(r['样本编号'] ?? '').trim() === sample)
    if (version) {
      const byVersion = sameSample.find((r) => normalizeVersion(r['生效版本']) === version)
      if (byVersion) return byVersion
    }
    if (sameSample.length === 1) return sameSample[0]
    // 无版本信息且同样本有多版：不猜，交给 reconcile 补链或界面提示。
    if (!String(audit[LK.version] ?? '').trim() && sameSample.length > 1) return null
  }

  // 旧附注兜底：附注中直接包含某个报告的样本编号且唯一命中。
  const note = String(audit['附注'] ?? '')
  const codes = labRows.map((r) => String(r['样本编号'] ?? '').trim()).filter(Boolean)
  const hits = codes.filter((code) => note.includes(code))
  if (hits.length === 1) {
    return labRows.find((r) => String(r['样本编号'] ?? '').trim() === hits[0]) ?? null
  }
  return null
}

/** 判断审核行是否为「报告版本审核」任务（新数据有类型字段，旧数据靠附注识别）。 */
export function isReportAudit(audit: EntryRow): boolean {
  if (String(audit[LK.kind] ?? '') === REPORT_AUDIT_KIND) return true
  const note = String(audit['附注'] ?? '')
  return note.includes('关联分析报告') || note.includes('分析报告') && /TX-|LAB-/.test(note)
}

export type TaskState = 'pending' | 'concluded' | 'returned' | 'unlinked'

export type AuditTaskView = {
  audit: EntryRow
  lab: EntryRow | null
  sample: string
  version: string
  versionText: string
  ownerLabel: string
  reportNo: string
  method: string
  seq: number
  rank: number
  totalVersions: number
  isLatestVersion: boolean
  isHistorical: boolean
  state: TaskState
  conclusion: string
  canReview: boolean
  canReturnForResubmit: boolean
  canView: boolean
  availableActions: string[]
  qualificationText: string
  history: HistoryEntry[]
}

function isPendingAudit(audit: EntryRow): boolean {
  if (audit.status === '已确认' || audit.status === '已撤回') return false
  const conclusion = String(audit['审核结论'] ?? '').trim()
  return conclusion === '' || conclusion === PENDING_CONCLUSION
}

/** 计算一条审核任务当前实际可执行的动作与资格说明（办理权限与版本相符）。 */
export function buildAuditTaskView(audit: EntryRow): AuditTaskView {
  const lab = resolveLinkedLab(audit)
  const sample =
    String(audit[LK.sample] ?? '').trim() ||
    (lab ? String(lab['样本编号'] ?? '').trim() : sampleFromNote(String(audit['附注'] ?? '')))
  const version =
    normalizeVersion(audit[LK.version]) ||
    (lab ? normalizeVersion(lab['生效版本']) : '') ||
    normalizeVersion(String(audit['生效版本'] ?? ''))
  const reportNo =
    String(audit[LK.reportNo] ?? '').trim() || (lab ? String(lab['登记编号'] ?? '').trim() : '')
  const seq = versionSeq(version)

  const siblingLabs = sample
    ? listRows('lab').filter((r) => String(r['样本编号'] ?? '').trim() === sample)
    : []
  const ordered = [...siblingLabs].sort((a, b) => {
    const sa = versionSeq(a['生效版本'])
    const sb = versionSeq(b['生效版本'])
    if (sa !== sb) return sa - sb
    return Number(a.id) - Number(b.id)
  })
  const rank = lab ? ordered.findIndex((r) => Number(r.id) === Number(lab.id)) + 1 : 0
  const totalVersions = ordered.length
  const isLatestVersion = !!lab && rank === totalVersions && totalVersions > 0
  const isHistorical = !!lab && totalVersions > 1 && rank > 0 && rank < totalVersions

  const conclusion = String(audit['审核结论'] ?? '').trim()
  const returned = audit.status === '已撤回' && conclusion.includes(RESUBMIT_CONCLUSION.slice(0, 4))
  const concluded = audit.status === '已确认' || (conclusion && conclusion !== PENDING_CONCLUSION && !returned)

  let state: TaskState = 'pending'
  if (!lab) state = 'unlinked'
  else if (returned) state = 'returned'
  else if (concluded) state = 'concluded'

  const ownerLabel =
    String(audit[LK.ownerLabel] ?? '').trim() ||
    (sample ? `${sample} · ${versionLabel(version)}` : String(audit['审核编号'] ?? audit.id))
  const method =
    String(audit[LK.method] ?? '').trim() || (lab ? String(lab['分析方法'] ?? '').trim() : '')

  const availableActions: string[] = []
  let qualificationText = ''
  let canReview = false
  let canReturnForResubmit = false
  let canView = true

  if (state === 'unlinked') {
    qualificationText = '未找到该任务绑定的分析报告版本，暂不能办理，请先核对关联登记号。'
  } else if (state === 'concluded') {
    canView = true
    qualificationText = `任务已办结（${conclusion}），结论仅对应 ${sample} ${versionLabel(version)}，可回查。`
    availableActions.push('回查结论')
  } else if (state === 'returned') {
    qualificationText = `初版已退回重新送审：${RESUBMIT_CONCLUSION}。同版本再次生成报告时复用本任务，不新增审核资格。`
    availableActions.push('回查结论')
  } else {
    canReview = true
    availableActions.push(PASS_CONCLUSION, REJECT_CONCLUSION)
    if (isHistorical) {
      canReturnForResubmit = true
      availableActions.push('退回重新送审')
      qualificationText = `该任务绑定 ${sample} 的${versionLabel(version)}历史材料（同样本当前已有更新版本）。审核员可独立办结初版审核，结论只回写本版报告；也可退回要求初版重新送审。`
    } else if (isLatestVersion && totalVersions >= 2) {
      qualificationText = `该任务绑定 ${sample} 的${versionLabel(version)}，为同样本当前复测版本，审核结论将回写本版台账。`
    } else {
      qualificationText = `该任务绑定 ${sample} 的${versionLabel(version)}，审核结论将回写对应报告台账。`
    }
  }

  return {
    audit,
    lab,
    sample,
    version,
    versionText: versionLabel(version),
    ownerLabel,
    reportNo,
    method,
    seq,
    rank,
    totalVersions,
    isLatestVersion,
    isHistorical,
    state,
    conclusion,
    canReview,
    canReturnForResubmit,
    canView,
    availableActions,
    qualificationText,
    history: readHistory(audit),
  }
}

/**
 * 把只有旧附注的历史审核记录与 TX-001 一类多版本报告按顺序补链。
 * 幂等：已有结构化关联的行不动；返回被补全的审核行数。
 */
export function reconcileReportAuditLinks(): number {
  const auditRows = listRows('audit').map((a) => ({ ...a }))
  const labRows = listRows('lab')
  let changed = 0

  const groups = new Map<string, EntryRow[]>()
  for (const audit of auditRows) {
    if (String(audit[LK.sample] ?? '').trim() && String(audit[LK.version] ?? '').trim()) continue
    if (!isReportAudit(audit)) continue
    const sample = sampleFromNote(String(audit['附注'] ?? '')) || String(audit[LK.sample] ?? '').trim()
    if (!sample) continue
    const labs = labRows.filter((r) => String(r['样本编号'] ?? '').trim() === sample)
    if (labs.length === 0) continue
    const key = sample
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(audit)
  }

  for (const [sample, audits] of groups) {
    const labs = labRows
      .filter((r) => String(r['样本编号'] ?? '').trim() === sample)
      .sort((a, b) => {
        const sa = versionSeq(a['生效版本'])
        const sb = versionSeq(b['生效版本'])
        if (sa !== sb) return sa - sb
        return Number(a.id) - Number(b.id)
      })
    audits.sort((a, b) => Number(a.id) - Number(b.id))
    audits.forEach((audit, index) => {
      const lab = labs[index]
      if (!lab) return
      const version = normalizeVersion(lab['生效版本']) || `v${index + 1}`
      audit[LK.kind] = REPORT_AUDIT_KIND
      audit[LK.sample] = sample
      audit[LK.version] = version
      audit[LK.versionSeq] = String(versionSeq(version) || index + 1)
      audit[LK.reportNo] = String(lab['登记编号'] ?? '')
      audit[LK.method] = String(lab['分析方法'] ?? '')
      audit[LK.ownerLabel] = `${sample} · ${versionLabel(version)}`
      if (!readHistory(audit).length) {
        audit[LK.history] = JSON.stringify([
          { at: nowISO(), action: '兼容旧记录：按附注与版本顺序补全关联' },
        ])
      }
      changed += 1
    })
  }

  if (changed > 0) saveRows('audit', auditRows)
  return changed
}

export type CreateVersionAuditResult = {
  ok: boolean
  audit: EntryRow
  created: boolean
  reused: boolean
  reactivated: boolean
  reason: string
  message: string
}

/**
 * 为某一版分析报告生成（或复用）版本化审核任务。
 * 幂等键：关联报告登记号；其次（样本 + 归一版本）。
 * 同一版本重复提交不会新增审核资格；若旧任务被「退回重新送审」，则复用原任务重新进入待审。
 */
export function createVersionAuditForLab(labRow: EntryRow): CreateVersionAuditResult {
  const sample = String(labRow['样本编号'] ?? '').trim()
  let version = normalizeVersion(labRow['生效版本'])
  if (!version) version = nextVersionForSample(sample, Number(labRow.id))
  const reportNo =
    String(labRow['登记编号'] ?? '').trim() || buildReportNo(sample, version)
  const method = String(labRow['分析方法'] ?? '').trim()
  const owner = String(labRow['负责人'] ?? '').trim() || '审核组'
  const ownership = `${sample} · ${versionLabel(version)}`
  const note = `关联分析报告 ${sample}（${versionLabel(version)}，登记号 ${reportNo}）`

  const auditRows = listRows('audit')
  const existing = auditRows.find((a) => {
    if (String(a[LK.reportNo] ?? '').trim() === reportNo && reportNo) return true
    if (String(a[LK.sample] ?? '').trim() === sample && normalizeVersion(a[LK.version]) === version) return true
    // 兼容由旧版 createAuditForLabReport 生成、附注只写样本号的任务
    if (!String(a[LK.version] ?? '').trim() && String(a['附注'] ?? '').includes(`关联分析报告 ${sample}`)) {
      const bound = resolveLinkedLab(a)
      return !!bound && String(bound['登记编号'] ?? '').trim() === reportNo
    }
    return false
  })

  if (existing) {
    const returned = existing.status === '已撤回' && String(existing['审核结论'] ?? '').includes('重新送审')
    if (returned) {
      const reactivated: EntryRow = {
        ...existing,
        status: '草稿',
        pending: true,
        abnormal: false,
        审核结论: PENDING_CONCLUSION,
        审核日期: todayISO(),
        [LK.kind]: REPORT_AUDIT_KIND,
        [LK.sample]: sample,
        [LK.version]: version,
        [LK.reportNo]: reportNo,
        [LK.method]: method,
        [LK.ownerLabel]: ownership,
        附注: note,
        [LK.history]: appendHistoryExport(existing, {
          at: nowISO(),
          action: `同版本（${versionLabel(version)}）重新送审，复用审核任务 ${existing['审核编号']}`,
          reportNo,
          version,
        }),
      }
      saveRows(
        'audit',
        auditRows.map((a) => (Number(a.id) === Number(reactivated.id) ? reactivated : a)),
      )
      touchLabAuditPointer(labRow, reactivated, PENDING_CONCLUSION)
      return {
        ok: true,
        audit: reactivated,
        created: false,
        reused: true,
        reactivated: true,
        reason: 'reactivated',
        message: `${ownership} 已有退回记录，同版本重新送审已复用任务 ${reactivated['审核编号']}，未重复生成审核资格`,
      }
    }

    const view = buildAuditTaskView(existing)
    const stateText =
      view.state === 'concluded' ? `已办结（${existing['审核结论']}）` : '已在待办中'
    return {
      ok: true,
      audit: existing,
      created: false,
      reused: true,
      reactivated: false,
      reason: view.state === 'concluded' ? 'already-concluded' : 'already-pending',
      message: `${ownership} 的审核任务 ${existing['审核编号']} ${stateText}，同一版本不重复产生审核资格`,
    }
  }

  const id = Math.max(0, ...auditRows.map((r) => Number(r.id) || 0)) + 1
  const auditNo = `AUDIT-${String(id).padStart(4, '0')}`
  const seq = versionSeq(version) || (listRows('lab').filter((r) => String(r['样本编号'] ?? '').trim() === sample).length)
  const audit: EntryRow = {
    id,
    status: '草稿',
    pending: true,
    abnormal: false,
    审核编号: auditNo,
    审核结论: PENDING_CONCLUSION,
    审核日期: todayISO(),
    登记编号: auditNo,
    负责人: owner,
    生效版本: version,
    附注: note,
    [LK.kind]: REPORT_AUDIT_KIND,
    [LK.sample]: sample,
    [LK.version]: version,
    [LK.versionSeq]: String(seq),
    [LK.reportNo]: reportNo,
    [LK.method]: method,
    [LK.ownerLabel]: ownership,
    [LK.history]: JSON.stringify([
      { at: nowISO(), action: `生成${versionLabel(version)}报告审核任务`, reportNo, version },
    ]) as unknown as string,
  }
  saveRows('audit', [...auditRows, audit])
  touchLabAuditPointer(labRow, audit, PENDING_CONCLUSION)
  return {
    ok: true,
    audit,
    created: true,
    reused: false,
    reactivated: false,
    reason: 'created',
    message: `已按 ${ownership} 生成审核任务 ${auditNo}（登记号 ${reportNo}）`,
  }
}

/** 在台账报告行上登记关联审核任务指针（不改变报告状态）。 */
function touchLabAuditPointer(labRow: EntryRow, audit: EntryRow, conclusion: string): void {
  const labRows = listRows('lab')
  const idx = labRows.findIndex((r) => Number(r.id) === Number(labRow.id))
  if (idx < 0) return
  const current = labRows[idx]
  const updated: EntryRow = {
    ...current,
    登记编号: String(current['登记编号'] ?? '').trim() || String(labRow['登记编号'] ?? reportNoFromAudit(audit)),
    生效版本: normalizeVersion(current['生效版本']) || String(audit[LK.version] ?? ''),
    审核编号: audit['审核编号'],
    审核结论: conclusion,
    审核日期: todayISO(),
  }
  saveRows('lab', labRows.map((r, i) => (i === idx ? updated : r)))
}

function reportNoFromAudit(audit: EntryRow): string {
  return String(audit[LK.reportNo] ?? '')
}
