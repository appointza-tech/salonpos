using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;

namespace Krios.Utils
{
  public class JwtTokenPair
  {
    public string AccessToken { get; set; } = "";
    public string RefreshToken { get; set; } = "";
    public DateTime ExpiresAt { get; set; }
  }

  public class JwtTokenService
  {
    private readonly ApplicationEnvironment _settings;
    private readonly byte[] _keyBytes;

    public JwtTokenService(IOptions<ApplicationEnvironment> settings)
    {
      _settings = settings.Value;
      var secret = _settings.jwtsecret?.Trim() ?? "";
      if (secret.Length < 32)
        secret = (secret + "krios-default-jwt-secret-change-in-production-32chars").Substring(0, 32);
      _keyBytes = Encoding.UTF8.GetBytes(secret);
    }

    public void AttachToLogin(Models.Krios.UserLoginRes res)
    {
      if (res == null || res.userId <= 0)
        return;
      var pair = IssueTokens(res.userId, res.role, res.orgId, res.email);
      res.access_token = pair.AccessToken;
      res.refresh_token = pair.RefreshToken;
    }

    public JwtTokenPair IssueTokens(long userId, string role, long orgId, string email)
    {
      var expires = DateTime.UtcNow.AddDays(365);
      var claims = new List<Claim>
      {
        new(JwtRegisteredClaimNames.Sub, userId.ToString()),
        new("role", role ?? ""),
        new("orgId", orgId.ToString()),
        new(JwtRegisteredClaimNames.Email, email ?? ""),
        new(JwtRegisteredClaimNames.Jti, Guid.NewGuid().ToString("N")),
      };

      var creds = new SigningCredentials(
        new SymmetricSecurityKey(_keyBytes),
        SecurityAlgorithms.HmacSha256);

      var token = new JwtSecurityToken(
        issuer: "kriosapp",
        audience: "kriosapp",
        claims: claims,
        expires: expires,
        signingCredentials: creds);

      return new JwtTokenPair
      {
        AccessToken = new JwtSecurityTokenHandler().WriteToken(token),
        RefreshToken = Convert.ToBase64String(RandomNumberGenerator.GetBytes(48)),
        ExpiresAt = expires,
      };
    }

    public bool TryValidate(string? bearerToken, out CurrentUser user)
    {
      user = CurrentUser.Anonymous;
      if (string.IsNullOrWhiteSpace(bearerToken))
        return false;

      var token = bearerToken.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase)
        ? bearerToken[7..].Trim()
        : bearerToken.Trim();

      if (string.IsNullOrEmpty(token))
        return false;

      try
      {
        var handler = new JwtSecurityTokenHandler { MapInboundClaims = false };
        var principal = handler.ValidateToken(token, new TokenValidationParameters
        {
          ValidateIssuer = true,
          ValidIssuer = "kriosapp",
          ValidateAudience = true,
          ValidAudience = "kriosapp",
          ValidateIssuerSigningKey = true,
          IssuerSigningKey = new SymmetricSecurityKey(_keyBytes),
          ValidateLifetime = true,
          ClockSkew = TimeSpan.FromMinutes(2),
        }, out _);

        var sub = principal.FindFirst(JwtRegisteredClaimNames.Sub)?.Value
          ?? principal.FindFirst(ClaimTypes.NameIdentifier)?.Value;
        long.TryParse(sub, out var userId);
        long.TryParse(principal.FindFirst("orgId")?.Value, out var orgId);
        var role = principal.FindFirst("role")?.Value
          ?? principal.FindFirst(ClaimTypes.Role)?.Value
          ?? "";
        var email = principal.FindFirst(JwtRegisteredClaimNames.Email)?.Value
          ?? principal.FindFirst(ClaimTypes.Email)?.Value
          ?? "";

        if (userId <= 0)
          return false;

        user = new CurrentUser
        {
          UserId = userId,
          Role = Services.Krios.ScreenAccess.IsSuperAdminRole(role)
            ? "SUPER_ADMIN"
            : role,
          OrgId = orgId,
          Email = email,
        };
        return true;
      }
      catch
      {
        return false;
      }
    }
  }
}