<template>
  <section class="page lab-page" data-module="lab">
    <header class="page-head">
      <div>
        <h2>分析报告台账</h2>
        <p class="page-desc">
          同一样本的不同分析方法分别出具初版（v1）与复测版（v2），按「样本 + 报告版本 + 登记编号」管理；
          生成报告即产生对应版本的数据审核任务，审核结论回写本台账。
        </p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记分析报告
        </button>
        <button class="btn" data-testid="export" type="button" @click="exportRows">
          导出分析报告清单
        </button>
        <a class="btn" data-testid="goto-audit" href="/audit">前往数据审核</a>
      </div>
    </header>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
      <span class="legend-item lab-legend">版本归属：v1 初版 · v2 复测版（同一样本的新一版分析依据，不是不相干样品）</span>
    </p>

    <!-- 样本版本链路：选择 TX-001 后可核对 v1 / v2 两版依据与审核回写 -->
    <div v-if="txGroups.length" class="version-chain" data-testid="version-chain">
      <h4>样本版本链路</h4>
      <div v-for="group in txGroups" :key="group.sample" class="version-chain-group" :data-sample="group.sample">
        <span class="chain-sample" data-testid="chain-sample">{{ group.sample }}</span>
        <span
          v-for="v in group.versions"
          :key="v.reportNo + v.version"
          class="chain-version"
          :class="{ current: v.isLatest }"
          :data-testid="`chain-version-${group.sample}-${v.version}`"
        >
          <strong>{{ v.versionText }}</strong>
          <code>{{ v.reportNo }}</code>
          <em :data-testid="`chain-status-${group.sample}-${v.version}`">{{ v.reportStatus }}</em>
          <small v-if="v.auditNo">审核 {{ v.auditNo }} · {{ v.conclusion }}</small>
        </span>
      </div>
    </div>

    <form class="filter-bar" @submit.prevent="reload">
      <label class="filter-item">
        <span>样本编号（可选择 TX-001）</span>
        <input
          v-model="filters['样本编号']"
          data-testid="filter-样本编号"
          placeholder="按样本编号检索，如 TX-001"
          list="lab-sample-list"
        />
        <datalist id="lab-sample-list">
          <option v-for="sample in sampleOptions" :key="sample" :value="sample"></option>
        </datalist>
      </label>
      <label class="filter-item">
        <span>样本选择器</span>
        <select v-model="filters['样本编号']" data-testid="sample-select" @change="reload">
          <option value="">全部样本</option>
          <option v-for="sample in sampleOptions" :key="sample" :value="sample">{{ sample }}</option>
        </select>
      </label>
      <label class="filter-item">
        <span>检测指标</span>
        <input v-model="filters['检测指标']" data-testid="filter-检测指标" placeholder="按检测指标检索" />
      </label>
      <label class="filter-item">
        <span>分析方法</span>
        <input v-model="filters['分析方法']" data-testid="filter-分析方法" placeholder="按分析方法检索" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll">
      <table class="data-table lab-table">
        <thead>
          <tr>
            <th>样本编号</th>
            <th>报告版本</th>
            <th>检测指标</th>
            <th>分析方法</th>
            <th>登记编号</th>
            <th>负责人</th>
            <th>当前状态</th>
            <th>审核结论回写</th>
            <th>可执行动作</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in rows"
            :key="String(row.id)"
            :data-testid="`row-${row.id}`"
            :data-status="String(row.status)"
            :data-sample="String(row['样本编号'] ?? '')"
            :data-version="String(row['生效版本'] ?? '')"
          >
            <td class="cell-sample">{{ row['样本编号'] ?? '—' }}</td>
            <td>
              <span class="version-badge" :class="versionBadgeClass(row)" :data-testid="`version-badge-${row.id}`">
                {{ versionLabel(row['生效版本']) }}
              </span>
            </td>
            <td>{{ row['检测指标'] ?? '—' }}</td>
            <td>{{ row['分析方法'] ?? '—' }}</td>
            <td><code class="report-no">{{ row['登记编号'] ?? '—' }}</code></td>
            <td>{{ row['负责人'] ?? '—' }}</td>
            <td>
              <span class="status-pill" :class="`status-${row.status}`">{{ row.status }}</span>
            </td>
            <td>
              <template v-if="row['审核编号']">
                <span class="audit-writeback" :class="conclusionClass(String(row['审核结论'] ?? ''))">
                  {{ row['审核结论'] || '待审核' }}
                  <small>{{ row['审核编号'] }}<span v-if="row['审核日期']"> · {{ row['审核日期'] }}</span></small>
                </span>
              </template>
              <span v-else class="muted">尚未送审</span>
            </td>
            <td class="row-actions">
              <button
                v-for="action in ROW_ACTIONS"
                :key="action"
                class="link"
                type="button"
                :data-testid="`action-${row.id}-${action}`"
                @click="runRowAction(action, row)"
              >
                {{ action }}
              </button>
              <a
                class="link link-audit"
                :data-testid="`row-audit-${row.id}`"
                :href="`/audit?reportNo=${encodeURIComponent(String(row['登记编号'] ?? ''))}`"
              >
                查看审核
              </a>
            </td>
          </tr>
          <tr v-if="!rows.length">
            <td colspan="9" class="empty-state">暂无分析报告数据，可先登记分析报告（同一样本可继续登记复测版本）</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记分析报告（样本与版本）</h3>
        <p class="modal-hint">同一样本 TX-001 的复测请再登记一条并把版本标为 v2（复测版）；登记编号留空将按「LAB-样本-版本」自动生成。</p>
        <label class="create-field">
          <span>样本编号（必填，如 TX-001）</span>
          <input
            v-model="createValues['样本编号']"
            data-testid="create-样本编号"
            placeholder="TX-001"
            list="lab-sample-list"
            required
          />
        </label>
        <label class="create-field">
          <span>检测指标（必填）</span>
          <input v-model="createValues['检测指标']" data-testid="create-检测指标" placeholder="如 COD / 高锰酸盐指数" required />
        </label>
        <label class="create-field">
          <span>分析方法（必填，两种方法先后出 v1 / v2）</span>
          <input v-model="createValues['分析方法']" data-testid="create-分析方法" placeholder="如 重铬酸钾法 / 高锰酸盐法" required />
        </label>
        <label class="create-field">
          <span>报告版本（生效版本，如 v1 初版 / v2 复测版；留空按样本自动递增）</span>
          <input
            v-model="createValues['生效版本']"
            data-testid="create-生效版本"
            placeholder="v1"
            list="lab-version-list"
          />
          <datalist id="lab-version-list">
            <option value="v1">v1 初版</option>
            <option value="v2">v2 复测版</option>
            <option value="v3">v3 第三版</option>
          </datalist>
        </label>
        <label class="create-field">
          <span>登记编号（兼容已有登记号；留空自动生成）</span>
          <input v-model="createValues['登记编号']" data-testid="create-登记编号" placeholder="LAB-TX-001-V1" />
        </label>
        <label class="create-field">
          <span>负责人</span>
          <input v-model="createValues['负责人']" data-testid="create-负责人" placeholder="分析师" />
        </label>
        <label class="create-field">
          <span>附注</span>
          <input v-model="createValues['附注']" data-testid="create-附注" placeholder="可选" />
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
      <span>共 {{ total }} 条分析报告台账记录{{ activeSample ? `（当前筛选样本：${activeSample}）` : '' }}</span>
      <span v-if="sideEffectNote" class="side-effect-note" data-testid="side-note">{{ sideEffectNote }}</span>
      <span v-if="errorMessage" class="error-text" data-testid="error-message">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import { listRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import {
  createLabEntry,
  exportLabCsv,
  filterLabRows,
  runLabAction,
  validate as validateLab,
  STATUS_ORDER,
} from '@/domain/lab'
import {
  buildReportNo,
  createVersionAuditForLab,
  nextVersionForSample,
  normalizeVersion,
  reconcileReportAuditLinks,
  versionLabel,
} from '@/domain/review-link'

const ROW_ACTIONS = ['生成报告', '提交确认', '撤回记录'] as const

const rows = ref<EntryRow[]>([])
const allLabRows = ref<EntryRow[]>([])
const total = ref(0)
const errorMessage = ref('')
const sideEffectNote = ref('')
const filters = ref<Record<string, string>>({})
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})

const activeSample = computed(() => (filters.value['样本编号'] || '').trim())

const sampleOptions = computed(() => {
  const seen = new Set<string>()
  for (const row of allLabRows.value) {
    const sample = String(row['样本编号'] ?? '').trim()
    if (sample) seen.add(sample)
  }
  return [...seen].sort()
})

const stats = computed(() => [
  { label: '报告总数', value: allLabRows.value.length },
  { label: '待确认报告', value: allLabRows.value.filter((r) => r.status === '待确认').length },
  { label: '已确认报告', value: allLabRows.value.filter((r) => r.status === '已确认').length },
])

const statusSummary = computed(() =>
  STATUS_ORDER.map((status) => ({
    status,
    count: allLabRows.value.filter((row) => String(row.status) === status).length,
  })),
)

type ChainVersion = {
  version: string
  versionText: string
  reportNo: string
  reportStatus: string
  auditNo: string
  conclusion: string
  isLatest: boolean
}
type ChainGroup = { sample: string; versions: ChainVersion[] }

const txGroups = computed<ChainGroup[]>(() => {
  const bySample = new Map<string, EntryRow[]>()
  for (const row of allLabRows.value) {
    const sample = String(row['样本编号'] ?? '').trim()
    if (!sample) continue
    if (!bySample.has(sample)) bySample.set(sample, [])
    bySample.get(sample)!.push(row)
  }
  const audits = listRows('audit')
  const groups: ChainGroup[] = []
  for (const [sample, labRows] of bySample) {
    if (labRows.length < 2 && sample !== 'TX-001') continue
    const ordered = [...labRows].sort((a, b) => {
      const sa = Number(normalizeVersion(a['生效版本']).replace(/\D/g, '')) || 0
      const sb = Number(normalizeVersion(b['生效版本']).replace(/\D/g, '')) || 0
      if (sa !== sb) return sa - sb
      return Number(a.id) - Number(b.id)
    })
    const versions: ChainVersion[] = ordered.map((lab, index) => {
      const version = normalizeVersion(lab['生效版本']) || `v${index + 1}`
      const reportNo = String(lab['登记编号'] ?? '')
      const audit = audits.find((a) => {
        if (String(a['关联报告编号'] ?? '') === reportNo && reportNo) return true
        return String(a['关联样本'] ?? '') === sample && normalizeVersion(a['关联版本']) === version
      })
      return {
        version,
        versionText: versionLabel(version),
        reportNo,
        reportStatus: String(lab.status),
        auditNo: audit ? String(audit['审核编号'] ?? '') : String(lab['审核编号'] ?? ''),
        conclusion: audit ? String(audit['审核结论'] ?? '') : String(lab['审核结论'] ?? ''),
        isLatest: index === ordered.length - 1,
      }
    })
    groups.push({ sample, versions })
  }
  return groups.sort((a, b) =>
    a.sample === 'TX-001' ? -1 : b.sample === 'TX-001' ? 1 : a.sample.localeCompare(b.sample),
  )
})

function versionBadgeClass(row: EntryRow): string {
  const version = normalizeVersion(row['生效版本'])
  const seq = Number(version.replace(/\D/g, '')) || 0
  const sameSample = allLabRows.value.filter(
    (r) => String(r['样本编号'] ?? '') === String(row['样本编号'] ?? ''),
  )
  const maxSeq = sameSample.reduce(
    (max, r) => Math.max(max, Number(normalizeVersion(r['生效版本']).replace(/\D/g, '')) || 0),
    0,
  )
  if (seq === 1) return 'badge-v1'
  if (seq >= 2 && seq === maxSeq) return 'badge-v2-current'
  if (seq >= 2) return 'badge-vN'
  return 'badge-custom'
}

function conclusionClass(conclusion: string): string {
  if (conclusion.includes('通过')) return 'conclusion-pass'
  if (conclusion.includes('驳回') || conclusion.includes('不通过')) return 'conclusion-reject'
  if (conclusion.includes('重新送审')) return 'conclusion-return'
  return 'conclusion-pending'
}

function resetFilters() {
  filters.value = {}
  void reload()
}

async function exportRows() {
  errorMessage.value = ''
  try {
    const { filename, content } = exportLabCsv(filters.value)
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    document.body.appendChild(anchor)
    anchor.click()
    document.body.removeChild(anchor)
    URL.revokeObjectURL(url)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function openCreate() {
  createValues.value = {
    样本编号: filters.value['样本编号'] || '',
    检测指标: '',
    分析方法: '',
    登记编号: '',
    负责人: '',
    生效版本: '',
    附注: '',
  }
  errorMessage.value = ''
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  try {
    const values = { ...createValues.value }
    const missing = validateLab(values)
    if (missing.length) throw new Error(`缺少必填字段：${missing.join('、')}`)
    const sample = values['样本编号'].trim()
    const version = normalizeVersion(values['生效版本']) || nextVersionForSample(sample)
    values['生效版本'] = version
    if (!values['登记编号']?.trim()) values['登记编号'] = buildReportNo(sample, version)
    createLabEntry(values)
    showCreate.value = false
    // 登记后只按样本过滤，确保新登记的版本行一定在表格中可见、可点
    filters.value = { 样本编号: sample }
    await reload()
    sideEffectNote.value = `报告草稿已登记：${values['登记编号']}（${sample} · ${versionLabel(version)}）；点击该行「生成报告」出具正式报告并生成对应版本的审核任务`
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

async function runRowAction(action: string, row: EntryRow) {
  errorMessage.value = ''
  sideEffectNote.value = ''
  try {
    const result = runLabAction(Number(row.id), action)
    if (!result.ok) throw new Error(result.message)

    if (action === '生成报告') {
      const fresh = listRows('lab').find((r) => Number(r.id) === Number(row.id)) ?? result.row ?? row
      const created = createVersionAuditForLab(fresh)
      sideEffectNote.value = created.message
    } else {
      sideEffectNote.value = result.message
    }
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  errorMessage.value = ''
  try {
    reconcileReportAuditLinks()
    const all = listRows('lab')
    allLabRows.value = all
    const matched = filterLabRows(all, filters.value)
    if (current !== requestNumber) return
    rows.value = matched
    total.value = matched.length
  } catch (error) {
    if (current === requestNumber) {
      errorMessage.value = error instanceof Error ? error.message : '报告台账读取失败'
    }
  }
}

onMounted(reload)
</script>

<style scoped>
.lab-page .page-desc { max-width: 920px; }
.lab-page > .page-head .btn[href] { text-decoration: none; display: inline-flex; align-items: center; }
.version-chain {
  background: #fff; border: 1px solid var(--border); border-radius: 10px;
  padding: 12px 14px; margin: 0 0 12px;
}
.version-chain h4 { margin: 0 0 8px; font-size: 14px; color: #344e40; }
.version-chain-group { display: flex; flex-wrap: wrap; gap: 10px; align-items: stretch; margin-bottom: 8px; }
.version-chain-group:last-child { margin-bottom: 0; }
.chain-sample {
  align-self: center; font-weight: 700; font-size: 14px; background: #173c32; color: #fff;
  border-radius: 8px; padding: 8px 12px; white-space: nowrap;
}
.chain-version {
  display: grid; grid-template-columns: auto auto; gap: 2px 10px; align-items: center;
  border: 1px solid var(--border); border-radius: 8px; padding: 8px 12px; min-width: 220px;
  background: #fafdfb;
}
.chain-version.current { border-color: #2f7d5b; box-shadow: inset 0 0 0 1px #2f7d5b; background: #eef7f1; }
.chain-version strong { font-size: 13px; color: #163e32; }
.chain-version code { font-size: 12px; color: #50665e; }
.chain-version em { grid-column: 1 / -1; font-style: normal; font-size: 12px; color: #1f6feb; }
.chain-version small { grid-column: 1 / -1; font-size: 11px; color: #64748b; }
.lab-table td { vertical-align: top; }
.cell-sample { font-weight: 700; white-space: nowrap; }
.report-no { font-size: 12px; background: #eef2f7; border-radius: 4px; padding: 1px 5px; }
.version-badge {
  display: inline-block; border-radius: 999px; padding: 2px 10px; font-size: 12px;
  white-space: nowrap; border: 1px solid transparent;
}
.badge-v1 { background: #fff4e5; color: #9a5b00; border-color: #f0c98d; }
.badge-v2-current { background: #e7f4ec; color: #1d6b45; border-color: #9fcfb4; font-weight: 700; }
.badge-vN { background: #eef2f7; color: #334155; border-color: #cbd5e1; }
.badge-custom { background: #f1f5f9; color: #475569; }
.status-pill { display: inline-block; border-radius: 6px; padding: 2px 8px; font-size: 12px; background: #eef2f7; }
.status-pill.status-已确认 { background: #e7f4ec; color: #1d6b45; }
.status-pill.status-已撤回 { background: #fdecec; color: #b42318; }
.status-pill.status-待确认 { background: #fff4e5; color: #9a5b00; }
.audit-writeback { display: inline-flex; flex-direction: column; gap: 2px; font-size: 12px; }
.audit-writeback small { color: var(--muted); }
.conclusion-pass { color: #1d6b45; font-weight: 700; }
.conclusion-reject { color: #b42318; font-weight: 700; }
.conclusion-return { color: #9a5b00; font-weight: 700; }
.conclusion-pending { color: var(--muted); }
.muted { color: var(--muted); font-size: 12px; }
.link-audit { margin-left: 8px; }
.modal-hint { font-size: 12px; color: var(--muted); margin: 0 0 12px; line-height: 1.6; }
.lab-legend { background: #e7f4ec; color: #1d6b45; }
.side-effect-note { color: #1d6b45; }
</style>
