using Xunit;
using Krios.Services.Krios;

namespace Krios.Tests
{
    public class InvoiceNumberingTests
    {
        [Theory]
        [InlineData(2026, 12, 29, "26-27")]
        [InlineData(2027, 3, 31, "26-27")]
        [InlineData(2027, 4, 1, "27-28")]
        [InlineData(2030, 1, 15, "29-30")]
        public void FinancialYear_FollowsIndianAprilMarch(int y, int m, int d, string expected)
        {
            Assert.Equal(expected, InvoiceNumbering.FinancialYear(new DateTime(y, m, d)));
        }

        [Fact]
        public void Build_UsesPrefixFyAndPaddedSeq()
        {
            Assert.Equal("DZ/26-27/0001", InvoiceNumbering.Build("dz", "26-27", 1));
            Assert.Equal("DZ/26-27/0123", InvoiceNumbering.Build("DZ", "26-27", 123));
            Assert.True(InvoiceNumbering.Build("ABCDE", "26-27", 1).Length <= InvoiceNumbering.MaxInvoiceNoLength);
        }

        [Theory]
        [InlineData("", true)]
        [InlineData("dz", true)]
        [InlineData("DZ-1/", true)]
        [InlineData("ABCDE", true)]
        [InlineData("ABCDEF", false)]
        [InlineData("DZ 1", false)]
        [InlineData("DZ_1", false)]
        public void Prefix_Validation(string prefix, bool valid)
        {
            Assert.Equal(valid, InvoiceNumbering.IsValidPrefix(prefix));
        }
    }
}
