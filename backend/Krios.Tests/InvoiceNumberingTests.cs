using Xunit;
using Krios.Services.Krios;

namespace Krios.Tests
{
    public class InvoiceNumberingTests
    {
        [Theory]
        [InlineData("abc123", "ABC124")]
        [InlineData("ABC009", "ABC010")]
        [InlineData("ABC999", "ABC1000")]
        [InlineData("AI", "AI0001")]
        [InlineData("DZ-1/", "DZ-1/0001")]
        [InlineData("009", "010")]
        public void FirstBill_FollowsLastInvoiceNumberUsed(string configured, string expected)
        {
            Assert.Equal(expected, InvoiceNumbering.Build(configured, InvoiceNumbering.NextNumber(configured)));
        }

        [Theory]
        [InlineData("ABC123", 124, "ABC125")]
        [InlineData("ABC200", 124, "ABC201")]
        [InlineData("ABC100", 124, "ABC125")]
        [InlineData("ABC124", 124, "ABC125")]
        public void NextBill_NeverGoesBackwards(string configured, long lastIssued, string expected)
        {
            Assert.Equal(expected, InvoiceNumbering.Build(configured, InvoiceNumbering.NextNumber(configured, lastIssued)));
        }

        [Fact]
        public void Parse_UsesSameTextPartForDifferentNumbersAndWidths()
        {
            Assert.Equal(("ABC", 9L, 3), InvoiceNumbering.Parse("abc009"));
            Assert.Equal("ABC", InvoiceNumbering.Parse("ABC200").text);
            Assert.Equal(("AI", 0L, 4), InvoiceNumbering.Parse("AI"));
        }

        [Theory]
        [InlineData("", true)]
        [InlineData("dz", true)]
        [InlineData("DZ-1/", true)]
        [InlineData("ABC123", true)]
        [InlineData("ABCDEFGHIJKL1234", true)]
        [InlineData("ABCDEFGHIJKLM1234", false)]
        [InlineData("ABCDEFGHIJKLM", false)]
        [InlineData("ABCDEFGHIJKLM999", false)]
        [InlineData("ABC2147483647", false)]
        [InlineData("DZ 1", false)]
        [InlineData("DZ_1", false)]
        public void Prefix_Validation(string prefix, bool valid)
        {
            Assert.Equal(valid, InvoiceNumbering.IsValidPrefix(prefix));
        }
    }
}
