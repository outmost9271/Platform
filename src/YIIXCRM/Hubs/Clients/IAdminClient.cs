using YIIXCRM.Models.Request.Admin;

namespace YIIXCRM.Hubs.Clients;

public interface IAdminClient
{
    /// <summary>
    /// 接收到广播日志信息
    /// </summary>
    public Task ReceivedLog(LogMessageModel log);
}
