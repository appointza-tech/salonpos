import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ChartKindSelect, ResultChart, useChartKind } from "@/components/ResultChart";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { downloadCsv } from "@/pages/Reports/export-csv";
import {
  PERIOD_OPTIONS,
  PROFIT_FORMULA,
  expensesByCategory,
  paidInvoices,
  periodRange,
  revenueByServices,
  revenueByStylists,
  scopedCommissions,
  scopedExpenses,
  summarizeProfit,
  summarizeSales,
  type ReportPeriod,
} from "@/pages/Reports/sales-analytics";
import { useListView } from "@/list-view";
import { useData } from "@/store";
import { useTenant } from "@/tenant";

export function Page() {
  const [period, setPeriod] = useState<ReportPeriod>("month");
  const [chartKind, setChartKind] = useChartKind("krios-reports-chart");
  const { orgId, locationId } = useTenant();
  const { allRows } = useData();
  const range = useMemo(() => periodRange(period), [period]);

  const invoices = useMemo(
    () =>
      paidInvoices(
        allRows.invoices ?? [],
        range,
        orgId,
        locationId === "all" ? undefined : locationId,
      ),
    [allRows.invoices, range, orgId, locationId],
  );
  const summary = useMemo(() => summarizeSales(invoices), [invoices]);
  const outletScope = locationId === "all" ? undefined : locationId;
  const expenses = useMemo(
    () => scopedExpenses(allRows.expenses ?? [], range, orgId, outletScope),
    [allRows.expenses, range, orgId, outletScope],
  );
  const commissions = useMemo(
    () => scopedCommissions(allRows.commissions ?? [], range, orgId, outletScope),
    [allRows.commissions, range, orgId, outletScope],
  );
  const profit = useMemo(
    () => summarizeProfit(invoices, expenses, commissions),
    [invoices, expenses, commissions],
  );
  const expenseCategories = useMemo(() => expensesByCategory(expenses), [expenses]);
  const byService = useMemo(
    () => revenueByServices(invoices, allRows.commissions ?? [], allRows.services ?? []),
    [invoices, allRows.commissions, allRows.services],
  );
  const byStylist = useMemo(
    () => revenueByStylists(allRows.commissions ?? [], invoices, range, allRows.staff ?? []),
    [allRows.commissions, allRows.staff, invoices, range],
  );

  function exportReport() {
    downloadCsv(
      `revenue-${range.start}-${range.end}.csv`,
      ["Type", "Name", "Revenue", "Count"],
      [
        ["Profit", "Net revenue (ex-GST)", profit.netRevenue, profit.netProfit],
        ["Profit", "Expenses", profit.expenses, expenses.length],
        ["Profit", "Staff commissions", profit.staffCommissions, commissions.length],
        ["Profit", "Net profit", profit.netProfit, invoices.length],
        ...expenseCategories.map((r) => ["Expense", r.name, r.amount, r.count]),
        ...byService.map((r) => ["Service", r.name, r.revenue, r.count]),
        ...byStylist.map((r) => ["Stylist", r.name, r.revenue, r.count]),
      ],
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold">Reports</h1>
          <p className="mt-1 text-sm text-muted-foreground">{range.label} · paid invoices only</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={period} onValueChange={(v) => setPeriod(v as ReportPeriod)}>
            <SelectTrigger className="w-full sm:w-[140px]" aria-label="Report period">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PERIOD_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <ChartKindSelect value={chartKind} onChange={setChartKind} />
          <Button variant="outline" onClick={exportReport}>
            <Download className="size-4" /> Export CSV
          </Button>
        </div>
      </div>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          testId="reports-revenue"
          label="Revenue"
          value={`₹${summary.revenue.toLocaleString("en-IN")}`}
        />
        <Stat label="Invoices" value={String(summary.invoices)} />
        <Stat label="Discounts" value={`₹${summary.discounts.toLocaleString("en-IN")}`} />
        <Stat label="Avg ticket" value={`₹${summary.avgTicket.toLocaleString("en-IN")}`} />
      </section>

      <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
        <h2 className="text-sm font-semibold">Profit</h2>
        <p className="mt-1 text-sm text-muted-foreground" data-testid="reports-profit-formula">
          {PROFIT_FORMULA}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Net revenue is paid invoice totals minus GST. Expenses exclude Rejected rows. Staff
          commissions come from POS.
        </p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat
            testId="reports-net-revenue"
            label="Net revenue (ex-GST)"
            value={`₹${profit.netRevenue.toLocaleString("en-IN")}`}
          />
          <Stat
            testId="reports-expenses"
            label="Expenses"
            value={`₹${profit.expenses.toLocaleString("en-IN")}`}
          />
          <Stat
            testId="reports-commissions"
            label="Staff commissions"
            value={`₹${profit.staffCommissions.toLocaleString("en-IN")}`}
          />
          <Stat
            testId="reports-profit"
            label="Net profit"
            value={`₹${profit.netProfit.toLocaleString("en-IN")}`}
          />
        </div>
        {expenseCategories.length > 0 ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs tracking-wide text-muted-foreground uppercase">
                  <th className="py-2 font-medium">Expense category</th>
                  <th className="py-2 text-right font-medium">Count</th>
                  <th className="py-2 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody>
                {expenseCategories.map((row) => (
                  <tr key={row.name} className="border-b border-border last:border-0">
                    <td className="py-2">{row.name}</td>
                    <td className="py-2 text-right tabular-nums">{row.count}</td>
                    <td className="py-2 text-right tabular-nums">
                      ₹{row.amount.toLocaleString("en-IN")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-4 text-sm text-muted-foreground">No expenses recorded in this period.</p>
        )}
      </section>

      <ReportChart title="Revenue by service" data={byService.slice(0, 12)} kind={chartKind} />
      <ReportTable title="Services" rows={byService} />
      <ReportChart title="Revenue by stylist" data={byStylist.slice(0, 12)} kind={chartKind} />
      <ReportTable title="Stylists" rows={byStylist} />
    </div>
  );
}

function Stat({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
      <p className="text-xs tracking-wide text-muted-foreground uppercase">{label}</p>
      <p className="font-display mt-1 text-2xl font-semibold" data-testid={testId}>
        {value}
      </p>
    </div>
  );
}

function ReportTable({
  title,
  rows,
}: {
  title: string;
  rows: { name: string; revenue: number; count: number }[];
}) {
  const { view } = useListView();
  return (
    <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
      <h2 className="text-sm font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">No paid invoices in this period.</p>
      ) : view === "card" ? (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {rows.map((row) => (
            <div key={row.name} className="rounded-lg border border-border p-3">
              <p className="font-medium">{row.name}</p>
              <p className="mt-1 text-sm text-muted-foreground">{row.count} invoices</p>
              <p className="mt-1 text-sm tabular-nums">₹{row.revenue.toLocaleString("en-IN")}</p>
            </div>
          ))}
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs tracking-wide text-muted-foreground uppercase">
                <th className="py-2 font-medium">Name</th>
                <th className="py-2 text-right font-medium">Count</th>
                <th className="py-2 text-right font-medium">Revenue</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.name} className="border-b border-border last:border-0">
                  <td className="py-2">{row.name}</td>
                  <td className="py-2 text-right tabular-nums">{row.count}</td>
                  <td className="py-2 text-right tabular-nums">
                    ₹{row.revenue.toLocaleString("en-IN")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ReportChart({
  title,
  data,
  kind,
}: {
  title: string;
  data: { name: string; revenue: number }[];
  kind: ReturnType<typeof useChartKind>[0];
}) {
  return (
    <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
      <h2 className="text-sm font-semibold">{title}</h2>
      <div className="mt-4 h-80">
        <ResultChart
          kind={kind}
          empty="No paid invoices in this period."
          data={data.map((row) => ({ name: row.name, value: row.revenue }))}
        />
      </div>
    </section>
  );
}
