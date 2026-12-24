import { Link } from "@tanstack/react-router";
import { Receipt } from "lucide-react";
import { toast } from "sonner";
import { CrudPage, type ModuleDef } from "@/components/CrudPage";
import { CustomerMatchField } from "@/components/CustomerMatchField";
import { ServiceMatchField } from "@/components/ServiceMatchField";
import { ServiceThumb } from "@/components/ServiceThumb";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/hooks/useAuth";
import { resolveStaffForUser } from "@/pages/Staff/staff-scope";
import {
  appointmentServiceLabel,
  enrichAppointmentRow,
  parseAppointmentServiceIds,
  resolveAppointmentServiceRows,
  serializeAppointmentServiceIds,
} from "@/pages/Appointments/appointment-resolve";
import { pageTitle } from "@/brand";
import { customersForOutlet } from "@/pages/Customers/customer-lookup";
import { customerSharingOf } from "@/pages/Customers/customer-sharing";
import {
  rowsAtLocation,
  servicesAtOutlet,
  isBookableStaff,
  isSlotFree,
  openingWindow,
  serviceDurationMinutes,
  slotsInWindow,
} from "@/pages/Book/booking";
import { readBookingRules } from "@/pages/Book/booking-rules";
import { staffOffersService, parseStaffWorkingHours } from "@/pages/Staff/staff-hours";
import { useCollection, useData, type Row } from "@/store";
import { useTenant } from "@/tenant";

const title = pageTitle("Appointments");
const description = "Create, reschedule and track salon bookings across outlets and stylists.";
const STATUS_OPTIONS = ["Pending", "Confirmed", "Completed", "Cancelled", "No-show"];

const appointmentsModule: ModuleDef = {
  key: "appointments",
  title: "Appointments",
  subtitle: "Bookings across outlets, stylists and channels.",
  idPrefix: "A-",
  fields: [
    { name: "customer", label: "Customer", type: "select", table: true },
    { name: "service", label: "Service", table: true, wide: true },
    { name: "staff", label: "Stylist", type: "select", table: true },
    { name: "outlet", label: "Outlet", type: "select", options: ["All"], table: true },
    { name: "date", label: "Date", type: "date", table: true },
    { name: "time", label: "Time", type: "time", table: true },
    { name: "duration", label: "Duration (min)", type: "number" },
    { name: "status", label: "Status", type: "select", options: STATUS_OPTIONS, table: true, badge: true },
    { name: "source", label: "Source", type: "select", options: ["Walk-in", "Phone", "WhatsApp", "Instagram", "Customer App"] },
    { name: "notes", label: "Notes", type: "textarea" },
  ],
};

export function Page() {
  const { user } = useAuth();
  const { allRows, orgId } = useData();
  const { locationId: outletScope } = useTenant();
  useCollection("services");
  useCollection("customers");
  useCollection("staff");
  useCollection("shifts");
  const appointmentsRows = allRows["appointments"] ?? [];
  const shiftRows = (allRows["shifts"] ?? []).filter((s) => String(s["orgId"]) === String(orgId));
  const orgRow = (allRows["organizations"] ?? []).find((o) => String(o["orgId"]) === String(orgId));
  const bookingRules = readBookingRules(orgRow, orgId);
  const { update } = useCollection("appointments");
  const isStylist = user?.role === "STYLIST";
  const me = resolveStaffForUser(
    (allRows["staff"] ?? []).filter((s) => String(s["orgId"]) === String(orgId)),
    user,
  );
  const myName = String(me?.["name"] ?? user?.name ?? "");
  const customers = customersForOutlet(
    allRows["customers"] ?? [],
    orgId,
    outletScope,
    customerSharingOf(orgRow),
  );
  const services = (allRows["services"] ?? []).filter((c) => String(c["orgId"]) === String(orgId));
  const staffRows = (allRows["staff"] ?? []).filter((c) => String(c["orgId"]) === String(orgId));
  const servicesForPicker = (editing: Row | null | undefined) => {
    const loc =
      String(editing?.["locationId"] ?? "").trim() ||
      (outletScope !== "all" ? String(outletScope) : "");
    if (loc && loc !== "0") return servicesAtOutlet(services, orgId, loc);
    return services;
  };

  function withAppointmentIds(row: Row) {
    return enrichAppointmentRow(row, customers, services, staffRows);
  }

  function applySelectedServices(row: Row, matchValue: string): Row {
    const serviceIds = serializeAppointmentServiceIds(matchValue.split(/[,]+/));
    const selected = serviceIds
      .split(",")
      .filter(Boolean)
      .map((id) => services.find((s) => String(s.id) === id))
      .filter((s): s is Row => Boolean(s));
    const names = selected.map((s) => String(s["name"] ?? "").trim()).filter(Boolean);
    const duration = selected.reduce((sum, s) => sum + Number(s["duration"] ?? 0), 0);
    const label = names.join(", ");
    return {
      ...row,
      serviceId: selected[0] ? String(selected[0].id) : "",
      serviceIds,
      service: label,
      serviceName: label,
      ...(duration > 0 ? { duration } : {}),
    };
  }

  function canBill(row: Row) {
    const status = String(row["status"] ?? "");
    if (status === "Completed" || status === "Cancelled" || status === "No-show") return false;
    if (row["invoiceId"] || row["invoice"]) return false;
    return true;
  }

  function setStatus(row: Row, status: string) {
    if (status === String(row["status"] ?? "")) return;
    update(String(row.id), { ...row, status });
    toast.success("Status updated", { description: `${String(row.id)} · ${status}` });
  }

  return (
    <CrudPage
      module={{
        ...appointmentsModule,
        subtitle: isStylist
          ? "Your bookings only. Change status from the list — customer, time and stylist stay as booked."
          : appointmentsModule.subtitle,
      }}
      canCreate={!isStylist}
      canEdit={!isStylist}
      canDelete={!isStylist}
      prepareNew={(row) => {
        const next = withAppointmentIds({
          ...row,
          status: String(row["status"] ?? "").trim() || "Pending",
        });
        return isStylist && me
          ? {
              ...next,
              staff: myName,
              staffId: String(me.id),
              locationId: String(me["locationId"] ?? next["locationId"]),
              outlet: String(me["outlet"] ?? next["outlet"]),
            }
          : next;
      }}
      prepareSave={(row) => {
        const next = withAppointmentIds(row);
        return isStylist && me
          ? {
              ...next,
              staff: myName,
              staffId: String(me.id),
              locationId: String(me["locationId"] ?? next["locationId"]),
              outlet: String(me["outlet"] ?? next["outlet"]),
            }
          : next;
      }}
      selectOptions={(field, editing) => {
        if (field.name === "customer") {
          return customers.map((c) => {
            const name = String(c["name"] ?? "").trim() || "Guest";
            const ph = String(c["phone"] ?? "").trim();
            return { value: name, label: ph ? `${name} · ${ph}` : name };
          });
        }
        if (field.name === "staff" && isStylist && myName) return [{ value: myName, label: myName }];
        if (field.name === "staff") {
          const rowLoc = String(editing?.["locationId"] ?? outletScope);
          const scope = rowLoc && rowLoc !== "all" ? rowLoc : outletScope;
          let list =
            scope === "all"
              ? staffRows.filter(isBookableStaff)
              : rowsAtLocation(staffRows, orgId, scope).filter(isBookableStaff);
          const svcIds = parseAppointmentServiceIds(editing ?? {});
          if (svcIds.length) {
            list = list.filter((s) => svcIds.some((id) => staffOffersService(s, id)));
          }
          return list.map((s) => {
            const n = String(s["name"] ?? "").trim();
            return { value: n, label: n };
          });
        }
        return undefined;
      }}
      renderFormField={(field, editing, setEditing) => {
        if (field.name === "customer") {
          return (
            <CustomerMatchField
              id="appointment-customer"
              label="Customer"
              hint="Type a name or phone to find the guest."
              value={String(editing["customer"] ?? "")}
              customers={customers}
              onChange={({ name, customerId }) =>
                setEditing({
                  ...editing,
                  customer: name,
                  customerId,
                })
              }
            />
          );
        }
        if (field.name === "time") {
          const date = String(editing["date"] ?? "").slice(0, 10);
          const staffName = String(editing["staff"] ?? "").trim();
          const staffRow = staffRows.find((s) => String(s["name"]) === staffName);
          const svcRows = resolveAppointmentServiceRows(editing, services);
          const duration = svcRows.reduce(
            (sum, s) => sum + serviceDurationMinutes(s["duration"], Number(bookingRules.duration) || 60),
            0,
          );
          const locId = String(editing["locationId"] ?? outletScope);
          const stylistHours = staffRow ? parseStaffWorkingHours(staffRow) : undefined;
          const window = date && staffRow
            ? openingWindow(shiftRows, date, staffRow.id, stylistHours ?? bookingRules.hours)
            : { open: bookingRules.hours?.[0] ? `${bookingRules.hours[0].from}` : "09:00", close: bookingRules.hours?.[0] ? `${bookingRules.hours[0].to}` : "20:00", closed: false };
          const slots =
            date && staffName && duration > 0 && !window.closed
              ? slotsInWindow(window.open, window.close, duration, Math.max(15, Number(bookingRules.duration) || 30))
              : [];
          return (
            <div className="space-y-2">
              <Label>Time</Label>
              {!date || !staffName ? (
                <p className="text-xs text-muted-foreground">Pick date and stylist to see open slots.</p>
              ) : slots.length === 0 ? (
                <p className="text-xs text-muted-foreground">No slots on this day for the selected stylist.</p>
              ) : (
                <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto rounded-lg border border-border p-2">
                  {slots.map((t) => {
                    const peerAppts = appointmentsRows.filter((a) => String(a.id) !== String(editing.id ?? ""));
                    const free = isSlotFree(peerAppts, {
                      staff: staffName,
                      staffId: staffRow?.id,
                      date,
                      time: t,
                      duration,
                      locationId: locId,
                    });
                    return (
                      <Button
                        key={t}
                        type="button"
                        size="sm"
                        variant={String(editing["time"]) === t ? "default" : "outline"}
                        disabled={!free}
                        onClick={() => setEditing({ ...editing, time: t })}
                      >
                        {t}
                      </Button>
                    );
                  })}
                </div>
              )}
              <Input
                type="time"
                value={String(editing["time"] ?? "")}
                onChange={(e) => setEditing({ ...editing, time: e.target.value })}
              />
            </div>
          );
        }
        if (field.name !== "service") return undefined;
        const matchValue =
          serializeAppointmentServiceIds(parseAppointmentServiceIds(editing)) ||
          String(editing["service"] ?? editing["serviceName"] ?? "");
        return (
          <ServiceMatchField
            id="appointment-service"
            label="Service"
            hint="Services for this outlet only. Type to search, then pick one or more."
            value={matchValue}
            services={servicesForPicker(editing)}
            onChange={(next) => setEditing(applySelectedServices(editing, next))}
          />
        );
      }}
      validate={(row) => {
        if (!parseAppointmentServiceIds(row).length && !String(row["service"] ?? "").trim()) {
          return "Select at least one service.";
        }
        if (!String(row["staff"] ?? "").trim()) return "Stylist is required.";
        return null;
      }}
      lockedFields={isStylist ? ["staff", "outlet"] : []}
      rowActions={(row) =>
        canBill(row) ? (
          <Button asChild size="sm" variant="secondary" className="mr-1 h-8">
            <Link to="/pos" search={{ appointment: String(row.id) }}>
              <Receipt className="size-3.5" />
              Bill
            </Link>
          </Button>
        ) : String(row["status"]) === "Completed" || row["invoiceId"] || row["invoice"] ? (
          <span className="mr-1 text-xs text-muted-foreground">Billed</span>
        ) : null
      }
      renderCell={(field, row, text) => {
        if (field.name === "service") {
          const svcRows = resolveAppointmentServiceRows(row, services);
          const label = appointmentServiceLabel(row, services) || String(row["serviceName"] ?? text ?? "—");
          return (
            <span className="inline-flex items-center gap-1.5">
              {svcRows.slice(0, 3).map((s) => (
                <ServiceThumb key={String(s.id)} imageId={s["imageId"]} name={String(s["name"] ?? "")} size={24} />
              ))}
              {label || "—"}
            </span>
          );
        }
        if (field.name !== "status" || !isStylist) return undefined;
        return (
          <Select value={String(row["status"] ?? text)} onValueChange={(v) => setStatus(row, v)}>
            <SelectTrigger
              className="h-8 w-[9.5rem] justify-between"
              aria-label={`Status for ${String(row.id)}`}
              onClick={(e) => e.stopPropagation()}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUS_OPTIONS.map((status) => (
                <SelectItem key={status} value={status}>
                  {status}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        );
      }}
    />
  );
}
