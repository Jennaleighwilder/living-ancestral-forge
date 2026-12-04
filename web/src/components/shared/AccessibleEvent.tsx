import type { DomainEventV1 } from "../../lib/schemas/forge";

export function AccessibleEvent({
  event,
  rejectedRaw,
}: Readonly<{ event: DomainEventV1 | null; rejectedRaw?: unknown }>) {
  const rejected = rejectedRaw && typeof rejectedRaw === "object"
    ? rejectedRaw as Record<string, unknown>
    : null;
  if (!event) {
    return (
      <>
        <p className="event-empty">No verified event is selected.</p>
        {rejectedRaw ? (
          <section role="alert" aria-label="Rejected raw event">
            Rejected {typeof rejected?.event_type === "string" ? rejected.event_type : "unknown event"}; the verified chain did not advance.
          </section>
        ) : null}
      </>
    );
  }
  return (
    <>
      <section className="event-ribbon" aria-label="Selected verified event">
        <span className="event-sequence">EVENT {String(event.seq).padStart(3, "0")}</span>
        <strong>{event.event_type}</strong>
        <code>{event.event_id}</code>
      </section>
      {rejectedRaw ? (
        <section role="alert" aria-label="Rejected raw event">
          Rejected {typeof rejected?.event_type === "string" ? rejected.event_type : "unknown event"}; preserved {event.event_id} as the last verified selection.
        </section>
      ) : null}
    </>
  );
}
