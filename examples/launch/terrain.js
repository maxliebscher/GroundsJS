// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import {clayGLSL,revealGLSL} from './clay.js'
import {windGLSL} from './sand.js'
import {trackBed,trackRain} from './track-bed.js'
import {shadowGLSL} from './relief.js'
// Display-referred palette. Lighting, relief and contact all use metre coordinates.
const shared = /* glsl */ `
uniform sampler2D hills, marks, grain, title;
uniform vec2 centre, focus,span;
uniform vec3 sun, fog;
uniform vec4 ball;
uniform int sceneID;
uniform float time, local, depth, mid, wet, wear, meshMix;
varying vec3 world;
float sat(float x){return clamp(x,0.,1.);}
float sq(float x){return x*x;}
vec2 fieldUV(vec2 p){return (p-centre)/span+.5;}
${windGLSL}
${revealGLSL}

float channel(vec2 p){
  float lane=-.087;
  if(sceneID==9||sceneID==6){
    lane=sceneID==9?-.095+.022*cos(8.*(p.x+.066)/.292):.039+.036*sin(6.*(p.x+.86)/1.79);
    return smoothstep(-.012,.024,ball.x-p.x)*exp(-sq((p.y-lane)*57.));
  }
  return smoothstep(-.025,.028,ball.x-p.x)*(sceneID==0?smoothstep(.033,.06,p.x):1.)*exp(-sq((p.y-lane)*54.));
}
vec3 contact(vec2 p){
  vec2 uv=fieldUV(p);
  vec2 fade=smoothstep(vec2(.0),vec2(.093),min(uv,1.-uv));
  return texture2D(marks,uv).rgb*fade.x*fade.y;
}
// The close view of the mud has a separate sediment mesh.
${trackBed}
float meshPoint(vec2 p){
  return texture2D(hills,(p-vec2(mid,0.))/vec2(24.,12.)+.5).r;
}
float triangleHeight(vec2 p){
  vec2 uv=p*17.,k=floor(uv)/17.,f=fract(uv);
  vec2 e=vec2(1./17.,0.);
  float a=meshPoint(k),b=meshPoint(k+e+e.yx);
  float corner=meshPoint(k+(f.x>f.y?e:e.yx));
  return a*(1.-max(f.x,f.y))+b*min(f.x,f.y)+corner*abs(f.x-f.y);
}
float level(vec2 p) {
  vec3 m=contact(p);
  float h=meshPoint(p);
  if(sceneID==6) h=mix(h,triangleHeight(p),revealMesh(p));
  if(sceneID==9) return cartBed(p,m).top;
  if(sceneID==10||sceneID==2){
    float age=smoothstep(.12,1.14,ball.x-p.x);
    float infill=age*(.31+.077*sin(25.*p.x+14.*p.y));
    vec2 k=vec2(.0046,.0);
    m=m*.46+.135*(contact(p-k)+contact(p+k)+contact(p-k.yx)+contact(p+k.yx));
    m.r*=1.-infill;
    m.g*=1.-age*.37;
    float tail=contact(p-vec2(.014,.028)*age).r;
    h+=.0041*sandWave(p)*(1.-m.b)+.008*tail*age;
  }
  h+=depth*(-m.r+m.g*.36-channel(p)*.106);
  return h;
}
`
export const groundVertex=shared+/* glsl */`
void main(){
  vec2 p=position.xy+focus;
  if(sceneID==0)p=position.xy*vec2(2.16,2.4)+focus;
  if(sceneID==9)p=position.xy*vec2(2.84,4.27)+focus;
  if(sceneID==6) p=position.xy*vec2(2.35,1.98)+focus;
  world=vec3(p.x,level(p),p.y);
  gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`

export const groundFragment=shared+/* glsl */`
${shadowGLSL}
uniform vec4 ripples[8];
${clayGLSL}
vec3 noise3(vec2 p){return texture2D(grain,(p+.5)/256.).rgb;}
float n(vec2 p){return noise3(p).r;}
float fb(vec2 p){return .55*n(p)+.275*n(p*2.13)+.125*n(p*4.68)+.05*n(p*9.3);}
${trackRain}
vec2 cells(vec2 p) {
  vec2 k=floor(p),u=fract(p);
  float d=9.,e=9.,seed=0.;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++) {
    vec2 a=vec2(float(i),float(j));
    vec3 r=noise3(k+a);
    vec2 q=a+.14+.72*r.xy-u;
    float l=dot(q,q);
    if(l<d){e=d; d=l; seed=r.b;} else e=min(e,l);
  }
  return vec2(sqrt(e)-sqrt(d),seed);
}
vec3 normalOf(vec3 p) {
  vec3 a=cross(dFdx(p),dFdy(p));
  return normalize(a*sign(a.y)+vec3(0.,1.e-14,0.));
}
// At the near shoreline a single shadow texel covers several pixels.
// Blend the four overlapping 3-by-3 footprints after the depth comparison.
float bankShadow(vec3 p){
  if(!shaded)return 1.;
  vec3 uv=(lightMatrix*vec4(p,1.)).xyz*.5+.5;
  vec2 size=vec2(textureSize(cover,0)),pixel=uv.xy*size-.5;
  vec2 f=fract(pixel);
  float occlusion=0.;
  for(int j=-1;j<=2;j++) for(int i=-1;i<=2;i++){
    vec2 k=vec2(float(i),float(j));
    vec2 weight=clamp(2.-abs(k-f),0.,1.);
    float d=textureLod(cover,(floor(pixel)+k+.5)/size,0.).r;
    occlusion+=weight.x*weight.y*smoothstep(.000105,.00041,uv.z-d);
  }
  vec2 edge=smoothstep(vec2(.0),vec2(.17),min(uv.xy,1.-uv.xy));
  return 1.-.071*occlusion*edge.x*edge.y;
}
float shadow(vec2 p,vec2 b,float radius,float h){
  h=max(h,radius*.61);
  vec2 q=p-b;
  float occlusion=exp(-dot(q,q)/sq(radius*.81))*exp(-max(0.,h-radius)*17.);
  vec2 dir=normalize(sun.xz);
  float l=length(sun.xz)/max(.171,sun.y);
  vec2 ray=q+dir*l*h;
  float r=length(vec2(dot(ray,dir)/sqrt(1.+l*l),dot(ray,vec2(-dir.y,dir.x))))/radius;
  float blur=.061+.107*h/radius;
  return (1.-.75*occlusion*min(1.,radius/max(h,.001)))*( .39+.61*smoothstep(1.-blur,1.+blur,r) );
}
void main(){
  vec2 p=world.xz;
  vec3 view=normalize(cameraPosition-world);
  float distanceToEye=length(cameraPosition-world);
  float px=max(length(dFdx(p)),length(dFdy(p)));
  vec3 mark=contact(p);
  float roll=channel(p);
  float broad=fb(p*1.9), mottle=fb(p*12.7), chip=fb(p*63.);
  vec3 speck=noise3(p*315.);
  float fine=speck.x-.5;
  float height=0.,ao=1.,shine=.0,glint=.0,standing=0.;
  float sunlit=1.,spray=0.,fill=0.,compaction=0.;
  vec3 base=vec3(.77,.7,.57);
  int id=sceneID;
  if(id==0){
    base=mix(vec3(.69,.793,.916),vec3(1.,.976,.92),.54*mottle+.46*broad);
    float ridge=sin(21.*p.y+5.*p.x+8.*broad+2.*mottle);
    height=.003*mottle+.00087*chip+.00026*fine+.00074*ridge;
    base*=.98+.07*chip+.054*fine;
    glint=pow(sat((speck.r+.21*speck.g-.89)*4.7),5.)*.46;
    base=mix(base,vec3(.33,.56,.831),.48*mark.r+.052*roll);
    ao*=1.-.23*mark.b-.024*roll+.24*mark.g;
  } else if(id==9){
    float pools=smoothstep(.43,.64,mottle*.45+broad*.55+mark.r*.36);
    {
      Bed b=cartBed(p,mark);
      standing=smoothstep(-.001,.002,b.fill);
      float bankAA=clamp(.65*fwidth(b.fill),.00085,.004);
      standing=mix(standing,smoothstep(-bankAA,bankAA,b.fill),b.rain*smoothstep(-.052,.051,p.y));
      spray=b.spray;
      fill=b.fill;
      compaction=b.wheel;
      vec2 twist=.68*noise3(p*5.7).xy+.13*noise3(p*32.).xz+.04*speck.xy;
      vec2 plate=cells(p*8.6+twist);
      float fissure=(1.-smoothstep(.007,.048,plate.x))*(1.-smoothstep(.47,.78,broad+.18*chip));
      fissure+=.46*(1.-smoothstep(.001,.043,cells(p*19.7+twist*1.7).x))*smoothstep(.46,.79,mottle);
      float edge=1.-smoothstep(.021,.139,plate.x);
      float powder=1.-b.rain*.77;
      float crack=fissure*powder;
      float stone=smoothstep(.37,.79,chip+.29*fine);
      float stain=.31*mottle+.24*chip+.18*broad+.14*plate.y+.13*stone;
      vec3 earth=mix(vec3(.584,.436,.281),vec3(.967,.881,.69),stain);
      // Raised soil drains first. Compacted floors retain moisture and absorb more grazing light.
      float compression=smoothstep(.002,.033,b.trough);
      float drained=b.wheel*(1.-b.rut)*(1.-.42*compression);
      earth*=mix(vec3(1.),vec3(.403,.322,.269)+b.wheel*vec3(.261,.217,.153)
        +drained*vec3(.213,.247,.257),b.rain);
      float turf=smoothstep(.81,1.169,abs(p.y+.39)+.164*broad);
      base=mix(earth,vec3(.378,.393,.171)*(.68+.77*mottle),turf);
      base*=1.-.18*b.rut-.18*b.tread-.59*crack-.18*edge*powder;
      base*=1.+.21*fine+.18*(stone-.5)+.22*(chip-.5);
      base+=vec3(.081,.075,.061)*b.rim*115.;
      height=(.0032*mottle+.0017*chip+.00071*stone+.00032*fine-.0021*crack-.0016*edge*powder)
        *(1.-.38*b.rain)*(1.-standing);
      shine=b.rain*(.080+.31*pools+.17*b.tread)*(1.-standing)*(1.-.73*drained);
      // Occlusion grows with actual compression. Trace the low key light
      // over the near lip, including the relief left by the tyre.
      ao*=(1.-.35*b.rut)*(1.-(.57+.106*b.wheel)*compression)*(1.-.17*b.tread);
      for(int i=0;i<4;i++) {
        float reach=.009*exp2(float(i));
        float blocker=level(p+sun.xz*reach)-b.rock-sun.y*reach;
        sunlit=min(sunlit,1.-.87*smoothstep(.0007,.003+.093*reach,blocker));
      }
    }
    base*=1.-.32*shine;
    ao*=1.-.46*mark.b+.32*mark.g;
  } else if(id==2||id==10){
    float ripple=sandWave(p)*(1.-.92*mark.b);
    height=.0016*ripple+.00051*chip+.00019*fine;
    float face=smoothstep(.0,.22,p.y-duneLip(p.x));
    base=mix(vec3(.791,.427,.186),vec3(1.,.806,.548),broad*.68+.21*chip+.09*fine+.17*ripple);
    base*=1.-.089*face;
    float fill=smoothstep(.18,1.27,ball.x-p.x);
    ao*=1.-(.494-.24*fill)*mark.b+.17*mark.g-.13*roll;
    glint=.141*smoothstep(.83,1.,speck.g);
  } else if(id==6){
    vec3 terra=mix(vec3(.516,.23,.118),vec3(.967,.579,.284),.61*mottle+.31*chip+.08*fine);
    ClayFinish clay=dryClay(p,px,0.,terra);
    base=clay.colour;
    height=.0016*chip+.00033*fine+clay.depth;
    ao*=clay.ao*(.44+.56*clay.lit)*(1.-.52*mark.b);
  } else if(id==7){
    vec2 uv=p/vec2(.253,.173)+.063*(noise3(p*39.).rg-.5);
    uv.x+=.5*mod(floor(uv.y),2.);
    vec2 r=abs(fract(uv)-.5);
    float joint=1.-smoothstep(.39,.5,length(pow(r,vec2(6.)))>0.?pow(pow(r.x,6.)+pow(r.y,6.),1./6.):0.);
    float water=smoothstep(.47,.59,broad+.089*mottle);
    height=(.017*joint+.002*chip+.00042*fine)*(1.-water);
    base=mix(vec3(.116,.155,.184),vec3(.45,.475,.504),.5*n(floor(uv))+.32*chip+.13*fine)*(.45+.56*joint);
    shine=.57+.43*water;
    if(sceneID==7) for(int i=0;i<8;i++) {
      vec4 e=ripples[i];
      float radius=length(p-e.xy)-.87*e.z;
      float falloff=exp(-sq(radius/.073)-4.*e.z);
      height+=.0041*e.w*sin(radius*127.)*falloff;
      base+=vec3(.195,.232,.264)*falloff;
    }
    base*=1.-.5*water;
    base+=vec3(.063,.107,.116)*mark.b;
  }
  // Fine surface normals include the tread even when it is narrower than a triangle.
  float span=clamp(px*1.1,.0011,.013);
  vec2 stepX=vec2(span,0.);
  vec3 norm=normalize(vec3(level(p-stepX)-level(p+stepX),span*2.,level(p-stepX.yx)-level(p+stepX.yx)));
  vec3 relief=normalOf(vec3(p.x,height,p.y));
  norm=normalize(norm+vec3(relief.x,0.,relief.z)*.77);
  float incidence=max(dot(norm,sun),0.);
  vec3 ambient=vec3(.51,.649,.79);
  vec3 direct=vec3(.85,.606,.383);
  if(sceneID==0) {
    ambient=vec3(.446,.587,.743);
    direct=vec3(1.04,.726,.469);
    incidence=smoothstep(-.117,.586,dot(norm,sun));
    float wind=fb(vec2(p.x*1.35+p.y*.54,p.y*5.));
    float drifts=smoothstep(.22,.6,wind+.12*mottle);
    incidence*=.57+.62*drifts;
    incidence*=1.-.77*mark.r;
    ao*=.97+.052*mottle;
  }
  if(id==10||id==2){
    ambient=vec3(.485,.457,.478);
    direct=vec3(.867,.691,.526);
    incidence=smoothstep(-.08,.67,dot(norm,sun))*(1.-.65*mark.r);
  }
  if(sceneID==7) {ambient=vec3(.33,.51,.73);direct=vec3(.74,.67,.63);}
  if(id==9) {
    ambient=vec3(.534,.591,.69);
    direct=vec3(1.09,.881,.603);
    incidence*=sunlit;
  }

  float shade=shadow(p,ball.xz,ball.w,ball.y-world.y)*leafShadow(world);
  vec3 col=base*ao*(ambient*(.87+.13*norm.y)+direct*incidence*shade);
  col*=mix(.51,1.,shade);
  vec3 R=reflect(-view,norm);
  if(sceneID==0) {
    float ice=pow(sat(dot(R,sun)),24.);
    col+=vec3(1.,.689,.37)*(.147+.29*glint)*ice*shade;
    col+=vec3(1.,.83,.56)*pow(sat(dot(-view,sun)),24.)*.144;
    col+=vec3(.98,.89,.73)*glint*shade;
  }
  float fres=pow(1.-sat(dot(norm,view)),4.);
  vec3 spec=mix(vec3(.23,.36,.496),vec3(.967,.735,.498),sat(dot(R,sun)));
  if(sceneID==7) {
    spec+=vec3(1.,.482,.059)*pow(sat(cos(R.x*16.+R.z*7.)),12.)*1.75;
    vec3 toBall=ball.xyz-world;
    float proj=dot(toBall,R);
    float d=length(toBall-proj*R);
    vec3 reflected=vec3(.473,.461,.132)*(.78+.36*chip);
    float mirror=(1.-smoothstep(.66*ball.w,1.22*ball.w,d))*step(.0,proj);
    spec=mix(spec,reflected,mirror);
    col*=1.-.61*mirror;
  }
  col+=shade*(shine*spec*(.24+.74*fres)+vec3(1.,.77,.5)*shine*pow(sat(dot(R,sun)),54.)+glint*incidence);
  if(id==9&&standing>0.){
    vec2 swell=vec2(0.);
    for(int i=0;i<8;i++){
      vec4 e=ripples[i];
      vec2 v=p-e.xy;
      float radius=length(v)-.694*e.z;
      swell+=e.w*normalize(v+vec2(.0001))*sin(176.*radius)*exp(-sq(radius/.091)-4.2*e.z);
    }
    swell+=drops(p)*(1.-compaction)*1.14;
    swell+=spray*vec2(1.4+3.*fine,4.*(chip-.5));
    vec3 surface=normalize(vec3(.091*swell.x+.009*(chip-.5),1.,.111*swell.y+.02*(mottle-.5)));
    vec3 reflected=reflect(-view,surface);
    vec2 raySky=reflected.xz/max(.1,reflected.y);
    float grove=.247+.29*fb(raySky*7.)+.083*n(raySky*24.);
    float sky=smoothstep(grove-.044,grove+.048,reflected.y);
    float high=smoothstep(.39,.92,reflected.y);
    vec3 air=mix(vec3(.82,.886,.938),vec3(.309,.584,.816),high);
    float cloud=fb(raySky*vec2(4.,8.)+.027*local);
    float streak=sin(raySky.y*19.+raySky.x*8.+cloud*4.);
    air=mix(air,vec3(.99,.901,.753),.87*smoothstep(.26,.86,cloud+.092*streak));
    vec3 reflection=mix(vec3(.155,.233,.267),air,sky);
    float glint=pow(sat(dot(reflected,normalize(vec3(-.26,.633,-.733)))),113.);
    reflection+=vec3(.64,.498,.31)*glint*(.28+chip);
    vec3 ray=ball.xyz-world;
    float mirror=(1.-smoothstep(.76*ball.w,1.04*ball.w,length(cross(ray,reflected))))*step(.0,dot(ray,reflected));
    reflection=mix(reflection,vec3(.554,.521,.096),mirror);
    vec3 bed=vec3(.179,.124,.091)*(.47+.57*chip);
    float edgeLight=smoothstep(.0,.015,fill);
    float mirrorLight=.82+.17*pow(1.-sat(dot(surface,view)),2.);
    float waterShade=shade;
    if(p.y>-.052){
      float smoothShade=shadow(p,ball.xz,ball.w,ball.y-world.y)*bankShadow(world);
      waterShade=mix(shade,smoothShade,smoothstep(-.052,.051,p.y));
    }
    col=mix(col,mix(bed,reflection,mirrorLight)*(.57+.43*waterShade)*(.48+.52*edgeLight),standing);
    col+=spray*vec3(.64,.79,.88)*smoothstep(.38,.82,chip);
  }
  if(meshMix>.0){
    vec2 uv=p*17.;
    vec3 grid=vec3(uv,uv.x-uv.y);
    vec3 lines=abs(fract(grid-.5)-.5)/max(fwidth(grid),vec3(.001));
    float line=1.-smoothstep(.27,1.24,min(min(lines.x,lines.y),lines.z));
    vec3 bare=mix(vec3(.023,.081,.105),vec3(.051,.26,.282),.5+3.*world.y);
    bare+=vec3(.147,.543,.537)*line*(1.-smoothstep(.005,.04,px));
    bare+=vec3(.97,.57,.17)*mark.b;
    col=mix(col,bare*shade,revealMesh(p));
  }
  float haze=1.-exp(-.073*max(0.,distanceToEye-1.42));
  col=mix(col,fog,haze);
  if(sceneID==0) {
    vec3 shoulder=max(col-.724,vec3(0.));
    col=min(col,vec3(.724))+.284*(1.-exp(-shoulder/.284));
  }
  gl_FragColor=vec4(col,1.);
}`
