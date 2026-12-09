<template>
  <section class="page audit-page" data-module="audit">
    <header class="page-head">
      <div>
        <h2>数据审核待办</h2>
        <p class="page-desc">
          报告审核任务按「样本 + 复测版本」标明待办归属；每条任务只能办理其绑定的那一版分析报告，
          提交通过或驳回后结论精确回写对应报告台账，初版结论不会套用到复测版。
        </p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记数据审核
        </button>
        <a class="btn" data-testid="goto-lab" href="/lab">返回分析报告台账</a>
      </div>
    </header>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <form class="filter-bar" @submit.prevent="reload">
      <label class="filter-item">
        <span>审核编号</span>
        <input v-model="textFilters['审核编号']" data-testid="filter-审核编号" placeholder="按审核编号检索" />
      </label>
      <label class="filter-item">
        <span>审核结论</span>
        <input v-model="textFilters['审核结论']" data-testid="filter-审核结论" placeholder="按结论检索" />
      </label>
      <label class="filter-item">
        <span>审核日期</span>
        <input v-model="textFilters['审核日期']" data-testid="filter-审核日期" placeholder="YYYY-MM-DD" />
      </label>
      <label class="filter-item">
        <span>待办归属（样本）</span>
        <select v-model="sampleFilter" data-testid="audit-sample-select">
          <option value="">全部样本</option>
          <option v-for="sample in sampleOptions" :key="sample" :value="sample">{{ sample }}</option>
        </select>
      </label>
      <label class="filter-item">
        <span>复测版本</span>
        <select v-model="versionFilter" data-testid="audit-version-select">
          <option value="">全部版本</option>
          <option value="v1">v1（初版）</option>
          <option value="v2">v2（复测版）</option>
          <option value="v3">v3（第三版）</option>
        </select>
      </label>
      <label class="filter-item">
        <span>办理状态</span>
        <select v-model="stateFilter" data-testid="audit-state-select">
          <option value="">全部状态</option>
          <option value="pending">待办理</option>
          <option value="concluded">已办结</option>
          <option value="returned">退回重新送审</option>
          <option value="unlinked">关联待核对</option>
        </select>
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll">
      <table class="data-table audit-table">
        <thead>
          <tr>
            <th>审核编号</th>
            <th>待办归属（样本 / 版本 / 负责人）</th>
            <th>关联报告登记号</th>
            <th>审核结论</th>
            <th>审核日期</th>
            <th>任务资格</th>
            <th>可执行审核操作</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="view in visibleViews"
            :key="String(view.audit.id)"
            :data-testid="`row-${view.audit.id}`"
            :data-status="String(view.audit.status)"
            :data-sample="view.sample"
            :data-version="view.version"
            :data-task-state="view.state"
          >
            <td>
              <strong>{{ view.audit['审核编号'] }}</strong>
              <small class="cell-sub">登记号 {{ view.audit['登记编号'] }}</small>
            </td>
            <td>
              <span class="owner-badge" :class="ownerBadgeClass(view)" :data-testid="`owner-${view.audit.id}`">
                {{ view.ownerLabel }}
              </span>
              <small class="cell-sub">负责人：{{ view.audit['负责人'] || '—' }}</small>
              <small v-if="view.method" class="cell-sub">方法：{{ view.method }}</small>
            </td>
            <td><code class="report-no">{{ view.reportNo || '—' }}</code></td>
            <td>
              <span class="conclusion-text" :class="conclusionClass(view.conclusion)">{{ view.conclusion || '待审核' }}</span>
            </td>
            <td>{{ view.audit['审核日期'] ?? '—' }}</td>
            <td>
              <span class="qualification-tag" :class="`qual-${view.state}`" :data-testid="`qualification-${view.audit.id}`">
                {{ qualificationShort(view) }}
              </span>
            </td>
            <td class="row-actions">
              <template v-if="isReportTask(view.audit)">
                <button
                  v-if="view.canReview"
                  class="link action-pass"
                  type="button"
                  :data-testid="`action-${view.audit.id}-审核通过`"
                  @click="quickReview(view, PASS_CONCLUSION)"
                >
                  审核通过
                </button>
                <button
                  v-if="view.canReview"
                  class="link action-reject"
                  type="button"
                  :data-testid="`action-${view.audit.id}-审核驳回`"
                  @click="quickReview(view, REJECT_CONCLUSION)"
                >
                  审核驳回
                </button>
                <button
                  v-if="view.canReturnForResubmit"
                  class="link action-return"
                  type="button"
                  :data-testid="`action-${view.audit.id}-退回重新送审`"
                  @click="quickReturn(view)"
                >
                  退回初版重新送审
                </button>
                <button
                  class="link action-detail"
                  type="button"
                  :data-testid="`audit-open-${view.audit.id}`"
                  @click="openTask(view.audit)"
                >
                  {{ view.state === 'pending' ? '进入任务核对' : '回查结论' }}
                </button>
              </template>
              <template v-else>
                <button
                  v-for="action in GENERIC_ACTIONS"
                  :key="action"
                  class="link"
                  type="button"
                  :data-testid="`action-${view.audit.id}-${action}`"
                  @click="runGenericAction(action, view.audit)"
                >
                  {{ action }}
                </button>
                <button class="link action-detail" type="button" :data-testid="`audit-open-${view.audit.id}`" @click="openTask(view.audit)">
                  查看
                </button>
              </template>
            </td>
          </tr>
          <tr v-if="!visibleViews.length">
            <td colspan="7" class="empty-state">暂无符合条件的数据审核任务</td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 审核任务详情 / 办理弹窗：核对初版材料与复测版的资格后提交结论 -->
    <div v-if="activeView" class="modal-backdrop" data-testid="audit-detail-modal" @click.self="closeTask">
      <div class="modal audit-modal" role="dialog" aria-modal="true">
        <h3>
          报告审核任务 {{ activeView.audit['审核编号'] }}
          <span class="modal-state" :class="`qual-${activeView.state}`">{{ qualificationShort(activeView) }}</span>
        </h3>
        <p class="owner-line" :data-testid="`modal-owner-${activeView.audit.id}`">待办归属：<strong>{{ activeView.ownerLabel }}</strong></p>

        <div class="material-panel" data-testid="task-material">
          <h4>被审核的分析报告材料（版本绑定）</h4>
          <dl class="material-grid">
            <div><dt>样本编号</dt><dd data-testid="material-sample">{{ activeView.sample || '—' }}</dd></div>
            <div><dt>报告版本</dt><dd data-testid="material-version">{{ activeView.versionText }}</dd></div>
            <div><dt>登记编号</dt><dd><code>{{ activeView.reportNo || '—' }}</code></dd></div>
            <div><dt>检测指标</dt><dd>{{ activeView.lab ? activeView.lab['检测指标'] : '—' }}</dd></div>
            <div><dt>分析方法</dt><dd>{{ activeView.method || (activeView.lab ? activeView.lab['分析方法'] : '—') }}</dd></div>
            <div><dt>报告台账状态</dt><dd data-testid="material-report-status">{{ activeView.lab ? activeView.lab.status : '未找到' }}</dd></div>
            <div><dt>报告负责人</dt><dd>{{ activeView.lab ? activeView.lab['负责人'] : activeView.audit['负责人'] }}</dd></div>
            <div><dt>审核日期</dt><dd>{{ activeView.audit['审核日期'] || '—' }}</dd></div>
          </dl>
        </div>

        <p class="qualification-text" data-testid="qualification-text">{{ activeView.qualificationText }}</p>

        <div v-if="activeView.canReview" class="review-form">
          <label class="create-field">
            <span>审核意见（可选，随结论留痕）</span>
            <textarea
              v-model="opinion"
              class="review-opinion"
              rows="3"
              data-testid="review-opinion"
              placeholder="核对初版/复测材料后的审核意见"
            ></textarea>
          </label>
          <div class="review-actions">
            <button class="btn primary pass" type="button" data-testid="review-pass" @click="submitModalReview(PASS_CONCLUSION)">
              提交审核通过
            </button>
            <button class="btn danger" type="button" data-testid="review-reject" @click="submitModalReview(REJECT_CONCLUSION)">
              提交审核驳回
            </button>
            <button
              v-if="activeView.canReturnForResubmit"
              class="btn warn"
              type="button"
              data-testid="review-return"
              @click="submitReturn"
            >
              初版需重新送审（退回）
            </button>
            <button class="btn" type="button" @click="closeTask">取消</button>
          </div>
        </div>

        <div v-else class="review-history" data-testid="review-history">
          <h4>办理记录与结论回查</h4>
          <ul v-if="activeView.history.length">
            <li v-for="(item, index) in activeView.history" :key="index">
              <span class="history-at">{{ formatAt(item.at) }}</span>
              <span class="history-action">{{ item.action }}</span>
              <span v-if="item.conclusion" class="history-conclusion" :class="conclusionClass(item.conclusion)">{{ item.conclusion }}</span>
              <span v-if="item.opinion" class="history-opinion">意见：{{ item.opinion }}</span>
            </li>
          </ul>
          <p v-else class="muted">暂无办理记录。</p>
          <div class="page-actions">
            <button class="btn primary" type="button" @click="closeTask">关闭</button>
          </div>
        </div>
      </div>
    </div>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记数据审核记录</h3>
        <label v-for="field in AUDIT_FIELDS" :key="field" class="create-field">
          <span>{{ field }}{{ field === '审核编号' || field === '审核结论' || field === '审核日期' ? ' *' : '' }}</span>
          <input v-model="createValues[field]" :data-testid="`create-${field}`" :required="['审核编号','审核结论','审核日期'].includes(field)" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <footer class="page-foot">
      <span>共 {{ visibleViews.length }} 条审核任务{{ sampleFilter ? `（归属样本：${sampleFilter}）` : '' }}</span>
      <span v-if="sideEffectNote" class="side-effect-note" data-testid="side-note">{{ sideEffectNote }}</span>
      <span v-if="errorMessage" class="error-text" data-testid="error-message">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import { createEntry, runAction as applyAction } from '@/api/local-service'
import { listRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import { rejectAuditAndRevert } from '@/domain/audit'
import {
  PASS_CONCLUSION,
  REJECT_CONCLUSION,
  buildAuditTaskView,
  normalizeVersion,
  reconcileReportAuditLinks,
  type AuditTaskView,
  type ReviewConclusion,
} from '@/domain/review-link'
import {
  returnReportAuditForResubmit,
  submitReportAudit,
} from '@/domain/audit-review'

const AUDIT_FIELDS = ['审核编号', '审核结论', '审核日期', '登记编号', '负责人', '生效版本', '附注']
const GENERIC_ACTIONS = ['提交审核', '提交确认', '撤回记录'] as const

const allAudits = ref<EntryRow[]>([])
const textFilters = ref<Record<string, string>>({ '审核编号': '', '审核结论': '', '审核日期': '' })
const sampleFilter = ref('')
const versionFilter = ref('')
const stateFilter = ref('')

const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})
const errorMessage = ref('')
const sideEffectNote = ref('')

const activeId = ref<number | null>(null)
const opinion = ref('')

const views = computed<AuditTaskView[]>(() => allAudits.value.map((a) => buildAuditTaskView(a)))

const sampleOptions = computed(() => {
  const seen = new Set<string>()
  for (const view of views.value) {
    if (view.sample) seen.add(view.sample)
  }
  return [...seen].sort()
})

const stats = computed(() => [
  { label: '审核任务总数', value: allAudits.value.length },
  { label: '待办理', value: views.value.filter((v) => v.state === 'pending').length },
  { label: '已办结', value: views.value.filter((v) => v.state === 'concluded').length },
])

const visibleViews = computed(() => {
  const textPairs = Object.entries(textFilters.value).filter(([, value]) => value.trim() !== '')
  return views.value.filter((view) => {
    const audit = view.audit
    const textOk = textPairs.every(([field, value]) => String(audit[field] ?? '').includes(value.trim()))
    if (!textOk) return false
    if (sampleFilter.value && view.sample !== sampleFilter.value) return false
    if (versionFilter.value) {
      if (normalizeVersion(view.version) !== versionFilter.value) return false
    }
    if (stateFilter.value && view.state !== stateFilter.value) return false
    return true
  })
})

const activeView = computed<AuditTaskView | null>(
  () => views.value.find((v) => Number(v.audit.id) === Number(activeId.value)) ?? null,
)

function isReportTask(audit: EntryRow): boolean {
  return audit['审核类型'] === '报告版本审核' || String(audit['附注'] ?? '').includes('关联分析报告')
}

function ownerBadgeClass(view: AuditTaskView): string {
  if (view.state === 'concluded') return 'owner-done'
  if (view.state === 'returned') return 'owner-return'
  if (view.isLatestVersion) return 'owner-current'
  if (view.isHistorical) return 'owner-historical'
  return 'owner-normal'
}

function qualificationShort(view: AuditTaskView): string {
  switch (view.state) {
    case 'concluded':
      return `已办结·${view.conclusion}`
    case 'returned':
      return '初版需重新送审'
    case 'unlinked':
      return '关联待核对'
    default:
      if (view.isLatestVersion && view.totalVersions >= 2) return `${view.versionText}·当前待审`
      if (view.isHistorical) return `${view.versionText}·历史材料可独立审`
      return `${view.versionText || '版本未标注'}·待审`
  }
}

function conclusionClass(conclusion: string): string {
  if (conclusion.includes('通过')) return 'conclusion-pass'
  if (conclusion.includes('驳回') || conclusion.includes('不通过')) return 'conclusion-reject'
  if (conclusion.includes('重新送审')) return 'conclusion-return'
  return 'conclusion-pending'
}

function formatAt(at: string): string {
  const date = new Date(at)
  if (Number.isNaN(date.getTime())) return at
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function resetFilters() {
  textFilters.value = { '审核编号': '', '审核结论': '', '审核日期': '' }
  sampleFilter.value = ''
  versionFilter.value = ''
  stateFilter.value = ''
  void reload()
}

function openCreate() {
  createValues.value = Object.fromEntries(AUDIT_FIELDS.map((field) => [field, field === '审核日期' ? new Date().toISOString().slice(0, 10) : '']))
  errorMessage.value = ''
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  try {
    const result = createEntry('audit', createValues.value)
    if (!result.ok) throw new Error(result.message)
    showCreate.value = false
    await reload()
    sideEffectNote.value = `审核记录 ${createValues.value['审核编号'] || ''} 已登记`
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

function openTask(audit: EntryRow) {
  activeId.value = Number(audit.id)
  opinion.value = ''
  errorMessage.value = ''
}

function closeTask() {
  activeId.value = null
  opinion.value = ''
}

async function quickReview(view: AuditTaskView, conclusion: ReviewConclusion) {
  errorMessage.value = ''
  sideEffectNote.value = ''
  const result = submitReportAudit(Number(view.audit.id), { conclusion })
  if (!result.ok) {
    errorMessage.value = result.message
    return
  }
  sideEffectNote.value = result.message
  await reload()
}

async function submitModalReview(conclusion: ReviewConclusion) {
  const view = activeView.value
  if (!view) return
  errorMessage.value = ''
  const result = submitReportAudit(Number(view.audit.id), { conclusion, opinion: opinion.value })
  if (!result.ok) {
    errorMessage.value = result.message
    return
  }
  sideEffectNote.value = result.message
  closeTask()
  await reload()
}

async function quickReturn(view: AuditTaskView) {
  errorMessage.value = ''
  sideEffectNote.value = ''
  const result = returnReportAuditForResubmit(Number(view.audit.id))
  if (!result.ok) {
    errorMessage.value = result.message
    return
  }
  sideEffectNote.value = result.message
  await reload()
}

async function submitReturn() {
  const view = activeView.value
  if (!view) return
  const result = returnReportAuditForResubmit(Number(view.audit.id), opinion.value)
  if (!result.ok) {
    errorMessage.value = result.message
    return
  }
  sideEffectNote.value = result.message
  closeTask()
  await reload()
}

async function runGenericAction(action: string, audit: EntryRow) {
  errorMessage.value = ''
  sideEffectNote.value = ''
  try {
    const result = await applyAction('audit', Number(audit.id), action)
    if (!result.ok) throw new Error(result.message)
    let note = result.message
    if (action === '提交审核') {
      const { revertCount } = rejectAuditAndRevert(audit)
      if (revertCount > 0) note += `；审核不通过，已撤回 ${revertCount} 条关联记录`
    }
    sideEffectNote.value = note
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  try {
    reconcileReportAuditLinks()
    const rows = listRows('audit')
    if (current !== requestNumber) return
    allAudits.value = rows
  } catch (error) {
    if (current === requestNumber) {
      errorMessage.value = error instanceof Error ? error.message : '审核列表读取失败'
    }
  }
}

/** 从 URL 查询参数进入：/audit?sample=TX-001&version=v1&reportNo=LAB-...&task=AUDIT-0004 */
function applyUrlQuery() {
  if (typeof window === 'undefined') return
  const query = new URLSearchParams(window.location.search)
  const sample = query.get('sample')
  if (sample) sampleFilter.value = sample
  const version = query.get('version')
  if (version) versionFilter.value = normalizeVersion(version)
  const state = query.get('state')
  if (state) stateFilter.value = state
  const reportNo = query.get('reportNo')
  if (reportNo) {
    const target = views.value.find((v) => v.reportNo === reportNo)
    if (target) activeId.value = Number(target.audit.id)
  }
  const task = query.get('task')
  if (task) {
    const target = allAudits.value.find(
      (a) => String(a['审核编号']) === task || String(a.id) === task,
    )
    if (target) activeId.value = Number(target.id)
  }
}

onMounted(async () => {
  await reload()
  applyUrlQuery()
})
</script>

<style scoped>
.audit-page .page-desc { max-width: 980px; }
.audit-page :deep(.btn[href]) { text-decoration: none; display: inline-flex; align-items: center; }
.cell-sub { display: block; color: var(--muted); font-size: 11px; margin-top: 2px; white-space: nowrap; }
.report-no { font-size: 12px; background: #eef2f7; border-radius: 4px; padding: 1px 5px; white-space: nowrap; }
.owner-badge {
  display: inline-block; border-radius: 999px; padding: 3px 10px; font-size: 12px; font-weight: 700;
  border: 1px solid transparent; white-space: nowrap; margin-bottom: 2px;
}
.owner-current { background: #e7f4ec; color: #1d6b45; border-color: #9fcfb4; }
.owner-historical { background: #fff4e5; color: #9a5b00; border-color: #f0c98d; }
.owner-normal { background: #eef2f7; color: #334155; border-color: #cbd5e1; }
.owner-done { background: #e6ede7; color: #344e40; border-color: #b9cdc1; }
.owner-return { background: #fdecec; color: #b42318; border-color: #f0b4b4; }
.conclusion-text { font-size: 13px; }
.conclusion-pass { color: #1d6b45; font-weight: 700; }
.conclusion-reject { color: #b42318; font-weight: 700; }
.conclusion-return { color: #9a5b00; font-weight: 700; }
.conclusion-pending { color: #50665e; }
.qualification-tag { display: inline-block; border-radius: 6px; padding: 3px 8px; font-size: 12px; white-space: nowrap; }
.qual-pending { background: #e8f0fe; color: #1f4fa8; }
.qual-concluded { background: #e6ede7; color: #344e40; }
.qual-returned { background: #fff4e5; color: #9a5b00; }
.qual-unlinked { background: #fdecec; color: #b42318; }
.action-pass { color: #1d6b45 !important; font-weight: 700; }
.action-reject { color: #b42318 !important; font-weight: 700; }
.action-return { color: #9a5b00 !important; }
.action-detail { margin-left: 4px; }
.audit-modal { width: min(720px, 100%); }
.modal-state { float: right; font-size: 12px; font-weight: 400; border-radius: 999px; padding: 2px 10px; }
.owner-line { font-size: 13px; color: #344e40; margin: 8px 0 12px; }
.material-panel { border: 1px solid var(--border); border-radius: 10px; padding: 12px 14px; background: #fafdfb; margin-bottom: 12px; }
.material-panel h4 { margin: 0 0 10px; font-size: 13px; color: #344e40; }
.material-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 18px; margin: 0; }
.material-grid dt { font-size: 12px; color: var(--muted); }
.material-grid dd { margin: 2px 0 0; font-size: 13px; }
.qualification-text {
  font-size: 13px; line-height: 1.7; background: #eef6f1; border-left: 3px solid #2f7d5b;
  border-radius: 6px; padding: 8px 12px; margin: 0 0 14px; color: #193b2e;
}
.review-opinion { width: 100%; box-sizing: border-box; border: 1px solid #9eafa4; border-radius: 6px; padding: 8px; font: inherit; resize: vertical; }
.review-actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 6px; }
.btn.danger { background: #b42318; border-color: #b42318; color: #fff; }
.btn.warn { background: #b5740a; border-color: #b5740a; color: #fff; }
.review-history h4 { font-size: 14px; margin: 0 0 8px; }
.review-history ul { list-style: none; margin: 0 0 12px; padding: 0; }
.review-history li { display: flex; flex-wrap: wrap; gap: 8px; align-items: baseline; border-bottom: 1px dashed var(--border); padding: 6px 0; font-size: 12px; }
.history-at { color: var(--muted); font-family: monospace; }
.history-action { color: #192e27; }
.history-conclusion { font-weight: 700; }
.history-opinion { color: var(--muted); width: 100%; }
.muted { color: var(--muted); font-size: 12px; }
.side-effect-note { color: #1d6b45; }
</style>
