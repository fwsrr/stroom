// Maakt build/icon.png: hetzelfde idee als een rij, data die binnenstroomt.
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
app.commandLine.appendSwitch('force-device-scale-factor', '1')
app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 512, height: 512, useContentSize: true, show: false, frame: false, transparent: true, webPreferences: { offscreen: true } })
  await w.loadURL('data:text/html,' + encodeURIComponent(`<style>*{margin:0}body{width:512px;height:512px;overflow:hidden}
  .k{position:absolute;inset:24px;border-radius:112px;background:#1a1412;overflow:hidden}
  .w{position:absolute;inset:0;clip-path:path('M0 214C96 150 160 150 232 206S384 290 464 214V464H0Z');background:#ffdab9}
  i{position:absolute;border-radius:50%;filter:blur(38px)}
  .a{left:120px;top:210px;width:420px;height:330px;background:#f0a283}.b{left:250px;top:270px;width:330px;height:300px;background:#e2725b}.c{left:330px;top:390px;width:240px;height:190px;background:#4e2c23}</style>
  <div class=k><div class=w><i class=a></i><i class=b></i><i class=c></i></div></div>`))
  await new Promise(r => setTimeout(r, 600))
  const out = path.join(__dirname, '..', 'build')
  fs.mkdirSync(out, { recursive: true })
  const img = await w.webContents.capturePage()
  fs.writeFileSync(path.join(out, 'icon.png'), img.resize({ width: 512, height: 512 }).toPNG())
  console.log('icoon', img.getSize())
  app.exit(0)
})
