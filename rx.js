/* The prescription sheet, as data. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.RX = factory(root.Core);
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';
  const surgery = '2026-12-22';
  const month = (n) => C.addMonths(surgery, n);

  // [minutes after the first round, petal, medicines in order]
  const four = (first) => [0, 1, 2, 3].flatMap((p) => [[p * 240, p, first], [p * 240 + 65, p, ['tears']]]);

  return {
    surgery,
    firstTimes: ['06:30', '07:00', '07:30', '08:00', '08:30', '09:00', '09:30', '10:00'],
    gap: 5,                          // sheet: 5 minutes between 1 and 2
    tearsGap: 60,                    // sheet: one hour between 2 and 3
    meds: {
      vigamox: { no: 1, name: 'ויגמוקס', latin: 'VIGAMOX' },
      lotemax: { no: 2, name: 'לוטמקס', latin: 'LOTEMAX' },
      tears: { no: 3, name: 'דמעות מלאכותיות', latin: 'TEARS NATURALE FREE' },
    },
    daily: { med: 'vitaminC', name: 'ויטמין C', time: '10:15', from: '2026-12-31' },      // not on the sheet, added on request
    phases: [
      // From the third day (surgery day is day 1) until two weeks after the surgery
      { from: C.addDays(surgery, 2), to: C.addDays(surgery, 14), slots: four(['vigamox', 'lotemax']) },
      // Vigamox stops. Lotemax and tears go on until one month after the surgery
      { from: C.addDays(surgery, 15), to: C.addDays(month(1), -1), slots: four(['lotemax']) },
      // Three more months: Lotemax morning, noon, evening. Tears 4 times a day
      {
        from: month(1), to: C.addDays(month(4), -1),
        slots: [[0, 0, ['lotemax']], [65, 0, ['tears']], [305, 1, ['tears']], [375, 2, ['lotemax']],
          [545, 2, ['tears']], [720, 3, ['lotemax']], [785, 3, ['tears']]],
      },
    ],
  };
});
