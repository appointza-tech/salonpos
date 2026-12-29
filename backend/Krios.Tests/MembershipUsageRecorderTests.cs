using Krios.Models.Krios;
using Krios.Utils;
using Xunit;

namespace Krios.Tests
{
    public class MembershipUsageRecorderTests
    {
        private static readonly List<Service> Services = new()
        {
            new Service { id = 10, name = "Hair Ironing" },
            new Service { id = 11, name = "Haircut" },
        };

        [Fact]
        public void DiscountOnlyPlan_RecordsDiscountUsage()
        {
            var mem = new Membership { id = 6316, status = "Active" };
            var plan = new MembershipPlan { id = 6, extraDiscountMatch = "10", extraDiscountPct = 10 };
            var lines = new List<InvoiceBillLine> { new() { id = 10, kind = "service", name = "Hair Ironing", price = 400, qty = 1 } };
            var usage = MembershipUsageRecorder.Describe(mem, plan, new List<MembershipUsage>(), Services, lines);
            var row = Assert.Single(usage);
            Assert.Equal("Discount", row.type);
            Assert.Equal(40, row.amount);
        }

        [Fact]
        public void IncludedService_RecordsIncludedUsage()
        {
            var mem = new Membership { id = 1, status = "Active" };
            var plan = new MembershipPlan { id = 2, includedMatch = "11", includedLimit = 5 };
            var lines = new List<InvoiceBillLine> { new() { id = 11, kind = "service", name = "Haircut", price = 300, qty = 1 } };
            var usage = MembershipUsageRecorder.Describe(mem, plan, new List<MembershipUsage>(), Services, lines);
            var row = Assert.Single(usage);
            Assert.Equal("Included", row.type);
            Assert.Equal(300, row.amount);
        }

        [Fact]
        public void MembershipSaleInvoice_IsDetected()
        {
            var lines = new List<InvoiceBillLine> { new() { id = 0, kind = "service", name = "Membership · QA Test Membership", price = 100, qty = 1 } };
            Assert.True(MembershipUsageRecorder.IsMembershipSale(lines));
            Assert.True(MembershipUsageRecorder.IsMembershipSaleItems("Membership · QA Test Membership x1 @100"));
            Assert.False(MembershipUsageRecorder.IsMembershipSaleItems("Hair Ironing x1 @400"));
        }

        [Fact]
        public void DiscountRows_DoNotCountAsIncludedHistory()
        {
            Assert.False(MembershipUsageRecorder.IsIncludedType("Discount"));
            Assert.True(MembershipUsageRecorder.IsIncludedType("Included"));
            Assert.True(MembershipUsageRecorder.IsIncludedType(""));
        }
    }
}
