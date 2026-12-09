/**
 * TX-001 同一样本初版（v1）/ 复测版（v2）的版本化审核任务断言。
 * 覆盖：按样本+版本建任务、同版本幂等、结论精确回写、跨版本隔离、
 * 旧附注记录补链、退回重新送审后复用同一任务编号。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { saveRows, listRows } from '@/data/local-store'
import { SEED_ROWS } from '@/data/seed'
import type { EntryRow } from '@/data/types'
import {
  LK,
  buildAuditTaskView,
  createVersionAuditForLab,
  reconcileReportAuditLinks,
} from '@/domain/review-link'
import { submitReportAudit, returnReportAuditForResubmit } from '@/domain/audit-review'

function resetAllData() {
  for (const [key, rows] of Object.entries(SEED_ROWS)) {
    saveRows(key, rows.map((r) => ({ ...r })))
  }
}

function labRow(over: Partial<EntryRow> & { id: number }): EntryRow {
  return {
    status: '已确认',
    pending: false,
    abnormal: false,
    '样本编号': 'TX-001',
    '检测指标': 'COD',
    '分析方法': '方法',
    '登记编号': `LAB-TX-001-V${over.id - 3}`,
    '负责人': '分析师',
    '生效版本': 'v1',
    '附注': '',
    ...over,
  } as EntryRow
}

beforeEach(() => resetAllData())

describe('TX-001 版本化审核任务', () => {
  it('v1 与 v2 各自生成绑定样本+版本+登记号的审核任务', () => {
    const v1 = labRow({ id: 4, '分析方法': '重铬酸钾法', '生效版本': 'v1', '登记编号': 'LAB-TX-001-V1' })
    const v2 = labRow({ id: 5, '分析方法': '高锰酸盐法', '生效版本': 'v2', '登记编号': 'LAB-TX-001-V2' })
    saveRows('lab', [...listRows('lab'), v1, v2])

    const r1 = createVersionAuditForLab(v1)
    const r2 = createVersionAuditForLab(v2)
    expect(r1.created).toBe(true)
    expect(r2.created).toBe(true)
    expect(r1.audit['审核编号']).toBe('AUDIT-0004')
    expect(r2.audit['审核编号']).toBe('AUDIT-0005')
    expect(r1.audit[LK.sample]).toBe('TX-001')
    expect(r1.audit[LK.version]).toBe('v1')
    expect(r1.audit[LK.reportNo]).toBe('LAB-TX-001-V1')
    expect(r2.audit[LK.version]).toBe('v2')
    expect(r2.audit[LK.reportNo]).toBe('LAB-TX-001-V2')
    expect(r1.audit[LK.ownerLabel]).toContain('TX-001')
    expect(r1.audit[LK.ownerLabel]).toContain('v1')
  })

  it('同一版本重复提交只复用任务，不重复产生审核资格', () => {
    const v1 = labRow({ id: 4, '生效版本': 'v1', '登记编号': 'LAB-TX-001-V1' })
    saveRows('lab', [...listRows('lab'), v1])
    const first = createVersionAuditForLab(v1)
    const second = createVersionAuditForLab(v1)
    expect(first.created).toBe(true)
    expect(second.created).toBe(false)
    expect(second.reused).toBe(true)
    expect(second.audit.id).toBe(first.audit.id)
    const txAudits = listRows('audit').filter((a) => a[LK.sample] === 'TX-001')
    expect(txAudits).toHaveLength(1)
  })

  it('驳回 v1 只回写 v1 报告，通过 v2 只回写 v2，其他样本不受影响', () => {
    const seedLabBefore = listRows('lab').map((r) => ({ id: r.id, status: r.status }))
    const v1 = labRow({ id: 4, '生效版本': 'v1', '登记编号': 'LAB-TX-001-V1' })
    const v2 = labRow({ id: 5, '生效版本': 'v2', '登记编号': 'LAB-TX-001-V2' })
    saveRows('lab', [...listRows('lab'), v1, v2])
    const a1 = createVersionAuditForLab(v1).audit
    const a2 = createVersionAuditForLab(v2).audit

    const reject = submitReportAudit(Number(a1.id), { conclusion: '审核驳回', opinion: '初版需复核' })
    expect(reject.ok).toBe(true)
    expect(reject.reportNo).toBe('LAB-TX-001-V1')
    expect(reject.reportStatus).toBe('已撤回')

    const pass = submitReportAudit(Number(a2.id), { conclusion: '审核通过' })
    expect(pass.ok).toBe(true)
    expect(pass.reportNo).toBe('LAB-TX-001-V2')
    expect(pass.reportStatus).toBe('已确认')

    const labs = listRows('lab')
    const l1 = labs.find((r) => r['登记编号'] === 'LAB-TX-001-V1')!
    const l2 = labs.find((r) => r['登记编号'] === 'LAB-TX-001-V2')!
    expect(l1.status).toBe('已撤回')
    expect(l1.abnormal).toBe(true)
    expect(l1['审核结论']).toBe('审核驳回')
    expect(l1['审核编号']).toBe('AUDIT-0004')
    expect(l2.status).toBe('已确认')
    expect(l2['审核结论']).toBe('审核通过')
    expect(l2['审核编号']).toBe('AUDIT-0005')

    // 种子样本状态原样保留
    for (const before of seedLabBefore) {
      const now = labs.find((r) => r.id === before.id)!
      expect(now.status).toBe(before.status)
    }
    // 审核结论各自独立且可回查
    const audits = listRows('audit')
    expect(audits.find((a) => a.id === a1.id)?.['审核结论']).toBe('审核驳回')
    expect(audits.find((a) => a.id === a2.id)?.['审核结论']).toBe('审核通过')
  })

  it('已办结任务不能重复提交结论', () => {
    const v1 = labRow({ id: 4, '生效版本': 'v1', '登记编号': 'LAB-TX-001-V1' })
    saveRows('lab', [...listRows('lab'), v1])
    const a1 = createVersionAuditForLab(v1).audit
    expect(submitReportAudit(Number(a1.id), { conclusion: '审核通过' }).ok).toBe(true)
    const again = submitReportAudit(Number(a1.id), { conclusion: '审核驳回' })
    expect(again.ok).toBe(false)
    expect(listRows('audit').find((a) => a.id === a1.id)?.['审核结论']).toBe('审核通过')
  })

  it('旧版仅含「关联分析报告 TX-001」附注的两条任务按版本顺序补链', () => {
    const v1 = labRow({ id: 4, '生效版本': 'v1', '登记编号': 'LAB-TX-001-01' })
    const v2 = labRow({ id: 5, '生效版本': 'v2', '登记编号': 'LAB-TX-001-02' })
    saveRows('lab', [...listRows('lab'), v1, v2])
    const legacyA1: EntryRow = {
      id: 4, status: '草稿', pending: true, abnormal: false,
      '审核编号': 'AUDIT-0004', '审核结论': '待审核', '审核日期': '2026-12-09',
      '登记编号': 'AUDIT-0004', '负责人': '审核员', '生效版本': '', '附注': '关联分析报告 TX-001',
    }
    const legacyA2: EntryRow = {
      id: 5, status: '草稿', pending: true, abnormal: false,
      '审核编号': 'AUDIT-0005', '审核结论': '待审核', '审核日期': '2026-12-09',
      '登记编号': 'AUDIT-0005', '负责人': '审核员', '生效版本': '', '附注': '关联分析报告 TX-001',
    }
    saveRows('audit', [...listRows('audit'), legacyA1, legacyA2])

    const changed = reconcileReportAuditLinks()
    expect(changed).toBe(2)
    const a1 = listRows('audit').find((a) => a.id === 4)!
    const a2 = listRows('audit').find((a) => a.id === 5)!
    expect(a1[LK.version]).toBe('v1')
    expect(a1[LK.reportNo]).toBe('LAB-TX-001-01')
    expect(a2[LK.version]).toBe('v2')
    expect(a2[LK.reportNo]).toBe('LAB-TX-001-02')

    const view1 = buildAuditTaskView(a1)
    expect(view1.state).toBe('pending')
    expect(view1.isHistorical).toBe(true)
    expect(view1.canReview).toBe(true)
    expect(view1.availableActions).toContain('审核驳回')
  })

  it('初版退回重新送审后，同版本再次生成复用原任务编号', () => {
    const v1 = labRow({ id: 4, '生效版本': 'v1', '登记编号': 'LAB-TX-001-V1' })
    const v2 = labRow({ id: 5, '生效版本': 'v2', '登记编号': 'LAB-TX-001-V2' })
    saveRows('lab', [...listRows('lab'), v1, v2])
    const a1 = createVersionAuditForLab(v1).audit
    createVersionAuditForLab(v2)

    const returned = returnReportAuditForResubmit(Number(a1.id), '请补充方法比对')
    expect(returned.ok).toBe(true)
    expect(listRows('lab').find((r) => r['登记编号'] === 'LAB-TX-001-V1')?.status).toBe('待确认')

    // 分析师对同一 v1 再次点击生成报告
    const reResult = createVersionAuditForLab(v1)
    expect(reResult.reactivated).toBe(true)
    expect(reResult.audit.id).toBe(a1.id)
    expect(reResult.audit['审核编号']).toBe('AUDIT-0004')
    expect(reResult.audit.status).toBe('草稿')
    expect(reResult.audit['审核结论']).toBe('待审核')
    // TX-001 仍然只有两条审核任务
    expect(listRows('audit').filter((a) => a[LK.sample] === 'TX-001')).toHaveLength(2)
  })
})
