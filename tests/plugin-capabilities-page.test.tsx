import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, test } from 'bun:test'

const fixture = fileURLToPath(new URL('./fixtures/plugin-capabilities-sheet.tsx', import.meta.url))

describe('Plugin Capabilities & Detail Sheet Extraction (#/admin/plugins)', () => {
  test('plugins-workbench-page.tsx god-file line count is strictly <= 1900 after extracting PluginDetailSheet', () => {
    const workbenchPath = resolve(
      import.meta.dir,
      '../src/features/plugins/plugins-workbench-page.tsx',
    )
    const lineCount = readFileSync(workbenchPath, 'utf8').split('\n').length
    expect(lineCount).toBeLessThanOrEqual(1900)
  })

  test('PluginDetailSheet renders capability badges, /admin/oauth link when supportsOAuth=true, /v8 Quota Probe calling queryPluginQuota, and /v0 deprecation note', () => {
    const result = spawnSync(process.execPath, [fixture], {
      encoding: 'utf8',
      timeout: 10_000,
    })
    expect(result.error, result.stderr).toBeUndefined()
    expect(result.status, result.stdout + result.stderr).toBe(0)
  })
})
