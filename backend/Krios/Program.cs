using System.Diagnostics;
using Krios.Middlewares;
using Krios.Utils;
using Microsoft.AspNetCore.HttpOverrides;

namespace Krios
{
    public class Program
    {
        public static void Main(string[] args)
        {
            var app = CreateWebApplication(args);
            app.Run();
        }

        public static WebApplication CreateWebApplication(string[] args)
        {
            var contentRoot = AppContext.BaseDirectory;
            var wwwroot = Path.Combine(contentRoot, "wwwroot");
            var hasWwwroot = Directory.Exists(wwwroot);
            var builder = WebApplication.CreateBuilder(new WebApplicationOptions
            {
                Args = args,
                ContentRootPath = hasWwwroot ? contentRoot : Directory.GetCurrentDirectory(),
                WebRootPath = hasWwwroot ? wwwroot : "wwwroot",
            });

            var listenUrl = "";
            foreach (var urlsFile in new[]
            {
                Path.Combine(contentRoot, "krios-urls.json"),
                Path.Combine(wwwroot, "krios-urls.json"),
            })
            {
                if (!File.Exists(urlsFile)) continue;
                try
                {
                    using var doc = System.Text.Json.JsonDocument.Parse(File.ReadAllText(urlsFile));
                    if (doc.RootElement.TryGetProperty("backendListen", out var listenProp))
                    {
                        var fromFile = listenProp.GetString()?.Trim();
                        if (!string.IsNullOrWhiteSpace(fromFile))
                        {
                            listenUrl = fromFile;
                            break;
                        }
                    }
                }
                catch
                {
                    /* next file */
                }
            }

            if (string.IsNullOrWhiteSpace(listenUrl))
                listenUrl = "http://0.0.0.0:5050";

            // One listen only. Do not also set Kestrel:Endpoints or ListenAnyIP — that
            // double-binds the port and crashes with "address already in use" on Linux.
            if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("ASPNETCORE_URLS")))
                builder.WebHost.UseUrls(listenUrl);

            builder.Configuration.AddJsonFile("appsettings.Local.json", optional: true, reloadOnChange: true);
            builder.Services.Configure<ApplicationEnvironment>(builder.Configuration.GetSection("ApplicationSettings"));
            builder.Services.Configure<GooglePlacesOptions>(builder.Configuration.GetSection("GooglePlaces"));
            builder.Services.AddHttpClient<Krios.Services.Krios.GooglePlacesClient>();
            builder.Services.Configure<MailSettings>(builder.Configuration.GetSection("Mail"));
            builder.Services.Configure<ApiPerfLogOptions>(builder.Configuration.GetSection("ApiPerfLog"));
            builder.Services.AddSingleton<ApiPerfLogWriter>();
            var appSettings = builder.Configuration.GetSection("ApplicationSettings").Get<ApplicationEnvironment>();
            var redisConnection = appSettings?.redis?.connection_string?.Trim() ?? "";
            var redisEnabled = !string.IsNullOrWhiteSpace(redisConnection);

            builder.Logging.ClearProviders();
            builder.Logging.AddConsole();
            builder.Logging.AddLog4Net("log4net.config");

            builder.Services.AddControllers(options =>
            {
                options.Filters.Add<TenantActionFilter>();
                options.Filters.Add<AccessAuthorizationFilter>();
            }).AddJsonOptions(jsonOptions =>
            {
                jsonOptions.JsonSerializerOptions.PropertyNamingPolicy = null;
                jsonOptions.JsonSerializerOptions.Converters.Add(new NullableDateTimeJsonConverter());
            });
            builder.Services.AddEndpointsApiExplorer();

            builder.Services.AddCors(options =>
            {
                options.AddDefaultPolicy(policy =>
                {
                    policy.AllowAnyOrigin()
                        .AllowAnyMethod()
                        .AllowAnyHeader();
                });
            });

            var healthChecks = builder.Services.AddHealthChecks();
            if (!string.IsNullOrWhiteSpace(appSettings?.postgresqlconnection))
                healthChecks.AddNpgSql(appSettings.postgresqlconnection, name: "postgresql");
            if (redisEnabled)
                healthChecks.AddRedis(redisConnection, name: "redis");

            builder.Services.AddMemoryCache();
            if (redisEnabled)
            {
                builder.Services.AddStackExchangeRedisCache(options =>
                {
                    options.Configuration = redisConnection;
                    options.InstanceName = appSettings?.redis?.instance_name ?? "Krios";
                });
            }

            builder.Services.AddResponseCompression();
            builder.Services.AddSwaggerGen(options =>
            {
                options.CustomSchemaIds(type => type.FullName!.Replace("+", "."));
            });
            builder.Services.AddSingleton<IHttpContextAccessor, HttpContextAccessor>();
            builder.Services.AddScoped<RequestState>();
            AppContext.SetSwitch("Npgsql.EnableLegacyTimestampBehavior", true);
            builder.Services.AddScoped<IDbProvider, PostgreSQLProvider>();
            builder.Services.AddCustomServices();
            builder.Services.Configure<ForwardedHeadersOptions>(options =>
            {
                options.ForwardedHeaders = ForwardedHeaders.XForwardedFor
                    | ForwardedHeaders.XForwardedProto
                    | ForwardedHeaders.XForwardedHost;
                options.KnownNetworks.Clear();
                options.KnownProxies.Clear();
            });

            var app = builder.Build();

            app.UseForwardedHeaders();
            app.UseResponseCompression();
            app.UseCors();
            app.UseMiddleware<ApiPerfLoggingMiddleware>();
            app.UseSwagger();
            app.UseSwaggerUI();
            app.UseMiddleware<ErrorHandlerMiddleware>();
            app.UseMiddleware<KriosAuthMiddleware>();
            app.UseDefaultFiles();
            app.UseStaticFiles();
            app.UseRouting();
            app.MapControllers();
            app.MapHealthChecks("/health");

            app.MapFallback(async context =>
            {
                var path = context.Request.Path.Value?.ToLower() ?? "";

                if (path.StartsWith("/api/") ||
                    path.StartsWith("/swagger") ||
                    path.StartsWith("/health") ||
                    path.StartsWith("/assets/"))
                {
                    context.Response.StatusCode = 404;
                    await context.Response.WriteAsync("Not found");
                    return;
                }

                var webHostEnvironment = context.RequestServices.GetRequiredService<IWebHostEnvironment>();
                var webRoot = webHostEnvironment.WebRootPath
                    ?? Path.Combine(AppContext.BaseDirectory, "wwwroot");
                var indexPath = Path.Combine(webRoot, "index.html");

                if (File.Exists(indexPath))
                {
                    context.Response.ContentType = "text/html";
                    await context.Response.SendFileAsync(indexPath);
                }
                else
                {
                    context.Response.StatusCode = 404;
                    await context.Response.WriteAsync("Page not found");
                }
            });

            var uiUrl = $"http://localhost:{PortFromListenUrl(listenUrl)}";
            app.Lifetime.ApplicationStarted.Register(() =>
            {
                app.Logger.LogInformation("Krios UI is a website. Open {Url} in a browser (http, not https).", uiUrl);
                if (app.Configuration.GetValue("LaunchBrowser", false))
                    TryOpenBrowser(uiUrl);
            });

            return app;
        }

        private static int PortFromListenUrl(string? listenUrl)
        {
            var text = (listenUrl ?? "").Trim();
            var colon = text.LastIndexOf(':');
            if (colon >= 0 && int.TryParse(text[(colon + 1)..], out var port) && port > 0 && port < 65536)
                return port;
            return 5050;
        }

        private static void TryOpenBrowser(string url)
        {
            try
            {
                Process.Start(new ProcessStartInfo { FileName = url, UseShellExecute = true });
            }
            catch
            {
                // Headless/server hosts have no browser.
            }
        }
    }
}
