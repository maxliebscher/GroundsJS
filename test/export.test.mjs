// Added a check for the module paths in the exported comparison page.
// Updated the oak and plant geometry imports checked in the exported studies.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createGrounds } from '../src/height.js'
import { writeGround } from '../tools/export-ground.mjs'
import { buildSite } from '../tools/site.mjs'

test('the exported comparison page can load every module in its import map', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ground-site-'))
  try {
    await buildSite(dir)
    for (const [folder,name] of [['compare-nodes','index.html'],['','moss.html']]) {
      const page = join(dir, 'examples', folder)
      const html = await readFile(join(page, name), 'utf8')
      const { imports } = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1])
      for (const [key, file] of Object.entries(imports)) {
        assert.ok(!file.includes('node_modules'), key)
        const path = key === 'three/addons/' ? file + 'utils/BufferGeometryUtils.js' : file
        assert.ok((await readFile(join(page, path))).length, key)
      }
    }
    for (const file of ['LICENSE','NOTICE','src/geometry.js','src/trunk-flare.js'])
      assert.deepEqual(await readFile(join(dir,'vendor/weedsjs',file)),await readFile(join('node_modules/weedsjs',file)))
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('offline maps preserve metre coordinates, X stride and dry level sentinels',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'ground-'))
  try {
    const grid=createGrounds({height:(x,z)=>10*z+x}).bake({size:[4,3],resolution:[5,4]})
    await writeGround(grid,dir)
    const meta=JSON.parse(await readFile(join(dir,'ground.json'),'utf8'))
    const y=await readFile(join(dir,meta.maps.height))
    assert.equal(y.length,4*5*4)
    assert.equal(y.readFloatLE(0),-17)
    assert.equal(y.readFloatLE(4),-16)
    assert.equal(y.readFloatLE(20),-7)
    const water=await readFile(join(dir,meta.maps.puddleLevel))
    assert(Number.isNaN(water.readFloatLE(0)))
  } finally {
    await rm(dir,{recursive:true,force:true})
  }
})
