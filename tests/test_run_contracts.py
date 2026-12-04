from __future__ import annotations

import hashlib
import json
import unittest
from collections import UserString
from dataclasses import FrozenInstanceError, asdict, replace
from pathlib import Path

from ancestral_forge.experiment import _fixtures
from ancestral_forge.heldout import (
    commit_heldout,
    disclose_heldout,
    registered_seed_33_salt,
    registered_study,
    registered_study_bytes,
)
from ancestral_forge.run_contracts import FeedRequestV1, RunEnvelopeV1, canonical_json_bytes


class RunContractTests(unittest.TestCase):
    def test_feed_request_rejects_bool_out_of_range_seed_and_unknown_focus(self) -> None:
        for seed in (False, True, -1, 4294967296, "33", 33.0):
            with self.subTest(seed=seed), self.assertRaises(ValueError):
                FeedRequestV1(seed, "fixed")
        for focus in ("unknown", "Lineage", None, ["fixed"], UserString("fixed")):
            with self.subTest(focus=focus), self.assertRaises(ValueError):
                FeedRequestV1(33, focus)
        for seed in (0, 4294967295):
            for focus in ("fixed", "random", "lineage"):
                with self.subTest(seed=seed, focus=focus):
                    self.assertEqual(FeedRequestV1(seed, focus).seed, seed)

    def test_run_envelope_binds_immutable_request_to_its_canonical_digest(self) -> None:
        request = FeedRequestV1(33, "lineage")
        envelope = RunEnvelopeV1(request)
        self.assertIs(envelope.request, request)
        self.assertEqual(
            envelope.run_id,
            "sha256:ba0dfd076143924d78b0058b5bda263dae31ad2009bee8942992727499d580c3",
        )
        self.assertEqual(RunEnvelopeV1(FeedRequestV1(33, "lineage")), envelope)
        for other in (FeedRequestV1(34, "lineage"), FeedRequestV1(33, "fixed")):
            self.assertNotEqual(RunEnvelopeV1(other).run_id, envelope.run_id)
        with self.assertRaises(FrozenInstanceError):
            request.seed = 0
        with self.assertRaises(FrozenInstanceError):
            envelope.request = FeedRequestV1(0, "fixed")

    def test_commitment_uses_registered_domain_separator_and_32_byte_salt(self) -> None:
        pack = _fixtures()[3]
        fixture_data = [asdict(case) for case in pack]
        canonical = json.dumps(
            fixture_data, sort_keys=True, ensure_ascii=False, separators=(",", ":")
        ).encode("utf-8")
        registration = registered_study()
        self.assertEqual(registered_study_bytes(), canonical_json_bytes(registration) + b"\n")
        salt = bytes.fromhex(registration["fixture_sets"]["seed_33_commitment_salt_hex"])
        self.assertEqual(registered_seed_33_salt(), salt)
        self.assertEqual(len(salt), 32)
        self.assertEqual(
            hashlib.sha256(canonical).hexdigest(),
            "cd51b087f7499db095293de055a5e249e237d96387b4f662ac4607858711b13b",
        )
        expected = hashlib.sha256(b"forge-heldout-v1\0" + salt + b"\0" + canonical).hexdigest()
        self.assertEqual(
            expected, "4a4bdb509c9daac7849f19fe65c257639e21a74832e45c947f13aa5a84e8e789"
        )
        commitment = commit_heldout(pack, salt)
        self.assertEqual(asdict(commitment), {"commitment_sha256": expected})
        for bad_salt in (salt[:31], salt + b"\0", "x" * 32):
            with self.subTest(bad_salt=bad_salt), self.assertRaises(ValueError):
                commit_heldout(pack, bad_salt)

    def test_disclosure_rejects_fixture_or_salt_change(self) -> None:
        pack = _fixtures()[3]
        salt = registered_seed_33_salt()
        commitment = commit_heldout(pack, salt)
        self.assertEqual(
            disclose_heldout(commitment, pack, salt),
            {
                "commitment_sha256": commitment.commitment_sha256,
                "fixtures": [asdict(case) for case in pack],
                "salt_hex": salt.hex(),
            },
        )
        modified_pack = (replace(pack[0], expected=not pack[0].expected), *pack[1:])
        for cases, key in ((modified_pack, salt), (pack[::-1], salt), (pack, bytes(32))):
            with self.subTest(cases=cases, key=key), self.assertRaises(ValueError):
                disclose_heldout(commitment, cases, key)

    def test_fixture_canonicalization_uses_utf8_and_rejects_nonfinite_values(self) -> None:
        pack = (replace(_fixtures()[3][0], case_id="é"),)
        salt = bytes(range(32))
        canonical = (
            '[{"case_id":"é","expected":true,"high":90.0,'
            '"low":10.0,"signal":55.0,"state":true}]'
        ).encode("utf-8")
        self.assertEqual(
            commit_heldout(pack, salt).commitment_sha256,
            hashlib.sha256(b"forge-heldout-v1\0" + salt + b"\0" + canonical).hexdigest(),
        )
        for value in (float("nan"), float("inf"), float("-inf")):
            with self.subTest(value=value), self.assertRaises(ValueError):
                commit_heldout((replace(pack[0], signal=value),), salt)
