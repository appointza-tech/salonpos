namespace Krios.Models.Krios
{
    public class LoginHistory
    {
        public long id { get; set; }
        public long orgId { get; set; }
        public long locationId { get; set; }
        public long userId { get; set; }
        public string userName { get; set; } = "";
        public string identifier { get; set; } = "";
        public string role { get; set; } = "";
        public string outlet { get; set; } = "";
        public string eventName { get; set; } = "";
        public bool success { get; set; }
        public string reason { get; set; } = "";
        public string ipAddress { get; set; } = "";
        public string userAgent { get; set; } = "";
        public string device { get; set; } = "";
        public string acceptLanguage { get; set; } = "";
        public string city { get; set; } = "";
        public string region { get; set; } = "";
        public string country { get; set; } = "";
        public string location { get; set; } = "";
        public DateTime createdon { get; set; }
    }

    public class LoginHistorySelectReq
    {
        public long id { get; set; }
        public long orgId { get; set; }
        public long userId { get; set; }
        public string success { get; set; } = "";
    }

    public class LoginHistoryWrite
    {
        public long orgId { get; set; }
        public long locationId { get; set; }
        public long userId { get; set; }
        public string userName { get; set; } = "";
        public string identifier { get; set; } = "";
        public string role { get; set; } = "";
        public string outlet { get; set; } = "";
        public string eventName { get; set; } = "Login";
        public bool success { get; set; }
        public string reason { get; set; } = "";
    }
}
