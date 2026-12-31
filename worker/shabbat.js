/*
 * No reminders on Shabbat. Israel times until the end of the treatment, from hebcal.com: the earliest entry
 * (Jerusalem, 40 minutes before sunset) and the latest exit (three stars) of seven cities, from Eilat to Tzfat.
 */
const WEEKS = [
  ['2027-01-01T16:06+02:00', '2027-01-02T17:32+02:00'],
  ['2027-01-08T16:11+02:00', '2027-01-09T17:37+02:00'],
  ['2027-01-15T16:17+02:00', '2027-01-16T17:42+02:00'],
  ['2027-01-22T16:23+02:00', '2027-01-23T17:48+02:00'],
  ['2027-01-29T16:30+02:00', '2027-01-30T17:53+02:00'],
  ['2027-02-05T16:36+02:00', '2027-02-06T17:59+02:00'],
  ['2027-02-12T16:42+02:00', '2027-02-13T18:04+02:00'],
  ['2027-02-19T16:48+02:00', '2027-02-20T18:09+02:00'],
  ['2027-02-26T16:54+02:00', '2027-02-27T18:13+02:00'],
  ['2027-03-05T16:59+02:00', '2027-03-06T18:18+02:00'],
  ['2027-03-12T17:04+02:00', '2027-03-13T18:23+02:00'],
  ['2027-03-19T17:09+02:00', '2027-03-20T18:28+02:00'],
  ['2027-03-26T18:14+03:00', '2027-03-27T19:33+03:00'],
  ['2027-04-02T18:19+03:00', '2027-04-03T19:38+03:00'],
  ['2027-04-09T18:23+03:00', '2027-04-10T19:44+03:00'],
  ['2027-04-16T18:28+03:00', '2027-04-17T19:49+03:00'],
];
const MARGIN = 5 * 60000;

/* Milliseconds until the next Shabbat: 0 during Shabbat, Infinity after the last one of the list. */
export function untilShabbat(now) {
  const next = WEEKS.find(([, out]) => now < Date.parse(out) + MARGIN);
  return next ? Math.max(0, Date.parse(next[0]) - MARGIN - now) : Infinity;
}
