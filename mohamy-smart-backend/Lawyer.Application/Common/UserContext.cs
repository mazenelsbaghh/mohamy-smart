using System;

namespace Lawyer.Application.Common
{
    public class UserContext
    {
        public const string SessionClaim = "session_id";

        public Guid UserId { get; init; }
        public Guid? SessionId { get; init; }
        public bool IsAdmin { get; init; }
        public bool IsLawyer { get; init; }
        public string? ClientIp { get; init; }
    }
}
