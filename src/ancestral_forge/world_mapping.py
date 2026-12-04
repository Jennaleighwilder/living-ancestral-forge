from dataclasses import dataclass
from types import MappingProxyType

from .event_payload import is_nonblank_text
from .events import ForgeEventType as Event


@dataclass(frozen=True)
class WorldEventMapping:
    accessible_sentence: str
    world_effect: str
    evidence_view: str
    fallback: str
    cue_id: str | None = None

    def __post_init__(self) -> None:
        for name in ("accessible_sentence", "world_effect", "evidence_view", "fallback", "cue_id"):
            value = getattr(self, name)
            if name == "cue_id" and value is None:
                continue
            if not is_nonblank_text(value):
                raise ValueError(f"{name} must be nonblank text")


WORLD_EVENT_MAP = MappingProxyType({
    Event.RUN_OPENED: WorldEventMapping(
        "The Forge opened a run with the declared seed.", "Etch the seed into the cabinet glass.",
        "run-input", "Display the seed and run ID.", "cabinet-wakes",
    ),
    Event.TASK_DECLARED: WorldEventMapping(
        "The task and its public trial conditions are set.", "Light the public corridor thresholds.",
        "task-limits", "List the task, limits, and public case-set hash.",
    ),
    Event.PARENTS_LOADED: WorldEventMapping(
        "The parent material is ready for breeding.", "Draw the parent threads into the nursery.",
        "parent-identities", "List the parent IDs.", "nursery-threads",
    ),
    Event.CHILD_BRED: WorldEventMapping(
        "The Forge produced a candidate from the recorded parents.", "Show the candidate's family marking.",
        "child-lineage", "Display the child, mutation family, and source hash.",
    ),
    Event.CHILDREN_RANKED: WorldEventMapping(
        "The strategy set the candidates' trial order.", "Arrange the nursery procession in rank order.",
        "candidate-ranking", "Show the ordered candidates and ranking strategy.",
    ),
    Event.ROLLBACK_SNAPSHOT_CAPTURED: WorldEventMapping(
        "The trial room's starting state is recorded.", "Seal the room in amber.",
        "rollback-snapshot", "Display the starting tree hash.", "amber-seal",
    ),
    Event.PUBLIC_CASE_STARTED: WorldEventMapping(
        "The candidate entered a public test case.", "Move the candidate into the active threshold chamber.",
        "public-case-input", "Show the case ID and declared inputs.",
    ),
    Event.PUBLIC_CASE_PASSED: WorldEventMapping(
        "The candidate passed this public case.", "Illuminate one case mark.",
        "public-case-result", "Show the expected and actual result.",
    ),
    Event.PUBLIC_CASE_FAILED: WorldEventMapping(
        "The candidate failed this public case.", "Char the failed case mark.",
        "public-case-counterexample", "Show the failing case and recorded reason.",
    ),
    Event.PUBLIC_SUITE_PASSED: WorldEventMapping(
        "The candidate passed the public suite and may enter the hidden gate.",
        "Reveal the hidden gate.", "public-suite-result", "Show the public suite pass.", "gate-appears",
    ),
    Event.PUBLIC_SUITE_FAILED: WorldEventMapping(
        "The candidate failed the public suite and the hidden gate stays closed.",
        "Keep the hidden gate closed.", "public-suite-result", "Show the failed public suite.",
    ),
    Event.HIDDEN_ACCESS_CONSUMED: WorldEventMapping(
        "The candidate used its single hidden evaluation.", "Burn the gate key.",
        "hidden-access-count", "Display the access count and pack commitment.", "key-burns",
    ),
    Event.HIDDEN_SUITE_PASSED: WorldEventMapping(
        "The candidate passed the hidden suite and awaits admission.", "Move the candidate to the admission queue.",
        "hidden-suite-result", "Display the aggregate hidden pass.",
    ),
    Event.HIDDEN_SUITE_FAILED: WorldEventMapping(
        "The candidate failed the hidden suite.", "Mark the thread for retirement.",
        "hidden-suite-result", "Display the aggregate hidden failure.",
    ),
    Event.ROLLBACK_RESTORED: WorldEventMapping(
        "The trial room returned to its recorded starting state.", "Rebuild the room from its amber seal.",
        "rollback-comparison", "Display the before and after tree hashes.", "chamber-restored",
    ),
    Event.ADMISSION_PREPARED: WorldEventMapping(
        "The outcome receipt is prepared for storage.", "Carry an unsealed page into the archive.",
        "prepared-receipt", "Show the prepared receipt hash.", "scribe-arrives",
    ),
    Event.ADMISSION_COMMITTED: WorldEventMapping(
        "The archive committed the candidate's recorded outcome.", "Seal the page with the recorded outcome.",
        "committed-receipt", "Display the committed receipt and candidate status.", "receipt-sealed",
    ),
    Event.ADMISSION_ABORTED: WorldEventMapping(
        "Storage failed after the outcome receipt was prepared.", "Blacken the unsealed page.",
        "aborted-receipt", "Display the aborted receipt and storage error.",
    ),
    Event.LINEAGE_EDGE_CREATED: WorldEventMapping(
        "A GOLD child joined its parents in the lineage.", "Join the recorded child and parents with a gold root.",
        "lineage-edge", "List the child and parent IDs on the verified edge.", "root-joins",
    ),
    Event.PRIOR_VERIFIED_UPDATED: WorldEventMapping(
        "The Forge updated the family prior from verified outcomes.", "Adjust the family's nest to the new prior.",
        "family-prior", "Show the family and the verified prior calculation.",
    ),
    Event.MANIFEST_SEALED: WorldEventMapping(
        "The Forge sealed the run manifest.", "Lock the cabinet and engrave the chain head.",
        "sealed-manifest", "Display the manifest and receipt-chain head.", "cabinet-locks",
    ),
})
