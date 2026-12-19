import assert from 'node:assert/strict'
import test from 'node:test'
import {
  stableForeground,
  usesAutoScale
} from '../src/main/features/monitor/services/magpieProfiles.ts'

test('Magpie owns an auto-scale profile, including sibling bootstrap processes only in folder mode', () => {
  const rules = [
    {},
    { autoScale: 1, pathRule: 'D:\\Games\\A\\Main.exe' },
    { autoScale: 0, pathRule: 'D:\\Games\\B\\Disabled.exe' },
    { packaged: true, autoScale: 1, pathRule: 'D:\\Games\\C\\App.exe' }
  ]
  assert(usesAutoScale(rules, 'd:/games/a/main.exe', false))
  assert(usesAutoScale(rules, 'D:\\Games\\A\\Starter.exe', true))
  assert(!usesAutoScale(rules, 'D:\\Games\\A\\Starter.exe', false))
  assert(!usesAutoScale(rules, 'D:\\Games\\B\\Disabled.exe', true))
  assert(!usesAutoScale(rules, 'D:\\Games\\C\\App.exe', false))
  assert(!usesAutoScale(rules, 'D:\\Games\\AB\\Main.exe', true))
})
test('hotkey eligibility resets on a different window, focus loss or game exit', () => {
  let alive = true
  const ready = stableForeground((pid) => alive && pid === 42)
  assert(!ready(4, 42, 0))
  assert(!ready(4, 42, 1250))
  assert(!ready(4, 43, 1500))
  assert(!ready(4, 42, 1750))
  assert(!ready(7, 42, 3250))
  assert(ready(7, 42, 4750))
  assert(!ready(0, 0, 4800))
  assert(!ready(7, 42, 5000))
  alive = false
  assert(!ready(7, 42, 9000))
})
