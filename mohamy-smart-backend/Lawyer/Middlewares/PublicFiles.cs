namespace Lawyer.API.Middlewares;

public static class PublicFiles
{
    // The AI prompts sit in wwwroot only so the application can read them.
    // FilesController serves client files after an ownership check.
    private static readonly HashSet<string> Private = new(["prompts", "uploads"], StringComparer.OrdinalIgnoreCase);

    public static IApplicationBuilder UsePublicFiles(this IApplicationBuilder app)
    {
        app.Use(async (context, next) =>
        {
            // Check every segment, because the file provider also accepts repeated slashes.
            if (context.GetEndpoint() == null &&
                context.Request.Path.Value?.Split('/', '\\').Any(part => Private.Contains(part.Trim())) == true)
            {
                context.Response.StatusCode = StatusCodes.Status404NotFound;
                return;
            }
            await next();
        });
        return app.UseStaticFiles();
    }
}
