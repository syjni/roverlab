import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const styleSource = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8')

test('the active simulator navigation uses an inset box instead of filling the topbar', () => {
  assert.match(styleSource, /\.simulator-page \.topnav\s*\{[\s\S]*?align-items:\s*center;/)
  assert.match(styleSource, /\.simulator-page \.topnav-link\s*\{[\s\S]*?height:\s*44px;/)
  assert.match(styleSource, /\.simulator-page \.topnav-link\[aria-current="page"\]\s*\{[\s\S]*?border-color:\s*var\(--color-ink\);/)
  assert.match(styleSource, /\.simulator-page \.topnav-link\[aria-current="page"\]::after\s*\{[\s\S]*?display:\s*none;/)
})
