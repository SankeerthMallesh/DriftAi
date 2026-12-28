// Client React reconciliation, effects and error recovery with a synthetic DOM host.
// This exercises component state and focus calls. It does not validate pixel layout.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
for (const mode of ['normal','intake','storage','estimate-desktop','reject','locks','chunk','render-cloud','storage-cloud-escape','normal-disabled','normal-cloud-disabled-desktop']) {
  test('Website setup preserves the manual bicycle brief and draft: '+mode,()=>{
    const result=spawnSync(process.execPath,['qa/fixtures/setup-exercise.mjs', mode],{
      cwd:fileURLToPath(new URL('../',import.meta.url)), encoding:'utf8',timeout:60000
    })
    assert.equal(result.status,0, String(result.error??'')+result.stdout+result.stderr.slice(-1600))
    assert.match(result.stdout,/PASS: same open dialog/)
  })
}
