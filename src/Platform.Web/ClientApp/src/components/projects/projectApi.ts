import axios from 'axios'
import { moduleMutationOptions } from '@Utils/ModuleApi'

export const base = '/api/sales-projects'
export interface Choice {
  id: string
  name: string
}
export interface StageDefinition {
  number: number
  name: string
  fields: string[]
  tasks: string[]
}
export interface Metadata {
  requestToken: string
  userId: string
  isAdmin: boolean
  canApprove: boolean
  users: Choice[]
  stages: StageDefinition[]
}
export interface BasicInput {
  name: string
  customerId: string
  ownerId: string
  requirement: string
  budget: string
  expectedDate: string
}
export interface StageData {
  fields: Record<string, string>
  completedTasks: string[]
}
export interface QuoteLine {
  name: string
  specification: string
  quantity: number
  unit: string
  unitPrice: number
}
export interface ApprovalStep {
  label: string
  userId: string
  userName: string
  status: string
  opinion: string
  decidedAt: number | null
}
export interface Quote {
  revision: number
  status: string
  note: string
  lines: QuoteLine[]
  total: number
  submittedBy: string | null
  submittedAt: number | null
  customerName: string
  steps: ApprovalStep[]
}
export interface Activity {
  time: number
  userId: string
  userName: string
  type: string
  description: string
}
export interface ProjectSummary {
  id: string
  name: string
  code: string
  stage: number
  result: string
  expectedDate: string
  ownerId: string
  customerName: string
  ownerName: string
  source: string
}
export interface Project extends ProjectSummary {
  version: number
  customerId: string
  leadId: string | null
  leadCode: string | null
  createdAt: number
  completedDate: string | null
  stageReady: boolean
  canComplete: boolean
  content: {
    requirement: string
    budget: string
    stages: Record<string, StageData>
    quotes: Quote[]
    events: Activity[]
    completionNote: string
  }
}
export interface Lead extends BasicInput {
  id: string
  code: string
  customerName: string
  ownerName: string
  projectId: string | null
}
export interface Page<T> {
  items: T[]
  total: number
}
export interface ApprovalRow {
  id: string
  name: string
  code: string
  version: number
  quote: Quote
}
export interface ApprovalConfiguration {
  version: number
  steps: { label: string; userId: string }[]
}
export const resultLabels: Record<string, string> = { open: '未完结', won: '赢单', lost: '输单', invalid: '无效' }
export const statusLabels: Record<string, string> = {
  draft: '待提交',
  pending: '审批中',
  rejected: '已驳回',
  approved: '已通过',
  waiting: '未开始',
}
export const money = (value: number) =>
  new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(value)
export const time = (value: number) => new Date(value).toLocaleString('zh-CN', { hour12: false })
export const blankBasic = (ownerId: string): BasicInput => ({
  name: '',
  customerId: '',
  ownerId,
  requirement: '',
  budget: '',
  expectedDate: '',
})
export const basicOf = (p: Project): BasicInput => ({
  name: p.name,
  customerId: p.customerId,
  ownerId: p.ownerId,
  requirement: p.content.requirement,
  budget: p.content.budget,
  expectedDate: p.expectedDate,
})
export async function write<T>(
  path: string,
  data: unknown,
  token: string,
  method: 'post' | 'put' = 'post'
): Promise<T> {
  return (await axios[method]<T>(base + path, data, moduleMutationOptions(token))).data
}
export function message(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data
    if (typeof data?.message === 'string') return data.message
    if (typeof data?.title === 'string') return data.title
    if (error.response?.status === 403) return '当前账号没有此操作权限，请联系管理员分配项目访问或报价审批权限'
    if (error.response?.status === 401) return '请先登录后使用项目管理'
  }
  return '请求未完成，请检查网络后重试，已填写内容仍保留'
}
