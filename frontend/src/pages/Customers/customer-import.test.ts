import { describe, expect, it } from "vitest";
import { deflateRawSync } from "node:zlib";
import {
  findImportHeaderRow,
  mapImportHeaders,
  parseCustomerImportTable,
  parseImportDate,
} from "@/pages/Customers/customer-import";
import { parseCsv, parseXlsxBytes } from "@/utils/read-xlsx";

function crc32(buf: Uint8Array) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]!;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return ~c >>> 0;
}

function u16(n: number) {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, n, true);
  return b;
}

function u32(n: number) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n, true);
  return b;
}

function concat(parts: Uint8Array[]) {
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function zipFiles(files: { name: string; data: Uint8Array; deflate?: boolean }[]) {
  const enc = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const nameBytes = enc.encode(file.name);
    const stored = file.deflate ? new Uint8Array(deflateRawSync(file.data)) : file.data;
    const method = file.deflate ? 8 : 0;
    const crc = crc32(file.data);
    const local = concat([
      u32(0x04034b50),
      u16(20),
      u16(0),
      u16(method),
      u16(0),
      u16(0),
      u32(crc),
      u32(stored.length),
      u32(file.data.length),
      u16(nameBytes.length),
      u16(0),
      nameBytes,
      stored,
    ]);
    const central = concat([
      u32(0x02014b50),
      u16(20),
      u16(20),
      u16(0),
      u16(method),
      u16(0),
      u16(0),
      u32(crc),
      u32(stored.length),
      u32(file.data.length),
      u16(nameBytes.length),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(0),
      u32(offset),
      nameBytes,
    ]);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const centralDir = concat(centrals);
  const end = concat([
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(files.length),
    u16(files.length),
    u32(centralDir.length),
    u32(offset),
    u16(0),
  ]);
  return concat([...locals, centralDir, end]);
}

function sharedStringXlsx(deflate: boolean) {
  const enc = new TextEncoder();
  const files = [
    {
      name: "xl/workbook.xml",
      data: enc.encode(
        `<?xml version="1.0"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      ),
      deflate,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: enc.encode(
        `<?xml version="1.0"?><Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
      ),
      deflate,
    },
    {
      name: "xl/sharedStrings.xml",
      data: enc.encode(
        `<?xml version="1.0"?><sst><si><t>Full Name</t></si><si><t>Mobile</t></si><si><t>Asha</t></si></sst>`,
      ),
      deflate,
    },
    {
      name: "xl/worksheets/sheet1.xml",
      data: enc.encode(
        `<?xml version="1.0"?><worksheet><sheetData>
          <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>
          <row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>9876543210</v></c></row>
        </sheetData></worksheet>`,
      ),
      deflate,
    },
  ];
  return zipFiles(files);
}

const outlets = [
  { name: "Anna Nagar", locationId: 10 },
  { name: "T Nagar", locationId: 11 },
];

describe("customer excel import", () => {
  it("reads quoted CSV cells", () => {
    const table = parseCsv('Name,Phone,Notes\n"Asha, R","9876543210","Prefers ""oil"""\n');
    expect(table[1]).toEqual(["Asha, R", "9876543210", 'Prefers "oil"']);
  });

  it("reads inline-string workbooks from the salon template writer", async () => {
    const enc = new TextEncoder();
    const bytes = zipFiles([
      {
        name: "xl/workbook.xml",
        data: enc.encode(
          `<?xml version="1.0"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
        ),
      },
      {
        name: "xl/_rels/workbook.xml.rels",
        data: enc.encode(
          `<?xml version="1.0"?><Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
        ),
      },
      {
        name: "xl/worksheets/sheet1.xml",
        data: enc.encode(
          `<?xml version="1.0"?><worksheet><sheetData>
            <row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c><c r="B1" t="inlineStr"><is><t>Phone</t></is></c></row>
            <row r="2"><c r="A2" t="inlineStr"><is><t>Priya</t></is></c><c r="B2"><v>9876543210</v></c></row>
          </sheetData></worksheet>`,
        ),
      },
    ]);
    await expect(parseXlsxBytes(bytes)).resolves.toEqual([
      ["Name", "Phone"],
      ["Priya", "9876543210"],
    ]);
  });

  it("reads stored and deflated xlsx shared strings", async () => {
    const stored = await parseXlsxBytes(sharedStringXlsx(false));
    const deflated = await parseXlsxBytes(sharedStringXlsx(true));
    expect(stored).toEqual([
      ["Full Name", "Mobile"],
      ["Asha", "9876543210"],
    ]);
    expect(deflated).toEqual(stored);
  });

  it("maps header aliases", () => {
    expect(mapImportHeaders(["Full Name", "Mobile Number", "E-mail"])).toMatchObject({
      name: 0,
      phone: 1,
      email: 2,
    });
    expect(findImportHeaderRow([["Salon export"], ["Name", "Phone"]])).toBe(1);
  });

  it("parses excel serial and DMY dates", () => {
    expect(parseImportDate("1995-04-12")).toBe("1995-04-12");
    expect(parseImportDate("12/04/1995")).toBe("1995-04-12");
    expect(parseImportDate("34801")).toBe("1995-04-12");
  });

  it("skips org-wide duplicate phones and keeps new rows", () => {
    const result = parseCustomerImportTable(
      [
        ["Name", "Phone", "Outlet"],
        ["Asha", "98765 43210", "Anna Nagar"],
        ["New", "9000000001", "T Nagar"],
        ["Again", "9000000001", "Anna Nagar"],
      ],
      {
        orgId: 1,
        sharing: "shared",
        outlets,
        defaultOutlet: outlets[0]!,
        lockOutlet: false,
        existing: [{ id: 5, orgId: 1, locationId: 10, phone: "9876543210" }],
      },
    );
    expect(result.error).toBeNull();
    expect(result.rows.map((row) => row.status)).toEqual(["duplicate", "ready", "duplicate"]);
    expect(result.rows[1]?.payload?.locationId).toBe(11);
    expect(result.rows[1]?.payload?.phone).toBe("9000000001");
  });

  it("allows the same phone at another outlet when sharing is separate", () => {
    const result = parseCustomerImportTable(
      [
        ["Name", "Phone", "Outlet"],
        ["Asha", "9876543210", "T Nagar"],
      ],
      {
        orgId: 1,
        sharing: "separate",
        outlets,
        defaultOutlet: outlets[0]!,
        lockOutlet: false,
        existing: [{ id: 5, orgId: 1, locationId: 10, phone: "9876543210" }],
      },
    );
    expect(result.rows[0]?.status).toBe("ready");
    expect(result.rows[0]?.payload?.locationId).toBe(11);
  });
});
