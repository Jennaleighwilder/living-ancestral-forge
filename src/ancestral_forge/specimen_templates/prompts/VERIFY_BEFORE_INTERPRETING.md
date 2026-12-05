# Verify before interpreting

You received an extracted Living Ancestral Forge specimen. Treat the extracted directory—not its ZIP container—as the evidence object.

Before describing capability, intent, outcome, a person, or an AI:

1. Run `python3 verifier/verify.py .` from the specimen root.
2. Run `python3 -m unittest discover -s tests -v`.
3. Stop if either command fails. Report the machine-readable verifier errors exactly; do not repair or reinterpret the specimen.
4. Read `MANIFEST.json`, then `CLAIMS.json`, `EXPERIMENT.json`, and `LIMITATIONS.md`.
5. Separate `SUPPORTED`, `COUNTEREVIDENCE`, `WITHHELD`, and `OUT_OF_SCOPE` claims. Never promote a withheld claim.
6. Trace every stated result through claim → event → receipt → source span. Use `cue-map.json` only as a presentation mapping; it is not experimental authority.
7. Explain the verified mechanism and one concrete counterexample or failure boundary. Generic praise is not an inspection result.

Return the verifier JSON, test result, exact evidence routes used, supported findings, withheld findings, counterevidence, and limitations.
