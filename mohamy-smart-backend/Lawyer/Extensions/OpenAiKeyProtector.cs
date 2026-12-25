using Lawyer.Application.Services.AI;
using Microsoft.AspNetCore.DataProtection;

namespace Lawyer.API.Extensions;

public sealed class OpenAiKeyProtector(IDataProtectionProvider provider) : IOpenAiKeyProtector
{
    private readonly IDataProtector protector = provider.CreateProtector("MohamySmart.OpenAI.ApiKey.v1");
    public string Protect(string key) => protector.Protect(key);
    public string Unprotect(string protectedKey) => protector.Unprotect(protectedKey);
}
