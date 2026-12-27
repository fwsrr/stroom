// Een klein logboek voor als er iets misgaat. Blijft op deze pc, wordt nooit verstuurd, en je gebruikersnaam staat er niet in.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

let file = ''
const home = os.homedir()
const tidy = s => String(s).replaceAll(home, '~').replaceAll(home.replaceAll('\\', '/'), '~').replaceAll(encodeURI(home.replaceAll('\\', '/')), '~')
function log(what, e) {
  const line = `${new Date().toISOString()} ${what} ${tidy(e?.stack || e || '')}\n`
  if (!file) return void console.error(line)
  try {
    if (fs.existsSync(file) && fs.statSync(file).size > 5e5) fs.renameSync(file, `${file}.old`)
    fs.appendFileSync(file, line)
  } catch { /* volle schijf: dan geen logboek */ }
}
log.open = to => { file = to; fs.mkdirSync(path.dirname(to), { recursive: true }) }
log.file = () => file
log.tidy = tidy
module.exports = log
