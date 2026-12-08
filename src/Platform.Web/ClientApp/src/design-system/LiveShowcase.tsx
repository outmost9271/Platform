import { Button, Group, MantineProvider, Text, Title } from '@mantine/core'
import { MantineEmotionProvider, emotionTransform } from '@mantine/emotion'
import { createAppTheme } from '@Utils/ThemeDefinition'
import { showcaseCases } from './Showcase'

const previews = {
  selects: [
    { id: 'ticket-selects', label: '工单下拉', url: '/reports?section=service-tickets', hint: '打开「新增服务工单」查看客户、工单类型等下拉。' },
    { id: 'customer-selects', label: '客户筛选', url: '/customers', hint: '在客户列表查看搜索和工具栏筛选。' },
  ],
  calendars: [
    { id: 'weekly', label: '周报周期', url: '/reports?compose=weekly', hint: '打开周报表单中的「日期」选择整周，初始周期由业务页面按当前日期决定。' },
    { id: 'daily', label: '选择日报日期', url: '/reports?compose=daily', hint: '打开日报表单中的「日期」，查看当前账号的提交状态和日期限制。' },
    { id: 'tickets', label: '工单日期', url: '/reports?section=service-tickets', hint: '在「新增服务工单」查看开始日期，或打开已有工单查看跟进日期。' },
  ],
  lists: [
    { id: 'customers', label: '客户列表', url: '/customers', hint: '查看真实客户、登记状态及分页；记录不足一页时不会显示分页。' },
    { id: 'product-lines', label: '产品线列表', url: '/product-lines', hint: '查看产品线列表、分页和操作区。' },
  ],
  forms: [
    { id: 'product-form', label: '产品线表单', url: '/product-lines', hint: '打开产品线的新建或编辑弹窗，查看表单布局和校验。' },
    { id: 'ticket-form', label: '工单表单', url: '/reports?section=service-tickets', hint: '打开「新增服务工单」查看表单、下拉和日期浮层。' },
    { id: 'report-form', label: '汇报表单', url: '/reports', hint: '查看日报表单与展开后的弹窗。' },
  ],
  feedback: [
    { id: 'reports-feedback', label: '汇报反馈', url: '/reports', hint: '加载、空态和错误由业务接口与数据决定，不强制展示。' },
    { id: 'products-feedback', label: '产品线反馈', url: '/product-lines', hint: '查看产品线在当前数据和请求状态下的加载、空态或错误提示。' },
  ],
} as const satisfies Record<keyof typeof showcaseCases, readonly { id: string; label: string; url: string; hint: string }[]>

type Category = keyof typeof previews
const categories = Object.keys(previews) as Category[]

function previewLink(category: Category, example?: string) {
  const params = new URLSearchParams({ case: category })
  if (example) params.set('example', example)
  return `?${params}`
}

export function LiveShowcase() {
  return (
    <MantineProvider theme={createAppTheme()} defaultColorScheme="light" stylesTransform={emotionTransform}>
      <MantineEmotionProvider>
        <LivePreview />
      </MantineEmotionProvider>
    </MantineProvider>
  )
}

function LivePreview() {
  const params = new URLSearchParams(window.location.search)
  const category = categories.find((key) => key === params.get('case')) ?? 'selects'
  const choices = previews[category]
  const preview = choices.find((item) => item.id === params.get('example')) ?? choices[0]

  return (
    <main className="showcase showcase-live">
      <header className="showcase-header">
        <Title order={1}>YIIXCRM 组件设计展示</Title>
        <Text>
          实时预览同站业务页面，使用当前登录账号的权限、主题和业务数据。这里的提交和删除也会修改真实数据。
        </Text>
        <nav className="showcase-navigation" aria-label="组件分类">
          {categories.map((key) => (
            <Button
              key={key}
              component="a"
              href={previewLink(key)}
              variant={key === category ? 'filled' : 'subtle'}
              aria-current={key === category ? 'page' : undefined}
            >
              {showcaseCases[key]}
            </Button>
          ))}
        </nav>
        <nav className="showcase-navigation" aria-label="业务示例">
          {choices.map((item) => (
            <Button
              key={item.id}
              component="a"
              href={previewLink(category, item.id)}
              variant={item.id === preview.id ? 'light' : 'subtle'}
              aria-current={item.id === preview.id ? 'page' : undefined}
            >
              {item.label}
            </Button>
          ))}
        </nav>
        <Group justify="space-between">
          <Text c="dimmed" size="sm">{preview.hint}</Text>
          <Button component="a" href={preview.url} variant="default" size="xs" target="_blank" rel="noopener">
            在新标签页打开业务页面
          </Button>
        </Group>
      </header>
      <iframe key={preview.id} className="showcase-business-frame" title={preview.label} src={preview.url} />
    </main>
  )
}
