/**
 * Schools, kindergartens and daycare centres per city, from the Ministry of
 * Education's CURRENT registry of institutions.
 *
 * Sources (data.gov.il):
 *   - mosdot_edu (2055063b…): every active institution with its type, sector,
 *     supervision, education stage and location (Israel TM grid). Refreshed by
 *     the ministry; one row per institution. This replaced the older "mosdot"
 *     roster (5548fd63…), whose newest year is 2015.
 *   - rama_meitzav "הישגים בית ספרי" (b81f0760…): achievement scores per
 *     semel/year/grade/subject (~500 scale). Ends in 2017, so the year always
 *     travels with the score; we average each school's most recent year.
 *
 * The registry has no pupil counts, grade ranges or matriculation flag, so those
 * fields are null/false rather than carried over from the 2015 roster.
 *
 * HONESTY RULE: an institution the ministry could only place at the centre of a
 * locality or a neighborhood has no usable address. It is written with null
 * coordinates, and the app leaves it off the map and out of walking distances.
 *
 * Writes public/<city schoolsOut>: { meta, schools, preschools }. With --db it
 * also rebuilds the DB `schools` table (the WHOLE table, so Modi'in only).
 *
 * Usage:  npm run ingest:schools:moe -- --city haifa
 *         npm run ingest:schools:moe -- --all
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { CITIES, type CityConfig } from "./cities";
import { itmToWgs84 } from "./itm";

const REGISTRY = "2055063b-93e8-4d6a-b2c5-c253d18c0cf6";
const MEITZAV = "b81f0760-2562-4a27-9db7-699542d071a0";

/** Registry types that are schools a child is enrolled in. Support centres,
 *  colleges, boarding houses and teacher centres are left out. */
const SCHOOL_TYPES = new Set([
  "בית ספר",
  "ישיבה תיכונית",
  "ישיבה קטנה",
  "אולפנה",
  "תלמוד תורה",
  'בי"ס כנסייתי',
  'בי"ס חקלאי',
  'בי"ס תורני',
]);
const PRESCHOOL_TYPES: Record<string, "gan" | "daycare"> = { "גן ילדים": "gan", "מעון יום": "daycare" };

/** SHLAV_CHINUH code → the app's level id. */
const LEVELS: Record<number, string> = {
  1: "elementary",
  2: "middle-high",
  3: "middle",
  4: "high",
  5: "elementary-middle",
  6: "elementary-high",
  7: "all-grades",
};
const SUPERVISION: Record<string, string> = { ממלכתי: 'מ"מ', "ממלכתי דתי": 'ממ"ד', חרדי: "חרדי" };
/** Placed at the middle of a locality / neighborhood: not a real address. */
const VAGUE_PLACEMENT = new Set(["מוקם במרכז ישוב", "מוקם לפי ישוב ושם שכונה"]);

type Rec = Record<string, unknown>;

async function ckanAll(resource: string, filters?: Rec, pageSize = 5000): Promise<Rec[]> {
  const out: Rec[] = [];
  for (;;) {
    const qs = new URLSearchParams({ resource_id: resource, limit: String(pageSize), offset: String(out.length), sort: "_id" });
    if (filters) qs.set("filters", JSON.stringify(filters));
    const res = await fetch(`https://data.gov.il/api/3/action/datastore_search?${qs}`, {
      headers: { "User-Agent": "neighborhood-data-ingest/0.1", Accept: "application/json" },
    });
    if (!res.ok) throw new Error(`CKAN ${resource}: ${res.status}`);
    const j = (await res.json()) as { success: boolean; result?: { records: Rec[]; total: number } };
    if (!j.success || !j.result) throw new Error(`CKAN ${resource}: success=false`);
    out.push(...j.result.records);
    if (j.result.records.length === 0 || out.length >= j.result.total) return out;
  }
}

const num = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const text = (v: unknown): string => String(v ?? "").replace(/\s+/g, " ").trim();

function locate(r: Rec): { lon: number; lat: number } | null {
  const x = num(r.X);
  const y = num(r.Y);
  if (!x || !y || VAGUE_PLACEMENT.has(text(r.TEUR_STATUS_GEOCODE))) return null;
  const [lon, lat] = itmToWgs84(x, y);
  return { lon: Math.round(lon * 1e5) / 1e5, lat: Math.round(lat * 1e5) / 1e5 };
}

/** semel → average score of the school's most recent tested year. */
async function loadMeitzav(): Promise<Map<number, { score: number; year: number }>> {
  const bySemel = new Map<number, { year: number; scores: number[] }>();
  for (const r of await ckanAll(MEITZAV)) {
    const semel = num(r.semel_mosad);
    const year = num(r.year);
    const score = num(r.score);
    if (semel == null || year == null) continue;
    let cur = bySemel.get(semel);
    if (!cur || year > cur.year) bySemel.set(semel, (cur = { year, scores: [] }));
    if (year === cur.year && score != null) cur.scores.push(score);
  }
  const out = new Map<number, { score: number; year: number }>();
  for (const [semel, { year, scores }] of bySemel) {
    if (scores.length) out.set(semel, { year, score: Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) });
  }
  return out;
}

async function buildCity(city: CityConfig, meitzav: Map<number, { score: number; year: number }>, writeDb: boolean) {
  const records = (await ckanAll(REGISTRY, { SEMEL_ISHUV_PNIM: city.semelYishuv })).filter(
    (r) => text(r.TEUR_STATUS) === "פעיל",
  );
  const schools = [];
  const preschools = [];
  for (const r of records) {
    const type = text(r.TEUR_TAT_SUG_MISGERET);
    const semel = num(r.SEMEL_MOSAD);
    if (semel == null) continue;
    const at = locate(r);
    if (SCHOOL_TYPES.has(type)) {
      const mz = meitzav.get(semel);
      const supervision = text(r.TEUR_PIKOH1);
      schools.push({
        semel,
        name_he: text(r.SHEM_MOSAD),
        level: LEVELS[num(r.SHLAV_CHINUH) ?? 0] ?? "other",
        grade_from: null,
        grade_to: null,
        sector: text(r.TEUR_MIGZAR) || null,
        supervision: SUPERVISION[supervision] ?? (supervision || null),
        special_education: text(r.TEUR_SUG_CHINUCH) === "מיוחד",
        students: null,
        offers_bagrut: false,
        lon: at?.lon ?? null,
        lat: at?.lat ?? null,
        geocode_accuracy: text(r.RAMAT_DIYUK_MIKUM) || null,
        meitzav_score: mz?.score ?? null,
        meitzav_year: mz?.year ?? null,
      });
    } else if (PRESCHOOL_TYPES[type] && at) {
      preschools.push({ semel, name: text(r.SHEM_MOSAD), kind: PRESCHOOL_TYPES[type], lon: at.lon, lat: at.lat });
    }
  }
  if (schools.length === 0) throw new Error("no schools returned — refusing to overwrite the file");
  schools.sort((a, b) => a.semel - b.semel);
  preschools.sort((a, b) => a.semel - b.semel);

  const outName = city.schoolsOut ?? `${city.id}.schools.json`;
  const lines = (rows: unknown[]) => rows.map((x) => "    " + JSON.stringify(x)).join(",\n");
  const meta = {
    source: "MoE institutions registry (mosdot_edu) + RAMA meitzav (data.gov.il)",
    semel_yishuv: city.semelYishuv,
    as_of: new Date().toISOString().slice(0, 10),
  };
  writeFileSync(
    resolve(process.cwd(), "public", outName),
    `{\n  "meta": ${JSON.stringify(meta)},\n  "schools": [\n${lines(schools)}\n  ],\n  "preschools": [\n${lines(preschools)}\n  ]\n}\n`,
    "utf8",
  );
  const placed = schools.filter((s) => s.lon != null);
  console.log(
    `✓ ${city.id.padEnd(14)} ${schools.length} schools (${placed.length} located, ${schools.filter((s) => s.meitzav_score != null).length} with meitzav) · ${preschools.length} preschools → public/${outName}`,
  );

  if (writeDb) {
    const { sb, wktPoint } = await import("./_env");
    const { error: delErr } = await sb.from("schools").delete().neq("id", "__none__");
    if (delErr) throw new Error(`delete: ${delErr.message}`);
    const { error: insErr } = await sb.from("schools").insert(
      placed.map((s) => ({
        id: `moe-${s.semel}`,
        name_he: s.name_he,
        point: wktPoint([s.lon as number, s.lat as number]),
        level: s.level,
        meitzav_score: s.meitzav_score,
        rating_year: s.meitzav_year,
      })),
    );
    if (insErr) throw new Error(`insert: ${insErr.message}`);
    console.log(`  wrote ${placed.length} schools to the DB. Next: npm run metrics:recompute`);
  }
}

async function main() {
  const i = process.argv.indexOf("--city");
  const all = process.argv.includes("--all");
  const writeDb = process.argv.includes("--db");
  const ids = all ? Object.keys(CITIES).filter((id) => id !== "mevomodiim") : [i >= 0 ? process.argv[i + 1] : "modiin"];
  if (writeDb && all) throw new Error("--db replaces the whole schools table; run it for one city only.");
  const unknown = ids.filter((id) => !CITIES[id]);
  if (unknown.length) {
    console.error(`Unknown city "${unknown.join(", ")}". Known: ${Object.keys(CITIES).join(", ")}`);
    process.exit(1);
  }
  const meitzav = await loadMeitzav();
  for (const id of ids) await buildCity(CITIES[id], meitzav, writeDb);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
