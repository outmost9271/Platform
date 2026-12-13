import { expect, test, type Locator, type Page } from '@playwright/test'
import { desktopMinWidth } from '../../src/utils/breakpoints'
import { expectMounted, loginAdmin } from './helpers'

async function center(locator: Locator) {
  return locator.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
  })
}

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

const announcement = {
  id: 'news1234', title: '本周公告', summary: '摘要 [相关链接](/about)', content: '公告正文',
  tags: ['保留标签', '移除标签'], isPinned: false, authorName: '公告作者', time: 1700000000000,
}
const postPath = `/posts/${announcement.id}`
const listApi = /\/api\/posts(?:\/latest)?$/

async function mockReader(page: Page, permissions: string[]) {
  await page.route('**/api/account/profile', (route) =>
    route.fulfill({ json: { userId: 'reader', role: 'User', permissions } })
  )
}

test('文章列表先占位，慢请求才显示骨架，结果到达时撤下占位', async ({ page }) => {
  await mockReader(page, [])
  const held = Promise.withResolvers<void>()
  await page.route(listApi, async (route) => {
    await held.promise
    return route.fulfill({ json: [announcement] })
  })
  await page.addInitScript(() => {
    const observer = new MutationObserver(() => {
      const busy = document.querySelector('main [aria-busy=true]')
      if (!busy) return
      observer.disconnect()
      document.documentElement.dataset.reserved = String(busy.getBoundingClientRect().height > 0 && !busy.childElementCount)
    })
    observer.observe(document, { childList: true, subtree: true })
  })
  const busy = page.getByRole('main').locator('[aria-busy=true]')
  try {
    await page.goto('/posts')
    await expect(page.locator('html')).toHaveAttribute('data-reserved', 'true')
    await expect(busy.locator('.mantine-Skeleton-root').first()).toBeVisible()
    await expect(page.getByText('暂无公告')).toHaveCount(0)
  } finally {
    held.resolve()
  }
  await expect(page.getByRole('article')).toBeVisible()
  await expect(busy).toHaveCount(0)
})

test('详情首读与失败不显示回退署名，重试成功才一起显示正文和管理入口', async ({ page }) => {
  await mockReader(page, ['posts.update'])
  const held = Promise.withResolvers<void>()
  let reads = 0
  await page.route(`**/api${postPath}`, async (route) => {
    if (++reads === 1) {
      await held.promise
      return route.fulfill({ status: 503, json: {} })
    }
    return route.fulfill({ json: announcement })
  })
  await page.goto(postPath)
  const main = page.getByRole('main')
  const edit = main.getByRole('link', { name: '编辑文章' })
  try {
    await expect(main.locator('[aria-busy=true]').first()).toBeVisible()
    await expect(main.getByText('Anonym')).toHaveCount(0)
    await expect(edit).toHaveCount(0)
  } finally {
    held.resolve()
  }
  await expect(main.getByText('文章加载失败')).toBeVisible()
  await expect(main.getByText('Anonym')).toHaveCount(0)
  await main.getByRole('button', { name: '重试' }).click()
  await expect(main.getByText(announcement.authorName)).toBeVisible()
  await expect(main.getByText(announcement.content)).toBeVisible()
  await expect(edit).toBeVisible()
})

test('非法编号不取数，详情和编辑页的 404 均不显示重试', async ({ page }) => {
  await mockReader(page, ['posts.update'])
  const reads: string[] = []
  await page.route('**/api/posts/*', (route) => {
    reads.push(new URL(route.request().url()).pathname)
    return route.fulfill({ status: 404, json: {} })
  })
  await page.addInitScript(() => {
    new MutationObserver(() => {
      if (document.querySelector('main')?.textContent?.includes('重试')) document.documentElement.dataset.retried = 'true'
    }).observe(document, { childList: true, subtree: true })
  })
  for (const path of ['/posts/bad', postPath, `${postPath}/edit`]) {
    await page.goto(path)
    await expect(page).toHaveURL('/404')
    await expect(page.getByRole('heading', { name: '页面不存在' })).toBeVisible()
    await expect(page.locator('html')).not.toHaveAttribute('data-retried', 'true')
  }
  expect(reads).not.toContain('/api/posts/bad')
})

test('窗口暂停时保存失败仍能重试，成功回包在恢复后才转到文章', async ({ page }) => {
  await mockReader(page, ['posts.update'])
  const gates = [Promise.withResolvers<void>(), Promise.withResolvers<void>()]
  let post = announcement
  let writes = 0
  await page.route(`**/api${postPath}`, (route) => route.fulfill({ json: post }))
  await page.route(`**/api/edit${postPath}`, async (route) => {
    const index = writes++
    await gates[index].promise
    if (!index) return route.fulfill({ status: 500, json: { title: '暂停期间保存失败' } })
    post = { ...post, ...route.request().postDataJSON() }
    return route.fulfill({ json: post })
  })
  await page.goto(`${postPath}/edit`)
  const title = page.getByLabel('文章标题')
  const save = page.getByRole('button', { name: '保存文章' })
  await title.fill('暂停后保存')
  for (const [index, gate] of gates.entries()) {
    const response = page.waitForResponse(`**/api/edit${postPath}`)
    await page.getByRole('button', { name: '转到文章' }).click()
    await page.getByRole('dialog').getByRole('button', { name: '确认' }).click()
    try {
      await expect.poll(() => writes).toBe(index + 1)
      await page.setViewportSize({ width: desktopMinWidth - 1, height: 720 })
      await expect(page.getByRole('heading', { name: '页面宽度不足' })).toBeVisible()
    } finally {
      gate.resolve()
    }
    await (await response).finished()
    await expect(page).toHaveURL(`${postPath}/edit`)
    await page.setViewportSize({ width: desktopMinWidth, height: 720 })
    if (!index) {
      await expect(save).toBeEnabled()
      await expect(title).toHaveValue('暂停后保存')
      await expect(page.getByText('暂停期间保存失败')).toBeVisible()
    }
  }
  await expect(page).toHaveURL(postPath)
  await expect(page.getByRole('heading', { name: '暂停后保存' })).toBeVisible()
  expect(writes).toBe(2)
})

test('保存和删除同步首页及文章列表，复核失败和后退都不恢复旧文章', async ({ page }) => {
  await mockReader(page, ['posts.update', 'posts.delete'])
  let post = announcement
  let deleted = false
  await page.route(listApi, (route) => route.fulfill(post === announcement ? { json: [post] } : { status: 503, json: {} }))
  await page.route(`**/api${postPath}`, (route) => route.fulfill(deleted ? { status: 503, json: {} } : { json: post }))
  await page.route(`**/api/edit${postPath}`, (route) => {
    if (route.request().method() === 'DELETE') {
      deleted = true
      return route.fulfill({ status: 200 })
    }
    post = { ...post, title: '已保存的新公告' }
    return route.fulfill({ json: post })
  })
  const nav = (name: string) => page.getByRole('link', { name, exact: true })
  await page.goto('/')
  await expect(nav(announcement.title)).toBeVisible()
  await Promise.all([page.waitForResponse('**/api/posts'), nav('文章').click()])
  await nav('编辑文章').click()
  await page.getByLabel('文章标题').fill('已保存的新公告')
  await page.getByRole('button', { name: '保存文章' }).click()
  await expect(page.getByText('文章已保存')).toBeVisible()
  for (const name of ['主页', '文章']) {
    await Promise.all([page.waitForResponse(listApi), nav(name).click()])
    await expect(page.getByText('文章加载失败')).toBeVisible()
    await expect(nav('已保存的新公告')).toBeVisible()
    await expect(nav(announcement.title)).toHaveCount(0)
  }
  await nav('编辑文章').click()
  await page.getByRole('button', { name: '删除文章' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '确认' }).click()
  await expect(page).toHaveURL('/posts')
  await expect(page.getByText('暂无公告')).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL('/404')
  await nav('主页').click()
  await expect(page.getByText('暂无公告')).toBeVisible()
  await expect(nav('已保存的新公告')).toHaveCount(0)
})

test('离开再编辑同一篇文章，先发后到的保存不回滚新标题或列表缓存', async ({ page }) => {
  await mockReader(page, ['posts.update'])
  const held = Promise.withResolvers<void>()
  let writes = 0
  await page.route(listApi, (route) => route.fulfill(writes < 2 ? { json: [announcement] } : { status: 503, json: {} }))
  await page.route(`**/api${postPath}`, (route) => route.fulfill({ json: announcement }))
  await page.route(`**/api/edit${postPath}`, async (route) => {
    if (++writes === 1) await held.promise
    return route.fulfill({ json: { ...announcement, ...route.request().postDataJSON() } })
  })
  const list = page.getByRole('link', { name: '文章', exact: true })
  const title = page.getByLabel('文章标题')
  const save = page.getByRole('button', { name: '保存文章' })
  await page.goto(`${postPath}/edit`)
  await title.fill('先发的旧标题')
  const first = page.waitForRequest(`**/api/edit${postPath}`)
  try {
    await save.click()
    await expect.poll(() => writes).toBe(1)
    await list.click()
    await page.getByRole('link', { name: '编辑文章' }).click()
    await title.fill('后发的新标题')
    await save.click()
    await expect(page.getByText('文章已保存')).toBeVisible()
  } finally {
    held.resolve()
  }
  const response = await (await first).response()
  await response?.finished()
  await expect(title).toHaveValue('后发的新标题')
  await list.click()
  await expect(page.getByText('文章加载失败')).toBeVisible()
  await expect(page.getByRole('heading', { name: '后发的新标题' })).toBeVisible()
})

test('只改标题不覆盖正文；离开编辑页后迟到的保存不改变当前路由', async ({ page }) => {
  await mockReader(page, ['posts.update'])
  const held = Promise.withResolvers<void>()
  await page.route(`**/api${postPath}`, (route) => route.fulfill({ json: announcement }))
  await page.route(`**/api/edit${postPath}`, async (route) => {
    await held.promise
    return route.fulfill({ json: { ...announcement, title: '新标题', content: '其他人更新的正文' } })
  })
  await page.goto(`${postPath}/edit`)
  await page.getByLabel('文章标题').fill('新标题')
  await page.getByRole('button', { name: '转到文章' }).click()
  const sent = page.waitForRequest(`**/api/edit${postPath}`)
  try {
    await page.getByRole('dialog').getByRole('button', { name: '确认' }).click()
    expect((await sent).postDataJSON()).toEqual({ title: '新标题' })
    await page.getByRole('link', { name: '关于', exact: true }).click()
    await expect(page.getByRole('heading', { name: '相关资源' })).toBeVisible()
  } finally {
    held.resolve()
  }
  await (await sent).response()
  await expect(page).toHaveURL('/about')
})

test('仅删标签也需确认；慢保存不离开，失败保留草稿和焦点，重试成功才转到文章', async ({ page }) => {
  await mockReader(page, ['posts.update'])
  let post = { ...announcement, isPinned: true }
  const writes: unknown[] = []
  const held = Promise.withResolvers<void>()
  await page.route(`**/api${postPath}`, (route) => route.fulfill({ json: post }))
  await page.route(`**/api/edit${postPath}`, async (route) => {
    const changes = route.request().postDataJSON()
    writes.push(changes)
    if (writes.length === 1) {
      await held.promise
      return route.fulfill({ status: 500, json: { title: '模拟保存失败' } })
    }
    post = { ...post, ...changes }
    return route.fulfill({ json: post })
  })
  await page.goto(`${postPath}/edit`)
  const go = page.getByRole('button', { name: '转到文章' })
  const save = page.getByRole('button', { name: '保存文章' })
  const dialog = page.getByRole('dialog', { name: '文章已更改' })
  const confirm = dialog.getByRole('button', { name: '确认' })
  await expect(go).toHaveAttribute('data-variant', 'default')
  await expect(page.getByRole('button', { name: '删除文章' })).toHaveCount(0)
  const tags = page.getByPlaceholder('回车添加标签')
  await tags.press('Backspace')
  await go.click()
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect(dialog).toBeHidden()
  expect(writes).toHaveLength(0)

  const draft = { title: '编辑后标题', summary: '编辑后梗概', content: '编辑后正文', tags: ['保留标签', '新增标签'] }
  await page.getByLabel('文章标题').fill(draft.title)
  await page.getByLabel('文章梗概').fill(draft.summary)
  await page.getByLabel('文章内容').fill(draft.content)
  await tags.fill('新增标签')
  await tags.press('Enter')
  await go.click()
  await confirm.click()
  try {
    await expect.poll(() => writes).toEqual([draft])
    await expect(dialog).toBeHidden()
    await expect(page).toHaveURL(`${postPath}/edit`)
    await expect(go).toBeDisabled()
    await expect(save).toBeDisabled()
  } finally {
    held.resolve()
  }
  await expect(page.getByText('模拟保存失败')).toBeVisible()
  await expect(save).toBeFocused()
  await expect(page.getByLabel('文章标题')).toHaveValue(draft.title)
  await expect(page.getByLabel('文章梗概')).toHaveValue(draft.summary)
  await expect(page.getByLabel('文章内容')).toHaveValue(draft.content)
  await expect(page.getByText('新增标签', { exact: true })).toBeVisible()
  await expect(page.getByText('移除标签', { exact: true })).toBeHidden()
  await go.click()
  await confirm.click()
  await expect(page).toHaveURL(postPath)
  await expect(page.getByRole('heading', { name: draft.title })).toBeVisible()
  await expect(page.getByText(draft.content)).toBeVisible()
  await expect(page.getByText('#新增标签')).toBeVisible()
  await expect(page.getByText(/公告作者/)).toHaveCount(1)
  expect(writes).toEqual([draft, draft])
})

test('只有创建权限时新建成功直达详情，不进入编辑页', async ({ page }) => {
  await mockReader(page, ['posts.create'])
  await page.route(listApi, (route) => route.fulfill({ json: [] }))
  await page.route('**/api/edit/posts', (route) => route.fulfill({ json: announcement.id }))
  await page.route(`**/api${postPath}`, (route) => route.fulfill({ json: announcement }))
  await page.goto('/posts')
  await page.getByRole('link', { name: '新建文章' }).click()
  await page.getByLabel('文章标题').fill(announcement.title)
  await page.getByLabel('文章梗概').fill(announcement.summary)
  await page.getByLabel('文章内容').fill(announcement.content)
  await page.getByRole('button', { name: '新建文章' }).click()
  const check = page.getByRole('alert').filter({ hasText: '文章已创建' }).locator('.mantine-Notification-icon svg')
  await expect(check).toBeVisible()
  expect(await check.evaluate((icon) => {
    const rect = icon.getBoundingClientRect()
    const slot = icon.parentElement!.getBoundingClientRect()
    return rect.width <= slot.width && rect.height <= slot.height
  })).toBe(true)
  await expect(page).toHaveURL(postPath)
  await expect(page.getByRole('heading', { name: announcement.title })).toBeVisible()
  await expect(page.getByRole('link', { name: '编辑文章' })).toHaveCount(0)
})

test('只有删除权限时保留详情删除入口，编辑页没有写入控件，直接返回无需确认', async ({ page }) => {
  await mockReader(page, ['posts.delete'])
  await page.route(`**/api${postPath}`, (route) => route.fulfill({ json: announcement }))
  await page.goto(postPath)
  await page.getByRole('link', { name: '删除文章' }).click()
  await expect(page.getByRole('button', { name: '删除文章' })).toBeVisible()
  await expect(page.getByRole('button', { name: '保存文章' })).toHaveCount(0)
  await expect(page.getByLabel('文章标题')).toHaveCount(0)
  await page.getByRole('button', { name: '转到文章' }).click()
  await expect(page).toHaveURL(postPath)
})

test('首页与文章列表区分加载失败和空公告，空列表不显示分页', async ({ page }) => {
  let unavailable = true
  await page.route(listApi, (route) => route.fulfill(unavailable ? { status: 503, json: {} } : { json: [] }))
  await page.goto('/')
  const empty = page.getByText('暂无公告', { exact: true })
  await expect(page.getByText('文章加载失败')).toBeVisible()
  await expect(empty).toHaveCount(0)
  unavailable = false
  await page.getByRole('button', { name: '重试' }).click()
  await expect(empty).toBeVisible()
  await page.goto('/posts')
  await expect(empty).toBeVisible()
  await expect(page.getByRole('button', { name: '下一页' })).toHaveCount(0)
})

test('两处公告沿同一桌面阅读轴排列，标题与摘要链接独立，单页隐藏分页', async ({ page }) => {
  await mockReader(page, [])
  await page.route(listApi, (route) => route.fulfill({ json: [announcement] }))
  await page.route(`**/api${postPath}`, (route) => route.fulfill({ json: announcement }))
  const positions = new Map<number, number[]>()
  for (const path of ['/', '/posts']) {
    await page.goto(path)
    const card = page.getByRole('article')
    const title = card.getByRole('link', { name: announcement.title, exact: true })
    for (const width of [desktopMinWidth, 1440, 1920]) {
      await page.setViewportSize({ width, height: 844 })
      await expect(title).toHaveAttribute('href', postPath)
      await expect(card.getByRole('link', { name: '查看详情', exact: true })).toHaveAttribute('href', postPath)
      await expect(card.getByRole('link', { name: '相关链接' })).toHaveAttribute('href', '/about')
      await expect(card.getByRole('link', { name: '编辑文章' })).toHaveCount(0)
      await expect(card.getByRole('button', { name: '置顶文章' })).toHaveCount(0)
      await expect(page.getByRole('button', { name: '下一页' })).toHaveCount(0)
      const logo = page.getByRole('main').getByRole('heading', { name: 'YIIXCRM', exact: true }).locator('..')
      await expect(logo).toBeVisible()
      const rect = (await card.boundingBox())!
      expect(Math.abs((await logo.boundingBox())!.x - rect.x)).toBeLessThan(1)
      const quote = await center(card.locator('svg').first())
      expect(Math.abs(quote.y - (await center(card.getByRole('heading'))).y)).toBeLessThan(1)
      const axis = [Math.round(rect.x), Math.round(rect.width)]
      if (path === '/') positions.set(width, axis)
      else expect(axis).toEqual(positions.get(width))
    }
    await title.press('Enter')
    await expect(page).toHaveURL(postPath)
    await expect(page.getByRole('heading', { name: announcement.title })).toBeVisible()
  }
})

test('桌面文章卡的空标签和折行标签均不遮挡标题行管理操作', async ({ page }) => {
  await mockReader(page, ['posts.update'])
  await page.setViewportSize({ width: desktopMinWidth, height: 640 })
  const longTag = '长标签'.repeat(24)
  const posts = [null, [], [longTag, '其他标签']].map((tags, index) => ({
    ...announcement, id: `news000${index}`, tags,
  }))
  await page.route(listApi, (route) => route.fulfill({ json: posts }))
  await page.goto('/posts')
  const cards = page.getByRole('article')
  await expect(cards).toHaveCount(posts.length)
  for (const card of await cards.all()) {
    const pin = card.getByRole('button', { name: '置顶文章' })
    const edit = card.getByRole('link', { name: '编辑文章' })
    await expect(edit).toBeVisible()
    const heading = (await card.getByRole('heading').boundingBox())!
    const button = (await pin.boundingBox())!
    expect(heading.x + heading.width).toBeLessThanOrEqual(button.x)
    expect(Math.abs((await center(pin)).y - (await center(edit)).y)).toBeLessThan(1)
  }
  const tag = cards.last().getByText(`#${longTag}`, { exact: true })
  const rect = (await tag.boundingBox())!
  expect(rect.height).toBeGreaterThan(await tag.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight)))
  const pin = (await cards.last().getByRole('button', { name: '置顶文章' }).boundingBox())!
  expect(rect.y).toBeGreaterThanOrEqual(pin.y + pin.height)
})

test('文章列表的置顶和编辑操作不触发阅读链接', async ({ page }) => {
  await mockReader(page, ['posts.update'])
  await page.setViewportSize({ width: desktopMinWidth, height: 720 })
  let post = announcement
  await page.route(listApi, (route) => route.fulfill({ json: [post] }))
  await page.route(`**/api${postPath}`, (route) => route.fulfill({ json: post }))
  await page.route(`**/api/edit${postPath}`, (route) => {
    expect(route.request().postDataJSON()).toEqual({ isPinned: true })
    post = { ...post, isPinned: true }
    return route.fulfill({ json: post })
  })
  await page.goto('/posts')
  await page.getByRole('button', { name: '置顶文章' }).click()
  await expect(page.getByRole('button', { name: '取消置顶文章' })).toBeVisible()
  await expect(page).toHaveURL('/posts')
  await page.getByRole('link', { name: '编辑文章' }).click()
  await expect(page).toHaveURL(`${postPath}/edit`)
  await expect(page.getByLabel('文章标题')).toHaveValue(post.title)
})

test('未知路径不追加历史项，直接打开错误页也能返回首页', async ({ page }) => {
  await expectMounted(page, '/posts')
  await page.goto('/missing-page')
  await expect(page.getByRole('heading', { name: '页面不存在' })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL('/posts')
  await page.goto('/404')
  await page.getByRole('link', { name: '返回首页' }).click()
  await expect(page).toHaveURL('/')
  await page.goBack()
  await expect(page).toHaveURL('/posts')
})

test('横版标志与标题、标语同排居中，桌面页脚沿用文章阅读轴', async ({ page }) => {
  const config = { title: '测试站', slogan: '测试标语', logoUrl: '/wide.svg' }
  await page.route('**/api/config', (route) => route.fulfill({ json: config }))
  await page.route('**/wide.svg', (route) => route.fulfill({
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"><rect width="100" height="50"/></svg>',
  }))
  await page.route(listApi, (route) => route.fulfill({ json: [announcement] }))
  await page.setViewportSize({ width: desktopMinWidth, height: 800 })
  await page.goto('/')
  const main = page.getByRole('main')
  const title = main.getByRole('heading', { name: '测试站', exact: true })
  const image = title.locator('..').locator('img')
  await expect(image).toHaveCSS('object-fit', 'contain')
  await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(100)
  const brand = await center(title)
  expect(Math.abs((await center(image)).y - brand.y)).toBeLessThan(1)
  expect(Math.abs((await center(main.getByRole('heading', { name: /测试标语/ }))).y - brand.y)).toBeLessThan(1)
  const article = await center(main.getByRole('article'))
  expect(Math.abs((await center(main.getByText(/^Copyright/))).x - article.x)).toBeLessThan(1)
})

test('关于页的桌面标志与下方标题同轴', async ({ page }) => {
  await page.setViewportSize({ width: desktopMinWidth, height: 720 })
  await page.goto('/about')
  const main = page.getByRole('main')
  const icon = main.locator('svg[aria-label="YIIXCRM"]')
  await expect(icon).toHaveCSS('width', '80px')
  const title = main.getByRole('heading', { name: 'YIIXCRM', exact: true })
  expect(Math.abs((await center(icon)).x - (await center(title)).x)).toBeLessThan(1)
})

test('页头与关于页共用标语，空白回落随语言切换，官方文档直达说明', async ({ page }) => {
  let slogan = '面向客户的工作台'
  await page.route('**/api/config', (route) => route.fulfill({ json: { title: 'YIIXCRM', slogan } }))
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /面向客户的工作台/ })).toBeVisible()
  await page.goto('/about')
  await expect(page.getByText(/面向客户的工作台/)).toBeVisible()
  const repo = await page.getByRole('link', { name: 'GitHub 仓库' }).getAttribute('href')
  await expect(page.getByRole('link', { name: '官方文档' })).toHaveAttribute('href', `${repo}/blob/HEAD/README.zh.md`)
  slogan = '   '
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /客户管理系统/ })).toBeVisible()
  await page.getByRole('button', { name: '切换页面语言' }).click()
  await page.getByRole('menuitem', { name: /English/ }).click()
  await expect(page.getByRole('heading', { name: /Customer Relationship Management/ })).toBeVisible()
  await page.goto('/about')
  await expect(page.getByText(/Customer Relationship Management/)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Official Documentation' })).toHaveAttribute('href', `${repo}/blob/HEAD/README.md`)
})
