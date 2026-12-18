using Platform.Web.Features.Account.Models;
using Platform.Web.Features.Channels.Models;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Infrastructure.Database;

internal static partial class Workbench
{
    // Stratified dates keep both the history and the most recent page populated.
    private static IEnumerable<DateOnly> Touchpoints(DateOnly until, int count, Random random)
    {
        count = Math.Min(count, until.DayOfYear);
        for (var i = 0; i < count; i++)
        {
            var start = i * until.DayOfYear / count;
            var end = (i + 1) * until.DayOfYear / count;
            yield return i == count - 1 ? until : YearStart.AddDays(random.Next(start, end));
        }
    }

    internal static (Customer Customer, CustomerContact Contact, string Alias)[] AddCustomers(
        AppDbContext db, UserInfo[] people, DateOnly today, Random random)
    {
        var result = new List<(Customer, CustomerContact, string)>();
        (string Text, string Next)[] conversations = [
            ("核对了现网台账，现场还有一批设备没有录入维保清单。", "请服务台按机柜补齐序列号和保修截止日期。"),
            ("使用部门反馈午间是业务高峰，希望把集中操作移到晚班交接后。", "和现场值班员确认两段可用的维护窗口。"),
            ("技术组认可分区实施，先选一处业务量较小的点位核实影响。", "发出施工步骤和中止条件，等对方签回。"),
            ("采购希望单列驻场人工和原厂配件费用，服务期限按自然年核算。", "把含税明细和不同年限的费用对照发给采购。"),
            ("收到新一版平面图，新增点位和原来的走线路径有两处交叉。", "带施工方复核现场距离及可用桥架。"),
            ("已核实服务边界，外包人员只参与现场操作，不接触业务数据。", "整理授权清单，提前登记到访人员。"),
            ("对方要求验收时提供高峰和低峰两组记录，并留存原始数据。", "和运维约定采集时间，补充验收表格。"),
            ("交付回访中提到夜间响应较慢，已补充值班电话和升级联系人。", "下一次巡检时抽查交接记录。"),
            ("评审会上确认本轮只保留必要配置，扩展项等下批预算。", "按确认范围调整清单，核实到货周期。"),
            ("已逐项核对上一轮遗留事项，剩下的两项需要原厂配合。", "安排三方线上沟通并回传会议纪要。")
        ];

        void Add(string name, string alias, string domain, string phone, string[] topics,
            params (string Name, string Position, string Gender, string Notes)[] cards)
        {
            var customer = new Customer { FullName = name, ShortName = alias, RegistrationStatus = "normal", CreatedAt = At(YearStart, 8, 45) };
            db.Add(customer);
            var contacts = new List<CustomerContact>();
            for (var i = 0; i < cards.Length; i++)
            {
                var card = cards[i];
                var date = i < 2 ? YearStart : YearStart.AddDays((today.DayOfYear - 1) * (i - 1) / (cards.Length - 1));
                var contact = new CustomerContact {
                    CustomerId = customer.Id, Name = card.Name, Salutation = card.Name[..1] + (i == 1 ? "经理" : "工"),
                    Position = card.Position, Gender = card.Gender, IsEmployed = i != 3 || result.Count % 2 == 0,
                    Phones = [$"{phone}#{random.Next(201, 900)}"], Emails = [$"{new[] { "it", "purchase", "ops", "delivery" }[i]}@{domain}.invalid"],
                    Notes = card.Notes, Attitude = i == 1 ? "重视交付周期和付款节点。" : "愿意共同确认现场情况，变更前需书面通知。",
                    CreatedAt = At(date, 8, 48 + i)
                };
                contacts.Add(contact);
                db.Add(contact);
            }
            var index = result.Count;
            result.Add((customer, contacts[0], alias));
            var n = 0;
            foreach (var date in Touchpoints(InYear(today.AddDays(-index)), random.Next(37, 49), random))
            {
                var available = contacts.Where(c => c.IsEmployed == true && c.CreatedAt <= At(date, 9)).ToArray();
                var contact = available[random.Next(available.Length)];
                var author = people[(index + n) % people.Length];
                var conversation = conversations[n % conversations.Length];
                var topic = topics[(n + n / conversations.Length) % topics.Length];
                var breakthrough = random.Next(2) == 0;
                db.Add(new CustomerFollowUp {
                    CustomerId = customer.Id, Date = date, AuthorId = author.Id, AuthorName = Display(author),
                    FollowUpType = breakthrough ? CustomerFollowUp.KeyContactBreakthrough : CustomerFollowUp.OpportunitySource,
                    TargetIds = breakthrough ? [contact.Id] : [], TargetNames = breakthrough ? [contact.Name] : [],
                    Content = $"与{contact.Name}沟通{topic}。{conversation.Text}", NextPlan = n % 7 == 6 ? null : conversation.Next,
                    CreatedAt = At(date, random.Next(10, 18), random.Next(60))
                });
                n++;
            }
        }

        Add("湖南麓衡精密传动有限公司", "麓衡传动", "luheng", "0731-06835172",
            ["冲压车间采集网", "二厂光纤改造", "工位终端替换", "设备巡检", "生产区准入"],
            ("唐奕川", "信息部主管", "male", "负责两座厂区，夜间变更提前一天通知。"), ("何蓓", "采购经理", "female", "维保与备件分开报价。"),
            ("樊绍安", "自动化班长", "male", "负责冲压车间入场手续。"), ("方晴", "交付专员", "female", "核对交接单与验收资料。"));
        Add("武汉汀港冷链物流有限公司", "汀港冷链", "tinggang", "027-05736218",
            ["冷库无线覆盖", "扫码终端", "车辆调度系统", "仓储专线", "月台监控"],
            ("宋俐", "网络运维主管", "female", "冷库终端由她统一登记，上午十点后方便接听。"), ("甘泽华", "采购经理", "male", "月台收货高峰不安排现场勘察。"),
            ("杨鸿", "仓配中心主任", "male", "负责仓储业务连续性。"), ("林斌", "原项目协调员", "male", "资料已交接至仓配中心。"));
        Add("广州柏穗医学检验有限公司", "柏穗检验", "baisui", "020-03681752",
            ["检验系统备份", "影像归档", "异地调阅", "设备联网", "报告签章服务"],
            ("郁文琪", "信息中心副主任", "female", "负责检验系统和影像归档，日志外发须脱敏。"), ("梁颖", "采购经理", "female", "核对原厂服务资质。"),
            ("许致远", "质量管理专员", "male", "负责保留期限与调阅审批。"), ("谭俊", "平台管理员", "male", "维护机房台账和恢复手册。"));
        Add("江苏澄汐新材料股份有限公司", "澄汐材料", "chengxi", "0510-08257316",
            ["研发园区互联", "实验楼安防", "研发资料隔离", "厂区机房", "设备维保"],
            ("陆启明", "数字化部经理", "male", "园区机房与实验楼分别走变更审批。"), ("谢妍", "采购经理", "female", "报价需附明细和原厂函。"),
            ("章宁", "系统管理员", "female", "保管虚拟化平台配置和离线副本。"), ("周廷光", "原网络管理员", "male", "交接清单在章工处。"));
        Add("杭州研舟工业软件有限公司", "研舟软件", "yanzhou", "0571-06943721",
            ["构建集群", "源码归档", "研发云桌面", "共享存储", "远程接入"],
            ("邵青禾", "研发基础设施负责人", "female", "构建集群持续运行，扩容前先发兼容清单。"), ("田宇", "商务经理", "male", "负责供应商准入。"),
            ("冯文琪", "技术支持", "female", "协调各研发组的变更排期。"), ("顾敏", "运维专员", "female", "夜间安排同步至值班室。"));
        return [.. result];
    }

    internal static Channel[] AddChannels(AppDbContext db, UserInfo[] people, DateOnly today, Random random)
    {
        string[] updates = ["双方已核对设备型号，尚缺两项原厂授权。", "收到新版工时表，夜间施工另列费用。", "技术接口人已到位，周四一起去客户现场。",
            "对方建议首批先到一套设备，由现场人员核实安装条件。", "已收到勘查照片，机柜还有余量，需追加电源线。", "折扣申请已转商务复核，报价有效期延长至月底。",
            "双方确认分工，现场布线由合作方负责，我方提供配置和验收记录。", "已核实本地备件库存，交货前两天通知现场收货。",
            "联合拜访纪要已回传，客户希望补充维保到期后的续费口径。", "原厂工程师可参加评审，已预留远程会议时段。"];
        Channel Add(int index, ChannelInput profile, string customer, string[] topics)
        {
            var channel = profile.ToChannel();
            channel.CreatedAt = At(YearStart, 8, 50);
            db.Add(channel);
            var n = 0;
            var until = index < 3 ? today.AddDays(-Math.Min(index, ((int)today.DayOfWeek + 6) % 7)) : today.AddDays(-index * 3);
            foreach (var date in Touchpoints(InYear(until), random.Next(29, 40), random))
            {
                var actor = people[(index + n) % people.Length];
                db.Add(new ChannelFollowUp {
                    ChannelId = channel.Id, Date = date, UserId = actor.Id, UserName = Display(actor),
                    Content = $"{customer} · {topics[n % topics.Length]}：{updates[(n + index + n / updates.Length) % updates.Length]}",
                    CreatedAt = At(date, random.Next(9, 18), random.Next(60))
                });
                n++;
            }
            return channel;
        }
        return [
            Add(0, new("湖南桥桐系统集成有限公司", "Core", "长株潭三地驻点，交付团队约四十人", "新华三、华为、山石网科",
                "补齐工业园双核心割接和夜间保障能力。", "联合承接厂区网络改造。", "愿意共享厂区年度检修排期。"), "麓衡传动", ["二厂上联", "冲压车间", "办公楼核心", "园区门禁"]),
            Add(1, new("武汉泓塔通信工程有限公司", "HighValue", "鄂中六个施工班组，另有两名无线工程师", "锐捷网络、信锐、普联",
                "需要低温仓库无线覆盖设计支持。", "配合高位布点及漫游优化。", "希望按巷道出具覆盖报告。"), "汀港冷链", ["低温库", "扫码终端", "月台专线", "调度中心"]),
            Add(2, new("广州云杏医疗信息技术有限公司", "Core", "华南检验机构驻场服务商，技术人员六十余人", "迈普通信、华为、爱数",
                "检验平台需要配套备份与容灾服务。", "制定分级恢复顺序与演练计划。", "同意由双方技术负责人签署恢复记录。"), "柏穗检验", ["检验平台", "影像存储", "异地机房", "签章节点"]),
            Add(3, new("南京格嵩图文科技有限公司", "Standard", "设计行业软件代理，售后八人", "联想、群晖、佳能",
                "补足大文件跨城协同经验。", "联动文件缓存和归档。", "愿意转介技术咨询，暂不备货。"), "澄汐材料", ["出图室", "研发机房", "异地缓存", "档案归集"]),
            Add(4, new("杭州森序数据技术有限公司", "HighValue", "研发云服务团队约三十人，杭州和苏州设点", "浪潮信息、海光、忆联",
                "需要共享存储选型支持。", "将编译节点交付与高速存储联调合并排期。", "赞成使用实际构建耗时验收。"), "研舟软件", ["构建集群", "缓存目录", "存储节点", "源码库"])
        ];
    }
}
