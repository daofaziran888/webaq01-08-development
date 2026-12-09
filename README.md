# 环境监测记录

登记流域监测点位与水质分析数据，管理样品流转与超标报警，生成监测月报。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 监测站点 | `station` | 监测站点 | 站点编号、所属流域、监测类型 |
| 水质记录 | `water` | 水质记录 | 采样点位、溶解氧值、浊度读数 |
| 噪声监测 | `noise` | 噪声监测 | 监测点位、分贝读数、监测时段 |
| 气体分析 | `air` | 气体分析 | 监测点位、二氧化硫、氮氧化物 |
| 土壤检测 | `soil` | 土壤检测 | 采样编号、有机质、重金属 |
| 巡查路径 | `patrol` | 巡查路径 | 起点编号、终点编号、路径长度 |
| 监测设备 | `device` | 监测设备 | 设备编号、校准日期、下次维护 |
| 分析报告 | `lab` | 分析报告 | 样本编号、检测指标、分析方法 |
| 现场照片 | `photo` | 现场照片 | 拍摄对象、拍摄时段、照片序号 |
| 流量测定 | `flow` | 流量测定 | 断面编号、流速读数、过流面积 |
| 浮游生物 | `plankton` | 浮游生物 | 采样编号、优势种群、密度计数 |
| 底泥记录 | `sediment` | 底泥记录 | 断面编号、泥层厚度、有机质值 |
| 超标报警 | `alert` | 超标报警 | 监测项目、超标倍数、通知对象 |
| 样品流转 | `transfer` | 样品流转 | 样品编号、接收单位、送样日期 |
| 标样核查 | `calibration` | 标样核查 | 标样编号、标样浓度、核查结果 |
| 监测月报 | `monthly` | 监测月报 | 统计月份、流域名称、达标率 |
| 班次交班 | `handover` | 班次交班 | 交班人员、接班人员、待办事项 |
| 数据审核 | `audit` | 数据审核 | 审核编号、审核结论、审核日期 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `enviro-monitor-desk:entries` 这一项，或调用 `resetModule(模块)`。

## TX-001 样本「初版 v1 / 复测版 v2」版本化审核链路

同一样本 TX-001 用两种分析方法先后出具的 v1、v2 是两版独立的分析依据，不是两个不相干样品。
分析报告页（`/lab`，`src/views/LabView.vue`）与数据审核页（`/audit`，`src/views/AuditView.vue`）
为该链路提供专用界面，核心规则在 `src/domain/review-link.ts` 与
`src/domain/audit-review.ts`：

- 每条审核任务通过 `关联样本 + 关联版本 + 关联报告编号` 精确绑定某一版报告，
  审核列表用「待办归属」徽章标明 `TX-001 · v1（初版）` / `TX-001 · v2（复测版）` 与负责人。
- 提交「审核通过 / 审核驳回」只回写被绑定登记号的那一条台账报告：
  通过 → 报告「已确认」；驳回 → 报告「已撤回」并标异常；初版结论绝不会套用到复测版，
  其他样本（如 LAB-0001..3、AUDI-0001..3）不受连带影响。
- 同一（样本，版本）重复点击「生成报告」只复用已有审核任务，不重复产生审核资格；
  旧任务办理「初版需重新送审」后，同版本再次生成会复用原审核编号重新进入待审，
  历次结论保存在审核行的 `审核历史` 中可回查。
- 只有「关联分析报告 TX-001」附注的旧记录，会在页面加载时由
  `reconcileReportAuditLinks()` 按版本顺序自动补全关联，兼容已有登记号。
- 跨标签页/跨页面交叠（旧任务打开时复测版生成）时，本地存储按最新持久化内容读写，
  旧页面提交不会覆盖新产生的审核任务。
- 进入审核可带查询参数：`/audit?sample=TX-001&version=v2&reportNo=LAB-TX-001-V2&task=AUDIT-0005`。

### 首屏脚本体积约束

验收要求 Chromium 清空缓存后直接访问 `/lab` 时，全部 JavaScript 的
`performanceResourceTiming.transferSize` 合计低于 48 KB（改造前基线 55.287 KB）。
为此 `/lab`、`/audit` 改为按需加载的专用视图，`/lab` 不再静态牵入全模块元数据、
通用工作台与 vue-router 运行时（`src/router/index.ts` 只保留极薄的路径解析，
导航使用普通链接整页进入）；结论提交逻辑也拆到 `audit-review.ts`，仅审核页加载。
当前生产构建在 gzip 传输下 `/lab` 首屏约 45 KB。

版本化链路的单元测试见 `src/__tests__/tx-version-audit.test.ts`，
端到端验收脚本（Playwright + 系统 Chromium）覆盖顺序全链路、跨页面交叠、退回重送审
与旧附注补链四类场景。
