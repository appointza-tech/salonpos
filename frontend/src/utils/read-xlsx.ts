/** Read .xlsx / .csv spreadsheets in the browser without extra libraries. */

function u16(bytes: Uint8Array, offset: number) {
  return bytes[offset]! | (bytes[offset + 1]! << 8);
}

function u32(bytes: Uint8Array, offset: number) {
  return (
    (bytes[offset]! |
      (bytes[offset + 1]! << 8) |
      (bytes[offset + 2]! << 16) |
      (bytes[offset + 3]! << 24)) >>>
    0
  );
}

function decodeXml(value: string) {
  return value
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCharCode(Number(dec)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function stripNs(xml: string) {
  return xml.replace(/<\/?[A-Za-z_][\w.-]*:/g, (tag) => tag.replace(/[A-Za-z_][\w.-]*:/, ""));
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("This browser cannot read compressed Excel files.");
  }
  const copy = new ArrayBuffer(data.byteLength);
  new Uint8Array(copy).set(data);
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function findEocd(bytes: Uint8Array) {
  const min = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= min; i--) {
    if (u32(bytes, i) === 0x06054b50) return i;
  }
  return -1;
}

async function unzip(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  const eocd = findEocd(bytes);
  if (eocd < 0) throw new Error("This file is not a valid Excel workbook.");
  const entries = u16(bytes, eocd + 10);
  let offset = u32(bytes, eocd + 16);
  if (offset === 0xffffffff) throw new Error("This Excel file is too large to import.");
  const decoder = new TextDecoder("utf-8");
  const files = new Map<string, Uint8Array>();
  for (let i = 0; i < entries; i++) {
    if (u32(bytes, offset) !== 0x02014b50)
      throw new Error("This file is not a valid Excel workbook.");
    const method = u16(bytes, offset + 10);
    const compressedSize = u32(bytes, offset + 20);
    const nameLen = u16(bytes, offset + 28);
    const extraLen = u16(bytes, offset + 30);
    const commentLen = u16(bytes, offset + 32);
    const localOffset = u32(bytes, offset + 42);
    const name = decoder
      .decode(bytes.subarray(offset + 46, offset + 46 + nameLen))
      .replace(/\\/g, "/");
    offset += 46 + nameLen + extraLen + commentLen;
    if (u32(bytes, localOffset) !== 0x04034b50)
      throw new Error("This file is not a valid Excel workbook.");
    const localNameLen = u16(bytes, localOffset + 26);
    const localExtraLen = u16(bytes, localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const compressed = bytes.subarray(dataStart, dataStart + compressedSize);
    let data: Uint8Array;
    if (method === 0) data = compressed.slice();
    else if (method === 8) data = await inflateRaw(compressed);
    else throw new Error("This Excel file uses an unsupported compression method.");
    files.set(name.replace(/^\//, ""), data);
  }
  return files;
}

function xmlText(files: Map<string, Uint8Array>, path: string) {
  const data = files.get(path);
  if (!data) return "";
  return stripNs(new TextDecoder("utf-8").decode(data));
}

function resolvePart(fromDir: string, target: string) {
  const raw = target.replace(/\\/g, "/");
  if (raw.startsWith("/")) return raw.slice(1);
  const base = fromDir.endsWith("/") ? fromDir : `${fromDir}/`;
  const parts = `${base}${raw}`.split("/");
  const out: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return out.join("/");
}

function firstSheetPath(files: Map<string, Uint8Array>) {
  const workbook = xmlText(files, "xl/workbook.xml");
  const rels = xmlText(files, "xl/_rels/workbook.xml.rels");
  const sheet =
    workbook.match(/<sheet\b[^>]*\br:id="([^"]+)"/i) ??
    workbook.match(/<sheet\b[^>]*\bid="([^"]+)"/i);
  const rid = sheet?.[1] ?? "rId1";
  const rel =
    rels.match(new RegExp(`<Relationship\\b[^>]*\\bId="${rid}"[^>]*\\bTarget="([^"]+)"`, "i")) ??
    rels.match(new RegExp(`<Relationship\\b[^>]*\\bTarget="([^"]+)"[^>]*\\bId="${rid}"`, "i"));
  const target = rel?.[1] ?? "worksheets/sheet1.xml";
  return resolvePart("xl", target);
}

function parseSharedStrings(xml: string) {
  const out: string[] = [];
  if (!xml) return out;
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/gi;
  let match: RegExpExecArray | null;
  while ((match = siRe.exec(xml))) {
    const texts: string[] = [];
    const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/gi;
    let t: RegExpExecArray | null;
    while ((t = tRe.exec(match[1] ?? ""))) texts.push(decodeXml(t[1] ?? ""));
    out.push(texts.join(""));
  }
  return out;
}

function colIndex(ref: string) {
  const letters = ref.replace(/\d+/g, "").toUpperCase();
  let n = 0;
  for (let i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
  return Math.max(0, n - 1);
}

function rowIndex(ref: string) {
  const digits = ref.replace(/\D+/g, "");
  return digits ? Number(digits) - 1 : 0;
}

function cellValue(attrs: string, body: string, shared: string[]) {
  const type = attrs.match(/\bt="([^"]+)"/i)?.[1] ?? "";
  if (type === "inlineStr") {
    const texts: string[] = [];
    const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/gi;
    let t: RegExpExecArray | null;
    while ((t = tRe.exec(body))) texts.push(decodeXml(t[1] ?? ""));
    return texts.join("");
  }
  const v = body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/i)?.[1] ?? "";
  const raw = decodeXml(v);
  if (type === "s") return shared[Number(raw)] ?? "";
  if (type === "b") return raw === "1" ? "Yes" : "No";
  return raw;
}

function parseSheet(xml: string, shared: string[]): string[][] {
  const table: string[][] = [];
  const rowRe = /<row\b([^>]*)>([\s\S]*?)<\/row>/gi;
  let rowMatch: RegExpExecArray | null;
  let autoRow = 0;
  while ((rowMatch = rowRe.exec(xml))) {
    const rowAttrs = rowMatch[1] ?? "";
    const rowBody = rowMatch[2] ?? "";
    const rAttr = rowAttrs.match(/\br="(\d+)"/i)?.[1];
    const rIdx = rAttr ? Number(rAttr) - 1 : autoRow;
    autoRow = rIdx + 1;
    const row: string[] = [];
    const cellRe = /<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/gi;
    let cellMatch: RegExpExecArray | null;
    let autoCol = 0;
    while ((cellMatch = cellRe.exec(rowBody))) {
      const attrs = cellMatch[1] ?? "";
      const body = cellMatch[2] ?? "";
      const ref = attrs.match(/\br="([A-Za-z]+\d+)"/i)?.[1];
      const cIdx = ref ? colIndex(ref) : autoCol;
      autoCol = cIdx + 1;
      row[cIdx] = cellValue(attrs, body, shared);
    }
    table[rIdx] = row.map((cell) => cell ?? "");
  }
  const width = table.reduce((max, row) => Math.max(max, row?.length ?? 0), 0);
  return table.map((row) => {
    const next = row ?? [];
    while (next.length < width) next.push("");
    return next.map((cell) => String(cell ?? "").trim());
  });
}

export function parseCsv(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i]!;
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"') {
      quoted = true;
      continue;
    }
    if (ch === ",") {
      row.push(cell.trim());
      cell = "";
      continue;
    }
    if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && source[i + 1] === "\n") i++;
      row.push(cell.trim());
      cell = "";
      if (row.some((value) => value)) rows.push(row);
      row = [];
      continue;
    }
    cell += ch;
  }
  row.push(cell.trim());
  if (row.some((value) => value)) rows.push(row);
  return rows;
}

export async function parseXlsxBytes(bytes: Uint8Array): Promise<string[][]> {
  const files = await unzip(bytes);
  const sheetPath = firstSheetPath(files);
  const sheet = xmlText(files, sheetPath) || xmlText(files, "xl/worksheets/sheet1.xml");
  if (!sheet) throw new Error("The workbook has no sheet to import.");
  const shared = parseSharedStrings(xmlText(files, "xl/sharedStrings.xml"));
  return parseSheet(sheet, shared).filter((row) => row.some((cell) => cell));
}

export async function readSpreadsheetFile(file: File): Promise<string[][]> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv") || file.type === "text/csv") {
    return parseCsv(await file.text());
  }
  if (name.endsWith(".xls") && !name.endsWith(".xlsx")) {
    throw new Error("Save the file as .xlsx or .csv, then import again.");
  }
  if (
    !name.endsWith(".xlsx") &&
    file.type !== "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  ) {
    throw new Error("Choose an Excel (.xlsx) or CSV file.");
  }
  return parseXlsxBytes(new Uint8Array(await file.arrayBuffer()));
}
