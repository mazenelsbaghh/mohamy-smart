using System.ComponentModel.DataAnnotations;

namespace Lawyer.Core.Models;

public enum ExecutionState { Ready, Running, Paused, WaitingForPoints, Failed, Completed, Cancelled, Review }

public sealed class WorkflowExecution
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid CaseId { get; set; }
    public Case Case { get; set; } = null!;
    public Guid UserId { get; set; }
    [MaxLength(64)] public string Workflow { get; set; } = "";
    [MaxLength(100)] public string RunId { get; set; } = "";
    public int? WorkflowId { get; set; }
    public string SelectionJson { get; set; } = "";
    public ExecutionState State { get; set; }
    public int Step { get; set; }
    public int DefenseCount { get; set; }
    public int Analyzed { get; set; }
    public int Points { get; set; }
    public Guid? JobId { get; set; }
    public string? PendingInput { get; set; }
    public Guid? ParallelJobId { get; set; }
    public string? ParallelInput { get; set; }
    public string? Report { get; set; }
    public string? Decisions { get; set; }
    public DateTime? StartedAt { get; set; }
    public DateTime? FinishedAt { get; set; }
    public int AttemptsFailed { get; set; }
    public bool EmailRequested { get; set; }
    public bool EmailSent { get; set; }
    public int Failures { get; set; }
    public string? Message { get; set; }
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    public DateTime DueAt { get; set; } = DateTime.UtcNow;
    public bool Archived { get; set; }
    [Timestamp] public byte[] RowVersion { get; set; } = [];

    public void Transition(ExecutionState state, string? message = null, int delaySeconds = 0)
    {
        State = state;
        Message = message;
        UpdatedAt = DateTime.UtcNow;
        DueAt = UpdatedAt.AddSeconds(delaySeconds);
    }

    public bool Control(string action)
    {
        switch (action, State)
        {
            case ("pause", ExecutionState.Running or ExecutionState.WaitingForPoints):
                Transition(ExecutionState.Paused);
                return true;
            case ("resume", ExecutionState.Paused or ExecutionState.WaitingForPoints or ExecutionState.Failed):
                Failures = 0;
                Transition(ExecutionState.Running);
                return true;
            case ("cancel", ExecutionState.Running or ExecutionState.WaitingForPoints or ExecutionState.Paused or ExecutionState.Failed):
                Transition(ExecutionState.Cancelled);
                return true;
            default: return false;
        }
    }
}
