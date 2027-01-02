namespace Krios.Models.Krios
{
    public class ExpenseImportReq
    {
        public long orgId { get; set; }
        public List<Expense> rows { get; set; } = new();
    }

    public class ExpenseImportRes
    {
        public int created { get; set; }
        public int skipped { get; set; }
        public List<Expense> items { get; set; } = new();
        public List<string> errors { get; set; } = new();
    }
}
