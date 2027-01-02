import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {surfaceNames} from '../src/surfaces/index.js'
import {stations,roadZ,laneWidth,groundAt,roadLength,ballAt,cue,fps,frames,impacts,packX,packZ,
  sample,seconds,shotAt,shots,visibleMarks,roadCount,roadFinish,trackHolds,trackState,
  packBeats,poster,stop,radius,settleDepth,snowBeats,closeBeds,railX,railZ,thawProgress,meshProgress} from '../tools/story.mjs'
import {checks,gallery} from '../tools/media.mjs'
import {liveStep,sampleRate,wave} from '../tools/score.mjs'
import {drive} from '../examples/launch/drive.js'
import {roll,followRelief,rollingField,contactField} from '../examples/launch/roll.js'
import {DataTexture,PerspectiveCamera,Vector3} from 'three'
import {loopVerge,support,grade} from '../examples/launch/road-height.js'
import {groveFloor,mossCover} from '../examples/launch/forest.js'
import {sediment} from '../examples/launch/sediment.js'
import {course,roadCamera} from '../examples/launch/road.js'
import {marksCSV,cueSheetCSV} from '../tools/trailer.mjs'
import {analyse,luminance,reversals} from '../tools/check-run.mjs'
import {field,profile} from '../examples/launch/field.js'
import {cameraRig} from '../examples/launch/stage.js'
import {crane} from '../examples/launch/pack.js'
import {titles,typeset} from '../examples/launch/titles.js'

const end=cue('pack')
const runners=impacts.filter(e=>e.frame<cue('run'))
const shoes=runners.filter(e=>e.kind==='shoe')
const paws=runners.filter(e=>e.kind==='paw')
test('the story has no missing frames and holds the final card',()=>{
  assert.equal(fps,60)
  assert.equal(seconds,64.5)
  assert.deepEqual(shots.map(s=>[s.name,s.frames]),[
    ['snow',420],['mud',180],['grove',240],['rain',210],['thaw',240],['dune',180],
    ['run',1170],['clay',180],['track',450],['pack',600]
  ])
  assert.equal(seconds*fps,frames)
  let next=0
  for(const s of shots) {
    assert.ok(surfaceNames().includes(s.surface))
    assert.equal(s.from,next)
    assert.equal(shotAt(next),s)
    next+=s.frames
    assert.equal(shotAt(next-1),s)
    assert.equal(sample(s.name,s.frames-1,s.frames).frame,next-1)
  }
  assert.equal(next,frames)
  assert.equal(shots.at(-1).name,'pack')
  assert.equal(frames-end,10*fps)
  assert.deepEqual(ballAt(end),ballAt(end+54))
  assert.equal(ballAt(end).x,packX)
  assert.equal(ballAt(end).z,packZ)
  assert.ok(ballAt(end+138).lift>.34)
  assert.deepEqual(ballAt(frames-1),{...stop,lift:0,r:radius})
  const arrivals=visibleMarks(end+80)
  assert.deepEqual(arrivals.map(e=>e.kind).sort(),['paw','paw','paw','paw','shoe','shoe'])
  assert.deepEqual(arrivals.map(e=>e.frame-end),[30,41,51,60,67,74])
})
test('the longer approach keeps the approved bed and the ball lands once, rolls and stops',()=>{
  assert.deepEqual([end,frames],[3270,3870])
  assert.ok(Math.abs(poster.x-15.267701885539262)<1e-10)
  assert.ok(Math.abs(poster.z-.13280328834995092)<1e-10)
  const marks=impacts.filter(e=>e.frame>=end)
  assert.deepEqual(marks.filter(e=>e.frame<end+packBeats.rise).map(e=>e.frame-end),
    [30,41,51,60,67,74,178,180,185,200,207,209])
  assert.deepEqual(marks.filter(e=>e.kind==='ball').map(e=>e.frame),[end+packBeats.land])
  const {release,land,rest}=packBeats
  const spin=roll()
  for(let f=end+release;f<end+land;f++) assert.ok(ballAt(f).lift>0)
  assert.equal(ballAt(end+land).lift,0)
  assert.ok(settleDepth(rest/fps)>0)
  for(let i=land+1;i<=rest;i++) {
    const f=end+i,prev=ballAt(f-1),b=ballAt(f)
    const length=Math.hypot(b.x-prev.x,b.z-prev.z)
    assert.ok(length>0&&Math.abs(radius*spin[f].angleTo(spin[f-1])-length)<1e-7)
  }
  assert.deepEqual(spin[end+rest],spin.at(-1))
  assert.ok(stop.x-radius>poster.x+poster.left+poster.wordWidth)
  assert.ok(Math.abs((stop.z+radius)-(poster.z+poster.baseline))<1e-12)
})
test('the crane clears the horizon once and holds the complete word straight down for at least three seconds',()=>{
  const cam=new PerspectiveCamera(33,16/9,.012,138)
  const dir=new Vector3(),p=new Vector3()
  let clear=false,firstWidth,lastWidth
  assert.ok(frames-end-packBeats.overhead>=3*fps)
  for(let i=packBeats.rise;i<frames-end;i++){
    const q=sample('pack',i)
    crane(cam,q)
    cam.updateMatrixWorld()
    const horizon=-cam.rotation.x<cam.fov*Math.PI/360
    if(clear)assert.equal(horizon,false)
    if(!horizon)clear=true
    p.set(q.ball.x,q.ball.lift+radius,q.ball.z).project(cam)
    assert.ok(Math.abs(p.x)<.94&&Math.abs(p.y)<.9)
    if(i<packBeats.overhead)continue
    cam.getWorldDirection(dir)
    assert.ok(Math.abs(dir.y+1)<1e-10)
    const edge=poster.x+poster.left
    const x=p.set(edge,0,poster.z).project(cam).x
    const width=(p.set(edge+poster.wordWidth,0,poster.z).project(cam).x-x)/2
    assert.ok(x> -1&&width>.86&&width<.90)
    firstWidth??=width
    lastWidth=width
  }
  assert.ok(clear&&lastWidth>firstWidth)
})
test('the two lines of prints stay above the word with room for their rims',()=>{
  const shown=visibleMarks(frames-1).filter(e=>e.kind!=='ball'&&Math.abs(e.x-poster.x)<poster.width/2+.11)
  assert.ok(shown.filter(e=>e.kind==='paw').length>=5)
  assert.ok(shown.filter(e=>e.kind==='shoe').length>=3)
  for(const e of shown) {
    const reach=e.kind==='paw'?.046:.083
    assert.ok(e.z+reach<poster.z+poster.baseline-.247)
  }
})
test('the lower credits share a baseline for at least three seconds',()=>{
  const lines=[]
  const c={save(){},restore(){},clearRect(){},setTransform(){},
    fillText(text,x,y){lines.push([text,x,y,this.textAlign,this.globalAlpha])}}
  const draw=titles({width:1920,height:1080,getContext:()=>c})
  const {overhead,fade,clear}=packBeats
  assert.ok(fade>overhead&&frames-end-clear>=3*fps)
  draw(sample('pack',fade))
  assert.equal(lines.length,0)
  draw(sample('pack',clear))
  assert.deepEqual(lines,[
    ['58 grounds for Three.js',96,984,'left',1],
    ['github.com/maxliebscher/GroundsJS',1824,984,'right',1]
  ])
  assert.match(c.font,/^600 .*"Inter Tight"$/)
})
test('a snow ridge survives at the tightest joins of the supplied 800 weight',()=>{
  // Ink bounds in 2048 units per em, scaled to the 512 px layout grid.
  const ink={r:[201.25,21,200.25],o:[302.75,10.5,292.25],s:[280,8.5,271.5],J:[282,1.75,261]}
  for(const pair of ['ro','sJ']) {
    const {glyphs:[a,b]}=typeset(pair,ch=>{
      const [width,left,right]=ink[ch]
      return {width,actualBoundingBoxLeft:-left,actualBoundingBoxRight:right}
    })
    const gap=b.x+ink[b.glyph][1]-(a.x+ink[a.glyph][2])
    assert.ok(gap>=.06*89.75)
  }
})
test('the count holds for 2.5 seconds and the three track states are separated by half a second',()=>{
  assert.equal(roadCount.word,surfaceNames().length+' grounds')
  assert.ok(roadCount.from>=roadFinish)
  assert.equal(roadCount.to-roadCount.from,2.5*fps)
  assert.equal(roadCount.to,cue('clay'))
  assert.deepEqual(trackHolds.map(h=>h.word),['Dry','Wet','Worn'])
  assert.equal(trackHolds.at(-1).to,cue('pack')-cue('track'))
  for(const {from,to} of [roadCount,...trackHolds]) assert.ok(to-from>=1.8*fps)
  for(const [i,{from,to}] of trackHolds.entries()){
    for(let f=from;f<to;f++)
      assert.deepEqual(trackState(f/fps),{rain:i>0?1:0,wheel:i>1?1:0})
    if(i>0) {
      const prev=trackHolds[i-1]
      assert.equal(from-prev.to,fps/2)
      const middle=trackState((from+prev.to)/(2*fps))
      assert.equal(i===1?middle.rain:middle.wheel,.5)
    }
  }
})
test('the contact sheet shows every line after the ground has settled',()=>{
  const proofs=new Map(checks.map(([name,shot,i])=>[name,cue(shot)+i]))
  const road=proofs.get('whole-road')
  assert.ok(road>=roadCount.from&&road<roadCount.to)
  for(const {word,from,to} of trackHolds) {
    const f=proofs.get(word.toLowerCase())-cue('track')
    assert.ok(f>=from&&f<to,word)
  }
  assert.ok(proofs.get('hold')>=cue('pack')+6*fps)
})
test('one ballistic bounce, then a single boot for more than a second before the paws',()=>{
  const {release,hit,roll,shoe,paw}=snowBeats
  const opening=impacts.filter(e=>e.frame<cue('mud'))
  assert.equal(visibleMarks(0).length,0)
  assert.equal(ballAt(0).r,.0335)
  assert.deepEqual(opening.map(e=>e.frame),[36,48,180,264,282,330,348])
  assert.deepEqual(opening.map(e=>e.kind),['ball','ball','shoe','paw','paw','paw','paw'])
  assert.equal(ballAt(hit).lift,0)
  assert.equal(ballAt(roll).lift,0)
  for(const [a,b] of [[release,hit],[hit,roll],[end+packBeats.release,end+packBeats.land]]){
    for(let i=a+1;i<b;i++){
      const gravity=(ballAt(i-1).lift-2*ballAt(i).lift+ballAt(i+1).lift)*fps*fps
      assert.ok(Math.abs(gravity+9.81)<1e-8)
      assert.ok(ballAt(i).lift>0)
    }
  }
  for(let f=roll;f<end;f++)assert.equal(ballAt(f).lift,0)
  assert.ok(paw-shoe-8>=fps)
  assert.equal(paws[0].frame,paw)
  assert.equal(shoes[0].frame,shoe)
  for(let f=shoe;f<paw;f++)assert.deepEqual(visibleMarks(f),opening.slice(0,3))
})

test('the approach alternates feet and leaves breathing room around cuts',()=>{
  assert.equal(cue('mud'),420)
  assert.equal(cue('grove'),600)
  assert.equal(cue('rain'),840)
  for(const shot of shots){
    const from=shot.from,to=from+shot.frames
    const contacts=impacts.filter(e=>e.frame>=from&&e.frame<to)
    assert.ok(contacts.length,shot.name)
    assert.ok(contacts[0].frame>=from+30,shot.name)
    assert.ok(contacts.at(-1).frame<to-29,shot.name)
    assert.deepEqual(visibleMarks(from),[])
  }
  for(const [i,e] of shoes.entries()){
    assert.ok(e.x<ballAt(e.frame).x)
    assert.ok(Math.cos(e.yaw)>.98)
    if(i)assert.equal(e.side,-shoes[i-1].side)
  }
  for(let i=0;i<paws.length;i+=2){
    const [front,rear]=paws.slice(i,i+2)
    assert.equal(rear.frame-front.frame,18)
    assert.equal(front.side,-rear.side)
    assert.ok(front.x>rear.x&&Math.cos(rear.yaw)>0)
    if(i)assert.equal(front.side,-paws[i-2].side)
  }
  assert.ok(paws.some(e=>e.x>ballAt(e.frame).x))
  assert.ok(shoes.some(e=>shotAt(e.frame).name==='grove'&&ballAt(e.frame).x-e.x<.33))
})
test('sediment beds are deterministic and the walked strip retains fines but no large stones',()=>{
  const trail=[{u:1.6,v:1.2,sx:.38,sz:.26}]
  const a=sediment(327,384,trail),b=sediment(327,384,trail),other=sediment(401,384,trail)
  try {
    assert.deepEqual(a.image.data,b.image.data)
    assert.notDeepEqual(a.image.data,other.image.data)
    const {width,height,data}=a.image
    let gravel=0,large=0,small=0
    for(let i=0;i<width*height;i++){
      const cap=data[4*i],stone=data[4*i+1]
      if(stone)gravel++
      if(cap>80)large++
      if(Math.abs(i%width-width/2)<25&&Math.abs(Math.floor(i/width)-height/2)<18){
        assert.equal(stone,0)
        if(cap)small++
      }
    }
    assert.ok(large>250&&gravel>1000&&small>80)
  } finally {a.dispose();b.dispose();other.dispose()}
})
test('low moss pads carry both boots and leave most of the forest floor open',()=>{
  const {bed,at}=groveFloor()
  const boots=shoes.filter(e=>shotAt(e.frame).name==='grove')
  assert.equal(boots.length,2)
  try {
    for(const boot of boots){
      const samples=[]
      for(let i=-7;i<=7;i++)for(let j=-2;j<=2;j++){
        const a=i*.02,b=j*.02,c=Math.cos(boot.yaw),s=Math.sin(boot.yaw)
        samples.push(at(boot.x+a*c-b*s,boot.z+a*s+b*c))
      }
      const variation=Math.max(...samples)-Math.min(...samples)
      assert.ok(variation<.009&&variation>.001)
      assert.ok(mossCover(boot.x,boot.z)>.94)
    }
    let cover=0,count=0,lo=Infinity,hi=-Infinity
    for(let x=14.4;x<16.9;x+=.02)for(let z=-.67;z<.38;z+=.02){
      cover+=mossCover(x,z)
      count++
      lo=Math.min(lo,at(x,z))
      hi=Math.max(hi,at(x,z))
    }
    assert.ok(cover/count>.35&&cover/count<.45)
    assert.ok(hi-lo<.13)
    for(const [f,height] of [[0,.097238586],[54,.041689796],[133,.102601681],[168,.080838887],[239,.050749967]]){
      const b=sample('grove',f).ball
      assert.ok(Math.abs(at(b.x,b.z)-height)<1e-8,'rolling support at '+f)
    }
    const p=bed.mesh.geometry.attributes.position
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),z=p.getZ(i)
      if(Math.abs(x-15.45)<.69&&Math.abs(z)<.25)
        assert.ok(Math.abs(at(x,z)-p.getY(i))<.00001)
    }
  } finally { bed.dispose() }
})
test('the thaw exposes low wet soil first and the mesh has a quiet interval on either side',()=>{
  const shot=shotAt(cue('thaw')), land=field(shot)
  const dry=contactField(land,shot,.5), half=contactField(land,shot,2), wet=contactField(land,shot,3.5)
  let pools=0, remaining=0, opened=0
  for(let x=land.mid-.55;x<land.mid+.35;x+=.03)for(let z=-.34;z<.42;z+=.03){
    const a=dry.at(x,z),b=half.at(x,z),c=wet.at(x,z)
    assert.ok(a>=b&&b>=c&&c>=.002)
    if(c===.002)pools++
    if(c>.047)remaining++
    if(b>.035&&c<.026)opened++
  }
  assert.ok(pools>40&&remaining>40&&opened>40)
  for(const [s,amount] of [[0,0],[.5,0],[2,.5],[3.5,1],[4,1]])assert.equal(thawProgress(s),amount)
  for(const [s,amount] of [[0,0],[.5,0],[1.05,1],[1.95,1],[2.5,0],[3,0]])assert.equal(meshProgress(s),amount)
})
test('the sunrise stays ahead during the bounce, then the lens sinks to the boot without turning',()=>{
  const cam=new PerspectiveCamera(38,16/9,.018,116), p=new Vector3()
  const land=field(shotAt(0)),boot=shoes[0]
  let last
  for(let f=0;f<cue('mud');f++){
    const q=sample('snow',f)
    cameraRig(cam,cam,q,land)
    cam.updateMatrixWorld()
    assert.equal(cam.rotation.y,0)
    assert.equal(cam.rotation.z,0)
    if(last){
      assert.ok(cam.position.y<=last.height && cam.position.z<=last.z)
      assert.ok(cam.rotation.x<=last.pitch && cam.rotation.x>last.pitch-.004)
    }
    last={height:cam.position.y,pitch:cam.rotation.x,z:cam.position.z}
    if(f<=snowBeats.roll){
      p.set(.183,.099,-.988).add(cam.position).project(cam)
      assert.ok(p.x>.15&&p.x<.72&&p.y>.46&&p.y<.86)
      p.set(0,0,-1).add(cam.position).project(cam)
      assert.ok(p.y>.26&&p.y<.63)
    }
    if(f<=snowBeats.release){
      const b=q.ball
      p.set(b.x,land.at(b.x,b.z)+b.lift-.106*q.shot.depth,b.z).project(cam)
      assert.ok(p.y>1)
    }
    if(f>=boot.frame+8 && f<boot.frame+8+fps){
      assert.ok(cam.position.y<.32 && -cam.rotation.x>cam.fov*Math.PI/360)
      for(const x of [boot.x-.145,boot.x+.145]){
        p.set(x,land.at(x,boot.z),boot.z).project(cam)
        assert.ok(Math.abs(p.x)<.985&&Math.abs(p.y)<.45)
      }
    }
  }
})
test('cuts match the ball and the camera never backs up',()=>{
  const cam=new PerspectiveCamera(39,16/9,.018,116)
  const p=new Vector3()
  let out
  for(const shot of shots){
    const base=field(shot)
    let last,incoming
    for(let i=0;i<shot.frames;i++){
      const q=sample(shot.name,i), b=q.ball,land=contactField(base,shot,q.s)
      cameraRig(cam,cam,q,land)
      cam.updateMatrixWorld()
      if(last&&!['track','pack'].includes(shot.name))assert.ok(cam.position.x>=last.x,shot.name)
      last=cam.position.clone()
      p.set(b.x,land.at(b.x,b.z)+b.r+b.lift-.106*shot.depth,b.z).project(cam)
      if(!i)incoming=p.clone()
      if(i>=30&&i<shot.frames-30&&shot.name!=='pack'){
        // The fall enters through the top. Check the central band after landing.
        assert.ok(Math.abs(p.x)<.55)
        if(shot.name!=='snow'||i>=snowBeats.roll)assert.ok(Math.abs(p.y)<.45,shot.name)
      }
    }
    if(out) {
      // The one cut from a landscape to a close view leaves the distant
      // ball just below centre in the frame that shows all 58 beds.
      const aerial=shot.name==='clay'
      assert.ok(Math.abs(incoming.x-out.x)<(aerial?.12:.09),shot.name+' horizontal cut')
      assert.ok(Math.abs(incoming.y-out.y)<(aerial?.26:.14),shot.name+' vertical cut')
    }
    out=p.clone()
  }
})
test('seeking is independent of the order of drawing',()=>{
  const moments=shots.map(s=>sample(s.name,7,13))
  for(const q of moments.toReversed()){
    assert.deepEqual(sample(q.shot.name,7,13),q)
    assert.deepEqual(sample(q.shot.name,q.frame-q.shot.from),q)
  }
  for(const e of impacts) {
    assert.ok(Number.isInteger(e.frame)&&e.frame>=0&&e.frame<frames)
    assert.ok(Number.isFinite(e.x+e.z+e.force+e.yaw))
  }
  assert.throws(()=>sample('missing',0),RangeError)
})
test('angular travel matches distance on each height profile',()=>{
  const spins=roll(),again=roll()
  for(const shot of shots){
    if(shot.name==='pack')continue
    const base=profile(shot)
    for(let i=1;i<shot.frames;i+=7){
      const field=contactField(base,shot,i/fps)
      const f=shot.from+i, a=ballAt(f-1), b=ballAt(f)
      const length=Math.hypot(b.x-a.x,b.z-a.z,field.at(b.x,b.z)-field.at(a.x,a.z))
      assert.ok(Math.abs(spins[f].angleTo(spins[f-1])*b.r-length)<1e-7)
      assert.deepEqual(spins[f],again[f])
    }
  }
})
test('spherical support spans a narrow joint and keeps the seam deterministic across seeks',()=>{
  const joint=(x,z)=>Math.abs(x)<.005?-.031:.002*z
  const at=(x,z)=>support(x,z,.0335,joint)
  assert.ok(at(0,0)>-.003)
  const land=rollingField(at),run=shotAt(cue('run'))
  const a=roll(),b=roll()
  followRelief(a,run,land)
  const cut=run.from+426
  followRelief(b,run,land,run.from,cut)
  followRelief(b,run,land,cut)
  for(let f=run.from;f<run.from+run.frames;f++)assert.ok(a[f].equals(b[f]))
})
test('live input rolls, the pair follows, then drawing can sleep',()=>{
  const play=drive()
  play.keys.add('d')
  for(let i=0;i<100;i++) play.update(1/fps)
  const q=play.update(1/fps)
  assert.ok(q.ball.x>2&&Math.abs(q.ball.z-roadZ(q.ball.x))<.55)
  assert.ok(q.marks.some(e=>e.kind==='shoe')&&q.marks.some(e=>e.kind==='paw'))
  assert.ok(q.marks.every(e=>e.x<q.ball.x))
  const previous=q.spin.clone(), land=profile(q.shot)
  const x=q.ball.x,z=q.ball.z,y=land.at(x,z)
  play.update(1/fps)
  const length=Math.hypot(q.ball.x-x,q.ball.z-z,land.at(q.ball.x,q.ball.z)-y)
  assert.ok(Math.abs(previous.angleTo(q.spin)*q.ball.r-length)<1e-7)
  assert.ok(q.rolling.length>20)
  assert.ok(Math.abs(land.at(x,z)-land.at(x+roadLength,z))<1e-8)
  play.keys.clear()
  play.pointer.z=-1
  for(let i=0;i<40;i++) play.update(1/fps)
  play.pointer.z=0
  for(let i=0;i<160;i++) play.update(1/fps)
  assert.equal(play.update(1/fps).active,false)
  assert.ok(q.ball.z-roadZ(q.ball.x)<-.45)
})
test('the shore joins at identical heights on successive laps',()=>{
  for(let i=0;i<70;i++) {
    const x=.71*i-6,z=roadZ(x)+Math.sin(i)*1.69
    assert.ok(Math.abs(loopVerge(x,z)-loopVerge(x+roadLength,z))<1e-8)
  }
})
test('turns stay on the road and do not leave the followers on the previous lap',()=>{
  const game=drive()
  game.keys.add('d')
  game.keys.add('s')
  let wrapped=false
  for(let i=0,x=0;i<1100;i++){
    const q=game.update(1/fps)
    if(q.ball.x<x) wrapped=true
    x=q.ball.x
    assert.ok(Math.abs(q.ball.z-roadZ(x))<=.531)
    const mark=q.marks.at(-1)
    if(mark){
      assert.ok(Math.abs(mark.z-roadZ(mark.x))<.555)
      assert.ok(Math.abs(mark.x-x)<.91)
      assert.equal(mark.ground,groundAt(mark.x,mark.z))
    }
  }
  assert.ok(wrapped)
  game.keys.delete('d')
  for(let i=0;i<180;i++)game.update(1/fps)
  assert.equal(game.update(1/fps).active,false)
})
test('seeded contact sound is repeatable and has a stereo WAV header',()=>{
  const a=liveStep(shoes[0])
  assert.deepEqual(liveStep(shoes[0]),a)
  assert.ok(a.left.every(Number.isFinite)&&a.left.some(x=>Math.abs(x)>.1))
  const wav=wave(a), v=new DataView(wav.buffer)
  assert.equal(v.getUint16(22,true),2)
  assert.equal(v.getUint32(24,true),sampleRate)
  assert.equal(v.getUint32(40,true),4*a.left.length)
})
test('the README count and media slots follow the registry and edit',()=>{
  const readme=readFileSync(new URL('../README.md',import.meta.url),'utf8')
  assert.ok(readme.includes(surfaceNames().length+' surfaces'))
  assert.ok(readme.includes(seconds+' seconds'))
  for(const [name,shot,i] of gallery) {
    assert.ok(readme.includes('docs/media/'+name))
    assert.equal(shotAt(cue(shot)+i).name,shot)
    if(name!=='launch.jpg'){
      const time=((cue(shot)+i)/fps).toFixed(3)
      assert.ok(readme.includes('launch.html?t='+time+'"><img src="https://raw.githubusercontent.com/maxliebscher/GroundsJS/main/docs/media/'+name),name)
    }
  }
})

test('the close pass uses one level rail at constant speed, then rises once',()=>{
  const cam=new PerspectiveCamera(42,16/9,.018,116), p=new Vector3()
  const run=shotAt(cue('run'))
  const speed=.64/fps
  assert.equal(roadFinish-run.from,12*fps)
  assert.equal(roadCount.from-roadFinish,5*fps)
  let angle,y,prev,origin
  for(let f=0;f<run.frames;f++) {
    const q=sample('run',f)
    roadCamera(cam,q)
    cam.updateMatrixWorld()
    angle??=cam.quaternion.clone()
    assert.ok(angle.equals(cam.quaternion))
    if(q.frame<=roadFinish){
      y??=cam.position.y
      origin??=cam.position.clone()
      assert.equal(cam.fov,43)
      assert.equal(cam.position.y,y)
      const x=railX(q.frame)
      assert.ok(Math.abs(cam.position.x-origin.x-speed*f)<1e-10)
      assert.ok(Math.abs(cam.position.z-origin.z-(railZ(x)-railZ(railX(run.from))))<1e-10)
      // Water and the opposite shore remain above the far lane.
      p.set(x,grade(x),roadZ(x)-laneWidth).project(cam)
      assert.ok(p.y<.62)
      const b=q.ball
      assert.ok(Math.abs(b.z-roadZ(b.x)+.287)<1e-9)
      p.set(b.x,support(b.x,b.z,radius)+radius,b.z).project(cam)
      assert.ok(p.x>.02&&p.x<.33&&Math.abs(p.y)<.2)
    }else{
      assert.equal(railX(q.frame),railX(roadFinish))
      assert.ok(cam.position.x>prev.x)
      assert.ok(cam.position.y>prev.y)
      assert.ok(cam.position.z>prev.z)
    }
    prev=cam.position.clone()
  }
  assert.ok(cam.position.distanceTo(new Vector3(18.84,6.41,12.41))<.001)
  assert.ok(Math.abs(cam.fov-52.4)<.001)
  cam.getWorldDirection(p)
  assert.ok(p.distanceTo(new Vector3(13.42,1.44,0).sub(cam.position).normalize())<1e-5)
})
test('the ball clears the tall foreground beds from the low rail',()=>{
  const camera=new PerspectiveCamera(43,16/9,.018,116)
  const map=new DataTexture(),sun={value:new Vector3(.222,.788,-.857).normalize()}
  const {at}=course({sun},{gravel:map,gravelNormal:map,lawn:map}).userData
  const centre=new Vector3(),ray=new Vector3()
  for(let f=0;f<=roadFinish-cue('run');f+=2){
    const q=sample('run',f),{x,z}=q.ball
    roadCamera(camera,q)
    centre.set(x,support(x,z,radius,at)+radius,z)
    // Trace from just outside the felt to the near bank across both lanes.
    for(let j=4;j<=85;j++){
      ray.copy(centre).lerp(camera.position,j/155)
      assert.ok(ray.y-at(ray.x,ray.z)>.025,'obstructed at run frame '+f)
    }
  }
  map.dispose()
})
test('the close stretch has ten different pairs and only those pairs leave contacts',()=>{
  const roster=stations.flatMap(s=>[s.shoe,s.paw])
  assert.deepEqual(roster.slice().sort(),surfaceNames().sort())
  assert.equal(stations.length,29)
  assert.equal(closeBeds.length,10)
  const contacts=impacts.filter(e=>shotAt(e.frame).name==='run')
  assert.equal(contacts.length,3*closeBeds.length)
  for(const [i,s] of closeBeds.entries()){
    assert.equal(s.frames,72)
    if(i)assert.equal(s.frame-closeBeds[i-1].frame,s.frames)
    assert.ok(Math.abs(roadZ(s.x)-railZ(s.x))<.17)
    const group=contacts.slice(3*i,3*i+3)
    assert.deepEqual(group.map(e=>e.frame),[s.frame,s.frame,s.frame+12])
    assert.deepEqual(group.map(e=>e.ground),[s.shoe,s.paw,s.paw])
    for(const e of group) assert.equal(groundAt(e.x,e.z),e.ground)
  }
  for(const m of impacts){
    assert.ok(m.foot&&m.force>0&&surfaceNames().includes(m.ground))
    if(m.kind!=='ball')assert.match(m.foot,/left|right/)
  }
})
test('the sound sheet follows every contact including simultaneous pairs',()=>{
  const [top,...samples]=cueSheetCSV().trimEnd().split('\n')
  assert.equal(top,'frame,mm:ss:ff,sample48000,seconds,shot,ground,foot,force,action')
  assert.equal(samples.length,impacts.length)
  const [header,...lines]=marksCSV().trimEnd().split('\n')
  assert.equal(header,'frame,ground,foot,force,shot')
  assert.equal(lines.length,impacts.length)
  for(const [i,event] of impacts.entries()){
    const [frame,ground,foot,force,shot]=lines[i].split(',')
    const [id,tc,audio,seconds,location,bed,limb,level,action]=samples[i].split(',')
    const [m,s,f]=tc.split(':').map(Number)
    assert.equal((60*m+s)*fps+f,event.frame)
    assert.equal(Number(audio),event.frame*sampleRate/fps)
    assert.equal(Math.round(Number(seconds)*fps),event.frame)
    assert.deepEqual([id,bed,limb,level,location],[frame,ground,foot,force,shot])
    assert.equal(action,event.kind)
    assert.equal(Number(frame),event.frame)
    assert.equal(ground,event.ground)
    assert.equal(foot,event.foot)
    assert.equal(shot,shotAt(event.frame).name)
    assert.ok(Math.abs(Number(force)-event.force)<.000006)
  }
})
test('both lanes stay near centre for at least 0.8 seconds per close pair and all 58 appear in the rise',()=>{
  const cam=new PerspectiveCamera(42,16/9,.018,116)
  const run=shotAt(cue('run'))
  const beds=stations.flatMap(({x,shoe,paw})=>[shoe,paw].map((name,i)=>({
    name,position:new Vector3(x,grade(x),roadZ(x)+(i-.5)*laneWidth),visible:0,maximum:0,minWidth:Infinity
  })))
  const v=new Vector3()
  for(let i=0;i<run.frames;i++){
    roadCamera(cam,sample('run',i))
    cam.updateMatrixWorld()
    for(const [index,b] of beds.entries()) {
      v.copy(b.position).project(cam)
      b.visible=Math.abs(v.x)<1&&Math.abs(v.y)<1&&Math.abs(v.z)<1?b.visible+1:0
      b.maximum=Math.max(b.maximum,b.visible)
      const beat=stations[index>>1]
      const age=i+run.from-beat.frame
      if(i+run.from>=roadCount.from){
        assert.ok(Math.abs(v.x)<.81&&v.y>-.54&&v.y<.11)
        for(const d of [-.384,.384]){
          const x=beat.x+d
          v.set(x,grade(x),roadZ(x)+(index%2?1:-1)*laneWidth).project(cam)
          assert.ok(Math.abs(v.x)<.81&&Math.abs(v.y)<.54,b.name+' cropped in the hold')
        }
      }
      if(beat.frame!==null&&Math.abs(age)<=.4*fps){
        assert.ok(Math.abs(v.x)<.38&&Math.abs(v.y)<.46,b.name)
        assert.ok(b.visible,b.name+' left the frame during contact')
        const left=b.position.clone(), right=b.position.clone()
        for(const [side,dx] of [[left,-.35],[right,.35]]){
          side.x+=dx
          side.y=grade(side.x)
          side.z+=roadZ(side.x)-roadZ(beat.x)
        }
        b.minWidth=Math.min(b.minWidth,960*(right.project(cam).x-left.project(cam).x))
      }
    }
  }
  for(const b of beds) if(Number.isFinite(b.minWidth)) assert.ok(b.minWidth>350,b.name+' too small during contact '+b.minWidth)
  const short=beds.filter(b=>b.maximum<fps*1.2).map(b=>[b.name,b.maximum])
  assert.deepEqual(short,[])
})
test('the luminance check separates gradual motion from repeated large reversals',()=>{
  const flat=luminance(Buffer.alloc(160*90*3,128))
  assert.ok(Math.abs(flat.mean-.21586)<.00001)
  assert.equal(reversals([.2,.22,.33,.41,.42,.41,.415]).peak,0)
  const count=shotAt(cue('run')).frames
  assert.ok(analyse(Array(count).fill(flat)).summary.pass)
  const pulse=Array.from({length:count},(_,i)=>({...flat,quadrants:[.28+(i%2)*.08,.2,.2,.2]}))
  assert.equal(analyse(pulse).summary.pass,false)
  assert.throws(()=>analyse(pulse.slice(1)),/Expected/)
})
