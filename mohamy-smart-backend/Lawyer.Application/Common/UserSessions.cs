using System.Security.Cryptography;
using System.Text;
using Lawyer.Core.IRepositories;
using Lawyer.Core.Models;
using Microsoft.EntityFrameworkCore;

namespace Lawyer.Application.Common;

/// <summary>Sign-in sessions. Changes are saved by the caller unless stated otherwise.</summary>
public static class UserSessions
{
    public static readonly TimeSpan Lifetime = TimeSpan.FromDays(7);
    public static readonly TimeSpan RotationGrace = TimeSpan.FromSeconds(60);
    private const int MaxPerUser = 10;

    public static string Hash(string token) =>
        Convert.ToBase64String(SHA256.HashData(Encoding.UTF8.GetBytes(token)));

    public static async Task<UserSession> StartAsync(IUnitOfWork unitOfWork, Guid userId, string refreshToken, DateTime now, CancellationToken ct)
    {
        var sessions = unitOfWork.Repository<UserSession>();
        var known = await sessions.WhereTrackedAsync(s => s.UserId == userId, ct);
        var live = known.Where(s => s.RevokedAt == null && s.ExpiresAt > now).OrderByDescending(s => s.RotatedAt).ToList();
        foreach (var stale in known.Except(live).Concat(live.Skip(MaxPerUser - 1)))
            sessions.Delete(stale);

        var session = new UserSession
        {
            UserId = userId,
            RefreshTokenHash = Hash(refreshToken),
            CreatedAt = now,
            RotatedAt = now,
            ExpiresAt = now + Lifetime
        };
        await sessions.AddAsync(session);
        return session;
    }

    public static void Rotate(UserSession session, string refreshToken, DateTime now)
    {
        session.PreviousTokenHash = session.RefreshTokenHash;
        session.RefreshTokenHash = Hash(refreshToken);
        session.RotatedAt = now;
        session.ExpiresAt = now + Lifetime;
    }

    public static async Task RevokeAllAsync(IUnitOfWork unitOfWork, Guid userId, DateTime now, CancellationToken ct, Guid? except = null)
    {
        foreach (var session in await unitOfWork.Repository<UserSession>()
                     .WhereTrackedAsync(s => s.UserId == userId && s.RevokedAt == null && s.Id != except, ct))
            session.RevokedAt = now;
    }
}
