// The dry, flooded and driven beds all use the same metre grid. Red, green
// and blue are signed distances to the three dies, never surface colours.
export const trackBed=/* glsl */`
uniform sampler2D dies;
struct Bed {
  float top, rock, fill, trough, rim, rain, wheel, tread, spray, rut;
};

Bed cartBed(vec2 p,vec3 load) {
  vec2 soilUV=(p-vec2(mid,0.))/vec2(4.8,3.2)+.5;
  vec2 bed=texture2D(hills,soilUV).rg;
  vec3 grit=texture2D(grain,(p*57.+.5)/256.).rgb-.5;
  vec3 sand=texture2D(grain,(p*231.+.5)/256.).rgb-.5;
  vec2 q=p-vec2(mid,-.467);
  float flood=1.86*wet-.93-clamp(q.x-.048*grit.y-.27*q.y,-.73,.73);
  float axle=1.84*wear-.92-clamp(q.x-.079*abs(q.y),-.74,.74);
  float rain=smoothstep(-.19,.18,flood);
  float wheel=smoothstep(-.075,.064,axle);
  float wash=4.*rain*(1.-rain),push=exp(-sq((axle+.062)*13.));
  // Loose crumbs on the flooded bank slump into the rut.
  // Filter along the wheel path, keeping its steep cross-section intact.
  float bankWater=rain*smoothstep(-.052,.051,p.y);
  if(bankWater>0.){
    vec2 k=vec2(.012/4.8,0.);
    vec2 nearPair=textureLod(hills,soilUV-k,0.).rg+textureLod(hills,soilUV+k,0.).rg;
    vec2 farPair=textureLod(hills,soilUV-2.*k,0.).rg+textureLod(hills,soilUV+2.*k,0.).rg;
    bed=mix(bed,(6.*bed+4.*nearPair+farPair)/16.,bankWater);
  }

  // Chevron lugs compact a strip along the lower bowls. A ridge of wet
  // spoil is pushed up on either side, leaving broken edges between lugs.
  float lane=q.y-.066+.029*sin(4.1*q.x+.46);
  float line=abs(lane+.011*grit.z);
  float band=1.-smoothstep(.062,.098,line);
  float pitch=fract((q.x-.73*abs(lane)+.011*grit.y)/.116);
  float lug=1.-smoothstep(.106,.195,abs(pitch-.5));
  float tread=wheel*band*(.26+.74*lug);
  float rut=abs(fract((p.x+.66*abs(p.y-.127)-.019*sin(p.x*7.9))/.145)-.5);
  float block=1.-smoothstep(.094,.2,rut);
  // Individual lug marks survive below the water, but the lip follows
  // the mean tyre depth, with no repeating pitch at the shoreline.
  float bankLevel=bed.r-.03*wheel*bed.y+.019+.047*wheel;
  float submerged=bankWater*(1.-smoothstep(.013,.032,abs(bankLevel)));
  float tyre=wheel*bed.y*(.024+.019*mix(block,.289,submerged)+.006*grit.x*(1.-submerged));
  float bank=wheel*exp(-sq((line-.095)*65.))*(.005+.012*grit.y);

  // Lugs bridge the steep walls and press into the broad faces on either side.
  vec2 shear=vec2(-.005*band+.007*tread,lane*.11*band);
  vec2 uv=.5+(q+wheel*shear+(grit.rg+.51*sand.rg)*(.0048-.002*wheel+.002*tread))/vec2(1.6,.8);
  vec3 dist=(texture2D(dies,clamp(uv,0.,1.)).rgb-.5)*.08889;
  float bearing=mix(.14,1.,smoothstep(.002,.028,abs(dist.b)));
  tread*=bearing;
  bank*=bearing;
  dist.b-=tread*(.004+.009*grit.b+.005*sand.g);
  // Fill the old relief with sediment at the head of the wave. The new
  // cutting emerges behind it. No interpolation between glyph images.
  float sd=max(dist.r-.109*smoothstep(-.155,.008,flood),
               dist.g-.109*max(1.-smoothstep(-.035,.112,flood),smoothstep(-.061,.026,axle)));
  sd=max(sd,dist.b-.109*(1.-smoothstep(-.025,.069,axle)));
  float edge=smoothstep(-.004+.001*wheel,.008-.003*wheel,sd);
  float rim=exp(-sq((sd+.005)*194.))*(.0065+.006*grit.z+.0045*sand.r);
  float dish=.028+.009*smoothstep(.001,.028,sd)+.004*grit.r+.003*sand.g;
  float cut=edge*(dish+.008*wheel)*(1.-.30*tread)*(1.-.11*load.r);
  float crown=1.-smoothstep(.18,.295,abs(q.y));
  float top=bed.r*(1.-.82*crown)+.0041*grit.r+.0008*sand.g;
  top-=.87*submerged*(.0041*grit.r+.0008*sand.g);
  top+=depth*(-load.r+.36*load.g-.114*channel(p))-tyre+bank-.017*tread;
  float rock=top-cut+rim;

  // Perched water in the letters spills down the banks to a lower table
  // in the deep wheel ruts. The passing tyre expels a short bow wave.
  float spray=(.82*push+.42*wash)*crown;
  float water=mix(-.019,-.009,crown)-wheel*mix(.047,.053,crown);
  water-=.102*(1.-rain);
  water+=.019*spray+.0045*wheel*grit.g*(1.-bankWater);
  float fill=water-rock;
  return Bed(max(water,rock),rock,fill,cut,rim,rain,wheel,tread,spray,bed.y);
}
`

// A short-lived capillary wave train for each deterministic raindrop.
export const trackRain=/* glsl */`
vec2 drops(vec2 p) {
  vec2 tile=floor(p*9.);
  vec2 slope=vec2(0.);
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++) {
    vec2 k=tile+vec2(float(i),float(j));
    vec3 drop=textureLod(grain,(k+.5)/256.,0.).rgb;
    float t=fract(local*1.72+drop.z);
    vec2 v=p*9.-(k+.11+.78*drop.xy);
    float d=length(v);
    float crest=d-.985*t;
    float wave=sin(crest*39.)*exp(-sq(crest*4.8))*smoothstep(.0,.072,t)*sq(1.-t);
    slope+=v*wave/max(.029,d);
  }
  return slope;
}
`
