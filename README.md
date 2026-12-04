# Ancestral Program Forge V1

This repository is the first executable vertical slice of an evidence-bound evolutionary program foundry.

V1 uses one declared operator family: a two-threshold boolean controller whose state must be retained inside the middle band. Five fixed mutation templates compete. Public extreme cases perform selection; a separate one-shot hidden gate checks middle-band memory and boundary equality.

Every child carries ordered parents, a NYX-style SHA-256 blessing, a source hash, invariants, breakpoints, a falsifier, and a deterministic lineage hash. Candidate text is receipt material; execution dispatches only to one of the five internal implementations after exact identity and template validation. Each trial runs inside a rollback guard that restores paths, empty directories, file bytes, and permission modes. Terminal outcomes enter an append-only SQLite library as GOLD or SCAR. Only a content-valid, public-passing, one-shot-hidden-passing GOLD can create a lineage edge and increase a future family prior.

Trial custody is a SHA-256 chain with PREPARED, COMMITTED, and ABORTED admission states. Verification requires the exact V1 manifest schema and inventory, every declared file hash, the report's chain head and count, complete PREPARED→COMMITTED pairings, and exact agreement between report trial receipts and committed admissions.

The integrity model and the external systems it was derived from are recorded in [docs/architecture/integrity-invariants.md](docs/architecture/integrity-invariants.md).

## Run

```bash
PYTHONPATH=src python3 -m ancestral_forge.cli run \
  --output artifacts/evolution-one \
  --seed 33
```

## Verify

```bash
PYTHONPATH=src python3 -m ancestral_forge.cli verify \
  --output artifacts/evolution-one
```

## Run and verify an observable experiment

Run these commands from the repository root. Each invocation of `mktemp` creates a fresh parent for the extracted bundle.

```sh
(
set -e
export PYTHONPATH=src
run_parent="$(mktemp -d "${TMPDIR:-/tmp}/forge.XXXXXXXX")"
run_dir="$run_parent/seed-33"
python3 -m ancestral_forge.cli instrumented-run --output "$run_dir" --seed 33
python3 -m ancestral_forge.cli verify-bundle --bundle "$run_dir"
python3 -m ancestral_forge.parity \
  --reference artifacts/evolution-one-reference-20261202/experiment-report.json \
  --candidate "$run_dir/compat/experiment-report.v1.json"
)
```

Both bundle commands write one JSON result to stdout and exit zero when verification succeeds. The seed-33 gate requires `PARITY=PASS` and a compatibility report with SHA-256 `9df1d91291269cde811caa5785e232184686a47bf3c551f451c50f9d2a222749`.

The [Phase A run bundle contract](docs/architecture/run-bundle-v1.md) describes the artifacts, result fields, and caller's locking responsibilities.

## Test

```bash
PYTHONPATH=src python3 -m unittest discover -s tests -v
```

The controlled result is intentionally narrow: it measures whether one verified mutation-family lineage reduces trials-to-GOLD on one held-out task from the same declared operator family. The report and receipt chain state the exact tested scope.
