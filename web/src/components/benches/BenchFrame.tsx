import type { ReactNode } from "react";

import type { DomainEventV1 } from "../../lib/schemas/forge";
import { EventEvidence } from "../evidence/EvidencePrimitives";

export function BenchFrame({
  name,
  verb,
  obligation,
  invalid,
  event,
  children,
}: Readonly<{
  name: string;
  verb: string;
  obligation: string;
  invalid: string;
  event: DomainEventV1 | null;
  children: ReactNode;
}>) {
  return (
    <section className="research-bench" role="region" aria-label={`${name} research bench`}>
      <header>
        <p className="eyebrow">LOCAL LABORATORY REVERSE · {verb}</p>
        <h3>{name}</h3>
        <p className="proof-obligation"><strong>Proof obligation</strong> · {obligation}</p>
      </header>
      <div className="bench-findings">{children}</div>
      <aside className="invalid-state" aria-label="Tempting invalid state">
        <strong>Tempting invalid state</strong>
        <p>{invalid}</p>
      </aside>
      <EventEvidence event={event} />
    </section>
  );
}
