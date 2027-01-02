import assert from 'node:assert/strict'
import {createGrounds} from '../src/index.js'
import {PlaneGeometry,BufferAttribute} from 'three'
const paths=[{points:[[0,-16],[0,16]],width:3.7},{points:[[-15,5],[-3,5],[0,5],[8,5],[13,7]],width:2.1}]
const g=createGrounds({paths}),f=createGrounds({paths})
const p=new PlaneGeometry(10,12,168,200).rotateX(-Math.PI/2),att=new BufferAttribute(new Float32Array(p.attributes.position.count*4),4)
g.apply(p,{attribute:att})
const src=p.attributes.position.array.slice()
g.apply(p,{attribute:att})
assert.deepEqual(src,p.attributes.position.array)
assert.equal(g.at(9,-9),0)
assert.deepEqual(g.normal(9,-9),[0,1,0])
assert(g.at(0,0)>g.at(.75,0))
for(let i=0;i<2000;i++){
 const x=(i%211-100)*.022,z=4+Math.sin(.19*i)
 const a=g.sample(x,z)
 assert.deepEqual(a,f.sample(x,z));assert(Math.abs(Math.hypot(...g.normal(x,z))-1)<1e-6)
 assert(Math.abs(a.y)<.2&&a.rut>=0&&a.wet>=0&&a.mask<=1)
 assert(Math.abs(a.y-g.at(x+.0005,z))<.002)
}
assert.throws(()=>createGrounds({paths:[[[1,1],[1,1]]]}))
console.log('GroundsJS OK',p.attributes.position.count,'vertices, height range (m)',p.boundingBox.min.y,p.boundingBox.max.y)

// raised areas, sunken ways and uneven ground
const square=[[0,0],[10,0],[10,8],[0,8]],raised=createGrounds({areas:[{points:square,lift:.15,ragged:0}]})
assert(Math.abs(raised.at(5,4)-.15)<1e-9);assert.equal(raised.at(12,4),0);assert(raised.at(0,4)>0&&raised.at(0,4)<.15)
const rim=createGrounds({areas:[{points:square,lift:.15,ragged:0,reach:2}]});assert.equal(rim.at(5,4),0);assert(rim.at(.6,4)>.1)
const sunken=createGrounds({paths:[{points:[[0,-9],[0,9]],width:3,strength:0,sink:.1}]});assert(Math.abs(sunken.at(0,0)+.1)<1e-9);assert.equal(sunken.at(3,0),0)
const rough=createGrounds({uneven:.05});let lo=1,hi=-1;for(let i=0;i<4000;i++){const y=rough.at(i%63*.7,i*.031);lo=Math.min(lo,y);hi=Math.max(hi,y)}
assert(lo<-.012&&hi>.012&&hi<.05&&lo>-.05)
assert.throws(()=>createGrounds({areas:[{points:[[0,0],[1,1]]}]}),RangeError);assert.throws(()=>createGrounds({areas:[{points:square,soft:0}]}),RangeError)

// an explicit wheel path far away must not change an old-style path
{
  const oldOnly=createGrounds({paths:[{points:[[0,0],[20,0]],width:3.7,strength:1}]})
  const mixed=createGrounds({paths:[
    {points:[[0,0],[20,0]],width:3.7,strength:1},
    {points:[[200,0],[220,0]],width:3.7,tread:'tractor',strength:1}
  ]})
  for(let x=1;x<10;x+=.5)for(let z=0;z<2;z+=.05){
    const a=oldOnly.sample(x,z,{}).y
    const b=mixed.sample(x,z,{}).y
    assert(Math.abs(a-b)<1e-9)
  }
}

