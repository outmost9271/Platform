import { expect, test } from '@playwright/test'
import { expectMounted, loginAdmin } from './helpers'

test('管理员可以创建、编辑、置顶和删除文章', async ({ page }) => {
  // 关闭浏览器的 HTTP 缓存，验证各操作完成后的服务器数据。
  await page.route(/\/api\/posts(?:[/?]|$)/, (route) => route.continue())
  await loginAdmin(page)
  await expectMounted(page, '/posts')
  await page.getByRole('link', { name: '新建文章' }).click()

  const title = `端到端测试文章 ${Date.now()}`
  const editedTitle = `${title}（已编辑）`
  const titleField = page.getByLabel('文章标题')
  await titleField.fill(title)
  await page.getByLabel('文章梗概').fill('浏览器测试梗概')
  await page.getByLabel('文章内容').fill('浏览器测试正文')
  await page.getByRole('button', { name: '新建文章' }).click()
  await expect(page).toHaveURL(/\/posts\/[\w-]{8}\/edit$/)
  const editPath = new URL(page.url()).pathname
  const postPath = editPath.replace(/\/edit$/, '')

  await expect(titleField).toHaveValue(title)
  await titleField.fill(editedTitle)
  await page.getByRole('button', { name: '保存文章' }).click()
  await expect(page.getByText('文章已保存')).toBeVisible()

  await expectMounted(page, postPath)
  await expect(page.getByRole('heading', { name: editedTitle })).toBeVisible()
  await expect(page.getByText('浏览器测试正文')).toBeVisible()

  await expectMounted(page, '/posts')
  const heading = page.getByRole('heading').filter({ hasText: editedTitle })
  // 置顶按钮与编辑链接同在标题行，且是该行唯一的按钮。
  await heading.locator('..').getByRole('button').click()
  await expect(heading).toContainText('[置顶]')
  await page.reload()
  await expect(heading).toContainText('[置顶]')

  await page.locator(`a[href="${editPath}"]`).click()
  await page.getByRole('button', { name: '删除文章' }).click()
  await page.getByRole('dialog', { name: '删除文章' }).getByRole('button', { name: '确认' }).click()
  await expect(page).toHaveURL(/\/posts$/)
  await expect.poll(async () => (await page.request.get(`/api${postPath}`)).status()).toBe(404)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Welcome to YIIXCRM!' })).toBeVisible()
  await expect(heading).toHaveCount(0)
})
