import { useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export type ChartKind = "bar" | "pie" | "donut" | "line" | "area";

export type ResultChartRow = { name: string; value: number };

export const CHART_KIND_OPTIONS: { value: ChartKind; label: string }[] = [
  { value: "bar", label: "Bar Chart" },
  { value: "pie", label: "Pie Chart" },
  { value: "donut", label: "Donut Chart" },
  { value: "line", label: "Line Chart" },
  { value: "area", label: "Area Chart" },
];

export const RESULT_CHART_COLORS = [
  "#7c3aed",
  "#ea580c",
  "#059669",
  "#2563eb",
  "#db2777",
  "#ca8a04",
  "#0891b2",
  "#dc2626",
  "#4f46e5",
  "#16a34a",
  "#c026d3",
  "#0d9488",
];

export function chartColor(index: number) {
  return RESULT_CHART_COLORS[index % RESULT_CHART_COLORS.length]!;
}

function isChartKind(value: string | null): value is ChartKind {
  return CHART_KIND_OPTIONS.some((option) => option.value === value);
}

export function useChartKind(storageKey: string) {
  const [kind, setKindState] = useState<ChartKind>("bar");

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(storageKey);
      if (isChartKind(stored)) setKindState(stored);
    } catch {
      /* ignore */
    }
  }, [storageKey]);

  function setKind(next: ChartKind) {
    setKindState(next);
    try {
      window.localStorage.setItem(storageKey, next);
    } catch {
      /* ignore */
    }
  }

  return [kind, setKind] as const;
}

export function ChartKindSelect({
  value,
  onChange,
}: {
  value: ChartKind;
  onChange: (kind: ChartKind) => void;
}) {
  return (
    <Select value={value} onValueChange={(next) => onChange(next as ChartKind)}>
      <SelectTrigger className="w-[150px]" aria-label="Chart type" data-testid="chart-kind">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {CHART_KIND_OPTIONS.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function money(value: number) {
  return `₹${Number(value).toLocaleString("en-IN")}`;
}

export function ResultChart({
  data,
  kind,
  empty,
}: {
  data: ResultChartRow[];
  kind: ChartKind;
  empty: string;
}) {
  if (!data.length) {
    return (
      <p className="flex h-full items-center justify-center text-sm text-muted-foreground">
        {empty}
      </p>
    );
  }

  const pieData = data.filter((row) => row.value > 0);
  const colored = data.map((row, index) => ({ ...row, fill: chartColor(index) }));

  if (kind === "pie" || kind === "donut") {
    if (!pieData.length) {
      return (
        <p className="flex h-full items-center justify-center text-sm text-muted-foreground">
          {empty}
        </p>
      );
    }
    return (
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={pieData}
            dataKey="value"
            nameKey="name"
            innerRadius={kind === "donut" ? 58 : 0}
            outerRadius={92}
            paddingAngle={2}
          >
            {pieData.map((row, index) => (
              <Cell key={row.name} fill={chartColor(index)} />
            ))}
          </Pie>
          <Tooltip formatter={(value: number) => money(value)} />
          <Legend />
        </PieChart>
      </ResponsiveContainer>
    );
  }

  const axisChart =
    kind === "line" ? (
      <LineChart data={colored}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
        <XAxis
          dataKey="name"
          tick={{ fontSize: 11 }}
          interval={0}
          angle={-20}
          textAnchor="end"
          height={60}
        />
        <YAxis tick={{ fontSize: 12 }} />
        <Tooltip formatter={(value: number) => money(value)} />
        <Line
          type="monotone"
          dataKey="value"
          stroke="#7c3aed"
          strokeWidth={2}
          dot={(props) => {
            const { cx, cy, index } = props;
            return (
              <circle
                key={index}
                cx={cx}
                cy={cy}
                r={5}
                fill={chartColor(index ?? 0)}
                stroke="#fff"
                strokeWidth={1}
              />
            );
          }}
        />
      </LineChart>
    ) : kind === "area" ? (
      <AreaChart data={colored}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
        <XAxis
          dataKey="name"
          tick={{ fontSize: 11 }}
          interval={0}
          angle={-20}
          textAnchor="end"
          height={60}
        />
        <YAxis tick={{ fontSize: 12 }} />
        <Tooltip formatter={(value: number) => money(value)} />
        <Area type="monotone" dataKey="value" stroke="#7c3aed" fill="#7c3aed" fillOpacity={0.18} />
      </AreaChart>
    ) : (
      <BarChart data={colored}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
        <XAxis
          dataKey="name"
          tick={{ fontSize: 11 }}
          interval={0}
          angle={-20}
          textAnchor="end"
          height={60}
        />
        <YAxis tick={{ fontSize: 12 }} />
        <Tooltip formatter={(value: number) => money(value)} />
        <Bar dataKey="value" radius={[6, 6, 0, 0]}>
          {colored.map((row) => (
            <Cell key={row.name} fill={row.fill} />
          ))}
        </Bar>
      </BarChart>
    );

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          {axisChart}
        </ResponsiveContainer>
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
        {colored.map((row) => (
          <li
            key={row.name}
            className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground"
          >
            <span className="size-2.5 rounded-sm" style={{ background: row.fill }} />
            {row.name}
          </li>
        ))}
      </ul>
    </div>
  );
}
