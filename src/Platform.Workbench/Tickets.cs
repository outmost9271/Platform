using Platform.Web.Features.Account.Models;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Features.ProductLines.Models;
using Platform.Web.Features.ServiceTickets.Models;
using Platform.Web.Infrastructure.Database;

internal static partial class Workbench
{
    private sealed record TicketStep(int DaysAgo, UserInfo Actor, string Text, string[] Slots,
        int? TravelHours = null, string? EventType = null);

    internal static void AddTickets(AppDbContext db, UserInfo[] people,
        (Customer Customer, CustomerContact Contact, string Alias)[] clients, DateOnly today, Random random)
    {
        var lead = people[7];
        var net = people[6];
        var sys = people[5];
        string[] morning = ["morning"], afternoon = ["afternoon"], evening = ["evening"];
        string[] day = ["morning", "afternoon"], late = ["afternoon", "evening"];

        Guid Line(string name, string description) => db.Add(new ProductLine { Name = name, Description = description }).Entity.Id;

        var campus = Line("企业园区网络", "办公楼与园区的有线接入、无线覆盖、漫游和访客网络。");
        var wan = Line("分支互联与专线", "总部与分支之间的专线、加密隧道、选路和双链路切换。");
        var storage = Line("企业存储", "块存储、共享文件服务、磁盘阵列及快照管理。");
        var backup = Line("备份与容灾", "文件与数据库备份、异地副本、恢复验证和灾备切换。");
        var compute = Line("服务器与虚拟化", "物理服务器、虚拟化集群、资源调度及管理平台。");
        var ops = Line("基础设施监控", "设备指标采集、集中日志、告警通知和值班看板。");
        var access = Line("边界与访问安全", "互联网出口、远程接入、应用发布与身份认证。");
        var endpoint = Line("终端防护", "办公终端防病毒、恶意软件处置及外设管控。");

        DateTimeOffset Stamp(DateOnly date, int hour) => At(date, hour + random.Next(2), random.Next(60));
        static TicketStep Work(int ago, UserInfo by, string[] slots, string text, int? travel = null) =>
            new(ago, by, text, slots, travel);
        static TicketStep Close(int ago, UserInfo by, string text) => new(ago, by, text, [], EventType: "completed");
        static TicketStep Reopen(int ago, UserInfo by, string text) => new(ago, by, text, [], EventType: "reopened");

        // 每单从首日跟进开始，按实际发生顺序逐次推进聚合版本。天数均相对于北京时间今天。
        void Ticket(int client, Guid product, string level, params TicketStep[] steps)
        {
            var first = steps[0];
            var start = today.AddDays(-first.DaysAgo);
            if (start < YearStart) return; // Never collapse several visits onto one ticket date in January.
            var account = clients[client % clients.Length];
            var created = Stamp(start, first.Slots[0] switch { "morning" => 8, "afternoon" => 13, _ => 18 });
            var ticket = new ServiceTicket
            {
                CustomerId = account.Customer.Id,
                ContactId = account.Contact.Id,
                FaultHandling = new() { ProductLineId = product, ProblemLevel = level },
                StartDate = start, CreatedAt = created, ModifiedAt = created,
                CreatorId = first.Actor.Id, CreatorName = Display(first.Actor)
            };
            db.Add(ticket);

            foreach (var step in steps)
            {
                var date = today.AddDays(-step.DaysAgo);
                var hour = step.EventType switch
                {
                    "reopened" => 9,
                    "completed" => 17,
                    _ => step.Slots[^1] switch { "morning" => 10, "afternoon" => 15, _ => 20 }
                };
                var at = Stamp(date, hour);
                var name = Display(step.Actor);
                ticket.Version++;
                ticket.ModifiedAt = at;
                ticket.ModifiedById = step.Actor.Id;
                ticket.ModifiedByName = name;

                if (step.EventType is null)
                {
                    db.Add(new ServiceTicketFollowUp
                    {
                        TicketId = ticket.Id, AuthorId = step.Actor.Id, AuthorName = name, CreatedAt = at,
                        FollowUpDate = date, TimeSlots = step.Slots, Content = step.Text,
                        HandlingMethod = step.TravelHours is null ? "remote" : "on_site", TravelHours = step.TravelHours
                    });
                    continue;
                }

                var completed = step.EventType == "completed";
                ticket.CompletedAt = completed ? at : null;
                ticket.CompletionDetails = completed ? step.Text : null;
                db.Add(new ServiceTicketLifecycleEvent
                {
                    TicketId = ticket.Id, TicketVersion = ticket.Version, Type = step.EventType,
                    ActorId = step.Actor.Id, ActorName = name, OccurredAt = at, Details = step.Text
                });
            }
        }

        // Spread incidents across the year, retaining a distinct timeline for each product and severity.
        (Guid Product, string Level, string Symptom, string Action, string Check)[] issues = [
            (campus, "p2_network_business", "无线终端漫游时会反复认证", "调整相邻接入点的功率和信道", "跨区移动时会话保持正常"),
            (wan, "p1_key_function", "分支到总部的业务专线间歇中断", "切至备用线路并更换异常光模块", "两条线路切换时均可正常登录"),
            (storage, "p2_function_hardware", "共享盘响应变慢，控制器持续告警", "更换缓存电池并恢复写入策略", "批量写入时延已回到日常范围"),
            (backup, "p1_data_loss", "归档目录缺少最近一批附件", "从增量副本恢复到临时目录，逐项校验", "缺失附件已补齐，原有文件未覆盖"),
            (compute, "p3_analysis", "业务主机早班时内存占用持续上升", "错开批处理任务并调整资源预留", "高峰时段未再发生资源争抢"),
            (ops, "p4_consultation", "需要调整夜间告警的通知范围", "按故障级别拆分通知组，更新值班表", "轮班人员均能收到对应级别的通知"),
            (access, "p1_security", "外协离场后仍收到远程访问提醒", "暂停关联账号并复核授权清单", "到期授权已回收，正常账号访问不受影响"),
            (endpoint, "p2_virus", "办公终端出现异常弹窗", "隔离相关终端，清除异常启动项并更新防护库", "全盘复查完成，未再检出异常进程")
        ];
        string[] sites = ["总部办公区", "研发中心", "档案室", "分支办公室", "培训中心", "运营中心", "财务部", "综合楼"];
        for (var month = 1; month <= today.Month; month++)
        {
            var first = new DateOnly(today.Year, month, 1);
            var days = month == today.Month ? today.Day : DateTime.DaysInMonth(today.Year, month);
            for (var j = 0; j < issues.Length; j++)
            {
                var issue = issues[j];
                var client = (month + j) % clients.Length;
                var site = sites[(j * 3 + month) % sites.Length];
                var start = first.AddDays((j * days + random.Next(days)) / issues.Length);
                var ago = today.DayNumber - start.DayNumber;
                var engineer = j < 2 || j == 6 ? net : sys;
                var steps = new List<TicketStep> {
                    Work(ago, engineer, morning, $"{site}反馈{issue.Symptom}。已与{clients[client].Contact.Name}核对影响范围并收集现场记录。")
                };
                if (ago >= 1) steps.Add(Work(ago - 1, engineer, day, $"已在{site}{issue.Action}。请值班组保留后续运行记录。", j % 2 == 0 ? random.Next(1, 5) : null));
                if (ago >= 3) steps.Add(Work(ago - 3, lead, afternoon, $"和{clients[client].Contact.Name}一起复核：{issue.Check}。继续观察业务高峰。"));
                if (ago >= 5 && (ago > 45 || (month + j) % 3 != 0))
                {
                    steps.Add(Close(ago - 5, lead, $"{site}确认{issue.Check}，本次处理记录已归档。"));
                    if (ago >= 9 && (month + j) % 4 == 0)
                    {
                        steps.Add(Reopen(ago - 7, lead, "客户补充相邻区域也有相同现象，需要扩大核查范围。"));
                        steps.Add(Work(ago - 8, engineer, afternoon, $"核对相邻区域的同类设备，已同步处理：{issue.Action}。"));
                        if (ago >= 14) steps.Add(Close(ago - 11, lead, $"两处负责人均确认{issue.Check}。"));
                    }
                }
                Ticket(client, issue.Product, issue.Level, [.. steps]);
            }
        }

        Ticket(3, campus, "p2_network_business",
            Work(96, net, morning, "东楼会议区一接入视频终端，隔壁两间办公室也会掉线。交换机上同一批地址在两个端口间反复跳动。"),
            Work(95, net, day, "沿地插查到桌下小交换机接了两条上联。拆掉回接线，给墙面和桌下两端补了标签，下午连开两场会没有再掉线。", travel: 2),
            Close(95, net, "会议桌下的回路已拆除，接入端口启用了环路保护。"));

        Ticket(11, backup, "p4_consultation",
            Work(91, sys, afternoon, "财务希望留住每个月最后一次结账后的版本。一起核对了结账日历，月底遇假期会提前，不能直接取自然月最后一天。"),
            Close(91, sys, "日备份照常轮转，结账后由财务通知值班员单独标记保留点，保留期按年度归档要求执行。"));

        Ticket(0, storage, "p1_data_loss",
            Work(87, sys, day, "合同共享区整理目录时误删了上周的补充协议。暂停该目录清理任务，从昨晚快照恢复到旁路目录，未覆盖今天新传的文件。", travel: 1),
            Work(86, lead, morning, "经办人按合同台账逐份核对，少的两份扫描件在午间增量副本里找到了。请文控合并回原目录并检查继承权限。"),
            Close(86, lead, "缺失的协议均已找回，原目录当天的新增文件保留。清理任务改为先移入待核对区。"));

        Ticket(18, ops, "p3_analysis",
            Work(82, sys, afternoon, "值班手机收到机房高温短信时，看板温度已经回落。对照采集时间和短信发送时间，发现通知队列在交班时积压了十几分钟。"),
            Work(81, sys, morning, "把交班汇总移出实时告警队列。早班第一条温度提醒与看板记录相差不到一分钟。"),
            Close(81, sys, "交班汇总不再阻塞实时通知，保留现有温度阈值。"));

        Ticket(7, access, "p1_security",
            Work(77, lead, morning, "收到客户安全部门通报，外协资料入口在未登录时可以浏览附件列表。先暂停对外发布，交由安全专员保存访问记录、核对涉及的项目。"),
            Work(76, net, late, "逐项比对发布规则，附件预览路径漏接统一认证。补齐后用未登录、外协和内部账号分别核对可见范围。", travel: 2),
            Work(75, lead, afternoon, "外协负责人复核在用账号和到期日期，撤下过期链接。访问记录的后续审查由客户安全部门接手。"),
            Close(75, lead, "资料入口已恢复，未登录时不再显示附件清单。外协账号只可查看各自项目的资料。"));

        Ticket(5, compute, "p2_function_hardware",
            Work(73, sys, evening, "机柜后侧有间歇性异响，管理口记录显示一组风扇转速反复归零。先迁走这台主机上的任务，备件明早送达。"),
            Work(72, sys, day, "更换风扇模组并清理进风口。逐批迁回虚拟机，满载时两排风扇转速随温度同步上升。", travel: 3),
            Close(71, sys, "更换后的风扇已连续运行一夜，异响消失，主机退出维护状态。"));

        Ticket(9, wan, "p2_network_business",
            Work(69, net, late, "分部主线中断后能收邮件，却打不开总部审批页。备线路由表少了审批网段，补齐后请晚班用原来的收藏地址登录。"),
            Work(68, net, morning, "主线恢复，约分部再次切到备线。审批页、待办列表和附件均能打开。"),
            Close(68, net, "备线已补齐审批网段，双向访问恢复。"),
            Reopen(65, lead, "出差人员反馈备线下能看审批单，但提交带大附件的单据一直卡在上传中。"),
            Work(65, net, afternoon, "对照两条出口上传同一份盖章件，小文件都能传，超过一页的扫描件只在加密隧道里反复重传。"),
            Work(64, net, evening, "按备线实际封装开销调小隧道报文上限，双向切换后各上传一次完整的合同附件。"),
            Close(63, lead, "分部已在备线上完成带附件的审批提交，切换核对清单补入大文件上传。"));

        Ticket(22, campus, "p4_consultation",
            Work(61, net, morning, "前台问访客换会议室后是否需要重新领码。带着一部手机从大堂走到培训室，沿途接入点共用同一访客网络，原凭据仍在有效期内。", travel: 1),
            Close(61, net, "同一园区内换楼不用重新领码，离场后的失效时间和续期入口已标在前台指引上。"));

        Ticket(14, endpoint, "p2_virus",
            Work(58, sys, afternoon, "行政区十多台电脑插入移动盘后出现同名快捷方式。先隔离受影响的终端，暂停借用公用移动盘，逐台登记原文件位置。"),
            Work(57, sys, day, "与桌面支持分两组清理感染终端，恢复被隐藏的原文件。另有三台外出笔记本未接入，已通知返岗后先交服务台。", travel: 2),
            Work(55, lead, morning, "最后三台笔记本完成离线检查。服务台给外借盘设了单独的归还检查点。"),
            Close(55, lead, "受影响终端已分批恢复联网，公用移动盘改由服务台统一检查后再外借。"));

        Ticket(2, ops, "p3_analysis",
            Work(54, sys, afternoon, "日报中凌晨零点的日志量总比前一小时低。抽看原始文件，采集器在切换日期后仍跟着旧文件读了几分钟。"),
            Work(53, sys, morning, "按文件标识跟踪轮转，重新统计跨零点的十分钟记录。原先落到前一天的条目已归到正确日期。"),
            Close(53, sys, "跨日统计与原始记录一致，未发现源文件缺行。"));

        Ticket(20, backup, "p1_key_function",
            Work(51, sys, morning, "季度恢复核查时发现整机恢复向导无法列出可选主机，生产系统仍正常运行，夜间副本也在按时生成。"),
            Work(50, sys, day, "管理集群改名后，恢复资源池仍指向旧对象。重新关联资源池，用上周副本在隔离网络拉起一台应用机。", travel: 3),
            Close(50, lead, "整机恢复向导已能选取当前集群，恢复出的应用机可启动，核查后已释放临时资源。"));

        Ticket(6, campus, "p1_complaint",
            Work(48, lead, afternoon, "客户就路演厅连续两场视频会议断音提出投诉。与会务一起还原座位和收音台位置，断音多出现在听众集中入场之后。", travel: 1),
            Work(47, net, late, "音视频控制台和来宾手机挤在同一无线频段。将固定控制台改接有线，重新分配厅内两侧接入点的信道。", travel: 2),
            Work(45, lead, morning, "会务回访：昨晚满场活动中远端发言完整，现场保留一根已接通的备用网线。"),
            Close(45, lead, "路演厅固定设备改走有线，来宾仍可使用无线网络。会务同意按现有接线方式交接。"));

        Ticket(1, storage, "p2_function_hardware",
            Work(44, sys, morning, "归档阵列有一块盘进入预测故障状态，热备盘空闲。核对盘位灯和机箱标签，等待低峰期更换。"),
            Work(43, sys, late, "按盘位更换故障盘，重建期间降低批量归档并发数，值班员每两小时查看一次进度。", travel: 2),
            Close(42, sys, "阵列重建结束，冗余恢复，批量归档已按原并发数运行。"));

        Ticket(16, compute, "p4_consultation",
            Work(40, sys, afternoon, "客户计划把旧报表机迁出老集群。逐项核对虚拟硬件，发现授权锁仍接在物理主机上，直接迁移会导致报表服务读不到授权。"),
            Close(40, sys, "已列出授权迁移、停机前备份及回退顺序，待软件供应方确认授权方式后另约迁移窗口。"));

        Ticket(4, wan, "p2_network_business",
            Work(38, net, morning, "分公司每到午间就很难打开总部共享盘。线路流量里有一批图片同步任务，开始时间恰好和午间交接重叠。"),
            Work(37, net, afternoon, "将历史图片同步挪到夜间，白天只传新文件。分公司午间能直接从共享盘打开报价附件。"),
            Close(37, net, "错开历史资料同步与交接高峰，保留白天增量同步。"));

        Ticket(12, access, "p3_analysis",
            Work(35, net, afternoon, "门户更新证书后，仅部分旧笔记本提示无法确认颁发者。对照内外网返回的证书链，外网发布节点少了一张中间证书。"),
            Work(34, net, evening, "在维护窗口补齐外网节点的证书链。请两位原先遇到提示的同事分别用家庭网络和手机热点重开门户。"),
            Close(33, net, "两种外网环境均可正常打开门户，无需在个人电脑上额外安装证书。"));

        Ticket(15, ops, "p3_analysis",
            Work(32, sys, morning, "值班看板把已下架的两台主机算进了离线率。资产表已停用，采集分组还留着旧机名。"),
            Close(32, sys, "从在线率统计范围移除退役设备，历史曲线仍可按资产编号查询。"));

        Ticket(23, storage, "p1_data_loss",
            Work(30, sys, day, "项目组交接时发现资料盘里几份图纸只能打开首页。立即保留现有文件和只读快照，另取前一天下午的版本比对。", travel: 2),
            Work(29, lead, afternoon, "设计人员对照出图清单核页，确认破损文件都来自同一次中断的批量复制。用源目录补齐后请两位经办人分别打开复核。"),
            Close(29, lead, "缺页文件已从源目录重新复制并逐份核页，后续批量交接增加文件大小和摘要比对。"));

        Ticket(8, wan, "p4_consultation",
            Work(27, net, morning, "新办公点装第二条专线前，客户想确认是否真正走不同路由。看了两份勘察图，楼外分属不同运营商，楼内却共用一段桥架。"),
            Close(27, net, "已在平面图上圈出共用桥架，建议第二路改走西侧弱电井，施工前由物业核对进线条件。"));

        Ticket(17, compute, "p1_key_function",
            Work(25, sys, afternoon, "集群管理门户统一登录不可用，本地应急账号仍能管理主机，运行中的业务虚拟机不受影响。校准管理节点时钟并恢复时间同步。"),
            Close(25, sys, "运维人员已通过统一入口登录，可正常查看集群资源。"),
            Reopen(23, lead, "管理服务切到备用节点后，同一批运维账号再次被退回登录页。"),
            Work(23, sys, late, "备用节点仍引用已退役的时间源。统一两侧配置，逐台核实重启后选用的上游时钟。", travel: 2),
            Work(22, sys, morning, "切换管理服务两次，每次都重新登录并核对运维组权限，未再跳回登录页。"),
            Close(22, lead, "主备管理节点均已更新授时配置，切换前后统一认证可用。"));

        Ticket(10, backup, "p3_analysis",
            Work(21, sys, afternoon, "异地库增长曲线近两周明显变陡。拆开任务看，归档目录迁移后同时被文件任务和整卷任务覆盖。"),
            Work(17, sys, morning, "先保留两套历史副本，只调整后续文件任务的范围。等首轮旧副本自然到期后再看可用空间。"),
            Work(4, sys, afternoon, "第一批旧副本到期后可用空间已有回升。还差月底长期保留点的容量，已约存储管理员一起复算。"));

        Ticket(21, endpoint, "p2_virus",
            Work(19, lead, late, "两层办公区陆续有二十余台终端弹出相同广告，终端防护报出恶意常驻程序。先按楼层隔离，保留受影响设备清单。"),
            Work(18, sys, day, "和桌面组核对近期安装记录，受影响电脑都装过同一批打包工具。撤下共享安装包，清理残留，分区恢复办公。", travel: 3),
            Work(16, sys, afternoon, "回看两天的终端记录，原先离线的笔记本也补做了全盘检查，未见相同进程再次启动。"),
            Close(16, lead, "感染终端已完成清理，办公软件改由内部软件库统一分发。"));

        Ticket(13, campus, "p2_function_hardware",
            Work(17, net, afternoon, "北楼走廊三台无线接入点在傍晚轮流掉电。查看供电记录，新增摄像头后接入交换机的供电余量不足。"),
            Work(15, net, late, "将两台摄像头移到相邻的独立供电交换机，重新标记配线架。晚间红外灯亮起后无线接入点没有再重启。", travel: 2),
            Close(14, net, "重新分配供电端口后保留了夜间峰值余量，走廊无线覆盖恢复。"));

        Ticket(19, ops, "p4_consultation",
            Work(14, lead, morning, "值班组想在节假日只接收需要立刻处理的通知。一起把机房断电、主备线路同时中断和一般容量预警分开列了清单。"),
            Close(14, lead, "紧急告警仍电话通知当班人员，一般预警保留在交班摘要中。排班负责人已拿到配置说明。"));

        Ticket(3, wan, "p2_network_business",
            Work(13, net, afternoon, "东楼视频会接入外地分部后画面每隔几分钟冻结，本楼互拨正常。丢包集中在分部专线的上行方向。"),
            Work(12, net, morning, "在两侧接入设备同时采集端口计数，分部光口误码持续增加。先把会议流量切到备用出口。"),
            Work(8, net, day, "运营商更换入户尾纤后，近端误码已停止。会议流量分批切回主线，等下一场跨区长会确认。", travel: 4),
            Work(2, lead, morning, "跨区会开了九十分钟，最后一段仍有短时马赛克。已记下会务提供的时间点，等运营商补齐同一时段的线路统计。"));

        Ticket(11, backup, "p2_function_hardware",
            Work(11, sys, morning, "财务标记的结账保留点在本地可见，异地目录却只列出普通日备份。手动刷新索引后能看到缺的那一份。"),
            Close(11, sys, "已刷新异地目录并核实保留标记，可按结账日期查找副本。"),
            Reopen(6, lead, "下一轮复制结束后，异地目录仍要手动刷新才会显示新标记，值班员无法据此交接。"),
            Work(6, sys, afternoon, "比对任务时间，索引刷新早于大文件复制结束。改成由复制完成触发刷新，保留原副本不动。"),
            Work(1, sys, morning, "新日备份已能自动显示。财务下次结账时还要核对长期保留标记是否一起同步。"));

        Ticket(1, storage, "p2_function_hardware",
            Work(9, sys, morning, "归档阵列巡检时发现备用控制器的缓存保护电池容量偏低。磁盘组正常，当前写入已切到保护模式。"),
            Work(7, sys, day, "更换电池并确认双控制器状态，等待完整充放电周期。临时把大批量归档安排在夜间。", travel: 2),
            Work(3, sys, afternoon, "电池学习结束，写缓存已恢复。小批文件写入耗时接近平时，等客户跑完本周整批归档再核对峰值。"));

        Ticket(22, campus, "p4_consultation",
            Work(7, net, afternoon, "培训结束后前台想让整批访客码提前失效。按活动名称筛出当日批次，核对仍在楼内的外协人员是否用了同一批码。"),
            Close(7, net, "已说明按发放批次撤销访客码的方法，常驻外协凭据不在本次范围内。"));

        Ticket(2, ops, "p1_data_loss",
            Work(5, lead, afternoon, "日志库扩容后，审计人员发现上周有半天的设备日志缺失。与此前跨日归类不同，原始分片无法读取，已暂停该批归档清理。"),
            Work(4, sys, morning, "从设备侧留存和异地压缩包分段补回，在独立索引中按设备、时间去重。出入口两台设备仍各缺一小段。"),
            Work(2, sys, day, "到机房接回旧采集节点的只读副本，找到了其中一段。另一段已列出准确起止时间，请审计人员核对离线存档。", travel: 2));

        Ticket(9, compute, "p3_analysis",
            Work(4, sys, evening, "审批系统夜间生成报表比往常多花了近半小时。同期网络没有丢包，虚拟机等待处理器调度的时间明显上升。"),
            Work(3, sys, morning, "另外两台批处理虚拟机也在整点启动。先错开其中一台的计划任务，连续取三晚相同报表的耗时作比较。"),
            Work(1, sys, evening, "三晚报表都赶在交班前生成。业务组还要加跑一次跨月汇总，暂不调整集群资源配额。"));

        Ticket(5, access, "p1_security",
            Work(2, lead, late, "客户收到异地异常登录通报，涉及两名已结束驻场的外协人员。停用相关远程账号并撤销在线会话，保留网关和身份平台两侧记录。"),
            Work(1, net, day, "按外协退场名单比对接入组，发现一个旧项目仍沿用独立授权。已收回该组权限，待项目负责人核实当时的访问范围。", travel: 2));

        Ticket(6, campus, "p1_complaint",
            Work(1, lead, afternoon, "会务投诉分会场连线时后排听众频繁掉出互动页面。主会场有线的视频和声音正常，问题集中在活动隔断合上以后。"),
            Work(0, net, morning, "对照会场平面图和接入记录，后排手机大多仍连着隔断另一侧的接入点。已约场务留出空档，分别测量隔断开合时的覆盖。"));
    }
}
