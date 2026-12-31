import test from 'node:test'
import assert from 'node:assert/strict'
import {templates,fields,initialCopy,siteHTML} from '../src/siteTemplates.ts'
import {SOLID_SCRIPT} from '../src/intelligence/site/solidScript.ts'
import {HEADING_FONT_CSS,SERIF_FONT_CSS} from '../src/intelligence/site/headingFont.ts'

// Our own two letterings and our one script travel inside the page. Only those exact bytes are set aside, once each; any other url( or script still fails.
const bare=html=>html.replace(HEADING_FONT_CSS,'').replace(SERIF_FONT_CSS,'').replace(`<script>${SOLID_SCRIPT}</script>`,'')

test('three fixed templates, different sites, no arbitrary template IDs',()=>{
  assert.deepEqual(templates.map(t=>t.id),['ember','forma','solstice'])
  assert.equal(new Set(templates.map(t=>t.prompt)).size,3)
  assert.equal(new Set(templates.map(t=>siteHTML(t.id,initialCopy(t.id)))).size,3)
  for(const id of ['other','__proto__','constructor','https://example.org/'])assert.throws(()=>initialCopy(id))
})
for(const t of templates){
  const original=initialCopy(t.id)
  const render=copy=>siteHTML(t.id,copy)
  const baseline=render(original)
  test(t.id+' · navigation, disclosure, metadata and responsive styles',()=>{
    assert.match(baseline,/^<!doctype html>/)
    assert.ok(baseline.includes(t.name))
    assert.match(baseline,/Fictional example/)
    assert.match(baseline,/name="viewport"/)
    assert.match(baseline,/@media\(max-width:700px\)/)
    assert.match(baseline,/default-src 'none'/)
    assert.doesNotMatch(bare(baseline),/<(?:script|iframe|form|object|embed|link|img)\b|@import|url\s*\(|\bsrc\s*=/i)
    const refs=[...baseline.matchAll(/href="([^"]+)"/g)]
    assert.equal(refs.length,5)
    for(const [,href] of refs){
      assert.match(href,/^#[a-z]+$/)
      assert.ok(baseline.includes('id="'+href.slice(1)+'"'))
    }
  })
  test(t.id+' · all editable fields stay text and never alter tags or attributes',()=>{
    const tags=html=>html.match(/<[^>]+>/g)
    for(const [field] of fields){
      for(const probe of ['</title><script>alert(1)</script>', '<img src=x onerror=alert(1)>', '</style><svg onload=alert(1)>', '"\'&<>','&lt;script&gt;','Été ☀ — 100%']){
        const edited=render({...original,[field]:probe})
        assert.deepEqual(tags(edited),tags(baseline))
        assert.ok(edited.includes(probe.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;")))
      }
    }
    assert.equal(render({...original,drawing:'<script>',palette:['red']}),baseline)
    assert.equal(render(initialCopy(t.id)),baseline)
  })
  test(t.id+' · whitespace, controls, non-string, length boundaries',()=>{
    for(const [field,,limit] of fields){
      for(const bad of ['   ','\x00',null,{},'x'.repeat(limit+1)])assert.throws(()=>render({...original,[field]:bad}))
      assert.ok(render({...original,[field]:'x'.repeat(limit)}).includes('x'.repeat(limit)))
    }
  })
}
