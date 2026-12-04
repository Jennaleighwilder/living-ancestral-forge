"""The cue map is a presentation projection of the complete event vocabulary."""
from dataclasses import dataclass

from .events import ForgeEventType
from .world_mapping import WORLD_EVENT_MAP, WorldEventMapping


@dataclass(frozen=True, slots=True)
class CueMapV1:
    schema: str
    cue_map_version: int
    entries: dict[str, WorldEventMapping]

    @classmethod
    def from_world_map(cls):
        if WORLD_EVENT_MAP.keys() != set(ForgeEventType):
            raise ValueError("incomplete world event map")
        return cls("ancestral_program_forge_cue_map/v1", 1, {k.value: v for k, v in WORLD_EVENT_MAP.items()})
