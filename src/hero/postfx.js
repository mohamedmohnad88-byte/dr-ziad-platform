import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { COMMON } from './shaders.js'

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uTime: { value: 0 },
    uCA: { value: 0.5 },
    uGrain: { value: 0.055 },
    uVignette: { value: 0.85 },
    uExposure: { value: 1.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    ${COMMON}
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uTime;
    uniform float uCA;
    uniform float uGrain;
    uniform float uVignette;
    uniform float uExposure;
    varying vec2 vUv;

    void main() {
      vec2 uv = vUv;
      vec2 c = uv - 0.5;
      float r2 = dot(c, c);

      // lateral chromatic aberration: strongest at the frame edges, like a real lens
      vec2 off = c * r2 * uCA * 0.012;
      vec3 col;
      col.r = texture2D(tDiffuse, uv + off).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - off * 1.2).b;

      // optical vignette
      float vig = smoothstep(0.95, 0.15, r2 * 1.9);
      col *= mix(1.0, vig, uVignette);

      // film grain, weighted toward the shadows so highlights stay clean
      float g = hash12(uv * uResolution + fract(uTime) * 731.7) - 0.5;
      col += g * uGrain * (0.35 + 0.65 * (1.0 - luma(col)));

      // gentle split tone: cool shadows, warm highlights
      col = mix(col, col * vec3(0.97, 1.0, 1.05), 0.35);
      col += vec3(0.012, 0.006, 0.0) * smoothstep(0.35, 1.0, luma(col));

      col *= uExposure;
      gl_FragColor = vec4(col, 1.0);
    }
  `,
}

export function createPostPipeline(renderer, scene, camera, { quality = 'desktop', pixelRatio = 1, dof = true, bloom: useBloom = true } = {}) {
  const size = renderer.getSize(new THREE.Vector2())
  const composer = new EffectComposer(renderer)
  composer.setPixelRatio(pixelRatio)
  composer.setSize(size.x, size.y)

  const renderPass = new RenderPass(scene, camera)
  composer.addPass(renderPass)

  let bokeh = null
  if (dof && quality !== 'mobile') {
    bokeh = new BokehPass(scene, camera, {
      focus: 8.0,
      aperture: 0.00038,
      maxblur: 0.0062,
    })
    composer.addPass(bokeh)
  }

  const bloom = useBloom
    ? new UnrealBloomPass(
        new THREE.Vector2(size.x, size.y),
        quality === 'mobile' ? 0.32 : 0.40,
        0.9,
        1.30,
      )
    : null
  if (bloom) composer.addPass(bloom)

  const output = new OutputPass()
  composer.addPass(output)

  const grade = new ShaderPass(GradeShader)
  grade.uniforms.uResolution.value.set(size.x, size.y)
  if (quality === 'mobile') {
    // the cell sits at the left screen edge on the stacked layout, where the
    // vignette bites hardest - lift it back and give the frame a little exposure
    grade.uniforms.uVignette.value = 0.55
    grade.uniforms.uExposure.value = 1.16
  }
  grade.renderToScreen = true
  composer.addPass(grade)

  return {
    composer,
    bloom,
    bokeh,
    grade,
    setSize(width, height, dpr) {
      composer.setPixelRatio(dpr)
      composer.setSize(width, height)
      grade.uniforms.uResolution.value.set(width * dpr, height * dpr)
      bloom?.setSize(width, height)
      if (bokeh) bokeh.setSize(width, height)
    },
    setFocus(distance) {
      if (bokeh) bokeh.uniforms.focus.value = distance
    },
    render(time) {
      grade.uniforms.uTime.value = time
      composer.render()
    },
    dispose() {
      composer.dispose?.()
      bloom?.dispose?.()
      bokeh?.dispose?.()
      grade.dispose?.()
    },
  }
}
