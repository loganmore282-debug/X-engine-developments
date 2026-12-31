// Writes src/core/countryData.ts (every country's calling code, number length and an example) from the server's copy of libphonenumber-js.
// The website only needs this small table; the server does the exact check. Run it again after updating libphonenumber-js: node scripts/countries.mjs
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const req = createRequire(new URL('../../backend/package.json', import.meta.url));
const { getCountries, getCountryCallingCode, Metadata, getExampleNumber } = req('libphonenumber-js');
const meta = req('libphonenumber-js/metadata.min.json'); const examples = req('libphonenumber-js/examples.mobile.json');
const rows = getCountries().map((c) => {
  const m = new Metadata(meta); m.selectNumberingPlan(c); const len = m.numberingPlan.possibleLengths(); const e = getExampleNumber(c, examples);
  return [c, getCountryCallingCode(c), Math.min(...len), Math.max(...len), e ? e.formatNational() : ''].join(',');
});
writeFileSync(new URL('../src/core/countryData.ts', import.meta.url), `// Made by scripts/countries.mjs from libphonenumber-js: country, calling code, shortest and longest national number, an example as written at home.\nexport const COUNTRY_ROWS = ${JSON.stringify(rows.join('|'))};\n`);
console.log(rows.length, 'countries');
