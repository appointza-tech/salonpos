using Krios.Utils;

namespace Krios.Middlewares
{
  public class KriosAuthMiddleware
  {
    private static readonly HashSet<string> AnonymousControllers = new(StringComparer.OrdinalIgnoreCase)
    {
      "Auth",
      "Safety",
      "Public",
      "Version",
    };

    private static readonly HashSet<string> AnonymousActions = new(StringComparer.OrdinalIgnoreCase)
    {
      "Register",
    };

    private readonly RequestDelegate _next;

    public KriosAuthMiddleware(RequestDelegate next)
    {
      _next = next;
    }

    public async Task InvokeAsync(HttpContext context, JwtTokenService jwt)
    {
      var authHeader = context.Request.Headers.Authorization.FirstOrDefault();
      if (jwt.TryValidate(authHeader, out var user))
        context.SetCurrentUser(user);

      var path = context.Request.Path.Value ?? "";
      if (RequiresAuth(context, path))
      {
        if (!context.GetCurrentUser().IsAuthenticated)
        {
          context.Response.StatusCode = StatusCodes.Status401Unauthorized;
          context.Response.ContentType = "application/json";
          await context.Response.WriteAsync("{\"message\":\"Unauthorized\"}");
          return;
        }
      }

      await _next(context);
    }

    private static bool RequiresAuth(HttpContext context, string path)
    {
      if (!path.StartsWith("/api/", StringComparison.OrdinalIgnoreCase))
        return false;

      if (context.Request.Method.Equals("GET", StringComparison.OrdinalIgnoreCase)
        && path.StartsWith("/api/Asset/File/", StringComparison.OrdinalIgnoreCase))
        return false;

      var segments = path.Split('/', StringSplitOptions.RemoveEmptyEntries);
      if (segments.Length < 2)
        return false;

      var controller = segments[1];

      if (AnonymousControllers.Contains(controller))
        return false;

      if (segments.Length >= 3
        && string.Equals(controller, "Organization", StringComparison.OrdinalIgnoreCase)
        && AnonymousActions.Contains(segments[2]))
        return false;

      return true;
    }
  }
}