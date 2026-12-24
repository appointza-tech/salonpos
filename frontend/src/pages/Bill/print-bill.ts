import { salonLogoUrl } from "@/brand";
import {
  clampLogoSize,
  gstExclusive,
  gstInclusive,
  invoiceDisplayId,
  mergeFranchiseGstin,
  money2,
  outletChargesGst,
  outletPricesIncludeGst,
  readBillSettingsForOutlet,
  type BillPreviewLine,
  type BillSettings,
} from "@/pages/Settings/bill-settings";
import { claimedRewardFooterNotes } from "@/pages/Invoices/invoice-claimed-rewards";
import { withOutletContactFallback } from "@/pages/Settings/bill-contact";
import { invoiceDiscountTotal } from "@/pages/Reports/sales-analytics";
import type { Db, Row } from "@/store";

export type PrintBillInput = {
  settings: BillSettings;
  salonName: string;
  logo?: string | null;
  billNo: string;
  date: string;
  /** Line amounts are before GST (exclusive). */
  lines: BillPreviewLine[];
  payment?: string;
  cashReceived?: number;
  /** Manual / membership / coupon / points discounts shown on the receipt. */
  discountLines?: { label: string; amount: number }[];
  /** Extra lines after payment (e.g. partner gift to hand over). */
  footerNotes?: string[];
  /** Outlet GST % — exclusive: tax on (subtotal − discounts); inclusive: extract from totals. */
  gstRate?: number;
  /** When true, line amounts already include GST (outlet setting). */
  pricesIncludeGst?: boolean;
};

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function formatBillDate(raw?: string) {
  const d = raw ? new Date(raw) : new Date();
  if (Number.isNaN(d.getTime())) {
    const today = new Date();
    return `${String(today.getDate()).padStart(2, "0")}/${String(today.getMonth() + 1).padStart(2, "0")}/${today.getFullYear()}`;
  }
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

export function linesFromInvoice(row: Row, defaultGst = 5): BillPreviewLine[] {
  const gstRate = Number(row["gstRate"] ?? defaultGst);
  const rate = Number.isFinite(gstRate) && gstRate >= 0 ? gstRate : defaultGst;
  const total = Number(row["total"] ?? 0);
  const raw = String(row["items"] ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!raw.length) return [{ name: "Sale", qty: 1, gstRate: rate, amount: total }];
  const parsed = raw.map((part) => {
    const match = part.match(/^(.*)\s+x(\d+)$/i);
    const qty = match ? Math.max(1, Number(match[2])) : 1;
    return { name: (match ? match[1] : part).trim() || "Item", qty, gstRate: rate };
  });
  const units = parsed.reduce((s, l) => s + l.qty, 0) || parsed.length;
  return parsed.map((l) => ({
    ...l,
    amount: total * (l.qty / units),
  }));
}

function htmlIf(condition: unknown, html: string) {
  return condition ? html : "";
}

function receiptHeaderHtml(input: PrintBillInput, name: string, cityLine: string, logo: string) {
  const address = htmlIf(input.settings.address, `<div class="addr">${escapeHtml(input.settings.address)}</div>`);
  const landmark = htmlIf(input.settings.landmark, `<div>${escapeHtml(input.settings.landmark)}</div>`);
  const phone = htmlIf(input.settings.phone, `<div class="phone">Ph: ${escapeHtml(input.settings.phone)}</div>`);
  const email = htmlIf(input.settings.email, `<div>${escapeHtml(input.settings.email)}</div>`);
  const tagline = htmlIf(input.settings.tagline, `<div class="tag">${escapeHtml(input.settings.tagline)}</div>`);
  const smallName = htmlIf(name, `<div class="name small">${escapeHtml(name)}</div>`);
  const largeName = htmlIf(name, `<div class="name">${escapeHtml(name)}</div>`);
  const gstBits = [
    input.settings.gstin ? "GSTIN:" + escapeHtml(input.settings.gstin) : "",
    cityLine ? escapeHtml(cityLine.toUpperCase()) : "",
  ]
    .filter(Boolean)
    .join(" ");
  const gstLine = gstBits
    ? `<div style="margin-top:4px;font-size:11px;font-weight:600;">${gstBits}</div>`
    : "";
  const body = input.settings.compactHeader
    ? `${address}${landmark}${phone}${email}${smallName}${tagline}`
    : `${largeName}${tagline}${address}${landmark}${phone}${email}`;
  return `${htmlIf(logo, `<img src="${escapeHtml(logo)}" alt="" />`)}${body}${gstLine}`;
}

function receiptHtml(input: PrintBillInput) {
  const chargesGst = outletChargesGst(input.settings);
  const gstRate = chargesGst
    ? Number(input.gstRate ?? input.lines[0]?.gstRate ?? input.settings.defaultGstRate) || 5
    : 0;
  const items = input.lines.length
    ? input.lines.map((l) => ({ ...l, gstRate: Number(l.gstRate) || gstRate }))
    : [{ name: "Sale", qty: 1, gstRate, amount: 0 }];
  const subtotal = items.reduce((s, l) => s + l.amount, 0);
  const qty = items.reduce((s, l) => s + l.qty, 0);
  const discounts = (input.discountLines ?? []).filter((d) => d.amount > 0);
  const discountTotal = Math.min(
    discounts.reduce((s, d) => s + d.amount, 0),
    subtotal,
  );
  const afterDiscounts = Math.max(0, subtotal - discountTotal);
  const includeGst =
    chargesGst &&
    (input.pricesIncludeGst ??
      (gstRate > 0 && (outletPricesIncludeGst(input.settings) || Boolean(input.settings.pricesIncludeGst))));
  const gst = includeGst ? gstInclusive(afterDiscounts, gstRate) : gstExclusive(afterDiscounts, gstRate);
  const taxable = gst.taxable;
  const total = includeGst || !chargesGst ? afterDiscounts : gst.total;
  const paid = input.cashReceived ?? total;
  const balance = Math.max(0, total - paid);
  const showGstSplit = chargesGst && gstRate > 0 && input.settings.showGstSplit !== false;
  const gstLabel = includeGst ? `GST (${gstRate}% included)` : `GST (${gstRate}%)`;
  const name = String(input.settings.legalName ?? "").trim();
  const cityLine = [input.settings.city, input.settings.state, input.settings.pincode].filter(Boolean).join("-");
  const logo = input.settings.showLogo ? salonLogoUrl(input.logo) : "";
  const logoPx = clampLogoSize(input.settings.logoSize);
  const payment = input.payment || "Cash";

  const lineRows = items
    .map((line) => {
      const unit = line.amount / Math.max(1, line.qty);
      return `<tr>
        <td>${escapeHtml(line.name.toUpperCase())}</td>
        <td class="r">${money2(unit)}</td>
        <td class="r">${line.qty}</td>
        ${chargesGst ? `<td class="r">${gstRate}</td>` : ""}
        <td class="r">${money2(line.amount)}</td>
      </tr>`;
    })
    .join("");

  const discountRows = discounts
    .map(
      (d) =>
        `<tr><td colspan="${chargesGst ? 4 : 3}">${escapeHtml(d.label)}</td><td class="r">-${money2(d.amount)}</td></tr>`,
    )
    .join("");

  const headerHtml = receiptHeaderHtml(input, name, cityLine, logo);

  const totalsBlock = `<div style="margin-top:6px;font-size:11px;">
    <div style="display:flex;justify-content:space-between;"><span>Subtotal</span><span>${money2(subtotal)}</span></div>
    ${discountTotal > 0 ? `<div style="display:flex;justify-content:space-between;"><span>Discount</span><span>-${money2(discountTotal)}</span></div>` : ""}
    <div style="display:flex;justify-content:space-between;"><span>Taxable</span><span>${money2(taxable)}</span></div>
    ${chargesGst && gstRate > 0 ? `<div style="display:flex;justify-content:space-between;"><span>${gstLabel}</span><span>${money2(gst.tax)}</span></div>` : ""}
  </div>`;

  const gstTable =
    showGstSplit && gstRate > 0
      ? `<table>
        <thead>
          <tr><th>GST%</th><th class="r">Taxable</th><th class="r">CGST%</th><th class="r">CGST</th><th class="r">SGST%</th><th class="r">SGST</th></tr>
        </thead>
        <tbody>
          <tr>
            <td>${gstRate}%</td>
            <td class="r">${money2(gst.taxable)}</td>
            <td class="r">${gst.cgstRate}</td>
            <td class="r">${money2(gst.cgst)}</td>
            <td class="r">${gst.sgstRate}</td>
            <td class="r">${money2(gst.sgst)}</td>
          </tr>
        </tbody>
      </table>`
      : "";

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Bill ${escapeHtml(input.billNo)}</title>
  <style>
    @page { size: 80mm auto; margin: 4mm; }
    html, body { margin: 0; padding: 0; background: #fff; color: #000; }
    body { font-family: Arial, Helvetica, sans-serif; width: 72mm; margin: 0 auto; font-size: 12px; }
    img { display: block; margin: 0 auto 4px; height: auto; max-height: ${logoPx}px; max-width: 100%; width: auto; object-fit: contain; }
    .c { text-align: center; }
    .name { font-size: 18px; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; }
    .name.small { font-size: 13px; font-weight: 700; margin-top: 6px; letter-spacing: 0.06em; }
    .tag { font-size: 10px; letter-spacing: 0.18em; text-transform: uppercase; margin-top: 2px; }
    .addr { font-size: 11px; font-weight: 700; margin-top: 4px; }
    .phone { font-size: 11px; }
    .meta { border-top: 1px solid #000; border-bottom: 1px solid #000; padding: 4px 0; margin-top: 8px; font-weight: 700; display: flex; justify-content: space-between; gap: 8px; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; margin-top: 6px; }
    th { text-align: left; border-bottom: 1px solid #000; padding: 3px 0; }
    td { padding: 3px 0; vertical-align: top; }
    .r { text-align: right; white-space: nowrap; }
    .total { border-top: 1px solid #000; border-bottom: 1px solid #000; text-align: right; font-weight: 800; padding: 4px 0; margin-top: 6px; }
    .pay { text-align: center; font-weight: 700; margin-top: 8px; }
    .foot { text-align: center; margin-top: 14px; font-size: 11px; }
    .soft { margin-top: 10px; font-size: 10px; }
  </style>
</head>
<body>
  <div class="c">
    ${headerHtml}
  </div>
  <div class="meta">
    <span>Bill No: ${escapeHtml(input.billNo)}</span>
    <span>Date:${escapeHtml(input.date)}</span>
  </div>
  <table>
    <thead>
      <tr><th>PARTICULARS</th><th class="r">RATE</th><th class="r">QTY</th>${chargesGst ? `<th class="r">GST%</th>` : ""}<th class="r">AMT</th></tr>
    </thead>
    <tbody>${lineRows}${discountRows}</tbody>
  </table>
  ${totalsBlock}
  <div class="total">Total&nbsp;&nbsp;${money2(total)}</div>
  <div class="pay">${escapeHtml(payment)} Received : ${money2(paid)} &nbsp; Balance : ${money2(balance)}</div>
  <div>Tot Qty: ${qty}</div>
  ${gstTable}
  ${(input.footerNotes ?? [])
    .filter(Boolean)
    .map((note) => `<div class="foot" style="margin-top:8px;font-weight:700;">${escapeHtml(note)}</div>`)
    .join("")}
  ${input.settings.footer ? `<div class="foot">${escapeHtml(input.settings.footer)}</div>` : ""}
  ${input.settings.softwareBy ? `<div class="soft">${escapeHtml(input.settings.softwareBy)}</div>` : ""}
</body>
</html>`;
}

export type PrintJob = {
  iframe: HTMLIFrameElement;
  win: Window;
};

/** Call synchronously on the Generate-bill click so the print gesture is kept. */
export function beginPrintJob(): PrintJob | null {
  document.querySelectorAll("iframe[data-krios-print]").forEach((el) => el.remove());
  const iframe = document.createElement("iframe");
  iframe.setAttribute("data-krios-print", "1");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;";
  document.body.appendChild(iframe);
  const win = iframe.contentWindow;
  if (!win) {
    iframe.remove();
    return null;
  }
  try {
    win.document.open();
    win.document.write("<!doctype html><title>Print</title><body></body>");
    win.document.close();
  } catch {
    iframe.remove();
    return null;
  }
  return { iframe, win };
}

export function cancelPrintJob(job: PrintJob | null | undefined) {
  if (!job) return;
  try {
    job.iframe.remove();
  } catch {
    /* already gone */
  }
}

/** Write the bill into a job opened on click, then open the system print dialog (if a printer is available). */
export function finishPrintJob(job: PrintJob, input: PrintBillInput): boolean {
  const { iframe, win } = job;
  try {
    win.document.open();
    win.document.write(receiptHtml(input));
    win.document.close();
  } catch {
    cancelPrintJob(job);
    return false;
  }

  let printed = false;
  const cleanup = () => {
    window.setTimeout(() => {
      try {
        iframe.remove();
      } catch {
        /* ignore */
      }
    }, 2000);
  };
  const runPrint = () => {
    if (printed) return;
    printed = true;
    try {
      win.focus();
      win.print();
    } catch {
      printed = false;
    } finally {
      cleanup();
    }
  };

  const images = Array.from(win.document.images);
  if (!images.length) {
    window.setTimeout(runPrint, 200);
    return true;
  }
  let pending = images.length;
  const done = () => {
    pending -= 1;
    if (pending <= 0) runPrint();
  };
  for (const img of images) {
    if (img.complete) done();
    else {
      img.addEventListener("load", done, { once: true });
      img.addEventListener("error", done, { once: true });
    }
  }
  window.setTimeout(runPrint, 1500);
  return true;
}

export function printSalonBill(input: PrintBillInput): boolean {
  const job = beginPrintJob();
  if (!job) return false;
  return finishPrintJob(job, input);
}

function discountLinesFromInvoice(row: Row) {
  const lines: { label: string; amount: number }[] = [];
  const add = (label: string, key: string) => {
    const n = Number(row[key] ?? 0);
    if (n > 0) lines.push({ label, amount: n });
  };
  add("Discount", "discount");
  add("Membership", "membershipDiscount");
  add("Rewards", "rewardDiscount");
  add("Coupon", "couponDiscount");
  add("Points redeemed", "pointsValue");
  if (!lines.length) {
    const total = invoiceDiscountTotal(row);
    if (total > 0) lines.push({ label: "Discount", amount: total });
  }
  return lines;
}

export function printInvoiceRow(
  row: Row,
  settings: BillSettings,
  salonName: string,
  logo?: string | null,
  db?: Db,
): boolean {
  const footerNotes = db ? claimedRewardFooterNotes(db, row.id, settings) : undefined;
  return printSalonBill({
    settings,
    salonName,
    logo,
    billNo: invoiceDisplayId(row.id, settings.invoicePrefix),
    date: formatBillDate(String(row["date"] ?? "")),
    lines: linesFromInvoice(row, settings.defaultGstRate),
    payment: String(row["payment"] || "Cash"),
    cashReceived: Number(row["total"] ?? 0),
    discountLines: discountLinesFromInvoice(row),
    footerNotes,
  });
}

/** Print using bill settings for the invoice's outlet (opens system print dialog). */
export function printStoredInvoice(
  row: Row,
  ctx: { orgRow?: Row; orgId: string | number; salonName: string; logo?: string | null; db?: Db },
): boolean {
  const locId = String(row["locationId"] ?? "0");
  const settings = withOutletContactFallback(
    mergeFranchiseGstin(readBillSettingsForOutlet(ctx.orgRow, ctx.orgId, locId), ctx.db?.["franchises"], locId),
    { franchises: ctx.db?.["franchises"], locations: ctx.db?.["locations"], locationId: locId },
  );
  const ok = printInvoiceRow(row, settings, ctx.salonName, ctx.logo, ctx.db);
  if (ok) return true;
  const pop = window.open(`/invoices/${row.id}/print`, "_blank", "noopener,noreferrer");
  return Boolean(pop);
}
