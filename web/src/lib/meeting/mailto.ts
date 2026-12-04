export interface ResearchMailtoInput {
  readonly publicRunUrl: string;
  readonly runId: string;
  readonly supportedClaim: string;
  readonly meetingSubject: string;
}

export function buildPublicRunUrl(input: Readonly<{
  origin: string;
  pathname: string;
  runId: string;
}>): string {
  const url = new URL(input.pathname || "/", input.origin);
  url.search = "";
  url.hash = "";
  url.searchParams.set("run", input.runId);
  return url.toString();
}

export function buildResearchMailto(input: ResearchMailtoInput): string {
  const body = [
    `Public run URL: ${input.publicRunUrl}`,
    `Run ID: ${input.runId}`,
    `Supported claim: ${input.supportedClaim}`,
    `Meeting subject: ${input.meetingSubject}`,
  ].join("\n");
  return `mailto:${encodeURIComponent("Wren@wrentech.net")}`
    + `?subject=${encodeURIComponent(input.meetingSubject)}`
    + `&body=${encodeURIComponent(body)}`;
}
