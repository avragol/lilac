/* Writes one calendar file for each possible time of the first round. */
const fs = require('node:fs');
const path = require('node:path');
const C = require('../core.js');
const RX = require('../rx.js');

const files = Object.fromEntries(RX.firstTimes.map((t) => [`${t.replace(':', '')}.ics`, C.ics(RX, t)]));
module.exports = files;

if (require.main === module) {
  const dir = path.join(__dirname, '..', 'alarms');
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
  console.log(`wrote ${Object.keys(files).length} files to alarms/`);
}
