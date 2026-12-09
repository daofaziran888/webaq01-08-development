<template>
  <div class="app-shell">
    <aside class="app-side">
      <h1 class="app-title">环境监测记录</h1>
      <nav class="nav-list">
        <a
          v-for="item in navItems"
          :key="item.path"
          :href="item.path"
          class="nav-item"
          :class="{ active: isActive(item.path) }"
        >
          {{ item.label }}
        </a>
      </nav>
    </aside>
    <main class="app-main">
      <header class="app-head">
        <span class="head-desc">登记流域监测点位与水质分析数据，管理样品流转与超标报警，生成监测月报。</span>
      </header>
      <component
        :is="currentView"
        v-bind="route.key === 'workbench' ? { moduleKey: route.moduleKey } : {}"
        :key="viewKey"
      />
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref } from 'vue'

import { resolveAppRoute } from '@/router'

// 各页面按需加载：直接访问 /lab 时只下载分析报告页及其版本链路代码。
const OverviewView = defineAsyncComponent(() => import('@/views/Overview.vue'))
const LabView = defineAsyncComponent(() => import('@/views/LabView.vue'))
const AuditView = defineAsyncComponent(() => import('@/views/AuditView.vue'))
const WorkbenchView = defineAsyncComponent(() => import('@/views/WorkbenchView.vue'))

const navItems = [
  { label: '运营概览', path: '/' },
  { label: '监测站点', path: '/station' },
  { label: '水质记录', path: '/water' },
  { label: '噪声监测', path: '/noise' },
  { label: '气体分析', path: '/air' },
  { label: '土壤检测', path: '/soil' },
  { label: '巡查路径', path: '/patrol' },
  { label: '监测设备', path: '/device' },
  { label: '分析报告', path: '/lab' },
  { label: '现场照片', path: '/photo' },
  { label: '流量测定', path: '/flow' },
  { label: '浮游生物', path: '/plankton' },
  { label: '底泥记录', path: '/sediment' },
  { label: '超标报警', path: '/alert' },
  { label: '样品流转', path: '/transfer' },
  { label: '标样核查', path: '/calibration' },
  { label: '监测月报', path: '/monthly' },
  { label: '班次交班', path: '/handover' },
  { label: '数据审核', path: '/audit' },
]

const pathname = ref(typeof window === 'undefined' ? '/' : window.location.pathname)

function syncPath() {
  pathname.value = window.location.pathname
}

onMounted(() => window.addEventListener('popstate', syncPath))
onBeforeUnmount(() => window.removeEventListener('popstate', syncPath))

const route = computed(() => resolveAppRoute(pathname.value))

const currentView = computed(() => {
  switch (route.value.key) {
    case 'lab':
      return LabView
    case 'audit':
      return AuditView
    case 'workbench':
      return WorkbenchView
    default:
      return OverviewView
  }
})

// 与旧 RouterView 的 :key="$route.path" 行为一致：切换模块整页重建数据。
const viewKey = computed(() => `${route.value.key}:${route.value.moduleKey ?? ''}:${pathname.value}`)

function isActive(path: string): boolean {
  if (path === '/') return pathname.value === '/' || pathname.value === '/index.html'
  return pathname.value === path
}
</script>
