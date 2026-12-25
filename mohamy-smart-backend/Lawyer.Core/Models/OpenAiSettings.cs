using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;
using System.Text.Json.Serialization;

namespace Lawyer.Core.Models;

public sealed class OpenAiSettings
{
    public const int SharedId = 1;
    [DatabaseGenerated(DatabaseGeneratedOption.None)]
    public int Id { get; set; } = SharedId;

    [JsonIgnore]
    public string? ProtectedApiKey { get; set; }
    public string ModelsJson { get; set; } = "[]";
    public DateTimeOffset RefreshedAt { get; set; }
    [Timestamp] public byte[] RowVersion { get; set; } = [];
}
