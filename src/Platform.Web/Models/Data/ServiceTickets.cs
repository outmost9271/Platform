using System.ComponentModel.DataAnnotations;

namespace Platform.Web.Models.Data;

// Independent catalog, shared by any business module.
public sealed class ProductLine
{
    public Guid Id { get; set; } = Guid.NewGuid();
    [MaxLength(100)] public string Name { get; set; } = string.Empty;
    [MaxLength(1000)] public string Description { get; set; } = string.Empty;
}

public sealed class ServiceTicket
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public long Number { get; set; }
    [MaxLength(120)] public string Title { get; set; } = string.Empty;
    [MaxLength(4000)] public string Description { get; set; } = string.Empty;
    public long Version { get; set; } = 1;
    public Guid? CreatorId { get; set; }
    [MaxLength(100)] public string CreatorName { get; set; } = string.Empty;
    public Guid? ModifiedById { get; set; }
    [MaxLength(100)] public string? ModifiedByName { get; set; }
    public DateTimeOffset ModifiedAt { get; set; } = DateTimeOffset.UtcNow;
    public Guid CustomerId { get; set; }
    public Customer Customer { get; set; } = null!;
    public Guid? ContactId { get; set; }
    public CustomerContact? Contact { get; set; }
    [MaxLength(32)] public string Type { get; set; } = "fault";
    public DateOnly StartDate { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? CompletedAt { get; set; }
    [MaxLength(4000)] public string? CompletionDetails { get; set; }
    public FaultHandlingTicket FaultHandling { get; set; } = null!;
}

// Ticket-type submodule. New types get their own linked table and input contract.
public sealed class FaultHandlingTicket
{
    public Guid TicketId { get; set; }
    [MaxLength(32)] public string ProblemLevel { get; set; } = string.Empty;
    public Guid ProductLineId { get; set; }
    public ProductLine ProductLine { get; set; } = null!;
}

public sealed class ServiceTicketFollowUp
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TicketId { get; set; }
    [MaxLength(4000)] public string Content { get; set; } = string.Empty;
    public DateOnly FollowUpDate { get; set; }
    public string[] TimeSlots { get; set; } = [];
    [MaxLength(16)] public string HandlingMethod { get; set; } = string.Empty;
    public int? TravelHours { get; set; }
    [MaxLength(100)] public string AuthorName { get; set; } = string.Empty;
    public Guid? AuthorId { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public Guid? ModifiedById { get; set; }
    [MaxLength(100)] public string? ModifiedByName { get; set; }
    public DateTimeOffset? ModifiedAt { get; set; }
}

public sealed class ServiceTicketLifecycleEvent
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TicketId { get; set; }
    [MaxLength(16)] public string Type { get; set; } = string.Empty;
    public DateTimeOffset OccurredAt { get; set; }
    public Guid? ActorId { get; set; }
    [MaxLength(100)] public string ActorName { get; set; } = string.Empty;
    [MaxLength(4000)] public string Details { get; set; } = string.Empty;
    public long TicketVersion { get; set; }
}

public sealed class ServiceTicketOperation
{
    public Guid ActorId { get; set; }
    public Guid OperationId { get; set; }
    [MaxLength(16)] public string Outcome { get; set; } = string.Empty;
    [MaxLength(64)] public string? RequestHash { get; set; }
    [MaxLength(32)] public string? OperationType { get; set; }
    public Guid? TicketId { get; set; }
    public Guid? FollowUpId { get; set; }
    public long? ResultingVersion { get; set; }
    public int? OriginalStatus { get; set; }
    public DateTimeOffset RecordedAt { get; set; }
}
