// Builds native/calendar (the EventKit helper) into resources/bin/recto-calendar.
// Mac only; elsewhere there is nothing to build and the calendar says so.
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

if (process.platform !== 'darwin') process.exit(0)
const root = path.resolve(__dirname, '..')
const source = path.join(root, 'native/calendar/main.swift')
const plist = path.join(root, 'native/calendar/Info.plist')
const target = path.join(root, 'resources/bin/recto-calendar')
// Up to date: nothing to do (a dev start should not pay for a compile every time).
if (fs.existsSync(target) && fs.statSync(target).mtimeMs >= Math.max(fs.statSync(source).mtimeMs, fs.statSync(plist).mtimeMs)) process.exit(0)
fs.mkdirSync(path.dirname(target), { recursive: true })
execFileSync(
  'xcrun',
  ['swiftc', '-O', '-o', target, source, '-Xlinker', '-sectcreate', '-Xlinker', '__TEXT', '-Xlinker', '__info_plist', '-Xlinker', plist],
  { stdio: 'inherit' },
)
console.log('built', path.relative(root, target))
