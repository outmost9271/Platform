using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.Organization.Models;
using Platform.Web.Features.SalesOrders;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Shared;

internal static partial class Workbench
{
    // A stable key on one of our own role groups is the import receipt. No new table or site setting.
    private static readonly Guid MarketRolesId = new("bf11fd9c-e07a-4750-9c54-13305f9dcc8c");
    private static readonly DateTimeOffset Now = DateTimeOffset.UtcNow;

    private static readonly DateOnly YearStart = new(BusinessDate.FromInstant(Now).Year, 1, 1);
    private static DateOnly InYear(DateOnly day) => day < YearStart ? YearStart : day;
    private static string Display(UserInfo user) => string.IsNullOrWhiteSpace(user.RealName) ? user.UserName! : user.RealName;

    private static DateTimeOffset At(DateOnly date, int hour, int minute = 0)
    {
        var instant = BusinessDate.StartUtc(date).AddHours(hour).AddMinutes(minute);
        return instant < Now ? instant : Now;
    }

    public static async Task<int> Main()
    {
        // The disposable container can only see its own workbench's internal data network.
        var connection = new NpgsqlConnectionStringBuilder
        {
            Host = "db", Database = Environment.GetEnvironmentVariable("POSTGRES_DB"),
            Username = Environment.GetEnvironmentVariable("POSTGRES_USER"),
            Password = Environment.GetEnvironmentVariable("POSTGRES_PASSWORD")
        };
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddDbContext<AppDbContext>(options => options.UseNpgsql(connection.ConnectionString));
        services.AddIdentityCore<UserInfo>().AddEntityFrameworkStores<AppDbContext>();
        await using var provider = services.BuildServiceProvider();
        await using var scope = provider.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await using var transaction = await db.Database.BeginTransactionAsync();
        // Keep normal reads available, but do not mix concurrent edits with initial population.
        await db.Database.ExecuteSqlRawAsync("""
            LOCK TABLE "AspNetUsers", "Departments", "RoleGroups", "AspNetRoles", "SalesApprovalConfigurations",
                "Customers", "Channels", "Suppliers", "ProductLines", "SalesProjects", "SalesOrders", "SalesProjectOrders", "ServiceTickets",
                "MarketingPlans", "DailyReports", "PerformanceGroups", "PerformanceCycles" IN SHARE ROW EXCLUSIVE MODE NOWAIT
            """);
        if (await db.RoleGroups.AnyAsync(g => g.Id == MarketRolesId))
        {
            Console.WriteLine("当前工作台已导入，保留现有数据。");
            return 0;
        }

        var admin = await db.Users.SingleOrDefaultAsync(u => u.UserName == UserInfo.BuiltInAdministratorName);
        var configurations = await db.SalesApprovalConfigurations.Take(2).ToArrayAsync();
        if (admin is not { Role: Role.Admin, IsDisabled: false, EmailConfirmed: true } ||
            await db.Users.AnyAsync(u => u.Id != admin.Id) || await db.Roles.AnyAsync() ||
            await db.RoleGroups.AnyAsync(g => g.Id != RoleGroup.RootId) ||
            await db.Departments.AnyAsync(d => d.Id != Department.HeadquartersId) ||
            await db.Customers.AnyAsync() || await db.Channels.AnyAsync() || await db.Suppliers.AnyAsync() ||
            await db.ProductLines.AnyAsync() || await db.Set<SalesOrder>().AnyAsync() ||
            await db.SalesProjects.AnyAsync() || await db.ServiceTickets.AnyAsync() || await db.MarketingPlans.AnyAsync() ||
            await db.DailyReports.AnyAsync() || await db.PerformanceGroups.AnyAsync() || await db.PerformanceCycles.AnyAsync() ||
            configurations is not [{ Id: 1, Version: 1 } config] || config.Content != new SalesApprovalConfiguration().Content)
        {
            Console.Error.WriteLine("仅允许导入已初始化的空白工作台。检测到已有业务数据或非初始配置，未写入。");
            return 1;
        }

        var today = BusinessDate.FromInstant(Now);
        // A fresh day gives a new mix; separate sites seeded on the same day have comparable workloads.
        var random = new Random(today.DayNumber);
        var people = await AddOrganization(db, scope.ServiceProvider.GetRequiredService<UserManager<UserInfo>>(), admin, random);
        var channels = AddChannels(db);
        AddSuppliers(db);
        var clients = AddCustomers(db, people, channels, today, random);
        await db.SaveChangesAsync();
        var projects = AddSales(db, people, clients, config, today, random);
        AddTickets(db, people, clients, today, random);
        await db.SaveChangesAsync();
        await AddPlans(db, people, projects, clients, today, random);
        await AddDailyReports(db, people, today);
        AddPerformance(db, people, today);
        await db.SaveChangesAsync();
        await transaction.CommitAsync();
        Console.WriteLine($"已导入：含管理员共 {people.Length} 人，{clients.Length} 家客户，{channels.Length} 家渠道，" +
            $"{db.Suppliers.Local.Count} 家供应商，{db.SupplierContacts.Local.Count} 位供应商联系人，" +
            $"{db.CustomerContacts.Local.Count} 位客户联系人，{db.ChannelContacts.Local.Count} 位渠道联系人，{db.CustomerChannels.Local.Count} 条客户渠道关联，" +
            $"{db.CustomerFollowUps.Local.Count} 条客户跟进，" +
            $"{projects.Length} 个项目，{db.Set<SalesOrder>().Local.Count} 张销售订单，{db.SalesProjectAnalyses.Local.Count} 份项目分析，{db.SalesProjectAnalysisArchives.Local.Count} 份分析存档，" +
            $"{projects.Sum(p => p.Read().FollowUps.Count)} 条项目跟进，" +
            $"{db.ServiceTickets.Local.Count} 张工单，{db.ServiceTicketFollowUps.Local.Count} 条工单跟进，" +
            $"{db.MarketingPlans.Local.Count} 份计划，{db.DailyReports.Local.Count} 份日报，" +
            $"{db.PerformanceGroups.Local.Count} 个绩效组，{db.PerformanceCycles.Local.Count} 份月度考核。");
        return 0;
    }
}
