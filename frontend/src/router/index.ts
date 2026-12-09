/**
 * 极简路径解析（本地单页工作台）。
 *
 * 分析报告 / 数据审核是可直接通过 URL 访问的独立页面，导航使用普通 <a href>
 * 整页进入（与验收时「清空缓存后直接访问 /lab」的方式一致），因此不再静态
 * 牵入 vue-router 运行时，保证分析报告首屏脚本传输量低于预算。
 * 其余 16 个业务模块仍由通用 WorkbenchView 按模块键渲染。
 */

export type AppRouteKey = 'overview' | 'lab' | 'audit' | 'workbench'

export type ResolvedRoute = {
  key: AppRouteKey
  moduleKey?: string
}

const KNOWN_MODULE_KEYS = new Set([
  'station',
  'water',
  'noise',
  'air',
  'soil',
  'patrol',
  'device',
  'lab',
  'photo',
  'flow',
  'plankton',
  'sediment',
  'alert',
  'transfer',
  'calibration',
  'monthly',
  'handover',
  'audit',
])

export function resolveAppRoute(pathname: string): ResolvedRoute {
  const path = (pathname || '/').split('?')[0].replace(/\/+$/, '') || '/'
  if (path === '/' || path === '/index.html') return { key: 'overview' }
  if (path === '/lab') return { key: 'lab' }
  if (path === '/audit') return { key: 'audit' }
  const segment = path.match(/^\/([A-Za-z0-9_-]+)$/)
  if (segment && KNOWN_MODULE_KEYS.has(segment[1])) {
    return { key: 'workbench', moduleKey: segment[1] }
  }
  return { key: 'overview' }
}
