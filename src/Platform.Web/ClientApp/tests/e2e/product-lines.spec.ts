import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import type { ProductLine } from '../../src/components/productLines/productLinesApi'
import { loginAdmin } from './helpers'

async function directoryApi(page: Page, initial: ProductLine[]) {
  let rows = [...initial]
  let referenced = false
  let failRead = false
  let missing = false
  await page.route('**/api/product-lines**', (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const method = request.method()
    if (method === 'GET') {
      if (failRead) return route.fulfill({ status: 500, json: {} })
      const pageIndex = Number(url.searchParams.get('page') ?? 1)
      return route.fulfill({ json: { items: rows.slice((pageIndex - 1) * 30, pageIndex * 30), total: rows.length, page: pageIndex, requestToken: 'csrf' } })
    }
    expect(request.headers()['x-csrf-token']).toBe('csrf')
    const id = url.pathname.split('/').at(-1)
    if (method === 'DELETE') {
      if (referenced) return route.fulfill({ status: 409, json: {} })
      rows = rows.filter((row) => row.id !== id)
      return route.fulfill({ status: 204 })
    }
    if (method === 'PUT' && missing) return route.fulfill({ status: 404, json: {} })
    const fields = request.postDataJSON() as Omit<ProductLine, 'id'>
    if (rows.some((row) => row.name === fields.name && row.id !== id)) return route.fulfill({ status: 409, json: {} })
    const result = { id: method === 'POST' ? 'created' : id!, ...fields }
    rows = method === 'POST' ? [...rows, result] : rows.map((row) => row.id === id ? result : row)
    return route.fulfill({ status: method === 'POST' ? 201 : 200, json: result })
  })
  return {
    setReferenced: (value: boolean) => { referenced = value },
    setFailRead: (value: boolean) => { failRead = value },
    setMissing: () => { missing = true },
  }
}

const product = { id: 'endpoint', name: '终端安全', description: '终端安全产品系列' }
const directory = (page: Page) => page.getByRole('region', { name: '产品线目录' })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true })

test('产品线可在页内新增和编辑，名称冲突保留输入，被引用时保留删除确认', async ({ page }, info) => {
  const api = await directoryApi(page, [product])
  await page.goto('/product-lines')
  await expect(page.getByRole('link', { name: '返回工单列表' })).toHaveAttribute('href', '/reports?section=service-tickets')
  await button(page, '新增产品线').click()
  await expect(field(page, '名称')).toBeFocused()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await field(page, '名称').fill('终端安全')
  await field(page, '描述').fill('网关设备产品系列')
  await button(page, '保存').click()
  await expect(page.getByText('产品线名称已存在，请勿重复新增。')).toBeVisible()
  await expect(field(page, '描述')).toHaveValue('网关设备产品系列')
  await page.screenshot({ path: info.outputPath('desktop-duplicate.png'), animations: 'disabled' })
  await field(page, '名称').fill(' 边缘网关 ')
  await button(page, '保存').click()
  await expect(directory(page).getByRole('button', { name: '边缘网关' })).toHaveAttribute('aria-pressed', 'true')
  await button(page, '编辑产品线').click()
  await field(page, '描述').fill('更新后的产品描述\n第二行')
  await button(page, '保存').click()
  await expect(page.getByRole('region', { name: '边缘网关' })).toContainText('第二行')
  api.setReferenced(true)
  await button(page, '删除产品线').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: '确认', exact: true }).click()
  await expect(dialog.getByText('该产品线已被工单使用，请保留记录。')).toBeVisible()
  await expect(dialog).toBeVisible()
  api.setReferenced(false)
  await dialog.getByRole('button', { name: '确认', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(directory(page).getByRole('button', { name: '边缘网关' })).toHaveCount(0)
})

test('窄屏目录切换与离开保护草稿，失效记录保留输入供复制', async ({ page }, info) => {
  await page.addInitScript(() => localStorage.setItem('mantine-color-scheme-value', 'dark'))
  await page.setViewportSize({ width: 390, height: 720 })
  const api = await directoryApi(page, [product, { id: 'gateway', name: '边缘网关', description: '' }])
  await page.goto('/product-lines')
  await button(page, product.name).press('Enter')
  await expect(page.getByRole('heading', { name: product.name })).toBeFocused()
  await button(page, '编辑产品线').click()
  await field(page, '描述').fill('尚未保存的描述')
  await button(page, '回到目录').click()
  await expect(page.getByRole('heading', { name: '产品线目录' })).toBeFocused()
  await button(page, '边缘网关').click()
  let dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: '继续编辑' }).click()
  await expect(field(page, '描述')).toHaveValue('尚未保存的描述')
  await page.getByRole('link', { name: '返回工单列表' }).click()
  dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: '继续编辑' }).click()
  await expect(page).toHaveURL(/\/product-lines$/)
  api.setMissing()
  await button(page, '保存').click()
  await expect(page.getByText('这条产品线已不存在，输入仍保留。可复制后取消编辑。')).toBeVisible()
  await expect(field(page, '描述')).toHaveValue('尚未保存的描述')
  await expect(button(page, '保存')).toBeDisabled()
  await page.screenshot({ path: info.outputPath('mobile-missing.png'), animations: 'disabled' })
  await button(page, '取消').click()
  await page.getByRole('dialog').getByRole('button', { name: '放弃修改' }).click()
  await expect(field(page, '描述')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('登录后以真实接口新增、编辑和删除目录资料', async ({ page }) => {
  await loginAdmin(page)
  await page.goto('/product-lines')
  const name = `联调产品线-${randomUUID()}`
  await button(page, '新增产品线').click()
  await field(page, '名称').fill(name)
  const created = page.waitForResponse((response) => response.url().endsWith('/api/product-lines') && response.request().method() === 'POST')
  await button(page, '保存').click()
  expect((await created).status()).toBe(201)
  await expect(page.getByRole('heading', { name })).toBeVisible()
  await button(page, '编辑产品线').click()
  await field(page, '描述').fill('实际保存的产品描述')
  await button(page, '保存').click()
  await expect(page.getByRole('region', { name })).toContainText('实际保存的产品描述')
  await button(page, '删除产品线').click()
  const deleted = page.waitForResponse((response) => response.url().includes('/api/product-lines/') && response.request().method() === 'DELETE')
  await page.getByRole('dialog').getByRole('button', { name: '确认', exact: true }).click()
  expect((await deleted).status()).toBe(204)
  await expect(page.getByRole('heading', { name: '选择一条产品线' })).toBeVisible()
})

test('刷新失败保留目录，删除末页最后一条回到有效页', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('custom-theme', '#6655CC'))
  const api = await directoryApi(page, Array.from({ length: 31 }, (_, i) => ({ id: `${i}`, name: `产品线 ${i + 1}`, description: '' })))
  await page.goto('/product-lines')
  await directory(page).getByRole('button', { name: '2', exact: true }).click()
  await expect(directory(page).getByRole('button', { name: '产品线 31' })).toBeVisible()
  api.setFailRead(true)
  await directory(page).getByRole('button', { name: '刷新' }).click()
  await expect(directory(page).getByRole('alert')).toContainText('读取产品线失败')
  await expect(directory(page).getByRole('button', { name: '产品线 31' })).toBeVisible()
  api.setFailRead(false)
  await directory(page).getByRole('button', { name: '重试' }).click()
  await expect(directory(page).getByRole('alert')).toHaveCount(0)
  await button(page, '产品线 31').click()
  await button(page, '删除产品线').click()
  await page.getByRole('dialog').getByRole('button', { name: '确认', exact: true }).click()
  await expect(directory(page).getByRole('button', { name: '产品线 1', exact: true })).toBeVisible()
  await expect(directory(page).getByText('共 30 条产品线')).toBeVisible()
})
