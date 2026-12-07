import * as DateTime from "effect/DateTime";

const DAY_MS = 86_400_000;

function epochDay(day: string): number {
  const [year, month, date] = day.split("-").map(Number);
  return Math.floor(Date.UTC(year ?? 1970, (month ?? 1) - 1, date ?? 1) / DAY_MS);
}

function fromEpochDay(epoch: number): string {
  const z = epoch + 719468;
  const era = Math.floor((z >= 0 ? z : z - 146096) / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365,
  );
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp + (mp < 10 ? 3 : -9);
  const year = y + (month <= 2 ? 1 : 0);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function addCalendarDays(day: string, amount: number): string {
  return fromEpochDay(epochDay(day) + amount);
}

/** Sunday that closes the Monday–Sunday week containing `day`. 1970-01-01 was a Thursday. */
export function weekEndingSunday(day: string): string {
  const weekday = (epochDay(day) + 4) % 7;
  const untilSunday = weekday === 0 ? 0 : 7 - weekday;
  return addCalendarDays(day, untilSunday);
}

export function isCalendarDay(value: string | null | undefined): value is string {
  return value != null && /^\d{4}-\d{2}-\d{2}$/u.test(value);
}

/** Calendar day in the machine's local zone. The desktop server runs there. */
export function localDay(now: DateTime.DateTime): string {
  const zoned = DateTime.setZoneNamedUnsafe(now, DateTime.zoneToString(DateTime.zoneMakeLocal()));
  const parts = DateTime.toParts(zoned);
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

export function localToday(): string {
  return localDay(DateTime.nowUnsafe());
}
