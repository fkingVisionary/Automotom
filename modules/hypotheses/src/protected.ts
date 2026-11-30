import type { Database, DatabaseTransaction } from "@ecosystem/database";
import { sql } from "drizzle-orm";

// M5 Phase B's scoring path in the database (V19): the functions that exist
// only for procurement hypothesis research (v1), and every trigger that calls
// one, fingerprinted by what decides their behaviour (body, arguments,
// result, volatility, security and settings), not by how PostgreSQL prints
// them. Two states are Phase B's: as migrations 0019 and 0020 left them (the
// code at 895d782), and as 0019 alone left them (Phase A's ledger, recorded
// under 0019; 0020 leaves its forward-scoring branch as 0019 has it). Any
// other state is a change to the scoring path, and an owner decision.
//
// Not here, by design: check_hypothesis_mandate and the M4 functions 0019
// replaced (check_platform_experiment, reserve_research_slugs,
// check_provider_call, check_mandate_member, check_mandate_event). They
// dispatch on a mandate's kind, so M6 must extend them; their v1 behaviour is
// held by the refusal tests and by the end-to-end run of a mandate registered
// as Phase A's was (modules/mandates/src/hypotheses.integration.test.ts).

type Executor = Database | DatabaseTransaction;

export const PROTECTED_FUNCTIONS = [
  "bh_discoveries",
  "canonical_claim_text",
  "check_hypothesis",
  "check_hypothesis_batch",
  "check_hypothesis_batch_decided",
  "check_hypothesis_decision",
  "check_hypothesis_experiment",
  "check_hypothesis_member",
  "check_hypothesis_result",
  "claim_confirmation_window",
  "claim_in_slice",
  "claim_patterns",
  "claim_result",
  "claim_results",
  "experiment_held",
  "forward_minimum_lots",
  "forward_rest_known",
  "forward_selection",
  "freeze_nominations",
  "held_result",
  "holm_rejections",
  "hypothesis_batch_of",
  "hypothesis_counters",
  "hypothesis_frozen",
  "hypothesis_has",
  "hypothesis_latest",
  "nomination_rule",
  "normal_quantile",
  "record_hypothesis_batch_evidence",
  "record_hypothesis_decision_evidence",
  "record_hypothesis_evidence",
  "require_data",
  "result_estimate",
  "result_lower80",
  "result_p_value",
  "stage_units",
  "utc_today",
] as const;

/** A state of the protected functions that Phase B may score in. */
export type ProtectedState = "0019" | "0020";

/** The fingerprints at the baseline (895d782), as migrations 0019 and 0020 left them. */
const BASELINE_0020: Readonly<Record<string, string>> = {
  "bh_discoveries(items jsonb, q double precision)":
    "217fe53efe065d598077325d6b16d1fb26e4904602afe6b750f78e5589d4b504",
  "canonical_claim_text(claim jsonb)":
    "86dd563e8e0a9a585f1562a86fb5a2e036b9ab00f91f6cb92c95190d48a5e155",
  "check_hypothesis()": "52a4eeefddd4f12be49da202e2d6dab2c8b072db43f666e8086ba40a5064ee02",
  "check_hypothesis_batch()": "acf740d8a5cc63e71e155548aeb97f656cc9f123ec34b99086b7a0d2cdcfbba2",
  "check_hypothesis_batch_decided()":
    "aedd0254f1d68b6e51774de61b5a6ffb263c79250b26920291845f7161ac8292",
  "check_hypothesis_decision()": "27a75ead98a89b0b9fe958e450ae0c47906373b244c72f5e3ca08543eeb07ddd",
  "check_hypothesis_experiment()":
    "f5b2a1580c85ae6846441db681d692517d6dc023749848bfac5d0bd6f263c3a9",
  "check_hypothesis_member(member mandate_members, mandate research_mandates)":
    "cd9b35acd7d24d1fa61f71eb42c7f1b665defd9c4b0449a4a42871e321df9ced",
  "check_hypothesis_result()": "1be0aa198b9bb441af58c79866ce85fa45573c10cd75e9af209bc57e657ff451",
  "claim_confirmation_window()": "64dc626347054707fd42e095e6a25422ee4ebb76602d82b4cdc69a315258a235",
  "claim_in_slice(claim jsonb, content jsonb)":
    "ec58a27c064cfba36c868d0015373b46fefda5084409cff566802a8eeef158f5",
  "claim_patterns(p_family text, p_claim jsonb)":
    "6a923e55b2997dfdd8635639694a7708d948fa734ffba81a6c9b45423620677b",
  "claim_result(p_mandate uuid, p_hypothesis uuid, p_stage text, p_experiments uuid[])":
    "de3b3a02bf6f708023546e8b3e61eba88a9549004c772b47e0f9afd1ca64da2b",
  "claim_results(p_mandate uuid, p_stage text, p_experiments uuid[])":
    "33ce017e9886a4b65a75f5f0b5b80669af5f16473fe18233f9d2a756588de486",
  "experiment_held(p_experiment uuid)":
    "09e00cee46c55e02b7979ec74dccff29cd0ce4edfa46427145ac6356dfacef25",
  "forward_minimum_lots(family text, p0 double precision, p1 double precision, effect jsonb, alpha double precision, power double precision, design_effect double precision, floor_lots integer)":
    "774c3a9ebc85a6cf906ec44f3dc61c93f5f7a57036fef755597f907abd7576d4",
  "forward_rest_known(power jsonb)":
    "f7a8f599196902d4f48330abe8f8e0e90973e02c597d6d53a52733d39a1756a2",
  "forward_selection(p_candidates jsonb, p_k integer, p_distinct boolean)":
    "d45bdbc74cbafd6d534a6d88b9fcead116f7fad27324b743649a0fcd6d0de107",
  "freeze_nominations(p_mandate uuid)":
    "0388f08474ceab58ec866612023bdccdfb05acac1eb8394089f57242836c69ef",
  "held_result(p_experiment uuid, p_unit integer)":
    "d1485a9dedd56e3981cc1877a59b802a5f5a9fcc6a1f46884259aedb425d0d51",
  "holm_rejections(items jsonb, alpha double precision)":
    "9d9ccb2eb11d7b703c48778c51370a647c8070cb1aa1987ee41bf5e5ca7e766c",
  "hypothesis_batch_of(p_mandate uuid, p_kind text)":
    "3057d05316c30d386d1851cf670676df8b8af1790ec8575ccdb2d9137a5e871a",
  "hypothesis_counters(p_mandate uuid)":
    "5685e899c0c213b60d92366148b78d49d3822d51aede62546d1eb0cb2ba4e657",
  "hypothesis_frozen(p_mandate uuid)":
    "6441c442e8a1d52d929a033eba45706967ad1b496cd97eb661e76dabd2453779",
  "hypothesis_has(p_hypothesis uuid, p_kind text)":
    "ceeb0b4f26aa04e16d07f11cbec9c09429fcef31f224d656c1d286ea105cd7b6",
  "hypothesis_latest(p_hypothesis uuid)":
    "1b84335b6b1e6e539080c1306ee2bf528621a00e998ed12efe0ef37afdd722a6",
  "nomination_rule(p_mandate uuid, p_family text, p_count integer)":
    "092ad4169bbe20c9c98bd2d883b4c883fedf4b16e1338c67a207c18b54568d47",
  "normal_quantile(p double precision)":
    "4239921ff814633c0a97eff88dc23951ec3a3b0cc00abf5662e17f9bb381ea19",
  "record_hypothesis_batch_evidence()":
    "fddddbe72082b8751024034e5eb4e7387f7af127fc7c935eb7b00b29d5cb8f88",
  "record_hypothesis_decision_evidence()":
    "475fe93c7a731aaedb2013a81583e09d1b0508aeaee5fb4039ba36e2b7242747",
  "record_hypothesis_evidence()":
    "b9ace2abf92184354241e38c558e76923fba7cb6be7481ee0ae776a2c9d88ad4",
  "require_data(ref jsonb, p_mandate uuid, p_windows text[], p_source text)":
    "163dea61142f5212300bebcd0ef2ea276425363f17b5e24733252bf6c8451778",
  "result_estimate(result jsonb, family text)":
    "478e605fd32682eaae8f20a39201ec9838704fa5f7d548995458f90cf58f201b",
  "result_lower80(result jsonb, family text)":
    "29c8cfea4bb22abc419e237aa8f669721a3f9c7bd5a1c1aeaf46ab9336b890a9",
  "result_p_value(result jsonb, family text)":
    "eaba54d8c3337107598f89c493db77e5cbdf8a23a8423c3c62c92882ca82dafd",
  "stage_units(p_mandate uuid, p_stages text[])":
    "2bd6810ab3dcca329a94c9b825094d3a84e7f1f29815f1465483bc975e1157fc",
  "trigger execution_results_check_hypothesis on execution_results":
    "4a63bae5f6819ed4298e1be2712e13a20b88c4e97d5e883804e99cd2b506574f",
  "trigger experiments_check_research_hypothesis on experiments":
    "213bcea3e2bcf2f74f2f4304f6025d854eaff5238ac474500042422c63f9e004",
  "trigger hypotheses_check on hypotheses":
    "a63009f8250e176aa1ac5cac60180aecf423724361231bddbbe60cc52503e5aa",
  "trigger hypotheses_evidence on hypotheses":
    "2751e697e1f8ce555caa5484517c8cab8f56b6cd49e8889e5d7683a3925bcc4a",
  "trigger hypothesis_batches_check on hypothesis_batches":
    "4b6175e12867d185cbff6a315cb9a1fc31e151a7bfffbbd38efd9e613f8206f9",
  "trigger hypothesis_batches_decided on hypothesis_batches":
    "ea5af4f8dfa6a6b7ae180a972a16200df6934eb2fdeb78dfa07439d8433b195b",
  "trigger hypothesis_batches_evidence on hypothesis_batches":
    "bac326b4ce0ab33c573bbbe496313c0c5466c83b721655a043ea2eb1a2acf71a",
  "trigger hypothesis_decisions_check on hypothesis_decisions":
    "111a9ad05a487f293127b7292b2b39697097d1c7903624dfcadfd812dc57a658",
  "trigger hypothesis_decisions_evidence on hypothesis_decisions":
    "f9915a948ec46873b853220d71295eb11609d0859d9c8f6c51121f7f4c7aed14",
  "trigger research_mandates_claim_window on research_mandates":
    "9d6d586068c6a4cec6454e5a4bca937920db242e6d24f51cfd45bfd741886b82",
  "utc_today()": "067997a37c8f6dc2f76896d63dd2b99103a87f040bd7141177870f0ed81c685a",
};

/** What 0020 added: Phase A's ledger, recorded under 0019 alone, has none of them. */
const ADDED_BY_0020 = [
  "claim_patterns(p_family text, p_claim jsonb)",
  "forward_rest_known(power jsonb)",
  "forward_selection(p_candidates jsonb, p_k integer, p_distinct boolean)",
] as const;

/** Their fingerprints at the baseline, by state: 0019 and 0020 applied, or 0019 alone. */
export const PROTECTED_BASELINES: Readonly<
  Record<ProtectedState, Readonly<Record<string, string>>>
> = {
  "0020": BASELINE_0020,
  // 0020 replaced one function's registration branch, and left its forward-scoring branch as is.
  "0019": {
    ...Object.fromEntries(
      Object.entries(BASELINE_0020).filter(
        ([name]) => !(ADDED_BY_0020 as readonly string[]).includes(name),
      ),
    ),
    "check_hypothesis_batch()": "fea86f669af3a19fa5cb1a9215aa8073f2f1fada2431fab0130c9f2eb04c3bfe",
  },
};

/** Each protected function's and trigger's fingerprint in a database, by name. */
export async function protectedFingerprints(database: Executor): Promise<Record<string, string>> {
  const names = `{${PROTECTED_FUNCTIONS.join(",")}}`;
  const functions = await database.execute<{ name: string; fingerprint: string }>(
    sql`select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as name,
               encode(sha256(convert_to(concat_ws(E'\\n',
                 pg_get_function_result(p.oid), p.provolatile::text, p.prosecdef::text,
                 coalesce(array_to_string(p.proconfig, ','), ''), l.lanname, p.prosrc), 'UTF8')), 'hex') as fingerprint
          from pg_catalog.pg_proc p
          join pg_catalog.pg_namespace n on n.oid = p.pronamespace
          join pg_catalog.pg_language l on l.oid = p.prolang
         where n.nspname = 'public' and p.proname = any (${names}::text[])
         order by 1`,
  );
  const triggers = await database.execute<{ name: string; fingerprint: string }>(
    sql`select 'trigger ' || t.tgname || ' on ' || c.relname as name,
               encode(sha256(convert_to(pg_get_triggerdef(t.oid), 'UTF8')), 'hex') as fingerprint
          from pg_catalog.pg_trigger t
          join pg_catalog.pg_class c on c.oid = t.tgrelid
          join pg_catalog.pg_proc p on p.oid = t.tgfoid
         where not t.tgisinternal and p.proname = any (${names}::text[])
         order by 1`,
  );
  return Object.fromEntries(
    [...functions.rows, ...triggers.rows].map((row) => [row.name, row.fingerprint]),
  );
}

/** The baseline state a database's protected functions are in, or what differs from the nearest. */
export function protectedState(
  fingerprints: Readonly<Record<string, string>>,
): { readonly state: ProtectedState } | { readonly state: null; readonly differing: string[] } {
  const differences = (state: ProtectedState): string[] => {
    const expected = PROTECTED_BASELINES[state];
    return [...new Set([...Object.keys(expected), ...Object.keys(fingerprints)])]
      .filter((name) => expected[name] !== fingerprints[name])
      .sort();
  };
  const candidates = (["0020", "0019"] as const).map((state) => ({
    state,
    differing: differences(state),
  }));
  const exact = candidates.find((candidate) => candidate.differing.length === 0);
  if (exact !== undefined) {
    return { state: exact.state };
  }
  const nearest = [...candidates].sort((a, b) => a.differing.length - b.differing.length)[0];
  return { state: null, differing: nearest?.differing ?? [] };
}
