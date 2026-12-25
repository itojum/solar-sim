import { asteroids } from '../../data/asteroids'
import { bodyGeometry, shape } from './shape'
import { moons } from '../../data/moons'
import { moonTexture } from './satellites'
import { forecastMap } from './weather'
import * as T from 'three'

const common = `
  varying vec2 vUv;
  varying vec3 vN, vEye;
  uniform vec3 sunward;
`

const vertexShader =
  common +
  `
  void main() {
    vec4 wp=modelMatrix*vec4(position,1.);
    vN=mat3(modelMatrix)*normal;
    vEye=cameraPosition-wp.xyz;
    vUv=uv;
    gl_Position=projectionMatrix*viewMatrix*wp;
  }`

const surface =
  common +
  `
  uniform sampler2D terrain, cityLights, clouds, forecast;
  uniform bool earth, star, rings;
  uniform vec3 pole;
  uniform vec3 haze;
  uniform float drift;
  void main() {
    vec3 N=normalize(vN), V=normalize(vEye);
    float incidence=dot(N,sunward);
    float light=smoothstep(-.13,.16,incidence);
    float limb=1.-clamp(dot(N,V),0.,1.);
    vec3 land=texture2D(terrain,vUv).rgb;
    vec3 color=land*(.023+1.47*pow(max(0.,incidence),.65));
    vec3 weather=texture2D(forecast,vUv).rgb;
    if (earth) {
      float mist=texture2D(clouds,vec2(fract(vUv.x+drift),vUv.y)).r;
      mist=clamp(mist*(.12+1.75*weather.r)+max(0.,weather.r-.58)*.67,0.,1.);
      float sea=smoothstep(.02,.095,land.b-land.r);
      float glint=pow(max(0.,dot(N,normalize(V+sunward))),55.);
      color+=.43*sea*glint*vec3(.7,.84,1.)*light;
      color+=texture2D(cityLights,vUv).rgb*(1.-light)*3.8*weather.g;
      color=mix(color,vec3(.008+light*(.2+.9*max(0.,incidence))),mist*.96);
    }
    else if(!star){
      color=mix(color,vec3(.71,.42,.23)*(.03+light),max(0.,weather.r-.51));
      color+=vec3(1.,.78,.43)*weather.g*(1.9-light);
    }
    color=mix(color,color*vec3(.62,.37,.28),weather.b);
    if(rings){
      float altitude=dot(N,pole), sunHeight=dot(sunward,pole);
      vec3 intercept=N-sunward*(altitude/sunHeight);
      float r=length(intercept);
      if(altitude*sunHeight<0. && r>1.21 && r<2.04 && abs(r-1.76)>.025) color*=.58;
    }
    color+=haze*(pow(limb,3.)*1.45+.045)*(light*.65+.35);
    if(star) color=land*vec3(2.3,1.8,1.3)*(1.-.45*limb);
    gl_FragColor=vec4(color,1.);
    #include <colorspace_fragment>
  }`

// Front and back atmospheric layers meet at the geometric limb of the planet.
const shell =
  common +
  `
  uniform vec3 haze;
  uniform float spread;
  void main(){
    vec3 N=normalize(vN), V=normalize(vEye);
    float h=length(cross(N,V))*(1.+spread)-1.;
    float a=exp(-max(0.,h)*5./spread);
    float intensity=.14+.86*smoothstep(-.36,.53,dot(N,sunward));
    gl_FragColor=vec4(haze,a*intensity*.8);
    #include <colorspace_fragment>
  }`

export function globe(id: string, sunward: T.Vector3, invalidate: () => void) {
  const group = new T.Group()
  const earth = id === 'earth',
    star = id === 'sun',
    rings = id === 'saturn'
  const loader = new T.TextureLoader()
  const load = (name: string, srgb = true) => {
    const tex = loader.load('/maps/' + name, invalidate, undefined, invalidate)
    tex.wrapS = T.RepeatWrapping
    tex.anisotropy = 4
    if (srgb) tex.colorSpace = T.SRGBColorSpace
    return tex
  }
  const haze = new T.Color(
    (
      {
        earth: 0x4b9cff,
        titan: 0xe79033,
        triton: 0x365067,
        io: 0x5a3610,
        enceladus: 0x303e51,
        venus: 0xd29545,
        mars: 0x96502c,
        sun: 0xff8d26,
        jupiter: 0x643819,
        saturn: 0x775436,
        uranus: 0x68c5cd,
        neptune: 0x3e78f3,
      } as Record<string, number>
    )[id] ?? 0x12151c,
  )
  const terrain =
    moons[id] || asteroids[id] ? moonTexture(id, true) : load(id + '.jpg')
  const forecast = forecastMap(earth)
  const uniforms = {
    forecast: { value: forecast.texture },
    terrain: { value: terrain },
    cityLights: { value: earth ? load('night.jpg') : terrain },
    clouds: { value: earth ? load('clouds.jpg', false) : terrain },
    drift: { value: 0 },
    sunward: { value: sunward },
    haze: { value: haze },
    earth: { value: earth },
    star: { value: star },
    rings: { value: rings },
    pole: { value: new T.Vector3(0, 1, 0) },
  }
  const sphere = bodyGeometry(id)
  const body = new T.Mesh(
    sphere,
    new T.ShaderMaterial({ uniforms, vertexShader, fragmentShader: surface }),
  )
  group.add(body)
  if (!shape[id]) {
    const spread = star ? 0.28 : 0.075
    const atmosphere = new T.Mesh(
      sphere,
      new T.ShaderMaterial({
        uniforms: {
          haze: { value: haze },
          sunward: { value: star ? new T.Vector3(0, 0, -1) : sunward },
          spread: { value: spread },
        },
        vertexShader,
        fragmentShader: shell,
        side: T.BackSide,
        transparent: true,
        blending: T.AdditiveBlending,
        depthWrite: false,
      }),
    )
    atmosphere.scale.setScalar(1 + spread)
    group.add(atmosphere)
  }
  const localSun = sunward.clone()
  const inverse = new T.Quaternion()
  if (rings) {
    const ring = new T.Mesh(
      new T.RingGeometry(1.21, 2.04, 160),
      new T.ShaderMaterial({
        side: T.DoubleSide,
        transparent: true,
        depthWrite: false,
        uniforms: { sunward: { value: localSun } },
        vertexShader: `varying vec3 p;
      void main(){
        p=vec3(position.x,0.,position.y);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
        fragmentShader: `varying vec3 p;
        uniform vec3 sunward;
        void main(){
          float d=length(p);
          float shadow=dot(p,sunward)<0.?smoothstep(.98,1.04,length(cross(p,sunward))):1.;
          float stripe=.78+.14*sin(108.*d)+.07*cos(394.*d)+.04*sin(91.*d);
          float band=abs(d-1.76)<.025?.01:d<1.41?.26:d<1.76?.95:.71;
          gl_FragColor=vec4(vec3(.78,.66,.52)*stripe*(.032+shadow),stripe*band);
          #include <colorspace_fragment>
        }`,
      }),
    )
    group.add(ring)
  }
  return {
    group,
    forecast: forecast.update,
    spin: (angle: number) => {
      if (rings) {
        uniforms.pole.value.set(0, 1, 0).applyQuaternion(group.quaternion)
        localSun
          .copy(sunward)
          .applyQuaternion(inverse.copy(group.quaternion).invert())
      }
      body.rotation.y = (earth ? 2.72 : id === 'pluto' ? -1.93 : 0.4) + angle
      uniforms.drift.value = angle * 0.025
    },
  }
}
