import type { BeetleProjection } from "../../lib/world/world-state";

export function CustodianBeetles({ beetles }: Readonly<{ beetles: BeetleProjection }>) {
  return (
    <section className="semantic-actor beetle-crew" aria-label="Custodian beetles" data-phase={beetles.phase}>
      <span aria-hidden="true">◖◆◗ ◖◆◗ ◖◆◗</span>
      <strong>Custodian beetles · {beetles.phase}</strong>
      <p>
        {beetles.completionVerified
          ? `Restoration verified: ${beetles.beforeHash} equals ${beetles.afterHash}.`
          : beetles.phase === "MISMATCH"
            ? "Restoration hash mismatch; the room remains visibly unresolved."
            : "The beetles expose inventory state without changing the experiment."}
      </p>
    </section>
  );
}
