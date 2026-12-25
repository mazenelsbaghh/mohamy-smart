using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace Lawyer.Core.Models;

/// <summary>One signed-in browser or device. Revoking it ends access on the next request.</summary>
public sealed class UserSession
{
    [DatabaseGenerated(DatabaseGeneratedOption.None)]
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public ApplicationUser User { get; set; } = null!;

    [MaxLength(64)] public string RefreshTokenHash { get; set; } = string.Empty;
    /// <summary>The token replaced by the last rotation, accepted briefly so parallel tabs do not sign each other out.</summary>
    [MaxLength(64)] public string? PreviousTokenHash { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime RotatedAt { get; set; }
    public DateTime ExpiresAt { get; set; }
    public DateTime? RevokedAt { get; set; }
    [Timestamp] public byte[] RowVersion { get; set; } = [];
}
