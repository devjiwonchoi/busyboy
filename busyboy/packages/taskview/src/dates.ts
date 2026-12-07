// @effect-diagnostics globalDate:off -- Task dates are local calendar days, not instants.
export function formatDay(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function addDays(iso: string, days: number): string {
  const [year, month, day] = iso.split("-");
  const date = new Date(Number(year), Number(month) - 1, Number(day));
  date.setDate(date.getDate() + days);
  return formatDay(date);
}

/** Sunday of the ISO week that contains `iso`. */
export function endOfIsoWeek(iso: string): string {
  const [year, month, day] = iso.split("-");
  const date = new Date(Number(year), Number(month) - 1, Number(day));
  const weekday = date.getDay();
  const untilSunday = weekday === 0 ? 0 : 7 - weekday;
  return addDays(iso, untilSunday);
}
