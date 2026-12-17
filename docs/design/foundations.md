# 设计基础

[返回设计入口](../../frontend-design-style.md)

## 权威实现

- [ThemeDefinition.ts](../../src/Platform.Web/ClientApp/src/shared/theme/ThemeDefinition.ts)：无业务请求的色板、字体、断点和组件默认样式；生产应用与展示页共用。
- [ThemeOverride.ts](../../src/Platform.Web/ClientApp/src/app/theme/ThemeOverride.ts)：平台配置、个人选择及主题应用。
- [App.css](../../src/Platform.Web/ClientApp/src/shared/styles/App.css)：全局表面、滚动和背景滚动锁定。
- [App.tsx](../../src/Platform.Web/ClientApp/src/App.tsx)：主题入口，当前 `defaultColorScheme="light"`；已保存的个人选择可覆盖。
- [共享断点](../../src/Platform.Web/ClientApp/src/shared/theme/breakpoints.ts)：主题与[PostCSS配置](../../src/Platform.Web/ClientApp/postcss.config.mjs)共用的通用值和显式业务阈值。

源码承载实际值；下面保留既有设计基线，不能据此假定所有历史页面状态已经浏览器核验。

## 表面、颜色与主题

工作台用中性色、留白和轻微色差建立层级，主题色用于主操作、链接、焦点和选中。成功、警告和错误使用独立语义色，不跟随个人品牌色改变含义。

| 用途 | 日间基线 | 夜间基线 |
| --- | --- | --- |
| 页面底色 | `gray[0]`，`#EBEBEB` | `gray[7]`，`#252525` |
| 默认文字 | `gray[7]`，`#252525` | `dark[0]`，`#D5D7D7` |
| 内容主表面 | `light[2]`，`#EFEFEF` | `gray[7]`，`#252525` |
| 导航表面 | `light[0]`，`#FFFFFF` | `gray[8]`，`#202020` |
| 带业务导航的页面字段 | `#F8FAFA` | `#373A3A` |
| 表单弹窗背景（含标题与操作区） | `#F8FAFA` | `dark[7]`，`#1D1E1E` |
| 表单弹窗内的可用字段 | `light[2]`，`#EFEFEF` | `dark[6]` 与 `dark[5]` 等比混合，约 `#303131`，悬停用 `dark[5]` |

普通字段用透明静止边框，以底色分层。聚焦用向内偏移 `1px` 的 `2px` 实线，引用当前主题的日夜主色阶：默认品牌日间 `#18CB9E`、夜间 `#007F6E`。外侧 `1px` 边线优先用主题另一模式的主色；若与所在表面不足 `3:1`，选对比更高的黑或白。错误仍用错误色，禁用及无边框控件不套普通焦点规则。主题变量在 `ThemeDefinition.ts` 定义，由 `App.css` 按页面、弹窗与树浮层应用。

- 使用 `theme.primaryColor`、`--mantine-primary-color-*` 和 `light-dark()`，不在新页面把固定青绿色当作通用主色。
- 默认 `brand` 青绿色阶为 `#E1FFF9 / #CFFCF1 / #A2F7E2 / #72F1D2 / #4BEDC4 / #2AE5B5 / #18CB9E / #00AA85 / #007F6E / #005A4C`。
- 跟随平台时使用有效平台自定义色，否则回落 `brand`；个人默认配色固定使用 `brand`。自定义接受六位十六进制值并生成色阶，个人选择存于 `custom-theme`。「个人主题颜色」明确为当前浏览器偏好，防抖应用后直接读取生效主题的色板预览；跟随管理员时不单独回落到默认青绿色。
- `gray`、`light`、`dark` 是不同色板，同下标不等义。组织工具栏局部色板见组件文档，不移作所有表单变量。
- 成功通知通常 `teal`，日志成功 `green`；警告按场景使用 `yellow/orange`；错误和删除通常 `red`。账号类型 `Admin → blue`、`User → green`，停用另行表达。
- 品牌实心主按钮保留底色，在共享主题层分别按普通和悬停背景选择对比度更高的纯黑或纯白文字，日夜及自定义品牌遵循同一策略；不逐页面覆写色值。禁用状态单独验证辨识性，加载状态保留可辨认的加载标记。
- 颜色之外保留文字、图标或控件状态；选中与焦点区分。普通文字对比度目标 `4.5:1`，重要非文本控件与焦点 `3:1`。浅品牌底白字不自动满足要求，尤其避免照搬到小字。

### 品牌前景与实际表面

`appCssVariables` 按日夜和当前品牌生成前景。先保留符合对比度的原色，再按场景尝试同品牌色阶，仍不足时选对比度更高的黑或白。透明底按叠加后的表面验算；不靠整体加深品牌色阶，也不覆盖显式指定的成功、警告、错误等语义色。

- 链接与面包屑复用 `--mantine-color-anchor`。当前品牌的文字、描边和浅底前景分别校验；描边考虑半透明悬停层，`light`、`subtle` 的悬停底色另算 `--app-light-hover-color`。着色表面的工单链接和图标用 `--app-tinted-text`。
- `IconTabs`、`NavigationTree`、侧栏当前项和提示分别使用 `--app-tab-active-*`、`--app-tree-active-*`、`--app-nav-active-*`、`--app-nav-tooltip-*` 的成对底色与前景。管理模式切换保留独立语义色。普通分页、组合式分页、单日选中和周报今天共用 `--app-filled-foreground`，根据实心品牌底色选黑字或白字。周报范围的连续浅底不使用该实心前景；状态角标仍保留语义色。
- 工单详情摘要使用 `--app-page-field`，完结说明在主表面混入 5% 正文色，跟进录入使用表单弹窗的字段表面。夜间工单空态及详情次要说明使用 `--app-panel-dimmed`，不整体提亮全站弱化文字。
- [主题对比度测试](../../src/Platform.Web/ClientApp/src/shared/theme/ThemeDefinition.test.ts) 覆盖默认品牌及极亮、极暗、高饱和自定义色。视觉比较重点核对日间列表当前页数字、夜间工单列表空态与详情说明；不因前景调整批量重录候选图。

## 字体、间距与形状

| 项目 | 规则 |
| --- | --- |
| 正文与标题 | `Lexend` 开头，正文保留系统及中文字体回退；不新增营销字体 |
| 等宽字体 | `JetBrains Mono` 和系统回退，用于账号、地址、日志及代码，不用于所有正文 |
| 文字层级 | 页面标题 `Title`，说明常用 `sm/dimmed`，表格次级信息 `xs`；不把帮助文字堆到页面标题下 |
| 间距 | Mantine `xs/sm/md/lg/xl`，默认比例约 `10/12/16/20/32px`；局部图标允许既有紧凑间距 |
| 圆角 | 弹窗外壳用主题的 `lg`；普通输入和按钮通常 `8px`，不随弹窗一起放大；后台标签 `4px`，表头外角可为 `6px` |
| 层次 | 优先色差和留白；内容卡可 `shadow="sm"`，浮层按需要提升，工作台不反复套阴影卡片 |
| 图标 | `@mdi/js`、`@mdi/react`，优先轮廓图标；既有尺寸约 `0.7–1.3`，点击面积由外部控件负责 |

支持逻辑方向的布局优先使用 `padding-inline` 等属性。全局滚动条基线 `6px`，局部 `ScrollArea` 常为 `4–5px`；保留实际滚动能力和侧边留白。

## 全站视口规则

[应用入口](../../src/Platform.Web/ClientApp/src/main.tsx)和[组件展示入口](../../src/Platform.Web/ClientApp/src/design-system/main.tsx)统一使用 [WithWiderScreen](../../src/Platform.Web/ClientApp/src/app/layout/WithWiderScreen.tsx)，阈值由 [desktopMinWidth](../../src/Platform.Web/ClientApp/src/shared/theme/breakpoints.ts) 定义。只看浏览器视口宽度（CSS 像素），不按设备类型、窗口高度或内容容器宽度判断。公共页面、业务工作台、后台、认证页、错误页、实时展示和固定场景均适用。

- **小于 `1366px`**：仅显示[原插图](../../src/Platform.Web/ClientApp/src/shared/icons/WiderScreenRequiredIcon.tsx)、标题“页面宽度不足”和说明“请使用更宽的设备浏览本页面”。没有“返回首页”按钮、移动业务导航或其他操作入口。
- **首次打开时宽度不足**：不挂载业务或展示内容，直到视口达到 `1366px`。不能先加载业务界面再用提示遮盖。
- **从桌面临时缩小**：隐藏并暂停已挂载的页面，不卸载原表单。弹窗、浮层和导航也必须隐藏，不能操作或获得焦点。恢复至 `1366px` 及以上时继续原页面，保留未提交输入并恢复原焦点。只保证同一页面内的宽度切换，不承诺刷新后恢复。
- **`1366px` 及以上**：正常显示对应桌面页面，沿用既有语言选择和语言包。带导航的页面使用[桌面侧栏](patterns.md#页面壳与导航)。不保留手机专属组件、样式或交互；将来如需手机界面，另行设计。

桌面内容通过 React `Activity` 暂停和恢复。自定义 SWR 缓存提供器要放在暂停范围之外，避免恢复时缓存尚未重新注册、页面读取失败。账号专属的临时记录继续按账号隔离，通行密钥列表只存内存，关闭时清除。

## 断点

主题与 PostCSS 的 `xs/sm/md/lg/xl` 共同读取 `breakpoints.ts`，值为 `36/48/62/75/88em`。这些通用值不决定是否挂载页面，也不用于切换手机布局。

桌面仍按容器可用空间折行、分栏或局部滚动，保留矮窗口下的导航、弹窗及浮层保护。[汇报工作区](patterns.md#阅读与编辑双栏)的布局断点 `reports-workspace-wide: 75em` 不改变全站最低宽度；默认字号下所有允许的桌面视口均显示双栏，矮窗口阈值仍为 `44rem`。修改时按[视口验收](verification.md#全站视口验收)检查临界宽度两侧。

## 动效与背景

后台标签约 `100ms`、树行约 `120ms`；拖动跟手，不额外回弹。持续动态只用于有用途的展示，并支持 `prefers-reduced-motion`。登录页面壳水印的既有基线为日间 `0.025`、夜间 `0.018`、旋转 `-12°`；不作为正文或品牌插图。展示图使用虚拟数据，避免出现实际账号标识。
