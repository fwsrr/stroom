// Ondertitels en geluidssporen gebruiken van alles door elkaar: dut, nld, nl-NL. Hier wordt het altijd nl.
const ODD = { dut: 'nl', ger: 'de', fre: 'fr', chi: 'zh', gre: 'el', cze: 'cs', rum: 'ro', slo: 'sk', ice: 'is', per: 'fa', pob: 'pt', nob: 'no', nno: 'no', nb: 'no', nn: 'no' }
const code = l => { try { return Intl.getCanonicalLocales(ODD[l] || l)[0].split('-')[0] } catch { return l || '' } }
module.exports = { code }
