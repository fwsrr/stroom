// Teksten, getallen en datums in de gekozen taal. De app-kern geeft de teksten mee bij het openen van het venster.
export const { lang, locale, strings } = (window.stroom || window.speler).i18n
const rules = new Intl.PluralRules(lang)
const made = {}
const format = (key, o) => made[key] ||= new Intl.NumberFormat(locale, o)

export const nf = (n, d = 0) => format(d, { maximumFractionDigits: d }).format(n)
export const unit = (n, name, show = 'short', d = 0) => format(name + show + d, { style: 'unit', unit: name, unitDisplay: show, maximumFractionDigits: d }).format(n)
export const list = l => new Intl.ListFormat(lang, { type: 'conjunction' }).format(l)
export const date = (ms, o) => new Date(ms).toLocaleDateString(locale, o)
export const up = s => s && s[0].toLocaleUpperCase(lang) + s.slice(1)

export function t(key, vars = {}) {
  let s = strings[key] ?? key
  if (typeof s === 'object') s = s[rules.select(vars.n)] ?? s.other
  return s.replace(/\{(\w+)\}/g, (all, k) => !(k in vars) ? all : typeof vars[k] === 'number' ? nf(vars[k]) : vars[k])
}

const tongues = new Intl.DisplayNames([locale], { type: 'language' })
export const tongue = c => { if (!c || c === 'und') return ''; try { const n = tongues.of(c); return n === c ? '' : up(n) } catch { return '' } }

// Vaste teksten in de pagina: <p data-t="sleutel"> en data-t-label, data-t-title, data-t-hint voor de rest.
document.documentElement.lang = lang
for (const e of document.querySelectorAll('[data-t]')) e.textContent = t(e.dataset.t)
for (const [as, attr] of [['tLabel', 'aria-label'], ['tTitle', 'title'], ['tHint', 'placeholder']]) {
  for (const e of document.querySelectorAll(`[data-${as.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}]`)) e.setAttribute(attr, t(e.dataset[as]))
}
