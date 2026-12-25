using System.Collections.Concurrent;

namespace Lawyer.Application.Services.Workflows;

public sealed class ActiveWorkflowJobs : IDisposable
{
    private static readonly ConcurrentDictionary<Guid, CancellationTokenSource> Requests = new();
    private readonly Guid id;
    private readonly CancellationTokenSource source;
    public CancellationToken Token => source.Token;

    private ActiveWorkflowJobs(Guid jobId, CancellationToken ct)
    {
        id = jobId;
        source = CancellationTokenSource.CreateLinkedTokenSource(ct);
        Requests[id] = source;
    }

    public static ActiveWorkflowJobs Track(Guid jobId, CancellationToken ct) => new(jobId, ct);

    public static bool IsActive(Guid jobId) => Requests.ContainsKey(jobId);

    public static void Stop(Guid jobId)
    {
        if (Requests.TryGetValue(jobId, out var token))
            try { token.Cancel(); } catch (ObjectDisposedException) { }
    }

    public void Dispose()
    {
        Requests.TryRemove(KeyValuePair.Create(id, source));
        source.Dispose();
    }
}
