from __future__ import annotations

import argparse
import sys
from dataclasses import asdict
from pathlib import Path

from .experiment import run_controlled_experiment, verify_experiment
from .run_contracts import FeedRequestV1, canonical_json_bytes


_BUNDLE_COMMANDS = ("instrumented-run", "verify-bundle")


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="ancestral-forge")
    commands = parser.add_subparsers(dest="command", required=True)
    run = commands.add_parser("run", help="run the controlled V1 experiment")
    run.add_argument("--output", type=Path, required=True)
    run.add_argument("--seed", type=int, default=33)
    verify = commands.add_parser("verify", help="verify experiment artifacts")
    verify.add_argument("--output", type=Path, required=True)
    instrumented = commands.add_parser("instrumented-run", help="run, seal and verify a traced experiment")
    instrumented.add_argument("--output", type=Path, required=True)
    instrumented.add_argument("--seed", required=True)
    instrumented.add_argument(
        "--narrative-focus", choices=("fixed", "random", "lineage"), default="lineage"
    )
    instrumented.add_argument("--progress-file", type=Path)
    instrumented.add_argument("--archive", type=Path)
    bundle = commands.add_parser("verify-bundle", help="independently verify an extracted run bundle")
    bundle.add_argument("--bundle", type=Path, required=True)
    return parser


def _bundle_command(args: argparse.Namespace) -> int:
    # Keep the portable V1 commands independent of the bundle's POSIX locking backend.
    from .bundle import BundleVerification, archive_run_bundle, compile_run_bundle, verify_run_bundle
    from .instrumented import run_instrumented_experiment

    error_code = "verification_failed"
    manifest = None
    try:
        if args.command == "instrumented-run":
            error_code = "invalid_seed"
            request = FeedRequestV1(int(args.seed), args.narrative_focus)
            error_code = "experiment_failed"
            directory = args.output
            observed = run_instrumented_experiment(
                directory, request, trace_enabled=True, progress_path=args.progress_file,
            )
            error_code = "compilation_failed"
            manifest = compile_run_bundle(directory)
            if (manifest.run_id, manifest.event_chain_head, manifest.trace_chain_head) != (
                observed.run_id, observed.event_chain_head, observed.trace_chain_head
            ):
                raise ValueError("compiled bundle differs from observed run")
            error_code = "verification_failed"
        else:
            directory = args.bundle
        result = verify_run_bundle(directory, expected_manifest=manifest)
        if result.valid and args.command == "instrumented-run" and args.archive is not None:
            archive_run_bundle(directory, args.archive)
    except Exception as exc:
        # The command boundary also reports execution and storage failures as JSON.
        result = BundleVerification(False, (str(exc),))

    _write_bundle_result(result, error_code)
    return 0 if result.valid else 1


def _write_bundle_result(result, error_code: str) -> None:
    payload = asdict(result)
    if not result.valid:
        for diagnostic in result.errors:
            print(diagnostic, file=sys.stderr)
        payload["errors"] = [error_code]  # Local diagnostics may contain host paths.
    wire = canonical_json_bytes(payload) + b"\n"
    if hasattr(sys.stdout, "buffer"):
        sys.stdout.buffer.write(wire)
    else:
        sys.stdout.write(wire.decode("utf-8"))


def main(argv: list[str] | None = None) -> int:
    # Argparse records the selected subcommand before it validates that command's arguments.
    args = argparse.Namespace(command=None)
    try:
        _parser().parse_args(argv, namespace=args)
    except SystemExit as exc:
        if exc.code != 2 or args.command not in _BUNDLE_COMMANDS:
            raise
        from .bundle import BundleVerification

        _write_bundle_result(BundleVerification(False, ()), "invalid_arguments")
        return 2
    if args.command in _BUNDLE_COMMANDS:
        return _bundle_command(args)
    if args.command == "run":
        report = run_controlled_experiment(args.output, seed=args.seed)
        verification = verify_experiment(args.output)
        comparison = report["comparison"]
        print(f"report={args.output / 'experiment-report.json'}")
        print(f"manifest={args.output / 'manifest.json'}")
        print(f"receipt_chain={'VALID' if verification.receipt_chain_valid else 'INVALID'}")
        print(f"manifest={'VALID' if verification.manifest_valid else 'INVALID'}")
        print(
            "fixed_trials={fixed} random_trials={random} lineage_trials={lineage}".format(
                fixed=comparison["fixed_trials"],
                random=comparison["random_trials"],
                lineage=comparison["lineage_trials"],
            )
        )
        return 0 if verification.manifest_valid and verification.receipt_chain_valid else 1

    verification = verify_experiment(args.output)
    print(f"receipt_chain={'VALID' if verification.receipt_chain_valid else 'INVALID'}")
    print(f"manifest={'VALID' if verification.manifest_valid else 'INVALID'}")
    if verification.errors:
        print("errors=" + ",".join(verification.errors))
    return 0 if verification.manifest_valid and verification.receipt_chain_valid else 1


if __name__ == "__main__":
    raise SystemExit(main())

