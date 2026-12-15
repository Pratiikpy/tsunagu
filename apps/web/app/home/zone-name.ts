/**
 * A time zone as a person reads it: "India Standard Time (Kolkata)" rather than the database name
 * "Asia/Calcutta" (creator audit B-23). The city keeps two zones with one name apart; UTC stays UTC.
 */
export function zoneName(zone: string): string {
  if (zone === "UTC" || zone === "Etc/UTC") return "UTC";
  const city = (zone.split("/").pop() ?? zone).replace(/_/g, " ").replace(/^Calcutta$/, "Kolkata");
  try {
    const long = new Intl.DateTimeFormat("en-GB", { timeZone: zone, timeZoneName: "long" })
      .formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value;
    // Without a proper name the engine falls back to an offset ("GMT+05:30"): the city says more.
    return long && !/^GMT/.test(long) ? `${long} (${city})` : city;
  } catch {
    return city;
  }
}
