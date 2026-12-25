using Lawyer.Application.Common;
using Lawyer.Application.Dtos.SmartAnalysis;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Schema;

namespace Lawyer.Application.Services.AI;

internal static class FactAnalysisSchema
{
    public static readonly JsonNode Response = Build();

    private static JsonNode Build()
    {
        var options = new JsonSerializerOptions(JsonOptions.Serialize);
        options.MakeReadOnly(populateMissingResolver: true);
        return options.GetJsonSchemaAsNode(typeof(CaseAnalysisResultDto), new JsonSchemaExporterOptions
        {
            TreatNullObliviousAsNonNullable = true,
            TransformSchemaNode = (_, schema) =>
            {
                // A missing list must not be mistaken for a reviewed but empty list.
                if (schema is JsonObject definition && definition["properties"] is JsonObject fields)
                    definition["required"] = JsonSerializer.SerializeToNode(fields.Select(field => field.Key));
                return schema;
            }
        });
    }
}
