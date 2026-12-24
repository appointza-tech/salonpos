using Krios.Models;
using Krios.Models.Krios;
using Krios.Services.Krios;
using Microsoft.AspNetCore.Mvc;

namespace Krios.Controllers.Krios
{
    [Route("api/[controller]")]
    [ApiController]
    public class ReportController : ControllerBase
    {
        ILogger<ReportController> logger;
        ReportService reportService;

        public ReportController(ILogger<ReportController> logger, ReportService reportService)
        {
            this.logger = logger;
            this.reportService = reportService;
        }

        [HttpPost("GetSummary")]
        public async Task<ActionResult<ActionRes<ReportSummaryRes>>> GetSummary(ActionReq<ReportSummaryReq> req)
        {
            ActionRes<ReportSummaryRes> result = new ActionRes<ReportSummaryRes>();
            result.item = await reportService.GetSummary(req.item ?? new ReportSummaryReq());
            return Ok(result);
        }
    }
}
