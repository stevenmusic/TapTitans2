// Run with sibling checkouts, or pass the B and C project paths.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const sites = [root, ...['relax', 'beef'].map((name, i) =>
  path.resolve(process.argv[i + 2] || path.join(root, '..', name)))];
const files = ['cards.js', ...fs.readdirSync(path.join(root, 'raid-sim')).filter(f => /\.(js|json)$/.test(f)).map(f => 'raid-sim/' + f)];
for (const file of files) {
  const expected = fs.readFileSync(path.join(root, file));
  const copies = sites.slice(1).map(site => path.join(site, file));
  if (/^raid-sim\/(raidsim.js|skills.json|calibration.json|cardspec.json)$/.test(file))
    copies.push(path.join(root, 'raid-relay/sim', path.basename(file)));
  for (const copy of copies) {
    if (!expected.equals(fs.readFileSync(copy))) throw Error('Formula mismatch: ' + copy);
  }
}
console.log('A/B/C and shared relay formula files match');
