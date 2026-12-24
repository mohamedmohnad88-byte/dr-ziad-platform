/**
 * Depth-displaced photographic hero.
 *
 * The hero is the reference photograph on a subdivided plane, displaced along
 * the view axis by an analytic depth map (see tools/gen-depth-map.py). The
 * photograph supplies the look; the depth supplies parallax, a slow dolly and a
 * gentle focus drift. Nothing here shades: it is one mesh, two textures, one
 * draw call.
 *
 * Fallback: if WebGL is missing, the module never creates a renderer, leaves the
 * canvas hidden and reports `null`, so the static photograph underneath is what
 * the visitor sees.
 */
import photoDesktop from './textures/hero-photo-desktop.webp'
import photoMobile from './textures/hero-photo-mobile.webp'
import depthDesktop from './textures/hero-depth-desktop.webp'
import depthMobile from './textures/hero-depth-mobile.webp'
import {
  Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Texture, Vector2,
  WebGLRenderer, LinearFilter, ClampToEdgeWrapping,
} from 'three'

const VERT = /* glsl */ `
uniform sampler2D uDepth;
uniform float uScroll;
uniform float uAmp;
uniform float uDolly;
uniform vec2 uParallax;
uniform vec2 uUvScale;
varying vec2 vUv;
varying float vDepth;

void main() {
  // cover, not stretch: sample a centred sub-rectangle of the plate whose aspect
  // matches the viewport, so the photograph keeps its proportions at any size
  vec2 suv = 0.5 + (uv - 0.5) * uUvScale;
  vUv = suv;
  float d = texture2D(uDepth, suv).r;
  vDepth = d;

  // dolly: near parts grow a little faster than far parts, which is what a real
  // camera moving toward the subject does. Kept small: a photograph displaced
  // too far reads as a warped picture.
  float grow = 1.0 + uDolly * (d - 0.35);
  vec3 p = position;
  p.xy *= grow;
  // parallax: the whole plate drifts against the frame, nearer more than far
  p.xy += uParallax * (d - 0.30);
  // the displacement itself: depth pushes toward the camera along the view axis
  p.z += (d - 0.30) * uAmp;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`

const FRAG = /* glsl */ `
uniform sampler2D uPhoto;
uniform vec2 uFocus;
uniform float uScroll;
varying vec2 vUv;
varying float vDepth;

void main() {
  // gentle focus drift: the plate softens by a fraction as it travels, never
  // enough to read as a blur filter
  vec2 uv = vUv;
  vec3 col = texture2D(uPhoto, uv).rgb;
  // micro-parallax on the colour too, so the grain lives in depth with the plate
  vec2 off = (uv - uFocus) * 0.0016 * vDepth;
  vec3 near = texture2D(uPhoto, uv + off).rgb;
  col = mix(col, near, 0.6);
  // a soft, broad lift so the plate sits in the page instead of on it
  float vig = smoothstep(1.15, 0.35, length((uv - vec2(0.5, 0.45)) * vec2(1.15, 1.0)));
  col *= mix(0.86, 1.0, vig);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

export function createDepthHero({ container, mobile = false, scrollEl = null } = {}) {
  if (!container) return null
  let renderer
  try {
    renderer = new WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'high-performance' })
  } catch (err) {
    return null
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2))
  renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block'
  container.appendChild(renderer.domElement)

  const scene = new Scene()
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 10)
  camera.position.z = 1

  const uniforms = {
    uPhoto: { value: null },
    uDepth: { value: null },
    uScroll: { value: 0 },
    uAmp: { value: mobile ? 0.055 : 0.075 },
    uDolly: { value: 0 },
    uParallax: { value: new Vector2(0, 0) },
    uFocus: { value: new Vector2(0.47, 0.42) },
    uUvScale: { value: new Vector2(1, 1) },
  }

  // a 96x40 grid: enough segments that the displacement curves instead of
  // folding at the silhouette, still only 7.7k triangles
  const geo = new PlaneGeometry(2, 2, mobile ? 48 : 96, mobile ? 20 : 40)
  const mat = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms })
  const mesh = new Mesh(geo, mat)
  scene.add(mesh)

  const load = (url) => new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = url
  })

  const size = new Vector2(1, 1)
  const resize = () => {
    const w = container.clientWidth || window.innerWidth
    const h = container.clientHeight || window.innerHeight
    renderer.setSize(w, h, false)
    size.set(w, h)
    // cover the container with the plate at the photograph's own aspect: crop a
    // centred sub-rectangle instead of stretching the image
    const plate = 1493 / 640
    const view = w / h
    if (view < plate) uniforms.uUvScale.value.set(view / plate, 1)
    else uniforms.uUvScale.value.set(1, plate / view)
    mesh.scale.set(1, 1, 1)
  }
  resize()
  window.addEventListener('resize', resize)

  let progress = 0
  const onScroll = () => {
    if (!scrollEl) return
    const rect = scrollEl.getBoundingClientRect()
    const range = Math.max(1, scrollEl.offsetHeight - window.innerHeight)
    progress = Math.min(1, Math.max(0, -rect.top / range))
  }
  if (scrollEl) {
    window.addEventListener('scroll', onScroll, { passive: true })
    onScroll()
  }

  let raf = 0
  let running = true
  const tick = () => {
    if (!running) return
    raf = requestAnimationFrame(tick)
    // dolly and parallax stay small on purpose: this must keep reading as a
    // photograph, so the plate moves a few percent over the whole beat
    uniforms.uScroll.value = progress
    uniforms.uDolly.value = progress * (mobile ? 0.045 : 0.065)
    uniforms.uParallax.value.set(-progress * 0.012, progress * 0.008)
    renderer.render(scene, camera)
  }

  const ready = Promise.all([
    load(mobile ? photoMobile : photoDesktop),
    load(mobile ? depthMobile : depthDesktop),
  ]).then(([photo, depth]) => {
    const mk = (img) => {
      const t = new Texture(img)
      t.minFilter = LinearFilter
      t.magFilter = LinearFilter
      t.wrapS = ClampToEdgeWrapping
      t.wrapT = ClampToEdgeWrapping
      t.generateMipmaps = false
      t.needsUpdate = true
      return t
    }
    uniforms.uPhoto.value = mk(photo)
    uniforms.uDepth.value = mk(depth)
    tick()
    return true
  })

  return {
    ready,
    setProgress: (p) => { progress = Math.min(1, Math.max(0, p)) },
    renderOnce: () => renderer.render(scene, camera),
    stats: () => ({
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      programs: renderer.info.programs ? renderer.info.programs.length : 0,
      pixelRatio: renderer.getPixelRatio(),
      drawingBuffer: [renderer.domElement.width, renderer.domElement.height],
    }),
    dispose() {
      running = false
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
      if (scrollEl) window.removeEventListener('scroll', onScroll)
      geo.dispose(); mat.dispose(); renderer.dispose()
    },
  }
}
