import { useEffect, useMemo, useState, type ReactNode } from "react";

export type CrudValidateResult = string | Record<string, string> | null;

function splitValidate(err: CrudValidateResult): { form: string | null; fields: Record<string, string> } {
  if (!err) return { form: null, fields: {} };
  if (typeof err === "string") return { form: err, fields: {} };
  return { form: null, fields: err };
}
import { Plus, Pencil, Trash2, Search, Download, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCollection, type Row } from "@/store";
import { useAuth } from "@/hooks/useAuth";
import { useTenant } from "@/tenant";
import { useListView } from "@/list-view";
import { usePermissions } from "@/pages/Roles/permissions";
import { useT } from "@/i18n/LanguageContext";
import { cleanEmail, cleanPassword } from "@/utils/credentials";
import { downloadXlsx } from "@/utils/export-xlsx";

export type FieldType = "text" | "number" | "date" | "time" | "textarea" | "select" | "password";

export type Field = {
  name: string;
  label: string;
  type?: FieldType;
  options?: string[];
  table?: boolean;
  form?: boolean;
  badge?: boolean;
  money?: boolean;
  /** Full width in the edit dialog (two-column grid). */
  wide?: boolean;
};

export type ModuleDef = {
  key: string;
  title: string;
  subtitle: string;
  idPrefix: string;
  fields: Field[];
  /** Singular name for New/Create buttons, e.g. "Appointment". */
  entityName?: string;
};

const CRUD_NOUN: Record<string, string> = {
  appointments: "Appointment",
  services: "Service",
  staff: "Staff member",
  users: "User",
  roles: "Role",
  inventory: "Product",
  stockMovements: "Stock movement",
  expenses: "Expense",
  leaves: "Leave request",
  shifts: "Shift",
  vendors: "Vendor",
  franchises: "Outlet",
  brandApps: "White-label app",
  campaigns: "Campaign",
  loyalty: "Loyalty program",
  membershipPlans: "Membership plan",
  memberships: "Member",
  rewards: "Reward",
  customerRewards: "Customer reward",
  wheelSegments: "Prize",
  scratchPrizes: "Scratch prize",
  qrOffers: "Offer",
  invoices: "Invoice",
  customers: "Customer",
  feedback: "Feedback",
  partnerships: "Partner",
  coupons: "Coupon",
  googleReviews: "Google review",
};

function recordNoun(module: ModuleDef) {
  if (module.entityName) return module.entityName;
  if (CRUD_NOUN[module.key]) return CRUD_NOUN[module.key];
  const first = module.title.split(/[&/]/)[0]?.trim() || "record";
  if (/ies$/i.test(first)) return first.replace(/ies$/i, "y");
  if (/ses$/i.test(first)) return first.replace(/es$/i, "");
  if (/s$/i.test(first) && !/ss$/i.test(first)) return first.replace(/s$/i, "");
  return first;
}

function formatValue(field: Field, value: string | number | undefined) {
  if (value === undefined || value === "") return "—";
  if (field.type === "date") {
    const s = String(value);
    const iso = s.match(/^(\d{4}-\d{2}-\d{2})/);
    return iso ? iso[1]! : s;
  }
  if (field.money) return `₹${Number(value).toLocaleString("en-IN")}`;
  return String(value);
}

function emptyRow(fields: Field[]): Record<string, string | number> {
  return fields.reduce<Record<string, string | number>>(
    (acc, f) => ({ ...acc, [f.name]: f.type === "number" ? 0 : "" }),
    {},
  );
}

export function CrudPage({
  module,
  extraFields,
  extraToolbar,
  newButtonLabel,
  prepareNew,
  prepareEdit,
  validate,
  displayValue,
  renderCell,
  renderFormField,
  onOutletChange,
  selectOptions,
  prepareSave,
  onSaved,
  onDeleted,
  canCreate = true,
  canEdit = true,
  canDelete = true,
  hideTitle = false,
  readOnly = false,
  lockedFields = [],
  inlineEditable = true,
  inlineSaveMode = "manual",
  rowActions,
  filterRow,
  searchFields,
  rowNavigate,
  resolveOutletName,
  refetchOnMount = true,
}: {
  module: ModuleDef;
  extraFields?: (ctx: {
    editing: Row;
    setEditing: (row: Row) => void;
    rows: Row[];
    isNew: boolean;
  }) => ReactNode;
  extraToolbar?: (ctx: { openNew: (overrides?: Partial<Row>) => void }) => ReactNode;
  newButtonLabel?: string;
  prepareNew?: (row: Row) => Row;
  prepareEdit?: (row: Row) => Row;
  validate?: (row: Row, isNew: boolean) => CrudValidateResult;
  displayValue?: (field: Field, row: Row) => string | undefined;
  renderCell?: (field: Field, row: Row, text: string) => ReactNode;
  renderFormField?: (
    field: Field,
    editing: Row,
    setEditing: (row: Row) => void,
  ) => ReactNode | undefined;
  onOutletChange?: (next: Row) => Row;
  selectOptions?: (field: Field, row?: Row) => { value: string; label: string }[] | undefined;
  prepareSave?: (row: Row) => Row;
  onSaved?: (row: Row, isNew: boolean) => void;
  onDeleted?: (row: Row) => void;
  canCreate?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  hideTitle?: boolean;
  readOnly?: boolean;
  lockedFields?: string[];
  /** Enable click-to-edit cells in table view. true = all table fields; or pass field names. */
  inlineEditable?: boolean | string[];
  /** manual = edit in the row, then Save. auto = write each cell change immediately. */
  inlineSaveMode?: "auto" | "manual";
  rowActions?: (row: Row) => ReactNode;
  /** Hide invalid or migrated rows from list views (still stored in DB). */
  filterRow?: (row: Row) => boolean;
  /** Extra strings included in table search (e.g. customer phone on invoices). */
  searchFields?: (row: Row) => string[];
  /** Navigate when clicking the row (action cells should stop propagation). */
  rowNavigate?: (row: Row) => void;
  /** Outlet column label when locationId does not resolve yet. */
  resolveOutletName?: (row: Row) => string;
  /** When false, parent should reload this collection (avoids triple fetch on tab pages). */
  refetchOnMount?: boolean;
}) {
  const { rows, create, update, remove, loading: collectionLoading } = useCollection(module.key, { refetchOnMount });
  const t = useT();
  const noun = recordNoun(module);
  const { rows: franchiseRows } = useCollection("franchises");
  const { org, location, locationId, scopeLabel, loading: tenantLoading } = useTenant();
  const listPending =
    collectionLoading || (tenantLoading && Number(org.orgId) > 0 && rows.length === 0) || (tenantLoading && !org.orgId);
  const { user } = useAuth();
  const lockAssignedLocation = Boolean(
    (user?.role === "STYLIST" || user?.role === "STAFF") && (user.locationId || location?.locationId),
  );
  const { canEditHere } = usePermissions();
  const allowMutate = user?.role === "SUPER_ADMIN" || canEditHere;
  const { view } = useListView();
  const hasModuleOutlet = module.fields.some((f) => f.name === "outlet");
  const outletChoices = useMemo(() => {
    if (franchiseRows.length > 0) {
      return franchiseRows.map((o) => ({
        locationId: String(o["locationId"] ?? ""),
        name: String(o["name"] ?? ""),
      }));
    }
    return org.locations.map((l) => ({
      locationId: String(l.locationId),
      name: l.name,
    }));
  }, [franchiseRows, org.locations]);
  const locName = (id: string | number | undefined) => {
    const match = outletChoices.find((o) => o.locationId === String(id));
    if (match?.name) return match.name;
    return org.locations.find((l) => String(l.locationId) === String(id))?.name ?? "—";
  };
  const applyOutletFields = (row: Row): Row => {
    if (!hasModuleOutlet) return row;
    const name = locName(row["locationId"]);
    return { ...row, outlet: name === "—" ? String(row["outlet"] ?? "") : name };
  };
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Row | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [draftRows, setDraftRows] = useState<Record<string, Row>>({});
  const [savingRowId, setSavingRowId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!editing) {
      setFormError(null);
      setFieldErrors({});
    }
  }, [editing]);

  const tableFields = module.fields.filter((f) => f.table && !(hasModuleOutlet && f.name === "outlet"));
  const formFields = module.fields.filter((f) => f.form !== false && !(hasModuleOutlet && f.name === "outlet"));
  const canCreateHere = canCreate && allowMutate;
  const canEditHereRow = canEdit && allowMutate;
  const canDeleteHere = canDelete && allowMutate;
  const showActions = Boolean(rowActions) || (canEditHereRow || readOnly) || (canDeleteHere && !readOnly);
  const cellText = (field: Field, row: Row) => displayValue?.(field, row) ?? formatValue(field, row[field.name]);
  const visibleRows = useMemo(() => (filterRow ? rows.filter(filterRow) : rows), [rows, filterRow]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return visibleRows;
    return visibleRows.filter((r) => {
      if (Object.values(r).some((v) => String(v).toLowerCase().includes(q))) return true;
      if (searchFields?.(r).some((v) => v.toLowerCase().includes(q))) return true;
      return tableFields.some((f) => cellText(f, r).toLowerCase().includes(q));
    });
  }, [visibleRows, query, tableFields, displayValue, searchFields]);

  function openNew(overrides?: Partial<Row>) {
    setIsNew(true);
    const defaultLocationId =
      locationId === "all"
        ? (outletChoices[0]?.locationId ?? org.locations[0]?.locationId ?? "")
        : locationId;
    const base: Row = applyOutletFields({
      id: `${module.idPrefix}${Math.floor(1000 + Math.random() * 9000)}`,
      ...emptyRow(module.fields),
      orgId: org.orgId,
      locationId: defaultLocationId,
      ...overrides,
    });
    setEditing(prepareNew ? prepareNew(base) : base);
  }

  async function save() {
    if (!editing) return;
    const payload = prepareSave ? prepareSave(applyOutletFields(editing)) : applyOutletFields(editing);
    const { form, fields } = splitValidate(validate?.(payload, isNew) ?? null);
    if (form || Object.keys(fields).length) {
      setFormError(form);
      setFieldErrors(fields);
      return;
    }
    setFormError(null);
    setFieldErrors({});
    const id = String(payload.id);
    try {
      if (isNew) {
        await create(payload);
        toast.success(t("{title}: record created", { title: t(module.title) }), { description: id });
      } else {
        await update(id, payload);
        toast.success(t("{title}: record updated", { title: t(module.title) }), { description: id });
      }
      onSaved?.(payload, isNew);
      setEditing(null);
    } catch {
      /* toast shown by store */
    }
  }

  function exportExcel() {
    if (!filtered.length) {
      toast.error(t("Nothing to export"));
      return;
    }
    const headers = tableFields.map((f) => f.label);
    const rows = filtered.map((row) =>
      tableFields.map((field) => {
        const custom = displayValue?.(field, row);
        if (custom != null) return custom;
        const raw = row[field.name];
        if (raw == null) return "";
        if (typeof raw === "number") return raw;
        return String(raw);
      }),
    );
    const safe = String(module.title || module.key || "export")
      .replace(/[^A-Za-z0-9_-]+/g, "_")
      .replace(/^_|_$/g, "") || "export";
    downloadXlsx(`${safe}.xlsx`, headers, rows);
    toast.success(t("Download started"), { description: t("{count} rows", { count: filtered.length }) });
  }

  const inlineFields = useMemo(() => {
    if (!inlineEditable) return new Set<string>();
    if (inlineEditable === true) return new Set(tableFields.map((f) => f.name));
    return new Set(inlineEditable);
  }, [inlineEditable, tableFields]);

  const showRowSave =
    inlineSaveMode === "manual" && canEditHereRow && !readOnly && inlineFields.size > 0 && view === "table";

  function effectiveRow(row: Row): Row {
    if (inlineSaveMode !== "manual") return row;
    return draftRows[String(row.id)] ?? row;
  }

  function isRowDirty(row: Row): boolean {
    if (inlineSaveMode !== "manual") return false;
    const id = String(row.id);
    const draft = draftRows[id];
    if (!draft) return false;
    const original = rows.find((r) => String(r.id) === id);
    if (!original) return true;
    return JSON.stringify(draft) !== JSON.stringify(original);
  }

  function patchRow(row: Row, field: Field, value: string | number) {
    if (!canEditHereRow || readOnly || lockedFields.includes(field.name)) return;
    const nextValue = field.type === "number" ? Number(value) : value;
    if (inlineSaveMode === "manual") {
      const id = String(row.id);
      const base = draftRows[id] ?? row;
      setDraftRows((prev) => ({
        ...prev,
        [id]: { ...base, [field.name]: nextValue },
      }));
      return;
    }
    update(String(row.id), { ...row, [field.name]: nextValue });
  }

  async function saveRow(row: Row) {
    const id = String(row.id);
    const draft = draftRows[id];
    if (!draft || !isRowDirty(row)) return;
    const payload = prepareSave ? prepareSave(applyOutletFields(draft)) : applyOutletFields(draft);
    const { form, fields } = splitValidate(validate?.(payload, false) ?? null);
    if (form || Object.keys(fields).length) {
      toast.error(form ?? Object.values(fields)[0] ?? "Fix the form errors");
      return;
    }
    setSavingRowId(id);
    try {
      await update(id, payload);
      setDraftRows((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      toast.success(t("{title}: record saved", { title: t(module.title) }), { description: id });
      onSaved?.(payload, false);
    } catch {
      /* toast shown by store */
    } finally {
      setSavingRowId(null);
    }
  }

  function renderInlineCell(field: Field, row: Row, text: string) {
    if (!inlineFields.has(field.name) || view !== "table" || !canEditHereRow || readOnly) return null;
    if (lockedFields.includes(field.name)) return null;
    const editRow = effectiveRow(row);
    const custom = renderCell?.(field, editRow, text);
    if (custom) return custom;
    const opts = selectOptions?.(field, editRow) ?? field.options?.map((o) => ({ value: o, label: o }));
    if (field.type === "select" && opts?.length) {
      const raw = String(editRow[field.name] ?? "");
      const selected = opts.some((o) => o.value === raw) ? raw : (opts.find((o) => o.value === "0")?.value ?? raw);
      return (
        <Select value={selected} onValueChange={(v) => patchRow(row, field, v)}>
          <SelectTrigger className="h-8 min-w-[7rem]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {opts.map((o) => (
              <SelectItem key={o.value} value={o.value}>{t(o.label)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    }
    if (field.type === "number") {
      return (
        <Input
          type="number"
          className="h-8 min-w-[5rem]"
          value={Number(editRow[field.name] ?? 0)}
          onChange={(e) => patchRow(row, field, e.target.value)}
        />
      );
    }
    if (field.type === "date" || field.type === "time") {
      return (
        <Input
          type={field.type}
          className="h-8"
          value={String(editRow[field.name] ?? "")}
          onChange={(e) => patchRow(row, field, e.target.value)}
        />
      );
    }
    return (
      <Input
        className="h-8 min-w-[8rem]"
        value={String(editRow[field.name] ?? "")}
        onChange={(e) => patchRow(row, field, e.target.value)}
      />
    );
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          {!hideTitle && (
            <>
              <h1 className="font-display text-2xl tracking-tight text-foreground sm:text-3xl">{t(module.title)}</h1>
              <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{t(module.subtitle)}</p>
            </>
          )}
          <div className={`${hideTitle ? "mt-0" : "mt-3"} flex flex-wrap items-center gap-2 text-xs`}>
            <Badge variant="secondary" className="font-normal">
              {t("Org")} · {org.name}
            </Badge>
            <Badge variant="secondary" className="font-normal">
              {t("Outlet")} · {scopeLabel}
            </Badge>
            <span data-testid="tenant-scope" className="font-mono text-[11px] text-muted-foreground">
              {org.orgId} / {location?.locationId ?? "all"}
            </span>
          </div>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <Button variant="outline" size="sm" onClick={exportExcel}>
            <Download /> {t("Export")}
          </Button>
          {canCreateHere && !readOnly && (
            <Button size="sm" onClick={() => openNew()}>
              <Plus /> {newButtonLabel ? t(newButtonLabel) : t("Create {name}", { name: t(noun) })}
            </Button>
          )}
          {!readOnly && allowMutate && extraToolbar?.({ openNew })}
        </div>
      </header>

      <div className="rounded-xl border border-border bg-card shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
            <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("Search {title}…", { title: t(module.title) })}
              className="pl-9"
            />
          </div>
          <p className="text-xs tracking-wide text-muted-foreground uppercase">
            {t("{filtered} of {total} records", { filtered: filtered.length, total: visibleRows.length })}
          </p>
        </div>

        {listPending && rows.length === 0 ? (
          <div className="space-y-3 p-4 animate-pulse">
            <div className="h-10 rounded bg-muted" />
            <div className="h-10 rounded bg-muted" />
            <div className="h-10 rounded bg-muted" />
          </div>
        ) : filtered.length === 0 ? (
          <p className="py-12 text-center text-sm text-muted-foreground">{t("No records found.")}</p>
        ) : view === "card" ? (
          <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.map((row) => {
              const displayRow = effectiveRow(row);
              const titleField = tableFields.find((f) => f.name === "name") ?? tableFields[0];
              const title = titleField ? cellText(titleField, displayRow) : String(row.id);
              return (
                <div
                  key={String(row.id)}
                  className={
                    rowNavigate
                      ? "cursor-pointer rounded-xl border border-border bg-background p-4 shadow-sm hover:bg-muted/40"
                      : "rounded-xl border border-border bg-background p-4 shadow-sm"
                  }
                  onClick={rowNavigate ? () => rowNavigate(displayRow) : undefined}
                  onKeyDown={
                    rowNavigate
                      ? (e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            rowNavigate(displayRow);
                          }
                        }
                      : undefined
                  }
                  role={rowNavigate ? "link" : undefined}
                  tabIndex={rowNavigate ? 0 : undefined}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{title}</p>
                      <p className="font-mono text-[11px] text-muted-foreground">{String(row.id)}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {resolveOutletName?.(displayRow) ?? locName(displayRow["locationId"])}
                      </p>
                    </div>
                    {showActions && (
                    <div
                      className="flex shrink-0 items-center gap-0.5"
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => e.stopPropagation()}
                    >
                      {rowActions?.(displayRow)}
                      {(canEditHereRow || readOnly) && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-9"
                        aria-label={`${readOnly ? "View" : "Edit"} ${String(row.id)}`}
                        onClick={() => {
                          setIsNew(false);
                          setEditing(prepareEdit ? prepareEdit({ ...row }) : { ...row });
                        }}
                      >
                        <Pencil className="size-5" />
                      </Button>
                      )}
                      {canDeleteHere && !readOnly && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="ml-1 size-9 border-l border-border pl-1 text-destructive hover:text-destructive"
                        aria-label={`Delete ${String(row.id)}`}
                        onClick={() => setDeleteId(String(row.id))}
                      >
                        <Trash2 className="size-5" />
                      </Button>
                      )}
                    </div>
                    )}
                  </div>
                  <dl className="mt-3 space-y-1.5 text-sm">
                    {tableFields
                      .filter((f) => f !== titleField)
                      .map((f) => {
                        const text = cellText(f, displayRow);
                        const custom = renderCell?.(f, displayRow, text);
                        return (
                          <div key={f.name} className="flex items-start justify-between gap-3">
                            <dt className="text-xs text-muted-foreground">{t(f.label)}</dt>
                            <dd className="max-w-[70%] text-right">
                              {custom ?? (f.badge ? <Badge variant="secondary">{text}</Badge> : text)}
                            </dd>
                          </div>
                        );
                      })}
                  </dl>
                </div>
              );
            })}
          </div>
        ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="min-w-24">{t("ID")}</TableHead>
                <TableHead className="min-w-28">{t("Outlet")}</TableHead>
                {tableFields.map((f) => (
                  <TableHead key={f.name}>{t(f.label)}</TableHead>
                ))}
                {showActions && (
                  <TableHead className={showRowSave || rowActions ? "w-52 text-right" : "w-24 text-right"}>
                    {t("Actions")}
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
                {filtered.map((row) => {
                  const displayRow = effectiveRow(row);
                  const dirty = isRowDirty(row);
                  return (
                  <TableRow
                    key={String(row.id)}
                    className={dirty ? "bg-primary/5" : rowNavigate ? "cursor-pointer hover:bg-muted/40" : undefined}
                    onClick={rowNavigate ? () => rowNavigate(displayRow) : undefined}
                  >
                    <TableCell className="font-mono text-xs text-muted-foreground">{String(row.id)}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {resolveOutletName?.(displayRow) ?? locName(displayRow["locationId"])}
                    </TableCell>
                    {tableFields.map((f) => {
                      const text = cellText(f, displayRow);
                      const inline = renderInlineCell(f, row, text);
                      const custom = inline ?? renderCell?.(f, displayRow, text);
                      return (
                        <TableCell key={f.name} className={custom ? undefined : "max-w-[16rem] truncate"}>
                          {custom ??
                            (f.badge ? <Badge variant="secondary">{text}</Badge> : text)}
                        </TableCell>
                      );
                    })}
                    {showActions && (
                    <TableCell className="text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center justify-end gap-0.5">
                        {rowActions?.(displayRow)}
                        {showRowSave && (
                          <Button
                            variant="default"
                            size="sm"
                            className="mr-1 h-9"
                            disabled={!dirty || savingRowId === String(row.id)}
                            onClick={() => void saveRow(row)}
                          >
                            <Save className="size-4" />
                            {savingRowId === String(row.id) ? t("Saving…") : t("Save")}
                          </Button>
                        )}
                        {(canEditHereRow || readOnly) && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-9"
                            aria-label={`${readOnly ? "View" : "Edit"} ${String(row.id)}`}
                            onClick={() => {
                              setIsNew(false);
                              setEditing(prepareEdit ? prepareEdit({ ...row }) : { ...row });
                            }}
                          >
                            <Pencil className="size-5" />
                          </Button>
                        )}
                        {canDeleteHere && !readOnly ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="ml-1 size-9 border-l border-border pl-1 text-destructive hover:text-destructive"
                            aria-label={`Delete ${String(row.id)}`}
                            onClick={() => setDeleteId(String(row.id))}
                          >
                            <Trash2 className="size-5" />
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                    )}
                  </TableRow>
                );
                })}
            </TableBody>
          </Table>
        </div>
        )}
      </div>

      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {isNew
                ? t("Create {name}", { name: t(noun) })
                : `${readOnly ? t("View") : t("Edit")} ${t(noun)}`}
            </DialogTitle>
            <DialogDescription>{t("Record ID {id}", { id: editing ? String(editing.id) : "" })}</DialogDescription>
          </DialogHeader>
          {editing && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label className="mb-1.5">{t("Organisation")}</Label>
                <Input value={org.name} readOnly className="bg-muted" />
              </div>
              <div>
                <Label className="mb-1.5">{t("Outlet")}</Label>
                {lockAssignedLocation ? (
                  <Input
                    readOnly
                    className="bg-muted"
                    value={locName(editing["locationId"]) !== "—" ? locName(editing["locationId"]) : (location?.name ?? "—")}
                  />
                ) : outletChoices.length > 0 ? (
                <Select
                  value={String(editing["locationId"] ?? "")}
                  onValueChange={(v) => {
                    const next = applyOutletFields({ ...editing, locationId: Number(v) });
                    setEditing(
                      onOutletChange && String(editing["locationId"] ?? "") !== v
                        ? onOutletChange(next)
                        : next,
                    );
                  }}
                  disabled={readOnly}
                >
                  <SelectTrigger id="crud-location" data-testid="crud-location" className="w-full" aria-label={t("Outlet")}>
                    <SelectValue placeholder={t("Select outlet…")} />
                  </SelectTrigger>
                  <SelectContent>
                    {outletChoices.map((o) => (
                      <SelectItem key={o.locationId + o.name} value={o.locationId}>
                        {o.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                ) : (
                  <Input readOnly className="bg-muted" value={t("No outlets — add one under Outlets first")} />
                )}
              </div>
              {formFields.map((f) => {
                const value = editing[f.name] ?? "";
                const locked = readOnly || lockedFields.includes(f.name);
                const customField = renderFormField?.(f, editing, setEditing);
                if (customField === null) return null;
                if (customField !== undefined) {
                  return (
                    <div key={f.name} className="sm:col-span-2">
                      {customField}
                    </div>
                  );
                }
                const selectOpts = selectOptions?.(f, editing) ?? (f.options ?? []).map((o) => ({ value: o, label: o }));
                const raw = String(value ?? "");
                const selected = selectOpts.some((o) => o.value === raw)
                  ? raw
                  : (selectOpts.find((o) => o.value === "0")?.value ?? raw);
                return (
                  <div key={f.name} className={f.type === "textarea" || f.wide ? "sm:col-span-2" : ""}>
                    <Label htmlFor={f.name} className="mb-1.5">
                      {t(f.label)}
                    </Label>
                    {f.type === "select" ? (
                      <Select
                        value={selected}
                        onValueChange={(v) => {
                          if (fieldErrors[f.name]) {
                            setFieldErrors((prev) => {
                              const copy = { ...prev };
                              delete copy[f.name];
                              return copy;
                            });
                          }
                          setEditing({ ...editing, [f.name]: v });
                        }}
                        disabled={locked}
                      >
                        <SelectTrigger
                          id={f.name}
                          aria-invalid={Boolean(fieldErrors[f.name])}
                          className={`w-full${fieldErrors[f.name] ? " border-destructive" : ""}`}
                        >
                          <SelectValue placeholder={t("Select…")} />
                        </SelectTrigger>
                        <SelectContent>
                          {selectOpts.map((o) => (
                            <SelectItem key={o.value} value={o.value}>
                              {t(o.label)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : f.type === "textarea" ? (
                      <Textarea
                        id={f.name}
                        value={String(value)}
                        disabled={locked}
                        aria-invalid={Boolean(fieldErrors[f.name])}
                        className={fieldErrors[f.name] ? "border-destructive" : undefined}
                        onChange={(e) => {
                          if (fieldErrors[f.name]) {
                            setFieldErrors((prev) => {
                              const copy = { ...prev };
                              delete copy[f.name];
                              return copy;
                            });
                          }
                          setEditing({ ...editing, [f.name]: e.target.value });
                        }}
                      />
                    ) : (
                      <Input
                        id={f.name}
                        type={
                          f.type === "number"
                            ? "number"
                            : f.type === "date"
                              ? "date"
                              : f.type === "time"
                                ? "time"
                                : f.type === "password"
                                  ? "password"
                                  : "text"
                        }
                        autoComplete={f.type === "password" ? "new-password" : undefined}
                        placeholder={f.type === "password" && !isNew ? "Leave blank to keep current" : undefined}
                        value={String(value)}
                        disabled={locked}
                        aria-invalid={Boolean(fieldErrors[f.name])}
                        className={fieldErrors[f.name] ? "border-destructive" : undefined}
                        onChange={(e) => {
                          let next: string | number = e.target.value;
                          if (f.type === "number") next = Number(e.target.value);
                          else if (f.name === "email") next = cleanEmail(e.target.value);
                          else if (f.name === "password") next = cleanPassword(e.target.value);
                          else if (f.name === "phone") next = e.target.value.replace(/\s+/g, "");
                          if (fieldErrors[f.name]) {
                            setFieldErrors((prev) => {
                              const copy = { ...prev };
                              delete copy[f.name];
                              return copy;
                            });
                          }
                          setEditing({
                            ...editing,
                            [f.name]: next,
                          });
                        }}
                      />
                    )}
                    {fieldErrors[f.name] ? (
                      <p className="mt-1 text-xs text-destructive" role="alert">
                        {fieldErrors[f.name]}
                      </p>
                    ) : null}
                  </div>
                );
              })}
              {extraFields ? (
                <div className="sm:col-span-2">{extraFields({ editing, setEditing, rows, isNew })}</div>
              ) : null}
            </div>
          )}
          <DialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0">
            {formError ? (
              <p className="w-full text-left text-sm text-destructive" role="alert">
                {formError}
              </p>
            ) : null}
            <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" onClick={() => setEditing(null)}>
                {readOnly ? t("Close") : t("Cancel")}
              </Button>
              {!readOnly && (
                <Button onClick={() => void save()}>
                  {isNew ? t("Create {name}", { name: t(noun) }) : t("Save changes")}
                </Button>
              )}
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteId} onOpenChange={(open) => !open && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Delete this record?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Record {id} will be permanently removed for this salon. This cannot be undone.", {
                id: deleteId ?? "",
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleteId) {
                  const current = rows.find((r) => String(r.id) === String(deleteId));
                  remove(deleteId);
                  if (current) onDeleted?.(current);
                  toast.success(t("Record deleted"), { description: deleteId });
                }
                setDeleteId(null);
              }}
            >
              {t("Delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
