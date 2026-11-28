"""Writes M2's cell-12 experiment specification (research/m2/cell12/specification.json).

Reads, and never writes, the frozen R1 bundle: it checks outputs/r1_results.csv
against the bundle's manifest, copies cell 12's 287 rows (lines 3159 to 3445)
as the comparison's reference rows, and adds the predeclared comparison rule
(research/m2/cell12/RULE.md). Run from the repository root:

    python3 -I -B research/m2/tools/cell12_specification.py

It refuses to overwrite an existing specification.
"""

import csv
import hashlib
import json
import math
import os
import sys

BUNDLE = "research/frozen/recalibration-r1-r2"
RESULTS = "outputs/r1_results.csv"
MANIFEST_SHA256 = "4a61bb89f6880eb6a89b05565917070d029bf4e4da74dabb37a57104196b6f77"
FIRST_LINE, LAST_LINE = 3159, 3445
CELL = ["12", "base", "200", "0.15", "cohort", "RP0", "PS0", "uniform", "400"]
OUT = "research/m2/cell12/specification.json"


def sha256(path):
    with open(path, "rb") as handle:
        return hashlib.sha256(handle.read()).hexdigest()


def main():
    if os.path.exists(OUT):
        sys.exit(f"{OUT} exists: a specification is never replaced")
    manifest = os.path.join(BUNDLE, "MANIFEST.sha256")
    if sha256(manifest) != MANIFEST_SHA256:
        sys.exit("the frozen bundle's manifest differs from its recorded hash")
    with open(manifest, encoding="utf-8") as handle:
        entries = dict(reversed(line.split()) for line in handle if line.strip())
    results_path = os.path.join(BUNDLE, RESULTS)
    results_sha256 = sha256(results_path)
    if entries.get("./" + RESULTS) != results_sha256:
        sys.exit("the frozen results file differs from the manifest")
    with open(results_path, encoding="utf-8", newline="") as handle:
        lines = list(csv.reader(handle))
    header, rows = lines[0], lines[FIRST_LINE - 1 : LAST_LINE]
    if header[:13] != ["cell", "variant", "N", "prevalence", "arrivals", "repin", "paper", "sr_dist", "runs", "procedure", "metric", "value", "se"]:
        sys.exit("the frozen results file has another header")
    if len(rows) != 287 or any(row[:9] != CELL for row in rows):
        sys.exit("lines 3159 to 3445 are not exactly cell 12's rows")
    if lines[FIRST_LINE - 2][0] == "12" or lines[LAST_LINE][0] == "12":
        sys.exit("cell 12 has rows outside lines 3159 to 3445")

    def number(text):
        value = float(text)
        return None if math.isnan(value) else value

    reference = [
        {"procedure": row[9], "metric": row[10], "value": float(row[11]), "se": number(row[12])}
        for row in rows
    ]
    if any(row["value"] is None or not math.isfinite(row["value"]) for row in reference):
        sys.exit("a reference value is not finite")
    specification = {
        "methodology": "r1-cohort-v1",
        "engineVersion": "ecosystem-engine-2",
        "purpose": "engineering",
        "seedNamespace": "m2/cell12/v1",
        "runs": 400,
        "population": {
            "source": "drawn",
            "size": 200,
            "prevalence": 0.15,
            "sharpeDistribution": "uniform",
        },
        "evaluation": {
            "procedure": "r1-cell-comparison-v1",
            "reference": {
                "path": f"{BUNDLE}/{RESULTS}",
                "sha256": results_sha256,
                "lines": f"{FIRST_LINE}-{LAST_LINE}",
                "rows": reference,
            },
            "rule": {
                "id": "r1-cell-comparison-v1",
                "familywiseAlpha": 0.01,
                "bootstrapResamples": 1000,
                "bootstrapSeed": "m2/cell12/v1/bootstrap",
                "minimumReferenceSe": 1e-7,
            },
        },
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "x", encoding="utf-8") as handle:
        json.dump(specification, handle, indent=2)
        handle.write("\n")
    print(f"wrote {OUT}: {len(reference)} reference rows from {results_path} ({results_sha256})")


main()
