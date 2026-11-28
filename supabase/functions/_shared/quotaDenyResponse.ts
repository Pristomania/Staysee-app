export type QuotaDenyHttp = {
  status: number;
  body: Record<string, unknown>;
};

export function mapQuotaDenyResponse(
  reason: string | undefined,
  calm: { suspended: string; rateLimit: string; freeUsedUp: string; monthUsedUp: string; ceiling: string },
  tier?: string,
): QuotaDenyHttp {
  if (reason === "suspended") {
    return { status: 429, body: { content: calm.suspended } };
  }
  if (reason === "daily_limit") {
    return { status: 429, body: { content: calm.rateLimit } };
  }
  // Stopped by the hidden spending ceiling while messages are left: said as a beta pause, with a way to ask for support.
  if (reason === "cost_cap") {
    return { status: 429, body: { content: calm.ceiling, supportReport: true } };
  }
  if (reason === "period_limit") {
    return { status: 429, body: { content: tier === "free" ? calm.freeUsedUp : calm.monthUsedUp } };
  }
  return { status: 503, body: { error: "service_unavailable" } };
}
