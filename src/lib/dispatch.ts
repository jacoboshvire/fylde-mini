/**
 * PART 2 - implement this.
 *
 * Return the UK calendar date ("YYYY-MM-DD") on which an order that our
 * prescriber approved at `approvedAt` will be dispatched by the pharmacy.
 *
 * Rules:
 *  - The pharmacy dispatches Monday to Friday only.
 *  - Orders approved BEFORE 12:00 (midday) UK time on a dispatch day go out
 *    the same day. At 12:00 or later, they go out on the next dispatch day.
 *  - `closures` lists extra closed dates ("YYYY-MM-DD", UK dates), e.g. bank
 *    holidays and Christmas. A closed date is never a dispatch day.
 *  - "UK time" means Europe/London, so remember GMT in winter and BST
 *    (GMT+1) in summer. The server itself runs in UTC.
 *
 * You may not add new npm dependencies for this part.
 */
export function nextDispatchDate(
  approvedAt: Date,
  closures: string[] = [],
): string {
  // Read the local date and clock in London, independent of the host timezone.
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(approvedAt);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)!.value;
  const localDate = `${part("year").padStart(4, "0")}-${part("month")}-${part("day")}`;

  // This UTC Date is only a calendar cursor, NOT the instant of approval.
  // UTC calendar arithmetic avoids adding 24 hours to a DST-sensitive instant.
  const day = new Date(`${localDate}T00:00:00Z`);
  const advance = () => day.setUTCDate(day.getUTCDate() + 1);
  const closed = new Set(closures);

  if (Number(part("hour")) >= 12) advance();
  while (
    day.getUTCDay() === 0 ||
    day.getUTCDay() === 6 ||
    closed.has(day.toISOString().slice(0, 10))
  ) {
    advance();
  }
  return day.toISOString().slice(0, 10);
}
