using Krios.Models;
using Krios.Models.Krios;
using Krios.Services.Krios;
using Microsoft.AspNetCore.Mvc;

namespace Krios.Controllers.Krios
{
  [Route("api/public/{slug}")]
  [ApiController]
  public class PublicSalonController : ControllerBase
  {
    private readonly PublicSalonService publicSalonService;

    public PublicSalonController(PublicSalonService publicSalonService)
    {
      this.publicSalonService = publicSalonService;
    }

    [HttpGet("bootstrap")]
    public async Task<ActionResult<ActionRes<PublicSalonBootstrapRes>>> Bootstrap(string slug, [FromQuery] long locationId = 0)
    {
      var result = new ActionRes<PublicSalonBootstrapRes>
      {
        item = await publicSalonService.Bootstrap(slug, locationId),
      };
      return Ok(result);
    }

    [HttpPost("lookup-customer")]
    public async Task<ActionResult<ActionRes<CustomerPosLookupRes>>> LookupCustomer(
      string slug,
      [FromBody] ActionReq<PublicLookupCustomerReq> req)
    {
      var result = new ActionRes<CustomerPosLookupRes>
      {
        item = await publicSalonService.LookupCustomer(slug, req.item),
      };
      return Ok(result);
    }

    [HttpPost("ensure-guest")]
    public async Task<ActionResult<ActionRes<PublicEnsureGuestRes>>> EnsureGuest(
      string slug,
      [FromBody] ActionReq<PublicWalkInCheckInReq> req)
    {
      if (req?.item == null)
        return BadRequest(new { message = "Guest details are required." });
      return Ok(new ActionRes<PublicEnsureGuestRes>
      {
        item = await publicSalonService.EnsureGuestCustomer(slug, req.item),
      });
    }

    [HttpPost("walk-in-check-in")]
    public async Task<ActionResult<ActionRes<PublicWalkInCheckInRes>>> WalkInCheckIn(
      string slug,
      [FromBody] ActionReq<PublicWalkInCheckInReq> req)
    {
      var result = new ActionRes<PublicWalkInCheckInRes>
      {
        item = await publicSalonService.WalkInCheckIn(slug, req.item),
      };
      return Ok(result);
    }

    [HttpPost("book-appointment")]
    public async Task<ActionResult<ActionRes<PublicBookAppointmentRes>>> BookAppointment(
      string slug,
      [FromBody] ActionReq<PublicBookAppointmentReq> req)
    {
      if (req?.item == null)
        return BadRequest(new { message = "Booking details are required." });
      var result = new ActionRes<PublicBookAppointmentRes>
      {
        item = await publicSalonService.BookAppointment(slug, req.item),
      };
      return Ok(result);
    }

    [HttpPost("record-wheel-spin")]
    public async Task<ActionResult<ActionRes<PublicGuestRewardRes>>> RecordWheelSpin(
      string slug,
      [FromBody] ActionReq<PublicRecordWheelSpinReq> req)
    {
      if (req?.item == null)
        return BadRequest(new { message = "Spin details are required." });
      return Ok(new ActionRes<PublicGuestRewardRes>
      {
        item = await publicSalonService.RecordWheelSpin(slug, req.item),
      });
    }

    [HttpPost("record-scratch-play")]
    public async Task<ActionResult<ActionRes<PublicGuestRewardRes>>> RecordScratchPlay(
      string slug,
      [FromBody] ActionReq<PublicRecordScratchPlayReq> req)
    {
      if (req?.item == null)
        return BadRequest(new { message = "Scratch details are required." });
      return Ok(new ActionRes<PublicGuestRewardRes>
      {
        item = await publicSalonService.RecordScratchPlay(slug, req.item),
      });
    }

    [HttpPost("submit-feedback")]
    public async Task<ActionResult<ActionRes<PublicSubmitFeedbackRes>>> SubmitFeedback(
      string slug,
      [FromBody] ActionReq<PublicSubmitFeedbackReq> req)
    {
      if (req?.item == null)
        return BadRequest(new { message = "Feedback is required." });
      return Ok(new ActionRes<PublicSubmitFeedbackRes>
      {
        item = await publicSalonService.SubmitFeedback(slug, req.item),
      });
    }

    [HttpPost("google-review-click")]
    public async Task<ActionResult<ActionRes<bool>>> GoogleReviewClick(
      string slug,
      [FromBody] ActionReq<GoogleReviewClickReq> req)
    {
      if (req?.item == null)
        return BadRequest(new { message = "Feedback is required." });
      return Ok(new ActionRes<bool>
      {
        item = await publicSalonService.MarkGoogleReviewClicked(slug, req.item),
      });
    }

    [HttpPost("validate-walk-in-code")]
    public async Task<ActionResult<ActionRes<CustomerValidateWalkInCodeRes>>> ValidateWalkInCode(
      string slug,
      [FromBody] ActionReq<CustomerValidateWalkInCodeReq> req)
    {
      var result = new ActionRes<CustomerValidateWalkInCodeRes>
      {
        item = await publicSalonService.ValidateWalkInCode(slug, req.item),
      };
      return Ok(result);
    }
  }
}