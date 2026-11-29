import { gunzipSync } from "node:zlib";

import { canonicalJson } from "@ecosystem/contracts";

import { bytesSha256, ProjectionError } from "./ted.js";

// TED's daily notice packages (M5): one gzipped tar of eForms notice XML per
// issue of the Official Journal's S series. The adapter unpacks it and
// projects its award notices (can-standard) to what the xml-rederivation
// challenge compares: each notice's publication number, and each of its
// lots' main CPV code and number of tenders received. Nothing else of the
// XML leaves the adapter: no names, contacts or identifiers.
//
// The XML is read by a small, namespace-aware reader written for this: it
// builds a tree of elements, resolves prefixes to namespace URIs (producers
// bind cbc, efac and the root to different prefixes), decodes only the five
// predefined entities and character references, and refuses a document type
// declaration, so nothing in a notice is expanded, fetched or evaluated.

/** The projection's name, as it appears in every projected package. */
export const TED_PACKAGE_PROJECTION = "ted-package-v1";

const NS = {
  cac: "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2",
  cbc: "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2",
  ext: "urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2",
  efext: "http://data.europa.eu/p27/eforms-ubl-extensions/1",
  efac: "http://data.europa.eu/p27/eforms-ubl-extension-aggregate-components/1",
  efbc: "http://data.europa.eu/p27/eforms-ubl-extension-basic-components/1",
} as const;

const XML_NAMESPACE = "http://www.w3.org/XML/1998/namespace";
const MAX_DEPTH = 200;

// ------------------------------------------------------------------ tar

/** One regular file of a tar archive. */
export interface TarEntry {
  readonly name: string;
  readonly data: Uint8Array;
}

const latin1 = new TextDecoder("latin1");

function field(header: Uint8Array, offset: number, length: number): string {
  const bytes = header.subarray(offset, offset + length);
  const end = bytes.indexOf(0);
  return latin1.decode(end === -1 ? bytes : bytes.subarray(0, end));
}

function numberField(header: Uint8Array, offset: number, length: number): number {
  const first = header[offset] ?? 0;
  if ((first & 0x80) !== 0) {
    // GNU base-256: big-endian, the first byte's top bit set.
    let value = first & 0x7f;
    for (let i = offset + 1; i < offset + length; i += 1) {
      value = value * 256 + (header[i] ?? 0);
    }
    if (!Number.isSafeInteger(value)) {
      throw new ProjectionError("source-malformed");
    }
    return value;
  }
  const text = field(header, offset, length).trim();
  if (!/^[0-7]*$/.test(text)) {
    throw new ProjectionError("source-malformed");
  }
  return text === "" ? 0 : parseInt(text, 8);
}

function checksumOk(header: Uint8Array): boolean {
  let sum = 0;
  for (let i = 0; i < 512; i += 1) {
    sum += i >= 148 && i < 156 ? 0x20 : (header[i] ?? 0);
  }
  return sum === numberField(header, 148, 8);
}

/** A pax extended header's path, if it names one. */
function paxPath(data: Uint8Array): string | undefined {
  const text = new TextDecoder("utf-8").decode(data);
  let path: string | undefined;
  let offset = 0;
  while (offset < text.length) {
    const space = text.indexOf(" ", offset);
    const length = Number.parseInt(text.slice(offset, space), 10);
    if (space === -1 || !Number.isSafeInteger(length) || length <= 0) {
      throw new ProjectionError("source-malformed");
    }
    const record = text.slice(space + 1, offset + length - 1);
    if (record.startsWith("path=")) {
      path = record.slice("path=".length);
    }
    offset += length;
  }
  return path;
}

/**
 * The regular files of a tar archive (POSIX ustar, with GNU long names and
 * pax paths), in archive order. Directories, links and devices are skipped.
 * Throws ProjectionError for a damaged archive.
 */
export function readTar(bytes: Uint8Array): TarEntry[] {
  const entries: TarEntry[] = [];
  let offset = 0;
  let longName: string | undefined;
  while (offset + 512 <= bytes.length) {
    const header = bytes.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) {
      break;
    }
    if (!checksumOk(header)) {
      throw new ProjectionError("source-malformed");
    }
    const size = numberField(header, 124, 12);
    const start = offset + 512;
    const end = start + size;
    if (end > bytes.length) {
      throw new ProjectionError("source-malformed");
    }
    const data = bytes.subarray(start, end);
    const type = String.fromCharCode(header[156] ?? 0);
    const prefix = field(header, 257, 6).startsWith("ustar") ? field(header, 345, 155) : "";
    const headerName = prefix === "" ? field(header, 0, 100) : `${prefix}/${field(header, 0, 100)}`;
    if (type === "L") {
      longName = field(data, 0, data.length);
    } else if (type === "x") {
      longName = paxPath(data) ?? longName;
    } else if (type === "g") {
      // A global pax header: nothing this reader needs.
    } else {
      if (type === "0" || type === "\u0000" || type === "7") {
        entries.push({ name: longName ?? headerName, data });
      }
      longName = undefined;
    }
    offset = start + Math.ceil(size / 512) * 512;
  }
  return entries;
}

// ------------------------------------------------------------------ XML

/** An element of a notice: its namespace URI, local name, unprefixed attributes, children and text. */
export interface XmlElement {
  readonly uri: string;
  readonly local: string;
  readonly attributes: readonly (readonly [string, string])[];
  readonly children: XmlElement[];
  text: string;
}

class XmlRefused extends Error {
  constructor() {
    super("The document is not XML this reader accepts.");
    this.name = "XmlRefused";
  }
}

const ENTITY = /&(?:#x([0-9a-fA-F]{1,6});|#([0-9]{1,7});|(lt|gt|amp|quot|apos);)?/g;
const PREDEFINED: Readonly<Record<string, string>> = {
  lt: "<",
  gt: ">",
  amp: "&",
  quot: '"',
  apos: "'",
};

function decodeEntities(text: string): string {
  if (!text.includes("&")) {
    return text;
  }
  return text.replace(ENTITY, (match, hex?: string, decimal?: string, name?: string) => {
    if (name !== undefined) {
      return PREDEFINED[name] ?? "";
    }
    const point =
      hex !== undefined
        ? parseInt(hex, 16)
        : decimal !== undefined
          ? parseInt(decimal, 10)
          : Number.NaN;
    if (
      match === "&" ||
      !Number.isInteger(point) ||
      point === 0 ||
      point > 0x10ffff ||
      (point >= 0xd800 && point <= 0xdfff)
    ) {
      throw new XmlRefused();
    }
    return String.fromCodePoint(point);
  });
}

const NAME = /^[^\s/>=<"'!?]+/;
const ATTRIBUTE = /\s+([^\s=/>"']+)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y;

interface Open {
  readonly element: XmlElement;
  readonly name: string;
  readonly scope: ReadonlyMap<string, string>;
  readonly text: string[];
}

function resolve(name: string, scope: ReadonlyMap<string, string>): [string, string] {
  const colon = name.indexOf(":");
  if (colon === -1) {
    return [scope.get("") ?? "", name];
  }
  const prefix = name.slice(0, colon);
  const local = name.slice(colon + 1);
  const uri = scope.get(prefix);
  if (uri === undefined || local === "" || local.includes(":")) {
    throw new XmlRefused();
  }
  return [uri, local];
}

/**
 * A notice's XML as a tree of elements. Throws for anything that is not a
 * well-formed document this reader accepts (a document type declaration
 * included).
 */
export function parseXml(xml: string): XmlElement {
  const stack: Open[] = [];
  let root: XmlElement | undefined;
  let scope: ReadonlyMap<string, string> = new Map([["xml", XML_NAMESPACE]]);
  let i = xml.charCodeAt(0) === 0xfeff ? 1 : 0;
  const text = (chunk: string): void => {
    const top = stack.at(-1);
    if (top === undefined) {
      if (chunk.trim() !== "") {
        throw new XmlRefused();
      }
    } else {
      top.text.push(chunk);
    }
  };
  while (i < xml.length) {
    const lt = xml.indexOf("<", i);
    if (lt === -1) {
      text(xml.slice(i));
      break;
    }
    if (lt > i) {
      text(decodeEntities(xml.slice(i, lt)));
    }
    if (xml.startsWith("<!--", lt)) {
      const end = xml.indexOf("-->", lt + 4);
      if (end === -1) {
        throw new XmlRefused();
      }
      i = end + 3;
      continue;
    }
    if (xml.startsWith("<![CDATA[", lt)) {
      const end = xml.indexOf("]]>", lt + 9);
      if (end === -1 || stack.length === 0) {
        throw new XmlRefused();
      }
      text(xml.slice(lt + 9, end));
      i = end + 3;
      continue;
    }
    if (xml.startsWith("<?", lt)) {
      const end = xml.indexOf("?>", lt + 2);
      if (end === -1) {
        throw new XmlRefused();
      }
      i = end + 2;
      continue;
    }
    if (xml.startsWith("<!", lt)) {
      // A document type declaration, or anything else: refused, never expanded.
      throw new XmlRefused();
    }
    if (xml.startsWith("</", lt)) {
      const end = xml.indexOf(">", lt + 2);
      const top = stack.pop();
      if (end === -1 || top?.name !== xml.slice(lt + 2, end).trim()) {
        throw new XmlRefused();
      }
      top.element.text = top.text.join("");
      scope = stack.at(-1)?.scope ?? new Map([["xml", XML_NAMESPACE]]);
      i = end + 1;
      continue;
    }
    // A start tag: its end is the first '>' outside a quoted attribute value.
    let end = lt + 1;
    let quote = 0;
    for (; end < xml.length; end += 1) {
      const code = xml.charCodeAt(end);
      if (quote !== 0) {
        if (code === quote) {
          quote = 0;
        }
      } else if (code === 0x22 || code === 0x27) {
        quote = code;
      } else if (code === 0x3e) {
        break;
      } else if (code === 0x3c) {
        throw new XmlRefused();
      }
    }
    if (end >= xml.length) {
      throw new XmlRefused();
    }
    const selfClosing = xml.charCodeAt(end - 1) === 0x2f;
    const inner = xml.slice(lt + 1, selfClosing ? end - 1 : end);
    const name = NAME.exec(inner)?.[0];
    if (name === undefined || (root !== undefined && stack.length === 0)) {
      throw new XmlRefused();
    }
    const attributes: [string, string][] = [];
    let declared: Map<string, string> | undefined;
    ATTRIBUTE.lastIndex = name.length;
    for (;;) {
      const at = ATTRIBUTE.lastIndex;
      const match = ATTRIBUTE.exec(inner);
      if (match === null) {
        if (inner.slice(at).trim() !== "") {
          throw new XmlRefused();
        }
        break;
      }
      const attribute = match[1] ?? "";
      const value = decodeEntities(match[2] ?? match[3] ?? "");
      if (attribute === "xmlns" || attribute.startsWith("xmlns:")) {
        declared ??= new Map(scope);
        declared.set(attribute === "xmlns" ? "" : attribute.slice("xmlns:".length), value);
      } else if (!attribute.includes(":")) {
        attributes.push([attribute, value]);
      }
    }
    const elementScope = declared ?? scope;
    const [uri, local] = resolve(name, elementScope);
    const element: XmlElement = { uri, local, attributes, children: [], text: "" };
    const parent = stack.at(-1);
    if (parent === undefined) {
      root = element;
    } else {
      parent.element.children.push(element);
    }
    if (!selfClosing) {
      if (stack.length >= MAX_DEPTH) {
        throw new XmlRefused();
      }
      stack.push({ element, name, scope: elementScope, text: [] });
      scope = elementScope;
    }
    i = end + 1;
  }
  if (root === undefined || stack.length > 0) {
    throw new XmlRefused();
  }
  return root;
}

/** The children of an element with a namespace and local name. */
function childrenOf(element: XmlElement, uri: string, local: string): XmlElement[] {
  return element.children.filter((child) => child.uri === uri && child.local === local);
}

/** The elements at a path of (namespace, local name) steps below an element. */
function at(element: XmlElement, ...steps: readonly (readonly [string, string])[]): XmlElement[] {
  let level = [element];
  for (const [uri, local] of steps) {
    level = level.flatMap((parent) => childrenOf(parent, uri, local));
  }
  return level;
}

function attributeOf(element: XmlElement, name: string): string | undefined {
  return element.attributes.find(([attribute]) => attribute === name)?.[1];
}

/** The one value of a list of elements, or undefined when there is none or they differ. */
function onlyText(elements: readonly XmlElement[]): string | undefined {
  const values = new Set(elements.map((element) => element.text.trim()));
  return values.size === 1 ? [...values][0] : undefined;
}

// --------------------------------------------------------------- notices

/** What a package's notice gives the projection. */
export interface PackageNoticeRecord {
  /** The notice type code (can-standard for an award notice). */
  readonly type: string;
  /** The publication date the notice states (YYYY-MM-DD), or null. */
  readonly date: string | null;
  /** For an award notice: its publication number, such as 824512-2026. */
  readonly publicationNumber: string | null;
  /** For an award notice: its lots, sorted by lot identifier: [main CPV, tenders or null]. */
  readonly lots: readonly (readonly [string, number | null])[];
}

const C = (local: string): [string, string] => [NS.cbc, local];
const A = (local: string): [string, string] => [NS.cac, local];
const F = (local: string): [string, string] => [NS.efac, local];
const B = (local: string): [string, string] => [NS.efbc, local];
const EXTENSION: readonly [string, string][] = [
  [NS.ext, "UBLExtensions"],
  [NS.ext, "UBLExtension"],
  [NS.ext, "ExtensionContent"],
  [NS.efext, "EformsExtension"],
];

const PUBLICATION_ID = /^0*([0-9]{1,8})-([0-9]{4})$/;
const STATED_DATE = /^([0-9]{4}-[0-9]{2}-[0-9]{2})(?:Z|[+-][0-9]{2}:[0-9]{2})?$/;

/** A count as XML states it: a non-negative integer, else null. */
function countOf(text: string | undefined): number | null {
  if (text === undefined || !/^[0-9]{1,9}$/.test(text)) {
    return null;
  }
  return Number(text);
}

/** A lot result's tenders received: its one "tenders" statistic, else null. */
function resultTenders(result: XmlElement): number | null | undefined {
  const values = at(result, F("ReceivedSubmissionsStatistics"))
    .filter((statistic) => onlyText(at(statistic, B("StatisticsCode"))) === "tenders")
    .map((statistic) => countOf(onlyText(at(statistic, B("StatisticsNumeric")))));
  if (values.length === 0) {
    return undefined;
  }
  return values.every((value) => value !== null && value === values[0])
    ? (values[0] ?? null)
    : null;
}

/**
 * What one notice's XML gives the projection. Throws when it is not a notice
 * this reader can read; an award notice also needs one publication number.
 */
export function readNotice(xml: string): PackageNoticeRecord {
  const declaration = /^\uFEFF?<\?xml[^>]*\bencoding\s*=\s*["']([^"']+)["']/.exec(xml);
  if (declaration !== null && (declaration[1] ?? "").toLowerCase() !== "utf-8") {
    throw new XmlRefused();
  }
  const root = parseXml(xml);
  const type = onlyText(at(root, C("NoticeTypeCode"))) ?? "";
  // The notice's one publication record: its number and date in the Official Journal.
  const publication = at(root, ...EXTENSION, F("Publication"));
  const stated = (local: string): string =>
    publication.length === 1 ? (onlyText(publication.flatMap((p) => at(p, B(local)))) ?? "") : "";
  const date = STATED_DATE.exec(stated("PublicationDate"))?.[1] ?? null;
  if (type !== "can-standard") {
    return { type, date, publicationNumber: null, lots: [] };
  }
  const id = PUBLICATION_ID.exec(stated("NoticePublicationID"));
  if (id === null) {
    throw new XmlRefused();
  }
  const publicationNumber = `${id[1] ?? ""}-${id[2] ?? ""}`;

  // Each lot result's tenders, under each lot it refers to.
  const reported = new Map<string, (number | null | undefined)[]>();
  for (const result of at(root, ...EXTENSION, F("NoticeResult"), F("LotResult"))) {
    const tenders = resultTenders(result);
    for (const reference of new Set(
      at(result, F("TenderLot"), C("ID")).map((e) => e.text.trim()),
    )) {
      reported.set(reference, [...(reported.get(reference) ?? []), tenders]);
    }
  }
  const lots: [string, string, number | null][] = [];
  const seen = new Set<string>();
  for (const lot of at(root, A("ProcurementProjectLot"))) {
    const ids = at(lot, C("ID"));
    const lotId = onlyText(ids);
    if (
      lotId === undefined ||
      ids.length !== 1 ||
      attributeOf(ids[0] ?? lot, "schemeName") !== "Lot"
    ) {
      continue;
    }
    if (seen.has(lotId)) {
      throw new XmlRefused();
    }
    seen.add(lotId);
    const codes = at(
      lot,
      A("ProcurementProject"),
      A("MainCommodityClassification"),
      C("ItemClassificationCode"),
    ).filter((code) => (attributeOf(code, "listName") ?? "cpv") === "cpv");
    const cpv = onlyText(codes);
    if (cpv === undefined || !/^[0-9]{8}$/.test(cpv)) {
      continue;
    }
    const values = reported.get(lotId) ?? [];
    const first = values[0];
    const tenders =
      first !== undefined && first !== null && values.every((value) => value === first)
        ? first
        : null;
    lots.push([lotId, cpv, tenders]);
  }
  lots.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return { type, date, publicationNumber, lots: lots.map(([, cpv, tenders]) => [cpv, tenders]) };
}

/** Publication numbers in order: by year, then number. */
export function comparePublicationNumbers(a: string, b: string): number {
  const [numberA = "", yearA = ""] = a.split("-");
  const [numberB = "", yearB = ""] = b.split("-");
  return (
    Number(yearA) - Number(yearB) ||
    Number(numberA) - Number(numberB) ||
    (a < b ? -1 : a > b ? 1 : 0)
  );
}

/** A package's award notices as projected, and what the projection could not read. */
export interface PackageProjection {
  /** The notice XML files the package holds. */
  readonly files: number;
  /** Files that are not XML this reader accepts, and award notices whose number or name does not check. */
  readonly unreadable: number;
  /** The publication date most of its notices state, or null when none states one. */
  readonly date: string | null;
  /** Readable notices that state another date, or none. */
  readonly dateDisagreements: number;
  /** Award notices, by publication number: [publication number, [[main CPV, tenders or null], ...]]. */
  readonly notices: readonly (readonly [string, readonly (readonly [string, number | null])[]])[];
}

const FILE_NAME = /(?:^|\/)([0-9]{1,8})_([0-9]{4})\.xml$/;

/**
 * A package's projection from its files. A notice is read only from its own
 * XML; its publication number must agree with its file's name, and a number
 * that appears twice is dropped (both counted unreadable). Pure.
 */
export function projectPackageFiles(
  files: Iterable<{ readonly name: string; readonly xml: string }>,
): PackageProjection {
  let count = 0;
  let unreadable = 0;
  const dates = new Map<string, number>();
  let undated = 0;
  const notices = new Map<string, (readonly [string, number | null])[] | null>();
  for (const file of files) {
    if (!file.name.toLowerCase().endsWith(".xml")) {
      continue;
    }
    count += 1;
    let notice: PackageNoticeRecord;
    try {
      notice = readNotice(file.xml);
    } catch {
      unreadable += 1;
      continue;
    }
    if (notice.date === null) {
      undated += 1;
    } else {
      dates.set(notice.date, (dates.get(notice.date) ?? 0) + 1);
    }
    if (notice.publicationNumber === null) {
      continue;
    }
    const name = FILE_NAME.exec(file.name);
    if (
      name === null ||
      `${String(Number(name[1]))}-${name[2] ?? ""}` !== notice.publicationNumber
    ) {
      unreadable += 1;
      continue;
    }
    if (notices.has(notice.publicationNumber)) {
      unreadable += notices.get(notice.publicationNumber) === null ? 1 : 2;
      notices.set(notice.publicationNumber, null);
      continue;
    }
    notices.set(notice.publicationNumber, [...notice.lots]);
  }
  // The most frequent date; a tie goes to the earliest.
  let date: string | null = null;
  let most = 0;
  for (const [candidate, frequency] of [...dates].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (frequency > most) {
      date = candidate;
      most = frequency;
    }
  }
  const readable = [...dates.values()].reduce((total, frequency) => total + frequency, 0) + undated;
  return {
    files: count,
    unreadable,
    date,
    dateDisagreements: readable - most,
    notices: [...notices]
      .flatMap(([number, lots]) => (lots === null ? [] : [[number, lots] as const]))
      .sort(([a], [b]) => comparePublicationNumbers(a, b)),
  };
}

export interface PackageOptions {
  /** The most a package may unpack to: a larger one is refused as too large. */
  readonly maxUnpackedBytes: number;
}

/**
 * A daily package, projected: its raw bytes' SHA-256 and size, and its award
 * notices' lots, as canonical JSON. Throws ProjectionError for anything that
 * is not a gzipped tar, or unpacks to more than the cap. Deterministic.
 */
export function projectPackage(tarGz: Uint8Array, options: PackageOptions): string {
  let tar: Buffer;
  try {
    tar = gunzipSync(tarGz, { maxOutputLength: options.maxUnpackedBytes });
  } catch (error) {
    throw new ProjectionError(
      (error as { code?: unknown } | null)?.code === "ERR_BUFFER_TOO_LARGE"
        ? "source-too-large"
        : "source-malformed",
    );
  }
  const entries = readTar(tar);
  // One file decoded at a time: a package's XML is several times its compressed size.
  function* files(): Generator<{ name: string; xml: string }> {
    const utf8 = new TextDecoder("utf-8", { fatal: true });
    for (const entry of entries) {
      let xml = "";
      try {
        xml = entry.name.toLowerCase().endsWith(".xml") ? utf8.decode(entry.data) : "";
      } catch {
        // Not UTF-8: unreadable, as a file that is not XML is.
      }
      yield { name: entry.name, xml };
    }
  }
  return canonicalJson({
    projection: TED_PACKAGE_PROJECTION,
    rawSha256: bytesSha256(tarGz),
    rawBytes: tarGz.byteLength,
    ...projectPackageFiles(files()),
  });
}
