import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import {
  comparePublicationNumbers,
  parseXml,
  projectPackage,
  projectPackageFiles,
  readNotice,
  readTar,
} from "./packages.js";
import { ProjectionError } from "./ted.js";

// The daily package projection against hand-written, fake notices, in a tar
// built here: no network, no real package.

const fixture = (name: string): string =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

const award = fixture("award-notice.xml");
const prefixed = fixture("award-notice-prefixed.xml");
const contract = fixture("contract-notice.xml");

interface Entry {
  readonly name: string;
  readonly data: string | Uint8Array;
  readonly type?: string;
  readonly prefix?: string;
}

/** A POSIX ustar header, its checksum computed. */
function header(name: string, size: number, type: string, prefix: string): Buffer {
  const block = Buffer.alloc(512);
  block.write(name, 0, 100, "utf8");
  block.write("0000644\0", 100);
  block.write("0000000\0", 108);
  block.write("0000000\0", 116);
  block.write(`${size.toString(8).padStart(11, "0")}\0`, 124);
  block.write("00000000000\0", 136);
  block.write("        ", 148);
  block.write(type, 156);
  block.write("ustar\0", 257);
  block.write("00", 263);
  block.write(prefix, 345, 155, "utf8");
  let sum = 0;
  for (const byte of block) {
    sum += byte;
  }
  block.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
  return block;
}

function tarOf(entries: readonly Entry[]): Buffer {
  const parts: Buffer[] = [];
  for (const entry of entries) {
    const data = Buffer.from(entry.data);
    parts.push(header(entry.name, data.length, entry.type ?? "0", entry.prefix ?? ""), data);
    parts.push(Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  parts.push(Buffer.alloc(1024));
  return Buffer.concat(parts);
}

function codeOf(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return error instanceof ProjectionError ? error.code : "other";
  }
  return "none";
}

const refused = (xml: string): boolean => {
  try {
    parseXml(xml);
  } catch {
    return true;
  }
  return false;
};

describe("the tar reader", () => {
  it("reads regular files in order, with ustar prefixes, GNU long names and pax paths", () => {
    const long = `${"d".repeat(120)}/00000001_2026.xml`;
    const entries = readTar(
      tarOf([
        { name: "20261126_230/", data: "", type: "5" },
        { name: "00900003_2026.xml", data: "<a/>", prefix: "20261126_230" },
        { name: "././@LongLink", data: `${long}\0`, type: "L" },
        { name: "truncated-name", data: "<b/>" },
        { name: "PaxHeader", data: "29 path=20261126_230/pax.xml\n", type: "x" },
        { name: "ignored-name", data: "<c/>" },
        { name: "link", data: "", type: "2" },
      ]),
    );
    expect(entries.map((entry) => [entry.name, Buffer.from(entry.data).toString()])).toEqual([
      ["20261126_230/00900003_2026.xml", "<a/>"],
      [long, "<b/>"],
      ["20261126_230/pax.xml", "<c/>"],
    ]);
  });

  it("refuses a damaged archive", () => {
    const tar = tarOf([{ name: "a.xml", data: "<a/>" }]);
    const corrupt = Buffer.from(tar);
    corrupt[0] = 0x62;
    expect(codeOf(() => readTar(corrupt))).toBe("source-malformed");
    expect(codeOf(() => readTar(tar.subarray(0, 514)))).toBe("source-malformed");
    expect(readTar(Buffer.alloc(0))).toEqual([]);
  });
});

describe("the XML reader", () => {
  it("resolves namespaces, whatever the prefixes, and decodes text", () => {
    const root = parseXml(prefixed);
    expect(root.uri).toBe("urn:oasis:names:specification:ubl:schema:xsd:ContractAwardNotice-2");
    expect(root.local).toBe("ContractAwardNotice");
    const lot = root.children.find((child) => child.local === "ProcurementProjectLot");
    expect(lot?.uri).toBe(
      "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2",
    );
    const name = lot?.children[1]?.children[0];
    expect(name?.text).toBe("Fake <services>");
    expect(name?.attributes).toEqual([["note", "a > b & c > d"]]);
  });

  it("refuses what it does not accept: no document type, no unbound prefix, no stray markup", () => {
    expect(refused('<!DOCTYPE a [<!ENTITY x "y">]><a>&x;</a>')).toBe(true);
    expect(refused("<p:a/>")).toBe(true);
    expect(refused("<a><b></a></b>")).toBe(true);
    expect(refused("<a>")).toBe(true);
    expect(refused("<a/><b/>")).toBe(true);
    expect(refused("text<a/>")).toBe(true);
    expect(refused("<a>&unknown;</a>")).toBe(true);
    expect(refused("<a>& b</a>")).toBe(true);
    expect(refused("<a>&#0;</a>")).toBe(true);
    expect(refused('<a b="1" c></a>')).toBe(true);
    expect(refused("<a><!-- unclosed </a>")).toBe(true);
    expect(refused("")).toBe(true);
    expect(refused(`${"<a>".repeat(201)}${"</a>".repeat(201)}`)).toBe(true);
    expect(refused("﻿<?xml version=\"1.0\"?><!-- c --><a x='1'><![CDATA[<b>]]></a>")).toBe(false);
  });
});

describe("a notice's XML", () => {
  it("gives an award notice's number and its lots' main CPV and tenders, sorted by lot", () => {
    expect(readNotice(award)).toEqual({
      type: "can-standard",
      date: "2026-11-26",
      publicationNumber: "900003-2026",
      // LOT-0003 has two results that disagree; the lot group and the additional CPV are not lots.
      lots: [
        ["72000000", 3],
        ["48600000", 1],
        ["79000000", null],
      ],
    });
  });

  it("reads other prefixes, CDATA and character references; a withheld count is none", () => {
    expect(readNotice(prefixed)).toEqual({
      type: "can-standard",
      date: "2026-11-26",
      publicationNumber: "900004-2026",
      // LOT-0004's CPV is not eight digits: it cannot be classified.
      lots: [
        ["79100000", 2],
        ["72500000", null],
        ["72300000", 10],
      ],
    });
  });

  it("gives another notice's type and date only", () => {
    expect(readNotice(contract)).toEqual({
      type: "cn-standard",
      date: "2026-11-26",
      publicationNumber: null,
      lots: [],
    });
  });

  it("refuses a notice in another encoding, or an award notice without a publication number", () => {
    expect(() => readNotice(award.replace('encoding="UTF-8"', 'encoding="ISO-8859-1"'))).toThrow();
    expect(() => readNotice(award.replace("00900003-2026", "900003/2026"))).toThrow();
    expect(() =>
      readNotice(award.replace("<efac:Publication>", "<efac:Publication/><efac:Publication>")),
    ).toThrow();
  });
});

describe("a package's projection", () => {
  const files = [
    { name: "20261126_230/00900004_2026.xml", xml: prefixed },
    { name: "20261126_230/00900003_2026.xml", xml: award },
    { name: "20261126_230/00900005_2026.xml", xml: contract },
    { name: "20261126_230/readme.txt", xml: "" },
  ];

  it("projects award notices by publication number, with the package's date", () => {
    expect(projectPackageFiles(files)).toEqual({
      files: 3,
      unreadable: 0,
      date: "2026-11-26",
      dateDisagreements: 0,
      notices: [
        [
          "900003-2026",
          [
            ["72000000", 3],
            ["48600000", 1],
            ["79000000", null],
          ],
        ],
        [
          "900004-2026",
          [
            ["79100000", 2],
            ["72500000", null],
            ["72300000", 10],
          ],
        ],
      ],
    });
  });

  it("counts what it cannot read, checks names against numbers, and drops duplicated numbers", () => {
    const projection = projectPackageFiles([
      ...files,
      { name: "20261126_230/00900006_2026.xml", xml: "<broken" },
      // The name disagrees with the number the XML states.
      { name: "20261126_230/00900007_2026.xml", xml: award },
      // The same number twice: neither is kept.
      { name: "other/00900004_2026.xml", xml: prefixed },
      {
        name: "20261127_231/00900008_2026.xml",
        xml: contract.replaceAll("2026-11-26", "2026-11-27"),
      },
      { name: "20261127_231/00900009_2026.xml", xml: contract.replace("2026-11-26+01:00", "") },
    ]);
    expect(projection.files).toBe(8);
    expect(projection.unreadable).toBe(4);
    expect(projection.notices.map(([number]) => number)).toEqual(["900003-2026"]);
    // The most frequent date; one notice states another and one states none.
    expect(projection.date).toBe("2026-11-26");
    expect(projection.dateDisagreements).toBe(2);
  });

  it("has no date when no notice states one; a tie goes to the earliest date", () => {
    expect(projectPackageFiles([]).date).toBeNull();
    const tie = projectPackageFiles([
      { name: "a.xml", xml: contract.replaceAll("2026-11-26", "2026-11-27") },
      { name: "b.xml", xml: contract },
    ]);
    expect([tie.date, tie.dateDisagreements]).toEqual(["2026-11-26", 1]);
  });

  it("orders publication numbers by year, then number", () => {
    expect(
      ["10-2027", "900003-2026", "99999-2026", "100000-2026"].sort(comparePublicationNumbers),
    ).toEqual(["99999-2026", "100000-2026", "900003-2026", "10-2027"]);
  });

  it("projects a gzipped tar deterministically, committing to its raw bytes", () => {
    const tarGz = gzipSync(tarOf(files.map((file) => ({ name: file.name, data: file.xml }))));
    const body = projectPackage(tarGz, { maxUnpackedBytes: 1 << 20 });
    expect(projectPackage(Buffer.from(tarGz), { maxUnpackedBytes: 1 << 20 })).toBe(body);
    const parsed = JSON.parse(body) as Record<string, unknown>;
    expect(parsed).toMatchObject({
      projection: "ted-package-v1",
      rawBytes: tarGz.byteLength,
      date: "2026-11-26",
      dateDisagreements: 0,
      files: 3,
      unreadable: 0,
    });
    expect(parsed["rawSha256"]).toMatch(/^[0-9a-f]{64}$/);
    expect(parsed["notices"]).toEqual(projectPackageFiles(files).notices);
    for (const leaked of ["FAKE-BUYER", "Fake Person", "example.invalid", "ORG-0001", "LOT-"]) {
      expect(body).not.toContain(leaked);
    }
  });

  it("counts a file that is not UTF-8 as unreadable", () => {
    const latin = Buffer.concat([
      Buffer.from(award.slice(0, 200)),
      Buffer.from([0xe9]),
      Buffer.from(award.slice(200)),
    ]);
    const tarGz = gzipSync(tarOf([{ name: "x/00900003_2026.xml", data: latin }]));
    expect(JSON.parse(projectPackage(tarGz, { maxUnpackedBytes: 1 << 20 }))).toMatchObject({
      files: 1,
      unreadable: 1,
      notices: [],
    });
  });

  it("refuses what is not a gzipped tar, or unpacks to more than the cap", () => {
    expect(
      codeOf(() => projectPackage(Buffer.from("not gzip"), { maxUnpackedBytes: 1 << 20 })),
    ).toBe("source-malformed");
    const tarGz = gzipSync(tarOf([{ name: "a.xml", data: award }]));
    expect(
      codeOf(() =>
        projectPackage(tarGz.subarray(0, tarGz.length - 8), { maxUnpackedBytes: 1 << 20 }),
      ),
    ).toBe("source-malformed");
    expect(codeOf(() => projectPackage(tarGz, { maxUnpackedBytes: 1024 }))).toBe(
      "source-too-large",
    );
    expect(
      codeOf(() =>
        projectPackage(gzipSync(Buffer.from("x".repeat(600))), { maxUnpackedBytes: 1 << 20 }),
      ),
    ).toBe("source-malformed");
  });
});
