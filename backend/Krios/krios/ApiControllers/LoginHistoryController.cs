using Krios.Models;
using Krios.Models.Krios;
using Krios.Services.Krios;
using Microsoft.AspNetCore.Mvc;

namespace Krios.Controllers.Krios
{
    [Route("api/[controller]")]
    [ApiController]
    public class LoginHistoryController : ControllerBase
    {
        private readonly LoginHistoryService loginHistoryService;

        public LoginHistoryController(LoginHistoryService loginHistoryService)
        {
            this.loginHistoryService = loginHistoryService;
        }

        [HttpPost("Select")]
        public async Task<ActionResult<ActionRes<List<LoginHistory>>>> Select(ActionReq<LoginHistorySelectReq> req)
        {
            var result = new ActionRes<List<LoginHistory>>
            {
                item = await loginHistoryService.Select(req.item ?? new LoginHistorySelectReq()),
            };
            return Ok(result);
        }
    }
}
