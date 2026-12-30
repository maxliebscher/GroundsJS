// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Static scatter can shade the skylight between the bodies even beyond
// the directional shadow window. Integrate small footprints over the
// terrain lattice instead of snapping each pebble to its nearest sample.
export function scatterSky(image,box,batch) {
  const {data,width,height}=image
  const sx=(width-1)/box.z, sz=(height-1)/box.w
  const m=batch.instanceMatrix.array
  const count=batch.userData?.fullCount ?? batch.count
  for(let k=0;k<16*count;k+=16){
    const x=(m[k+12]-box.x)*sx, z=(m[k+14]-box.y)*sz
    const radius=Math.hypot(m[k],m[k+1],m[k+2])
    const rx=Math.hypot(1.63*radius*sx,1),rz=Math.hypot(1.63*radius*sz,1)
    const weight=.69*radius*radius*sx*sz/(rx*rz)
    for(let j=Math.max(0,Math.ceil(z-rz));j<=Math.min(height-1,z+rz);j++){
      for(let i=Math.max(0,Math.ceil(x-rx));i<=Math.min(width-1,x+rx);i++){
        const f=Math.max(0,1-((x-i)/rx)**2-((z-j)/rz)**2)
        const a=4*(j*width+i)+3
        data[a]*=1-weight*f
      }
    }
  }
}

// Estimate open sky from opposing terrain slopes. A plane cancels at
// every radius. Skip incomplete pairs along sheet boundaries to avoid
// treating a clamped border as a ridge. Store visibility in unused alpha.
export function terrainSky(data,w,h,dx,dz) {
  function horizon(k,stride,limit,pitch) {
    let rise=0
    for(let r=1;r<=limit && r<=8;r*=2){
      const offset=stride*r
      rise=Math.max(rise,(data[k-offset]+data[k+offset]-2*data[k])/(2*r*pitch))
    }
    return rise/Math.sqrt(1+rise*rise)
  }
  for(let z=0;z<h;z++) for(let x=0;x<w;x++){
    const k=4*(z*w+x)
    const a=horizon(k,4,Math.min(x,w-1-x),dx)
    const b=horizon(k,4*w,Math.min(z,h-1-z),dz)
    data[k+3]=1-.42*(a+b)
  }
}
