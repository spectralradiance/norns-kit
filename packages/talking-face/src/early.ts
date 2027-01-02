// The first solid heads: the angel with long hair in strands, and Hel in a hood of it. They were
// drawn to try solid heads at all, and were liked, so they're kept as they were.
import {
  BufferAttribute,
  BufferGeometry,
  ConeGeometry,
  DoubleSide,
  Group,
  Mesh,
  NearestFilter,
  NoBlending,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  TorusGeometry,
  Vector2,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three'
import type { Pose } from './heads.ts'
import type { Picture } from './light.ts'
import { early } from './shapes/early.data.ts'
import { bytes, numbers } from './shapes/unpack.ts'
import { FINE, gather } from './solid.ts'

type Who = 'angel' | 'hel'
type Point = [number, number, number]
const AWAY = 5.5
const SPAN = 1.16
const NEAR = 3
const [SKIN, EYE, HAIR, BONE] = [1, 2, 6, 7]

const VERTEX = `attribute float part;attribute vec3 rest;attribute float deep;attribute vec3 same;varying vec3 vSame;varying float vDeep;varying float vPart;varying vec3 vRest,vN,vP;uniform float sway;
void main(){vSame=same;vDeep=deep;vPart=part;vRest=rest;vec4 w=modelMatrix*vec4(position,1.);vP=w.xyz;vN=mat3(modelMatrix)*normal;gl_Position=projectionMatrix*viewMatrix*w;}`
const FRAGMENT = `precision highp float;varying vec3 vSame;varying float vDeep;varying float vPart;varying vec3 vRest,vN,vP;uniform vec2 gaze;uniform float dead,eyes,hard,dark,star,traces,open;
float off(vec2 p,vec2 a,vec2 b){vec2 d=b-a;return length(p-a-d*clamp(dot(p-a,d)/dot(d,d),0.,1.));}
float shade(float l,float f,float r){return .26*(1.-.7*hard)+.7*pow(l,1.7-.3*hard)*(1.+.25*hard)+.22*pow(f,1.5)*(1.-.6*hard)+.65*r;}
void main(){vec3 n=normalize(vN);if(!gl_FrontFacing)n=-n;vec3 v=normalize(vec3(0.,0.,5.5)-vP);float p=floor(vPart+.5);vec3 q=vRest;float a=abs(q.x);
float made=1.,light=0.;
if(p==2.){vec2 c=vec2(sign(q.x)*EX,EY);float i=length(q.xy-c-gaze*vec2(.04,.025));made=i<.024?3.:i<.082?2.:4.;}
else if(p==3.)made=3.;
else if(p==4.)made=4.;
else if(p==10.)made=5.;
else if(p==7.)made=7.;
else if(p==6.){
 // Parted in the middle, and open where its face is.
 float g=clamp((.88-q.y)*.95,0.,.5)-.1*smoothstep(-.3,-.9,q.y)+.02*sin(q.y*19.+sign(q.x))*step(0.,.7-q.y);
 if(q.z>-.02&&a<g)discard;
 float k=atan(q.z+.1,a+.3)*26.+sign(q.x)*.9+sin(q.y*5.+a*4.)*.7;
 made=sin(k)>.5?5.:6.;
 vec3 along=normalize(vec3(-sign(q.x)*(q.z+.1),0.,a+.3));n=normalize(n+along*cos(k)*.45);}
else{vec3 o=vSame;float b=abs(o.x);
 // Inside its mouth.
 if(b<.2&&o.y<-.3&&o.y>-.53&&o.z<.655-b*.9)made=3.;
 else{float w=.165,t=(o.y>-.425?.085-.02*smoothstep(.05,.0,a):.085);
  if(length(vec2(o.x/w,(o.y+.425)/(t*sqrt(max(0.,1.-.35*b/w)))))<1.&&o.z>.45)made=5.;
  float ex=b-AX,ey=o.y-AY;
  if(o.z>.3&&abs(ey-.165+ex*.12+ex*ex*1.6)<.018&&abs(ex)<.13)made=5.;
  if(dead>.5&&q.x>.015+.012*sin(q.y*31.)&&q.z>-.1){made=7.;vec2 e=vec2(a-EX,q.y-EY-.01);
   if(length(e/vec2(.17,.16))<1.)made=length(e-gaze*vec2(.03,.0))<.055*(.4+.6*eyes)?2.:3.;
   else if(q.y<-.03&&q.y>-.22&&q.x<.03+(-.03-q.y)*.4)made=3.;
   else if(q.x<.36&&abs(q.y+.425)<.1)made=abs(q.y+.425)<.012||sin(q.x*68.)<-.5?3.:4.;
   if(q.z<.66-a*.9&&q.y<-.36&&q.y>-.5&&a<.2)made=3.;}
  else if(dead>.5&&q.z>-.1&&q.x>-.012+.012*sin(q.y*31.))made=3.;
  if(q.z>.3&&a/.04+abs(q.y-.4)/.085<star)made=9.;
  if(q.z>.2&&traces>.05){vec2 z=vec2(a,q.y);float d=min(min(off(z,vec2(.45,-.1),vec2(.37,-.2)),off(z,vec2(.37,-.2),vec2(.37,-.32))),min(off(z,vec2(.1,.3),vec2(.1,.44)),off(z,vec2(.1,.44),vec2(.24,.56))));
   if(d<.0125*traces||length(z-vec2(.37,-.32))<.026*traces||length(z-vec2(.1,.3))<.026*traces)made=9.;}}}
if(made==2.||made==4.||made==9.)light=.8;else if(p==7.)light=.45+.5*max(0.,dot(n,normalize(vec3(-.4,.5,.7))));else if(made==3.)light=.04;else{
 vec3 L=normalize(vec3(-.42-.44*hard,.56-.2*hard,.714-.28*hard)),F=vec3(.64,-.5,.58);
 float hair=1.1*(1.-.6*dark);
 float cave=clamp(1.-vDeep*DEEP,.25,1.25);
 light=pow(shade(max(0.,dot(n,L)),max(0.,dot(n,F)),pow(1.-max(0.,dot(n,v)),3.)),1.35)*cave*(made==5.?.3:made==7.?1.3:made==6.?hair:1.)+(made==6.?hair*.11:0.);}
if(p==6.&&!gl_FrontFacing)light*=.3;
gl_FragColor=vec4(clamp(light,0.,1.),made/16.,atan(q.x,q.z+.35)/6.2832+.5,clamp(.5-q.y/4.,0.,1.));}`

/** Twice as fine, and rounder, for what comes coarse. */
function finer(from: number[], corners: number[]): [number[], number[]] {
  const points = Array.from(
    { length: from.length / 3 },
    (_, i) => from.slice(i * 3, i * 3 + 3) as Point,
  )
  const key = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`)
  const sides = new Map<string, number[]>()
  for (let i = 0; i < corners.length; i += 3)
    for (const [a, b, c] of [
      [0, 1, 2],
      [1, 2, 0],
      [2, 0, 1],
    ]) {
      const side = key(corners[i + a], corners[i + b])
      if (!sides.has(side)) sides.set(side, [])
      sides.get(side)!.push(corners[i + c])
    }
  const beside = points.map(() => new Set<number>())
  const edge = points.map((): number[] => [])
  for (const [side, over] of sides) {
    const [a, b] = side.split(',').map(Number)
    beside[a].add(b)
    beside[b].add(a)
    if (over.length === 1) {
      edge[a].push(b)
      edge[b].push(a)
    }
  }
  const sum = (all: number[], n: number) => all.reduce((so, i) => so + points[i][n], 0)
  const made = points.map((p, i) => {
    if (edge[i].length === 2) return p.map((x, n) => 0.75 * x + sum(edge[i], n) / 8)
    const many = beside[i].size
    if (!many) return p
    const by = many === 3 ? 3 / 16 : 3 / (8 * many)
    return p.map((x, n) => (1 - many * by) * x + by * sum([...beside[i]], n))
  })
  const middle = new Map<string, number>()
  for (const [side, over] of sides) {
    const ends = side.split(',').map(Number)
    middle.set(side, made.length)
    made.push(
      [0, 1, 2].map((n) =>
        over.length === 2 ? (3 * sum(ends, n) + sum(over, n)) / 8 : sum(ends, n) / 2,
      ),
    )
  }
  const into: number[] = []
  for (let i = 0; i < corners.length; i += 3) {
    const [a, b, c] = corners.slice(i, i + 3)
    const [x, y, z] = [key(a, b), key(b, c), key(c, a)].map((side) => middle.get(side)!)
    into.push(a, x, z, x, b, y, z, y, c, x, y, z)
  }
  return [made.flat(), into]
}

/** How far into a fold each point of skin is. */
function folds(
  at: ArrayLike<number>,
  part: ArrayLike<number>,
  corners: number[],
  normal: ArrayLike<number>,
) {
  const many = part.length
  let smooth = Float32Array.from(at)
  for (let time = 0; time < 4; time++) {
    const next = new Float32Array(many * 3)
    const count = new Float32Array(many)
    for (let i = 0; i < corners.length; i += 3)
      for (const [a, b] of [
        [0, 1],
        [1, 2],
        [2, 0],
        [1, 0],
        [2, 1],
        [0, 2],
      ]) {
        const [to, from] = [corners[i + a], corners[i + b]]
        count[to]++
        for (let n = 0; n < 3; n++) next[to * 3 + n] += smooth[from * 3 + n]
      }
    smooth = smooth.map((old, k) => {
      const i = Math.floor(k / 3)
      return count[i] ? next[k] / count[i] : old
    })
  }
  return Float32Array.from({ length: many }, (_, i) =>
    part[i] === SKIN
      ? [0, 1, 2].reduce((so, n) => so + (smooth[i * 3 + n] - at[i * 3 + n]) * normal[i * 3 + n], 0)
      : 0,
  )
}

/** Draws them by this renderer. */
export function createEarly() {
  const gl = new WebGLRenderer({ antialias: false, powerPreference: 'low-power' })
  gl.setClearColor(0, 0)
  const part = bytes(early.parts)
  const corners = [...new Uint16Array(bytes(early.corners).buffer)]
  const faceOf = (who: Who) => numbers(new Int16Array(bytes(early.faces[who]).buffer), 8192)
  const same = faceOf('angel')
  const moves = Object.entries(early.moves).map(
    ([name, text]) => [name, numbers(new Int16Array(bytes(text).buffer), 65536)] as const,
  )
  const camera = new PerspectiveCamera()
  camera.position.z = AWAY
  camera.updateMatrixWorld()
  let target: WebGLRenderTarget | undefined
  let seen = new Uint8Array()

  const shapeOf = (
    at: ArrayLike<number>,
    parts: ArrayLike<number>,
    index: number[],
    like: ArrayLike<number> = at,
  ) => {
    const shape = new BufferGeometry()
    const put = (name: string, from: ArrayLike<number>, size: number) =>
      shape.setAttribute(name, new BufferAttribute(Float32Array.from(from), size))
    put('position', at, 3)
    put('rest', at, 3)
    put('same', like, 3)
    put('part', parts, 1)
    shape.setIndex(index)
    shape.computeVertexNormals()
    put('deep', folds(at, parts, index, shape.getAttribute('normal').array), 1)
    return shape
  }

  const middle = (face: ArrayLike<number>, n: number) => {
    const all = [...part.keys()].filter((i) => part[i] === EYE && face[i * 3] > 0)
    const at = all.map((i) => face[i * 3 + n])
    return ((Math.min(...at) + Math.max(...at)) / 2).toFixed(4)
  }

  const make = (who: Who) => {
    const at = faceOf(who)
    const [skin, strands]: number[][] = [[], []]
    for (let i = 0; i < corners.length; i += 3)
      (part[corners[i]] === HAIR ? strands : skin).push(...corners.slice(i, i + 3))
    const own = new Map<number, number>()
    for (const i of strands) if (!own.has(i)) own.set(i, own.size)
    let hair: [number[], number[]] = [
      [...own.keys()].flatMap((i) => Array.from(at.slice(i * 3, i * 3 + 3))),
      strands.map((i) => own.get(i)!),
    ]
    hair = finer(...finer(...hair))
    hair[0] = hair[0].map((x, k) =>
      k % 3 === 0 ? x * 1.1 : k % 3 === 2 ? x * 1.04 : x > 0.3 ? 0.3 + (x - 0.3) * 1.08 : x,
    )
    const uniforms = {
      gaze: { value: new Vector2() },
      eyes: { value: 1 },
      hard: { value: 0 },
      dark: { value: 0 },
      star: { value: 0 },
      traces: { value: 0 },
      open: { value: 0 },
      dead: { value: 0 },
      sway: { value: 0 },
    }
    const paint = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT.replaceAll('EX', middle(at, 0))
        .replaceAll('EY', middle(at, 1))
        .replaceAll('AX', middle(same, 0))
        .replaceAll('AY', middle(same, 1))
        .replaceAll('DEEP', '38.'),
      side: DoubleSide,
      blending: NoBlending,
      uniforms,
    })
    if (who === 'hel')
      for (const [x, y, z, size, deep] of [
        [0.36, -0.27, 0.42, 0.26, 0.16],
        [0.25, 0.06, 0.52, 0.2, 0.14],
      ])
        for (let i = 0; i < at.length; i += 3) {
          if (part[i / 3] !== SKIN || at[i] <= 0) continue
          const far = Math.hypot(at[i] - x, at[i + 1] - y, at[i + 2] - z) / size
          if (far >= 1) continue
          const by = deep * (1 - far * far) ** 2
          at[i + 2] -= by
          at[i] -= by * 0.45
        }
    const all = new Group()
    all.rotation.order = 'ZXY'
    const body = shapeOf(at, part, skin, same)
    all.add(new Mesh(body, paint))
    all.add(new Mesh(shapeOf(hair[0], Array(hair[0].length / 3).fill(HAIR), hair[1]), paint))
    if (who === 'hel') {
      const add = (shape: BufferGeometry, [x, y, z]: Point, pitch: number, roll: number) => {
        const set = new Mesh(shape)
        set.position.set(x, y, z)
        set.rotation.set(pitch, 0, roll)
        set.updateMatrix()
        shape.applyMatrix4(set.matrix)
        const many = shape.getAttribute('position').count
        shape.setAttribute('rest', shape.getAttribute('position').clone())
        shape.setAttribute('same', shape.getAttribute('position').clone())
        shape.setAttribute('part', new BufferAttribute(new Float32Array(many).fill(BONE), 1))
        shape.setAttribute('deep', new BufferAttribute(new Float32Array(many), 1))
        all.add(new Mesh(shape, paint))
      }
      add(new TorusGeometry(0.76, 0.05, 8, 48), [0, 0.62, -0.1], Math.PI / 2 + 0.08, 0)
      for (let i = -4; i <= 4; i++) {
        const [turn, high] = [i * 0.42, (i % 2 ? 0.3 : 0.46) * (1 - 0.05 * Math.abs(i))]
        const [s, c] = [Math.sin(turn), Math.cos(turn)]
        const to: Point = [s * 0.76, 0.62 + high / 2, c * 0.76 - 0.1]
        add(new ConeGeometry(0.07, high, 6), to, c * 0.1, -s * 0.22)
      }
      all.scale.setScalar(0.88)
      all.position.y = -0.1
    }
    const scene = new Scene()
    scene.add(all)
    return { all, scene, body, paint, uniforms, size: early.sizes[who] }
  }
  const made = new Map<Who, ReturnType<typeof make>>()

  return {
    look(into: Picture, who: Who, pose: Pose, tall: number) {
      if (gl.getContext().isContextLost()) return false
      if (!made.has(who)) made.set(who, make(who))
      const { all, scene, body, uniforms, size: its } = made.get(who)!
      const by: Record<string, number> = {
        open: Math.min(1, pose.open) * 1.05,
        wide: Math.max(0, pose.wide),
        round: Math.max(0, -pose.wide),
        blink: 1 - pose.eyes * 1.45,
        smile: 0.22,
        brows: pose.open * 0.25,
      }
      const position = body.getAttribute('position')
      const to = position.array
      to.set(body.getAttribute('rest').array)
      for (const [name, way] of moves) {
        const much = by[name] * its
        if (Math.abs(much) > 0.001) for (let i = 0; i < to.length; i++) to[i] += way[i] * much
      }
      position.needsUpdate = true
      body.computeVertexNormals()
      uniforms.gaze.value.set(pose.lookX, pose.lookY)
      uniforms.eyes.value = pose.eyes
      for (const name of ['dead', 'hard', 'dark', 'star', 'traces'] as const)
        uniforms[name].value = pose.look?.[name] ?? 0
      all.rotation.set(pose.pitch, pose.yaw, pose.roll)

      const { columns, rows } = into
      const size = Math.min(rows * tall, columns) / 2
      const per = ((SPAN / size) * NEAR) / AWAY
      const [x, y] = [(columns / 2) * per, (rows / 2) * tall * per]
      camera.projectionMatrix.makePerspective(-x, x, y, -y, NEAR, 9, camera.coordinateSystem)
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
      const [w, h] = [columns * FINE, rows * FINE]
      if (target?.width !== w || target.height !== h) {
        target?.dispose()
        target = new WebGLRenderTarget(w, h, { minFilter: NearestFilter, magFilter: NearestFilter })
        seen = new Uint8Array(w * h * 4)
      }
      gl.setRenderTarget(target)
      gl.clear()
      gl.render(scene, camera)
      gl.readRenderTargetPixels(target, 0, 0, w, h, seen)
      gather(into, seen)
      return true
    },
    remove() {
      target?.dispose()
      gl.dispose()
      gl.forceContextLoss()
    },
  }
}
