const time = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Warsaw",
});

/** Group-local HH:MM, the same on the server and in any browser. */
export const warsawTime = (iso: string) => time.format(new Date(iso));
