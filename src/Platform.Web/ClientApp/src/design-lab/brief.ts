import type { ReactNode } from 'react'

// A single fictional account, frozen at the same moment for all four sketches.
export const account = {
  name: '澄汐先进材料（苏州）有限公司',
  alias: '澄汐材料',
  industry: '新材料制造',
  address: '苏州市工业园区澄湾路 26 号',
  status: '存续',
  channel: '云岚信息技术有限公司',
  note: '生产园区与研发中心分址办公，设备进场需提前两个工作日登记。',
}

export const contacts = [
  { name: '林知夏', role: '信息中心主任', phone: '138 0000 0216', email: 'lin@example.com' },
  { name: '周明远', role: '采购经理', phone: '138 0000 0751', email: 'zhou@example.com' },
  { name: '陈予安', role: '网络工程师', phone: '138 0000 0362', email: 'chen@example.com' },
]

export const projects = [
  { name: '跨楼宇万兆互联', amount: 268000, stage: '引导采购', contact: '林知夏', note: '两栋研发楼间新增双链路，采购部正在核对两套冗余方案的报价。' },
  { name: '办公区高密无线扩容', amount: 125000.09, stage: '初步调研', contact: '陈予安', note: '勘察三楼会议区与报告厅，重点确认并发人数和访客接入范围。' },
]

export const tickets = [
  { name: '研发楼访客网络间歇掉线', status: '处理中', contact: '陈予安', note: '已收集接入日志，等待现场复测。' },
  { name: '会议室终端认证异常', status: '已完成', contact: '林知夏', note: '已更新终端证书，客户确认恢复。' },
]

export const money = (amount: number) => amount.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const today = '2026-12-30'
export interface Entry {
  id: number
  date: string
  author: string
  contact: string
  type: '商机来源' | '关键人突破'
  achieved?: boolean
  content: string
  next: string
}

export const history: Entry[] = [
  {
    id: 3, date: '2026-12-29', author: '许言', contact: '林知夏', type: '关键人突破', achieved: true,
    content: '林主任认可双链路方案，希望采购评审时能直接对比两种配置的三年运维成本。',
    next: '周四前把两版成本对比表发给林知夏，抄送周明远。',
  },
  {
    id: 2, date: '2026-12-25', author: '许言', contact: '周明远', type: '关键人突破', achieved: false,
    content: '采购部确认本轮评审要同时列出设备、施工和维保费用，预算上限还在内部讨论。',
    next: '和技术同事核对报价范围，补齐维保明细。',
  },
  {
    id: 1, date: '2026-12-21', author: '叶青', contact: '陈予安', type: '商机来源',
    content: '研发中心新增两个会议区。来访人数较多时无线接入不稳定，客户希望先做一次现场勘察。',
    next: '约陈工确认勘察时间和进场人员名单。',
  },
]

export const titles = {
  profile: '客户档案', contacts: '联系人', projects: '关联项目', tickets: '服务工单', history: '跟进记录', compose: '记录跟进',
}
export type Panel = keyof typeof titles
export interface SketchProps {
  entries: Entry[]
  open: (panel: Panel, index?: number) => void
  composer: ReactNode
}
