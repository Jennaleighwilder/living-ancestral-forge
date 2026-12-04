import json
import unittest
from dataclasses import asdict
from pathlib import Path

from ancestral_forge.event_payload import NON_WHITESPACE
from ancestral_forge.events import ForgeEventType
from ancestral_forge.world_mapping import WORLD_EVENT_MAP, WorldEventMapping
from tests.test_events import whitespace_specimens


VOCABULARY = {
    "run.opened", "task.declared", "parents.loaded", "child.bred", "children.ranked",
    "rollback.snapshot_captured", "public.case_started", "public.case_passed",
    "public.case_failed", "public.suite.passed", "public.suite.failed", "hidden.access_consumed",
    "hidden.suite.passed", "hidden.suite.failed", "rollback.restored", "admission.prepared",
    "admission.committed", "admission.aborted", "lineage.edge_created",
    "prior.verified_updated", "manifest.sealed",
}
ROOT = Path(__file__).resolve().parents[1]
CUE_FIELDS = ("accessible_sentence", "world_effect", "evidence_view", "fallback", "cue_id")


def cue_field_specimens():
    for field in CUE_FIELDS:
        for value, allowed in whitespace_specimens():
            yield field, value, allowed
        yield field, "\u001c", True  # Outside the wire whitespace set.
        yield field, "", False
        yield field, 3, False
        yield field, None, field == "cue_id"


class WorldMappingTests(unittest.TestCase):
    def test_hidden_pass_waits_for_admission_and_only_lineage_draws_gold(self):
        self.assertIn("admission", WORLD_EVENT_MAP["hidden.suite.passed"].world_effect.lower())
        self.assertEqual([k for k, cue in WORLD_EVENT_MAP.items() if "gold" in cue.world_effect.lower()],
                         ["lineage.edge_created"])

    def test_every_transition_has_one_complete_presentation_and_evidence_mapping(self):
        self.assertEqual({t.value for t in ForgeEventType}, VOCABULARY)
        self.assertEqual(set(WORLD_EVENT_MAP), VOCABULARY)
        self.assertEqual(len(ForgeEventType.__members__), len(VOCABULARY))
        for kind, entry in WORLD_EVENT_MAP.items():
            with self.subTest(kind=kind):
                fields = asdict(entry)
                self.assertEqual(set(fields), set(CUE_FIELDS))
                self.assertEqual(WorldEventMapping(**fields), entry)

    def test_constructor_validates_each_cue_field(self):
        fields = asdict(WORLD_EVENT_MAP[ForgeEventType.RUN_OPENED])
        for name, value, allowed in cue_field_specimens():
            with self.subTest(field=name, value=value):
                specimen = {**fields, name: value}
                if allowed:
                    self.assertEqual(asdict(WorldEventMapping(**specimen)), specimen)
                else:
                    with self.assertRaises(ValueError):
                        WorldEventMapping(**specimen)

    def test_cue_schema_requires_every_transition_and_closes_each_entry(self):
        schema = json.loads((ROOT / "schemas/cue-map-v1.schema.json").read_bytes())
        self.assertFalse(schema["additionalProperties"])
        self.assertEqual(set(schema["required"]), {"schema", "cue_map_version", "entries"})
        entries = schema["properties"]["entries"]
        self.assertEqual(set(entries["required"]), VOCABULARY)
        self.assertEqual(set(entries["propertyNames"]["enum"]), VOCABULARY)
        fields = schema["$defs"]["entry"]
        self.assertFalse(fields["additionalProperties"])
        self.assertEqual(set(fields["required"]), set(asdict(next(iter(WORLD_EVENT_MAP.values())))))
        text = {"type": "string", "pattern": NON_WHITESPACE}
        for name in CUE_FIELDS:
            with self.subTest(field=name):
                expected = {"anyOf": [text, {"type": "null"}]} if name == "cue_id" else text
                self.assertEqual(fields["properties"][name], expected)
