# 页面模式

[返回设计入口](../../frontend-design-style.md) · [组件索引](components.md)

## 页面壳与导航

- 桌面固定 `65px` 窄图标侧栏，入口常为 `40×40px`；底部是管理模式、语言、主题和账号工具。矮窗口可滚动访问全部入口。小于 `sm=48em` 使用 `60px` 移动页头；断点两侧只挂载一套导航，不保留可聚焦的屏外入口，也不在移动正文重复站点标志。
- 术语固定为：图标式侧边导航栏（侧栏）、主导航区、一级导航项、全局工具区、主内容区、二级导航标签栏。“管理”切换公共/后台导航模式，不叫侧栏展开/收起。
- 手机与桌面共用公共导航配置和权限过滤。手机首页能从菜单进入汇报，再切到日报周报或工单；后台按用户与组织、系统管理分组。准确菜单以 [AppNavbar](../../src/Platform.Web/ClientApp/src/components/AppNavbar.tsx)、[AppHeader](../../src/Platform.Web/ClientApp/src/components/AppHeader.tsx) 和 [adminNavigation](../../src/Platform.Web/ClientApp/src/components/admin/adminNavigation.ts) 为准。进入路由决定模式，标签不是操作工具栏，内容页面不是弹窗。
- 当前标签页记住最近访问子页及分组；退出、确认会话失效和重新登录清理记录，详见 [navigationHistory](../../src/Platform.Web/ClientApp/src/components/admin/navigationHistory.ts)。不要在新模块自建另一份导航状态。
- [WithNavbar](../../src/Platform.Web/ClientApp/src/components/WithNavbar.tsx) 内容默认桌面约80%、移动96%；[AdminPage](../../src/Platform.Web/ClientApp/src/components/admin/AdminPage.tsx) 约90%，最低宽1080px，不足时显示宽屏提示，不强挤后台表格。临时缩窄不销毁已打开的表单，提示页提供返回首页入口；恢复宽度后可继续填写。
- 账号页用 [AccountView](../../src/Platform.Web/ClientApp/src/components/AccountView.tsx)，表单约300px、全屏居中。页脚按页面启用，既有高度240px，不给每个工作台添加。

## 列表工作台

优先使用现有页面壳及 Mantine `Stack/Group/Grid/ScrollArea`。标题、正文和列表贴主表面，用对齐、留白、轻微中性色差分层；不反复加圆角方框。主操作靠任务区右上，筛选和刷新紧邻列表，行级操作末列，分页和计数在表尾。

后台列表既有样式为浅表头、隔行文字色3%混合、悬停7%混合，首尾表头外角轻圆角，不加外框和逐行线。长账号、邮箱等可截断；业务正文保留自己的排版。缺失、空结果、加载、失败分开表达。空态中性图形与文字居中，不用品牌色大卡片。

修改单行时只锁该行操作，不阻塞其他行；后台刷新保留现有数据，失败恢复原状态。计数写实际含义，如“共1项权限”，不要混淆树直属人数和右侧筛选总数。

客户工作区只有单一列表，保留页面标题和详情返回链接，不为单个入口另设重复的同名标签。项目和线索在窄屏保持搜索与刷新同行；报价审批设置优先同时展示层级和审批人，避免编辑必须左右来回滚动。工单新增与清除筛选各保留一个入口，空态提供说明，不重复同一操作。

客户和联系人复用 [RecordList](../../src/Platform.Web/ClientApp/src/components/ui/RecordList.tsx) 及共享行样式。工单复用 `RecordList` 容器和列表语义，但保留专用的对齐网格行与跟进时间轴，见[服务工单](#服务工单)。普通计数与分页使用 [ListFooter](../../src/Platform.Web/ClientApp/src/components/ui/ListFooter.tsx)，用户管理保留后台表格，页脚使用 `appearance="compact"`。业务行内容、操作和请求保持独立，不引入管理全套请求和表单的万能工作台。

## 组织树加列表

新模块的侧栏树直接用共享 [NavigationTree](../../src/Platform.Web/ClientApp/src/components/ui/NavigationTree.tsx)。[DepartmentTree](../../src/Platform.Web/ClientApp/src/components/admin/DepartmentTree.tsx) 是用户组和角色组的业务适配，负责提供组织数据、文案、计数与操作。组织工作台尺寸参考 [Users.module.css](../../src/Platform.Web/ClientApp/src/styles/pages/Users.module.css)。

- 左栏250–290px，视口不大于1200px时上限270px；右栏 `minmax(0,1fr)`，高度基线 `max(520px, calc(100dvh - 245px))`。两栏按现有细线和留白分开，不套两张阴影卡片。
- 树行至少36px，缩进12px；特殊筛选在树顶，选中用浅主题底和主题字。点击未选节点立即切换范围；重复点击已选节点只展开或收起；独立箭头不切换范围。需要暂选并在确认后应用时用 [TreeSelect](../../src/Platform.Web/ClientApp/src/components/ui/TreeSelect.tsx)，不使用侧栏树。
- 行级操作在悬停、焦点或选中时显示，无悬停设备始终可见。
- 右侧预留两行标题高度，避免切换时列表上下跳。搜索可伸缩，状态宽140px，刷新40×40px。当前用户检索防抖300ms、每页30条是模块现状，不强加给所有列表。
- 权限目录是只读列表，不加操作列；角色管理沿用组织工作台模式。角色继承、分组、保护账号等规则见[权限业务](../business/permissions.md)。

## 阅读与编辑双栏

参考 [Reports](../../src/Platform.Web/ClientApp/src/pages/Reports.tsx)、[DailyReportComposer](../../src/Platform.Web/ClientApp/src/components/reports/DailyReportComposer.tsx)、[DailyReports.module.css](../../src/Platform.Web/ClientApp/src/styles/pages/DailyReports.module.css)。这是汇报页面模式，不自动适用于所有业务。

- 宽屏列表左、编辑右，间隔32px；低于75em变单列，编辑在上。两侧标题箭头只切换各自区域，用中性灰底，不占标题起始位置；窄屏回正常流。列表标题与14px筛选文案按可见字形下缘对齐。
- 筛选区在标题下通栏展开，使用色差，不描边、不吸顶，展开时两侧一起下移。
- 条目铺在主表面，隔条约3%文字色混合，无外框/圆角。桌面字段名右对齐、正文间隔32px；42×42px直角头像对齐正文；低于48em字段上下排、标题左对齐。
- 同作者连续记录的作者栏吸顶，换作者才替换；日期跟随当前记录。正文完整展开、保留换行。复制纯文本去掉选区首尾多余换行，保留段间换行，编辑框维持原生复制。
- 内嵌编辑区以灰色分层，输入使用主表面，聚焦不换底；操作集中顶部，目标框112px，长文内部滚动。内嵌和放大表单共享字段、校验和保存行为，不要求外观相同。放大表单采用[共享弹窗契约](components.md#弹窗与提交状态)：输入以浅底分层，操作区位于底部；保存和放弃等叠层确认使用紧凑外观。
- 右栏按实际视口位置吸顶，填到视口底部并留16px；内容少也不缩成内容高度。正常高度让跟进区滚动；低于44rem的矮视口让正文区滚动，标题及提交固定。底部留白确保最后一行可见，改变高度时已到底的视图保持底部、中途不强制跳动。
- 左侧随页面滚动，右侧内部滚动不带页面；弹窗锁滚动不改变两侧宽度或位置。
- 日历整周选中连续底色，同周无缝、相邻周4px；今天实心主题底覆盖约七成格子，跨月今天不淡化。禁用周悬停中性，不变选中状态。日期计算、状态及允许操作见[汇报业务](../business/reports.md)。

## 服务工单

- 列表与日报、周报共享汇报导航。列表标题右侧以「新增服务工单」为主操作，其左侧的「产品线管理」打开页内弹窗，不切换路由或重置筛选。工单行首列先显示客户名称，再显示工单编号。等级徽标与完整描述同排；窄屏改为独立一行，必要时只让该行横向滚动。
- 产品线管理复用共享弹窗、记录列表、分页和行级操作。刷新与新增在列表上方，长列表在弹窗内滚动；新增、编辑在同一弹窗切换到表单，取消返回列表。删除走共享紧凑确认。
- 详情以客户名称和工单编号标识，跟进使用独立时间轴，完结历史与当前结论分开显示。已有当天跟进时，优先提供查看和补录入口。
- 新建和编辑复用[共享表单弹窗](components.md#弹窗与提交状态)。依次显示客户、联系人、工单类型和开始时间；选定故障处理后才显示产品线和问题类型，组间以留白区分，窄屏单列。编辑跟进、完结和重新打开沿用表单外观；比较、删除和放弃修改使用紧凑外观。
- 提交失败保留输入；版本冲突和提交结果未知使用独立提示和恢复动作，不当成普通失败处理。字段、权限、日期及保存规则见[工单业务文档](../business/service-tickets.md)。

## 其他页面

首页/文章使用内容卡、轻阴影和正文排版，首页约900px转移动卡片；个人资料桌面约55%、最大600px，窄屏不套桌面纸片。系统日志使用自己的定高滚动表和吸顶表头，不强行统一列宽。系统设置按网格与分组组织，帮助文字贴字段，既有保存按钮右下。关于页上限56rem，可保留弱光晕、48px网格和玻璃卡片，但不向业务工作台扩散。
