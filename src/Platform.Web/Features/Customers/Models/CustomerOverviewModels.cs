namespace Platform.Web.Features.Customers.Models;

public sealed record CustomerOverviewModel(DateOnly Today, CustomerContactsOverview Contacts,
    CustomerProjectsOverview? Projects, CustomerTicketsOverview Tickets, CustomerFollowUpsOverview FollowUps);

public sealed record CustomerContactsOverview(int Total, int Employed, int NotEmployed, int Unknown, int Complete);

public sealed record CustomerProjectsOverview(int Total, decimal Amount, int Overdue,
    CustomerProjectResult[] Results, CustomerProjectStage[] Stages);
public sealed record CustomerProjectResult(string Result, int Count, decimal Amount);
public sealed record CustomerProjectStage(int Stage, string Name, int Count);

public sealed record CustomerTicketsOverview(int Total, int Active, int Completed, int? LongestOpenDays,
    int Recent, CustomerTicketLevel[] Levels);
public sealed record CustomerTicketLevel(string Priority, int Active, int Completed);

public sealed record CustomerFollowUpsOverview(int Total, int ThisMonth, CustomerFollowUpModel[] Latest);
