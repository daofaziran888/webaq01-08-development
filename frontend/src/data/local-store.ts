import { SEED_ROWS } from './seed'
import type { EntryRow } from '@/data/types'

// 本地持久化：数据放在 localStorage 里，刷新、关掉再打开都还在。
const STORAGE_KEY = 'enviro-monitor-desk:entries'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function hasLocalStorage(): boolean {
  return typeof window !== 'undefined' && !!window.localStorage
}

/** 直接读取浏览器里最新的持久化数据（跨标签页 / 跨页面写入都能读到）。 */
function readPersisted(): Record<string, EntryRow[]> | null {
  if (!hasLocalStorage()) return null
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) return null
  try {
    return JSON.parse(raw) as Record<string, EntryRow[]>
  } catch {
    return null
  }
}

function seedStorage(): Record<string, EntryRow[]> {
  const fallback = clone(SEED_ROWS)
  if (hasLocalStorage()) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback))
  }
  return fallback
}

// 同页面内的缓存对象；每次 allRows 都会与 localStorage 最新内容合并，
// 保证「复测页生成 v2」与「审核页提交旧任务」交叠时不会用陈旧数组覆盖新记录。
let cache: Record<string, EntryRow[]> | null = null

export function allRows(): Record<string, EntryRow[]> {
  const persisted = readPersisted()
  if (persisted) {
    cache = { ...clone(SEED_ROWS), ...persisted }
    return cache
  }
  if (cache === null) {
    cache = seedStorage()
  }
  return cache
}

export function listRows(key: string): EntryRow[] {
  return allRows()[key] ?? []
}

export function saveRows(key: string, rows: EntryRow[]): void {
  // 以磁盘最新数据为底再替换单个模块，避免其他标签页刚写入的记录被旧快照覆盖。
  const next = { ...allRows(), [key]: rows }
  cache = next
  if (hasLocalStorage()) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  }
}

export function resetRows(key: string): EntryRow[] {
  const rows = clone(SEED_ROWS[key] ?? [])
  saveRows(key, rows)
  return rows
}

export function storageKey(): string {
  return STORAGE_KEY
}
