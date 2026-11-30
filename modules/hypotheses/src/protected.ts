import type { Database, DatabaseTransaction } from "@ecosystem/database";
import { sql } from "drizzle-orm";

// M5 Phase B's scoring path in the database (V19): every trigger on the v1
// tables and on the shared tables its research and scoring write through
// (with whether it is enabled), every function those triggers and the v1
// functions below reach, followed through their bodies, and the v1 tables'
// privileges and row security, fingerprinted by what decides their behaviour
// (protectedFingerprints), not by how PostgreSQL prints them. Two states are
// Phase B's: as migrations 0019 and 0020 left them (the code at 895d782), and
// as 0019 alone left them (Phase A's ledger, recorded under 0019; 0020 leaves
// its forward-scoring branch as 0019 has it). Any other state is a change to
// the scoring path, and an owner decision.
//
// This includes the shared functions that dispatch on a mandate's kind
// (check_hypothesis_mandate, check_platform_experiment, reserve_research_slugs,
// check_provider_call, check_mandate_member, check_mandate_event), which M6
// must extend: a replacement keeps their v1 branch as it is, shown by a test,
// and changes this baseline in the same commit (docs/M6_SPECIFICATION.md).
// A function the baseline does not name may be added; a trigger may not.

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

/** The fingerprints at the baseline (895d782), as migrations 0019 and 0020 left them (protectedFingerprints). */
const BASELINE_0020: Readonly<Record<string, string>> = {
  "append_evidence(p_kind text, p_experiment uuid, p_attempt uuid, p_payload text)":
    "1d3aff54dd83a8d06e1600665bc975c818eab6541b4d61655d1d6bc255b6520e",
  "bh_discoveries(items jsonb, q double precision)":
    "b882d55417de88c7be655fa88fccf1d533900401ab7506d46d052f9bb2264fd8",
  "canonical_claim_text(claim jsonb)":
    "be96a81ed5b33b81b7bd8cdd092cc389a2f5cf6f9118769f9fc90aaaa6678d72",
  "check_attempt_result()": "a8a8e3c5469213e0e8a26cc47807bc41684af2e154607f05f31e561a050c589d",
  "check_hypothesis()": "eaf515d0a27697d29e6f3d2fd8921e5df02efef03f9ff8ddf77e22b1d3ef0a64",
  "check_hypothesis_batch()": "177ce7ea329a1fcf2bd087fb4c8fc32d6735d0a4b062a71c686f272207c297db",
  "check_hypothesis_batch_decided()":
    "387345db6645ec5a03445dfcbf5d2c8991ceabe3bb658e9d693fef46090d1341",
  "check_hypothesis_decision()": "ba047c0ef0a3450e274b4f99a957c74004850908b25d21d46c92674f5cc18689",
  "check_hypothesis_experiment()":
    "e3e485d0dda79dca821896607fee2ba667df9867a31222a2d8f94e3109af7032",
  "check_hypothesis_mandate()": "b413c03e41e87fb912f48da52e38d1dbfd1213dcb935a5540bbe77e2f0d2658f",
  "check_hypothesis_member(member mandate_members, mandate research_mandates)":
    "b155732e886d781585927e9275b3ad26ac3bfcfb89d274109c72cdc1fa63ae73",
  "check_hypothesis_result()": "7bf1433f33f721a9d3ee0323d9fba588182bd7cc988e8c0e25f01fdc3235adb4",
  "check_mandate_event()": "3230d2fc0fedd434e620be749cdbd029a02adcf86bb8a2f42b015b29090458ba",
  "check_mandate_member()": "653e5ef8ee2e822f53bd90cbfd5b68a2efbd8b4fa9b26ff7ace6251c94c1a6b1",
  "check_platform_experiment()": "d18db4d67f6fff802fe94dcf19e5324d6017d577a3358ab77fae0a3eb1cce347",
  "check_provider_call()": "46d7db19f406172418cf4f0925934e8c8fec1f9d83776ef1231dd9765c20531b",
  "check_research_experiment()": "bfce5c6ca151e004a28ff09e814bac457c3db6a7051aeb51ed74ac5c518bf75d",
  "check_research_mandate()": "e4cdf9777a78de5691f6f2324d80bbd7f0478799fc569f48f3aa4555dec85558",
  "claim_confirmation_window()": "d9e95f638e2e6a3dd88413b5a4c7407da3d7140cc6971af394534f469a1ddcf8",
  "claim_in_slice(claim jsonb, content jsonb)":
    "40d7936f0b2c2da3e7927843a79934579948eff703f2acb0abf6fd486f0d1c10",
  "claim_patterns(p_family text, p_claim jsonb)":
    "dfbd2dba45ca5a5f1d2453c5513238101d2689f05f2a5f50832073822620c4e6",
  "claim_result(p_mandate uuid, p_hypothesis uuid, p_stage text, p_experiments uuid[])":
    "299b690a9f97876c2ff3928bc0185f9a43443b1169d469e2bdcf54c88c532474",
  "claim_results(p_mandate uuid, p_stage text, p_experiments uuid[])":
    "a258b9027f9c22a7c5c599a1db6dca21e870ffcb83da187563fb4cc7430332cf",
  "enforce_append_only()": "5e58a5d70952a439a2ea203b687bf06517f829e2952afd5449b78c3a0ae03fb9",
  "enforce_attempt_integrity()": "3fe988ba6f853cc33dd9a8fb359710ba45853c71aeb9c7d6285a271d1a5538e3",
  "enforce_job_integrity()": "4b678ca7d90e1599f5c62c37360a7c0e6b2f88bbe899272892464262db1a6810",
  "enforce_job_transition()": "8c88efb20d9907a4e5592e0506dcd569dd7ae6b75063fbfb276e394690c29e58",
  "enforce_result_provenance()": "355f8294d3c3c62371ff12b4eb2cb3d2bd2310c2354f7c6382255a87e3981cca",
  "experiment_held(p_experiment uuid)":
    "9831250c863dd671f88c566eae028b860b73af87cb7b7a85d7c9a7911f7efa63",
  "forward_minimum_lots(family text, p0 double precision, p1 double precision, effect jsonb, alpha double precision, power double precision, design_effect double precision, floor_lots integer)":
    "f45324e747c82b0f89c5323e297912568608b1edf78c20c1494c2e1bf7c8feab",
  "forward_rest_known(power jsonb)":
    "5ef81911980266b1ebe6d3235adb18772f3d1c55773ff9ca210e8775074f680f",
  "forward_selection(p_candidates jsonb, p_k integer, p_distinct boolean)":
    "380c25adf1265752d6d9e1cd2a29fa0e231e2643d360467d494ad9b4973526fe",
  "freeze_nominations(p_mandate uuid)":
    "35ae8ad9c5836d8473e1992d7eee8500409b34346c42a90d1e0caf95ecfce51a",
  "has_exact_keys(obj jsonb, keys text[])":
    "33c1886fe8990c578d98a37f007e51b271aee4a992d4e52f44aba19d603d4569",
  "held_result(p_experiment uuid, p_unit integer)":
    "48aa84cb9ca02dc27a63fed6a3323f9dc8530cd6a6727cb3c1a0e75eb6d940e0",
  "holm_rejections(items jsonb, alpha double precision)":
    "73d20e3458b39b8de27c49b7bc8a827b1f87fa612d9e8cb8ffa6e1b4e4cfcfd8",
  "hypothesis_batch_of(p_mandate uuid, p_kind text)":
    "7c56d330d1c8927f7776d210ad640382251c7715ae014aa2241554ecb39d7612",
  "hypothesis_counters(p_mandate uuid)":
    "8678941122c07e030711e46c2f2fb772b9680f8cd7fa50a56f71b083f6605902",
  "hypothesis_frozen(p_mandate uuid)":
    "f56a11a66816575b06b303febf2b85d196c685bfa632b9ad7d5f0c08331dd0b0",
  "hypothesis_has(p_hypothesis uuid, p_kind text)":
    "7c3dd988b34d2158ca52cb856a3d24dfc2359e7400dab4707ff333eb711d58ce",
  "hypothesis_latest(p_hypothesis uuid)":
    "a1b4aa6f88a8e57354d2440fc187be3460d1537bb7173c6e85eb939e437ab886",
  "is_evaluator_login()": "9f947701a66d6c4edfc81482d52ff9196b18a5e04e803c8a5a84f601cfb4eaf8",
  "is_table_owner()": "d848118799e5aad9d4198ca6931c68d9b1b6fef11156894f0db297edae5522fc",
  "mandate_in_force(mandate research_mandates)":
    "28c260063fa1d2c857aad17cba7d170f08074c8154f4fbdc770945b4d99bc00e",
  "member_contradicted(member_id uuid)":
    "953c2aa98309e5ed4418dba5dbeb3789a4378e9fef03807b305686dfa6f7dc22",
  "member_decision(member_id uuid)":
    "02e5d296a9462544668cc3e25a6ce7eba4b5ced31f4d8e48e252a5300c9094da",
  "nomination_rule(p_mandate uuid, p_family text, p_count integer)":
    "5f5463e529759b4a8055fc41702637bcc795dc2b9ba09eff6baf298d6068b56c",
  "normal_quantile(p double precision)":
    "2de168589224137ba2c76821a471afcada702231826a1ac3a8e384534ce7b52d",
  "pin_matches_registry(pin jsonb)":
    "9089109a4416489f4965eefd72eab02d8781fa92d1d2a617b399baea73958924",
  "record_attempt_evidence()": "5c5e4a1845b7817a101120e3b14c3fc31c14a29c346eb4f2eb75cde9a3548cbd",
  "record_call_evidence()": "5f1e022c6581fcd9c95742617a34cb571627efd6cbeee638f74caefbd2af9f5a",
  "record_experiment_evidence()":
    "b5682f3432e9282a43238a26b0c446ac20602ad6f87641f45d5e97725535c2fe",
  "record_hypothesis_batch_evidence()":
    "4f9729078c89cb8d0852fe02b9fcbc998bf16d69ff727b11a958544156bba612",
  "record_hypothesis_decision_evidence()":
    "644c357d88b7b46cd06e0c2a25dc14796fbdf6c68a4e10d499b5e8a04bde73b7",
  "record_hypothesis_evidence()":
    "ec2406a6d3abd8d6425979cefd89e680b9948040f287dd07a2ec11cf6f00ea8a",
  "record_job_evidence()": "beaaa3460d7956b8116b10148dd2b5c9410108e9743c2adce91cf877fb77ee87",
  "record_mandate_evidence()": "0ecb2f3913e44ae612fe217c3acca97ed53baf2590ef19a91f7c451cef187283",
  "record_member_evidence()": "b4a4725cee2228abcb597d655ff900064cccb76ee2b3b13a28b7093f85d37d77",
  "record_selection_evidence()": "bd45f7233ef28434ab43fdc71da409b4b47312e23d1430d286b88091909e2415",
  "require_current_snapshot()": "c62c58b5f2cb0da319fb7fa74c80c41acb7ad46561652ce3039fa544ee9bdced",
  "require_data(ref jsonb, p_mandate uuid, p_windows text[], p_source text)":
    "5512d24d67b4e106814039966b47b84ab58a0af85b326dfee4418004276b33a2",
  "reserve_research_slugs()": "da0a8acd0f7c1024342b1afd44a62e780774971791ae316487b6176fd29f8eb7",
  "result_estimate(result jsonb, family text)":
    "68129616cbc4916bd6f636eba6cea2248f982198e5311bafe8f81fa43b0c9da8",
  "result_lower80(result jsonb, family text)":
    "2a5c0e677113fd3e0bed605f2738c8247cdddc26298093ec1e949e219ec46fd9",
  "result_p_value(result jsonb, family text)":
    "1b7195d220d78146cfcc41450d26ec71bfc5fd4fe7e4e1e47057d23957e18c12",
  "stage_units(p_mandate uuid, p_stages text[])":
    "1f6eb34a7656a1dfd9681d5ce7baae4170d443550a77ff816e2d865cb4833c82",
  "stamp_server_values()": "efd4b59b8640cfbff5cef66de45130e918f1394eb291ab89196e67b2f85998f9",
  "table confirmation_windows": "d96cad2c09cd21bd839beec1ebd2afed61489817547c18b774552bb7660402a7",
  "table hypotheses": "ed734e11ce3c0bc0aa9480a69ab7a9a7b6b13efe3598215a1d903c8c16066a8e",
  "table hypothesis_batches": "0e52e028735b799b3622565f91e4e3dabf84a72eb0ecf382187d37d022ff84c9",
  "table hypothesis_decisions": "0e52e028735b799b3622565f91e4e3dabf84a72eb0ecf382187d37d022ff84c9",
  "trigger confirmation_windows_append_only on confirmation_windows":
    "102e2b82310488c94a22c7cc21079b6da2456b67a9acbc6778cf4b7dc8450c12",
  "trigger confirmation_windows_append_only_truncate on confirmation_windows":
    "1edf8498917866ae61f86fc701a949eca8bd2faa14ccea0cdccf345ed08778d4",
  "trigger evidence_records_append_only on evidence_records":
    "2c697977b75c29cf810c2f2003dfdb0d954dfcd901de40c2504f365dec286497",
  "trigger evidence_records_append_only_truncate on evidence_records":
    "2de45caadaaccfa5f377094d79253d4ee6ee62d6bc15fe70fd6662a9adfbb93b",
  "trigger execution_attempts_evidence on execution_attempts":
    "7b69701d090624b1445b1eda37e4c57ac7cfcda30c3f05b7e5554db258e14b63",
  "trigger execution_attempts_integrity on execution_attempts":
    "c70863294b8050c74c883ec070e215859aba89be54595fafd54f5797b9cc84c9",
  "trigger execution_attempts_integrity_truncate on execution_attempts":
    "d4e64010ea356ccb1775ae4c43537d40f268431052da3d83e7246e8e9404805a",
  "trigger execution_attempts_result_recorded on execution_attempts":
    "49c678667b2184e110c3ff04e881bc8fe34a62fa06c459c980417d2ac65bc6ad",
  "trigger execution_jobs_evidence on execution_jobs":
    "47260da37402309ad406c111545708d5a88db1920844c465c8979faf02952d1b",
  "trigger execution_jobs_integrity on execution_jobs":
    "c90e262a4574e1266ab203a2c249b4a373e52c0324c108e570fdcff29a0a773d",
  "trigger execution_jobs_no_delete on execution_jobs":
    "872edd3f5cccccda3d256942489bbc611639eda6c1f5414fc722669dbffc4759",
  "trigger execution_jobs_no_truncate on execution_jobs":
    "0ad1959ed46bec511db62613838264597a3139834a21e8f50970e5e38d94ad29",
  "trigger execution_jobs_server_values on execution_jobs":
    "663a4d484d7ae993df2e1c5e0f5e402b6fabb4d641ec99af809af0d56ee5d7be",
  "trigger execution_jobs_transition on execution_jobs":
    "f2cbded772438f4d51143f45b93bb6e4f811599a231e31edf440f7b233857cef",
  "trigger execution_results_append_only on execution_results":
    "137c84e83de6e6fe568c22eebfa4e0ac0c8d0c6409d86be1ee8d34fd69dd4212",
  "trigger execution_results_append_only_truncate on execution_results":
    "db90b3578173af1ecffe70ae852a72e072eb3c063c8644297352346dc19ac3fe",
  "trigger execution_results_check_hypothesis on execution_results":
    "c081c949e3294118b88b15defc84aeee2635a8d040e3e9048ef160de7fc0a1d3",
  "trigger execution_results_provenance on execution_results":
    "6f4a636e1c7d99d8b2ba3369c76f96985936c3d8a1ef0b97a1b47d7eeb15e4a1",
  "trigger experiments_append_only on experiments":
    "d32d4394a10730483e27323913590502000bc3dd5c1110c9a52c6e4ee86cef0d",
  "trigger experiments_append_only_truncate on experiments":
    "a23e83e77e092b693dfeedb7121b4e7b1829512ccaed40141395abee5b9cf442",
  "trigger experiments_check_platform on experiments":
    "737ee58864ca38aaa84f281fb57c4d150be5c7f5cb1006e90154df8a384c8d2a",
  "trigger experiments_check_research on experiments":
    "85f60d6147145643c886d58060124294f2c8f500ac207c70042bf9756ec059ab",
  "trigger experiments_check_research_hypothesis on experiments":
    "f6d62287c3558512101956d578fbf63558284233b89eabee09218d910b87c01a",
  "trigger experiments_evidence on experiments":
    "19f430b44de8f5cfbb8fc13709ebee62d14741465d86bbd1deb01cf6dfab0b41",
  "trigger experiments_reserve_research_slugs on experiments":
    "04c5f396669d4af6dd1187324de303402565bfa2a2af68f21faa819b4cd4cfa8",
  "trigger experiments_server_values on experiments":
    "0b327a9c7fc5d066338a2a1db61d60ada5949ed182314e643c20b3f056a4484b",
  "trigger hypotheses_append_only on hypotheses":
    "9161520afc6188d24feb69c50416d7c4dd2e6a5e364c91a91b6933f858b7c22b",
  "trigger hypotheses_append_only_truncate on hypotheses":
    "dca9ca5a02b4cae815a19e33056ec729035ded092fa447cadae0fcbfe960202d",
  "trigger hypotheses_check on hypotheses":
    "4252001fe4b290b5acaec351c15b8c7fa6c4434fb0fdb2458e715249e1107d3a",
  "trigger hypotheses_evidence on hypotheses":
    "225c70cdb86a09f500d963181f1c17e6133a605a99f64d87cf2d9e3fd2d7ea2d",
  "trigger hypothesis_batches_append_only on hypothesis_batches":
    "bc54293d535f2c7c9e7692ac1c156d810126845d3c4642dc59f06f1fdf66071e",
  "trigger hypothesis_batches_append_only_truncate on hypothesis_batches":
    "a0f5272ab17a37dc9303c68cb9e70353b32648346ba7c3a3c73ff16d31928e58",
  "trigger hypothesis_batches_check on hypothesis_batches":
    "0c270e92b2bdbb462c2b1085a853d2bacf11c49282a9ed5f8e7f5c9baa17054e",
  "trigger hypothesis_batches_decided on hypothesis_batches":
    "0be0689f955b28fbc160b1d43cc65c5149f0b048d4317db14e9ff17dbb2c5f44",
  "trigger hypothesis_batches_evidence on hypothesis_batches":
    "c4ed1cd7d00543f00930adc838ae478dcf37025d0f42685bb6bc8669522dd4a7",
  "trigger hypothesis_decisions_append_only on hypothesis_decisions":
    "a520dbe6e56ca896f1d88b9e9db022a0e7eb9cbd8cdbc5c8a4b9413c0a83da77",
  "trigger hypothesis_decisions_append_only_truncate on hypothesis_decisions":
    "5c0136b40118e9f9be4526a2e86703ab470cf4361eca90e8f866ba9bc7b1f89c",
  "trigger hypothesis_decisions_check on hypothesis_decisions":
    "2cdfab9d3f2745149635c0c6ce19e0e8c1e631e39d0cea20138ad9d0b6653df7",
  "trigger hypothesis_decisions_evidence on hypothesis_decisions":
    "8ab9bd61abffcbde11d00823f52004631636dc960e907c37200766c89b742a87",
  "trigger mandate_events_append_only on mandate_events":
    "eeaf40cc480c91c5a8d40dc94ad16e47459b7795f8d490f83f92f22bd3091f52",
  "trigger mandate_events_append_only_truncate on mandate_events":
    "0d3bc5f00d494ec7933a83f864cb3a2b157b2a045eaf3d96f1789ec5c4988548",
  "trigger mandate_events_check on mandate_events":
    "7c6317bd9921dddc326a44e240de78dd12b3cf57413961159facd7ac3aaed5cc",
  "trigger mandate_events_evidence on mandate_events":
    "77c216c45393792be7046e6e490595e3a526a6e1a4797fc0d20e949d7f128b72",
  "trigger mandate_members_append_only on mandate_members":
    "f029018b99897c673350787f1f3c92775ccbd60db9dbf5a1f7edcb143470f2e3",
  "trigger mandate_members_append_only_truncate on mandate_members":
    "9dcbbc96791813559ba110decab552c99c12f40304861d8e9c95b2716f7589f2",
  "trigger mandate_members_check on mandate_members":
    "c5c1d7bb042b103b6369d4b7b18be26c39bc134ed84270d7e603d10ca7c7f25c",
  "trigger mandate_members_evidence on mandate_members":
    "e71e682140d5660b2e064efdb89d3909ede2b7f7ab81c7b368f328ea830245d9",
  "trigger provider_calls_check on provider_calls":
    "a5cee3a592d4784e35a27be3c7c471ddd0d7bca65d4f4afb53720e53fec5fe97",
  "trigger provider_calls_check_truncate on provider_calls":
    "9d92ffbe601d3016eed05aa80beaacdea85bb1ec81bf619d6b9fca197ec241a5",
  "trigger provider_calls_evidence on provider_calls":
    "81048401c7d8869535c73aeef6fdb73a70d55a5cd73cad8529c544249ba2333c",
  "trigger research_ledger_append_only on research_ledger":
    "2ef46c166dfe6d9c831592c529c6acbb24f01a6eacfc19179bad00627add4d46",
  "trigger research_ledger_append_only_truncate on research_ledger":
    "24be12d120e9a096d451a8c164615106512bb07c4a666d25f024df28bccf25aa",
  "trigger research_mandates_check on research_mandates":
    "e360a4da796526392c3bc48c8cd59d53868f0b81dd9a33e8f3f5e287b5f1c7cf",
  "trigger research_mandates_check_hypothesis on research_mandates":
    "831580442fef4e8a67db299f0d0e45b094ed8cca27bcd659a74549d95ed7a6c2",
  "trigger research_mandates_check_truncate on research_mandates":
    "218f65a3344708995bbb27d9e3bf70b5f3952f0bcf30efe89aea2002239a3132",
  "trigger research_mandates_claim_window on research_mandates":
    "9190070214d5a7c1a351206bf655fb2c0c6019987e317e12e613443766034c2d",
  "trigger research_mandates_evidence on research_mandates":
    "5d504e443199fd8539556921e61a086424300de7eb7c844e0bc000afc6409438",
  "utc_today()": "a0676e8570a8b00b3c22f6ec928fc16899d7e863b96c87fbff49c4c7184484ea",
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
  // 0020 replaced two functions' registration checks, and left the forward-scoring branch as is.
  "0019": {
    ...Object.fromEntries(
      Object.entries(BASELINE_0020).filter(
        ([name]) => !(ADDED_BY_0020 as readonly string[]).includes(name),
      ),
    ),
    "check_hypothesis_batch()": "76e08cbadddec2f9de2209d94efaee9635d18edbaabd6bd0279cc39df329303b",
    "check_hypothesis_mandate()":
      "0685b31bad5de543cbb053c7b06ffce11c00f61a3165667302c50a257fb18770",
  },
};

/** The tables that exist only for procurement hypothesis research (v1). */
export const V1_TABLES = [
  "confirmation_windows",
  "hypotheses",
  "hypothesis_batches",
  "hypothesis_decisions",
] as const;

/** The shared tables Phase B's research and scoring write through. */
export const SHARED_TABLES = [
  "evidence_records",
  "execution_attempts",
  "execution_jobs",
  "execution_results",
  "experiments",
  "mandate_events",
  "mandate_members",
  "provider_calls",
  "research_ledger",
  "research_mandates",
] as const;

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The fingerprints of Phase B's path in a database, by name:
 * - every trigger, and whether it is enabled, on the v1 tables and on the shared tables;
 * - every function those triggers call, the protected functions, and every public function
 *   any of them calls, followed through their bodies: body, arguments with their defaults,
 *   result, volatility, strictness, security, settings, language, whether the tables' owner
 *   owns it, and who may execute it;
 * - the v1 tables' privileges, row security and policies.
 * Role names that differ between ledgers (the owner's) are written as OWNER.
 */
export async function protectedFingerprints(database: Executor): Promise<Record<string, string>> {
  const tables = `{${[...V1_TABLES, ...SHARED_TABLES].join(",")}}`;
  const triggers = await database.execute<{ name: string; function: string; fingerprint: string }>(
    sql`select 'trigger ' || t.tgname || ' on ' || c.relname as name, p.proname as function,
               encode(sha256(convert_to(pg_get_triggerdef(t.oid) || E'\\n' || t.tgenabled::text, 'UTF8')), 'hex') as fingerprint
          from pg_catalog.pg_trigger t
          join pg_catalog.pg_class c on c.oid = t.tgrelid
          join pg_catalog.pg_proc p on p.oid = t.tgfoid
         where not t.tgisinternal and c.relnamespace = 'public'::regnamespace
           and c.relname = any (${tables}::text[])
         order by 1`,
  );
  const functions = await database.execute<{
    proname: string;
    name: string;
    source: string;
    fingerprint: string;
  }>(
    sql`select p.proname, p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as name,
               p.prosrc as source,
               encode(sha256(convert_to(concat_ws(E'\\n',
                 pg_get_function_arguments(p.oid), pg_get_function_result(p.oid),
                 p.provolatile::text, p.proisstrict::text, p.prosecdef::text,
                 coalesce(array_to_string(p.proconfig, ','), ''), l.lanname, p.prosrc,
                 (p.proowner = (select relowner from pg_catalog.pg_class where oid = 'public.hypotheses'::regclass))::text,
                 replace(coalesce(array_to_string(p.proacl, ','), ''), pg_get_userbyid(p.proowner), 'OWNER')
               ), 'UTF8')), 'hex') as fingerprint
          from pg_catalog.pg_proc p
          join pg_catalog.pg_namespace n on n.oid = p.pronamespace
          join pg_catalog.pg_language l on l.oid = p.prolang
         where n.nspname = 'public' and p.prokind = 'f'
         order by 2`,
  );
  const v1 = `{${V1_TABLES.join(",")}}`;
  const relations = await database.execute<{ name: string; fingerprint: string }>(
    sql`select 'table ' || c.relname as name,
               encode(sha256(convert_to(concat_ws(E'\\n',
                 replace(coalesce(array_to_string(c.relacl, ','), ''), pg_get_userbyid(c.relowner), 'OWNER'),
                 c.relrowsecurity::text, c.relforcerowsecurity::text,
                 coalesce((select string_agg(concat_ws(' ', pol.polname, pol.polcmd::text, pol.polpermissive::text,
                             pg_get_expr(pol.polqual, pol.polrelid), pg_get_expr(pol.polwithcheck, pol.polrelid)),
                           E'\\n' order by pol.polname)
                             from pg_catalog.pg_policy pol where pol.polrelid = c.oid), '')
               ), 'UTF8')), 'hex') as fingerprint
          from pg_catalog.pg_class c
         where c.relnamespace = 'public'::regnamespace and c.relname = any (${v1}::text[])
         order by 1`,
  );
  // The functions reached: the protected ones and the triggers', then every function their bodies call.
  const names = new Set<string>([
    ...PROTECTED_FUNCTIONS,
    ...triggers.rows.map((row) => row.function),
  ]);
  const publicNames = [...new Set(functions.rows.map((row) => row.proname))];
  const calls = new Map(
    publicNames.map((name) => [name, new RegExp(`\\b${escapeRegExp(name)}\\s*\\(`)]),
  );
  for (let grown = true; grown;) {
    grown = false;
    for (const row of functions.rows) {
      if (!names.has(row.proname)) {
        continue;
      }
      for (const [name, pattern] of calls) {
        if (!names.has(name) && pattern.test(row.source)) {
          names.add(name);
          grown = true;
        }
      }
    }
  }
  return Object.fromEntries([
    ...functions.rows
      .filter((row) => names.has(row.proname))
      .map((row) => [row.name, row.fingerprint] as const),
    ...triggers.rows.map((row) => [row.name, row.fingerprint] as const),
    ...relations.rows.map((row) => [row.name, row.fingerprint] as const),
  ]);
}

/**
 * The baseline state a database is in, or what differs from the nearest. A function the
 * baseline does not name may exist (it is reached only through a trigger or a body the
 * baseline fixes); a trigger or table entry the baseline does not name is a difference.
 */
export function protectedState(
  fingerprints: Readonly<Record<string, string>>,
): { readonly state: ProtectedState } | { readonly state: null; readonly differing: string[] } {
  const differences = (state: ProtectedState): string[] => {
    const expected = PROTECTED_BASELINES[state];
    return [...new Set([...Object.keys(expected), ...Object.keys(fingerprints)])]
      .filter(
        (name) =>
          expected[name] !== fingerprints[name] &&
          (name in expected || name.startsWith("trigger ") || name.startsWith("table ")),
      )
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
