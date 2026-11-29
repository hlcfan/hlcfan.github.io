import * as THREE from 'three';
import { COLORS, SEA_LEVEL, SUN_DIR } from './config.js';
import { worldUniforms } from './world.js';

const CELL = 2.5; // grid spacing; the mesh snaps to it so waves do not swim
const WIDTH = 700;
const DEPTH = 1700;

/**
 * The sea. Water depth comes from the same terrainH() as the land, so the
 * water is turquoise over sand, dark blue over deep water, and foams where
 * waves reach the beach or the cliff foot. It also foams around the base of
 * each sea stack in `stacks`, which createTerrain() returns.
 *
 * @param {{ list: THREE.Vector4[], wrapMin: number }} stacks
 * @returns {{ mesh: THREE.Mesh, update: (scroll: number) => void }}
 */
export function createOcean(stacks) {
	const geometry = new THREE.PlaneGeometry(WIDTH, DEPTH, WIDTH / CELL, DEPTH / CELL);
	geometry.rotateX(-Math.PI / 2);
	geometry.translate(-4 - WIDTH / 2, 0, -DEPTH / 2 + 160);

	const material = new THREE.ShaderMaterial({
		uniforms: THREE.UniformsUtils.merge([
			THREE.UniformsLib.fog,
			{
				uSunDir: { value: SUN_DIR },
				uSun: { value: COLORS.sun },
				uZenith: { value: COLORS.skyMid },
					uStacks: { value: [] },
					uStackWrapMin: { value: stacks.wrapMin },
			},
		]),
		vertexShader: VERTEX,
		fragmentShader: `#define STACK_COUNT ${stacks.list.length}\n${FRAGMENT}`,
		fog: true,
	});
	// Share the live objects rather than the copies merge() made.
	Object.assign(material.uniforms, worldUniforms);
	material.uniforms.uStacks.value = stacks.list;

	const mesh = new THREE.Mesh(geometry, material);
	mesh.position.y = SEA_LEVEL;
	mesh.frustumCulled = false;
	return {
		mesh,
		update(scroll) {
			mesh.position.z = scroll % CELL;
		},
	};
}

const WAVES_GLSL = /* glsl */ `
// Sum of directional waves. Returns height in .x and the gradient in .yz.
vec3 waves(vec2 p, float t) {
	vec3 r = vec3(0.0);
	// direction, wavelength (m), amplitude (m), speed (m/s)
	vec4 w[5];
	w[0] = vec4(0.94, 0.34, 38.0, 0.5);
	w[1] = vec4(0.80, -0.6, 21.0, 0.28);
	w[2] = vec4(0.55, 0.83, 13.0, 0.16);
	w[3] = vec4(0.99, -0.12, 7.5, 0.08);
	w[4] = vec4(0.30, 0.95, 4.3, 0.04);
	float speed[5] = float[](7.0, 5.5, 4.4, 3.3, 2.5);
	for (int i = 0; i < 5; i++) {
		vec2 dir = normalize(w[i].xy);
		float k = 6.2832 / w[i].z;
		float phase = k * (dot(dir, p) - speed[i] * t);
		r.x += w[i].w * sin(phase);
		r.yz += w[i].w * k * cos(phase) * dir;
	}
	return r;
}
`;

const VERTEX = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
varying vec3 vWorld;
varying vec2 vStatic;
varying float vDepth;
${WAVES_GLSL}

void main() {
	vec4 world = modelMatrix * vec4(position, 1.0);
	vec2 s = vec2(world.x, world.z - uScroll);
	float depth = SEA_LEVEL - terrainH(s.x, s.y);
	// Waves are flatter in the shallows so they do not climb the cliffs.
	float calm = smoothstep(0.0, 4.0, depth);
	world.y += waves(s, uTime).x * mix(0.15, 1.0, calm);
	vWorld = world.xyz;
	vStatic = s;
	vDepth = depth;
	world.xyz = bendWorld(world.xyz);
	vec4 mvPosition = viewMatrix * world;
	gl_Position = projectionMatrix * mvPosition;
	#include <fog_vertex>
}
`;

const FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform vec3 uSunDir;
uniform vec3 uSun;
uniform vec3 uZenith;
uniform vec4 uStacks[STACK_COUNT]; // x, z before wrapping, radius at the waterline, wrap length
uniform float uStackWrapMin; // wrap window start, as in wind.js
varying vec3 vWorld;
varying vec2 vStatic;
varying float vDepth;
${WAVES_GLSL}

// Foam around the sea stacks: a ring at the rock, and swells breaking outward.
float stackFoam(vec2 p) {
	float foam = 0.0;
	for (int i = 0; i < STACK_COUNT; i++) {
		vec4 s = uStacks[i];
		float z = mod(s.y + uScroll - uStackWrapMin, s.w) + uStackWrapMin;
		float d = length(p - vec2(s.x, z)) - s.z;
		if (d > 9.0) continue;
		float wobble = fbm(p * 0.25 + uTime * 0.1) * 3.0;
		float ring = 1.0 - smoothstep(0.5, 2.5 + wobble, d);
		float swell = smoothstep(0.6, 0.95, sin(d * 1.3 - uTime * 2.2 + wobble)) * (1.0 - smoothstep(2.0, 8.0, d));
		foam = max(foam, max(ring, swell * 0.7));
	}
	return foam;
}

void main() {
	float calm = smoothstep(0.0, 4.0, vDepth);
	vec3 wv = waves(vStatic, uTime) * mix(0.15, 1.0, calm);
	// Small ripples per pixel on top of the big waves.
	vec2 rp = vStatic * 1.7 + vec2(uTime * 0.6, uTime * 0.3);
	vec2 ripple = vec2(vnoise(rp) - vnoise(rp + vec2(0.37, 0.0)), vnoise(rp) - vnoise(rp + vec2(0.0, 0.37))) * 0.9;
	vec3 n = normalize(vec3(-wv.y - ripple.x, 1.0, -wv.z - ripple.y));

	vec3 v = normalize(cameraPosition - vWorld);
	float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
	vec3 r = reflect(-v, n);
	r.y = abs(r.y);
	vec3 sky = mix(hazeColor(r), uZenith, smoothstep(0.0, 0.5, r.y));

	vec3 deep = vec3(0.01, 0.09, 0.2);
	vec3 mid = vec3(0.02, 0.24, 0.42);
	vec3 shallow = vec3(0.12, 0.62, 0.62);
	vec3 sandUnder = vec3(0.62, 0.58, 0.44);
	vec3 water = mix(shallow, mid, smoothstep(0.5, 5.0, vDepth));
	water = mix(water, deep, smoothstep(6.0, 18.0, vDepth));
	water = mix(sandUnder, water, smoothstep(0.0, 0.9, vDepth));
	// Sunlight scattering inside the wave crests.
	water += vec3(0.02, 0.12, 0.1) * clamp(wv.x, 0.0, 1.0) * calm;

	vec3 col = mix(water, sky, fres);
	col += uSun * pow(max(dot(r, uSunDir), 0.0), 400.0) * 3.0;

	// Foam: a line at the water's edge and bands of breaking waves in the shallows.
	float edge = 1.0 - smoothstep(0.0, 0.35, vDepth);
	float bands = smoothstep(0.55, 0.9, sin(vDepth * 3.2 + uTime * 1.6 + fbm(vStatic * 0.15) * 4.0));
	bands *= 1.0 - smoothstep(0.3, 2.2, vDepth);
	float breakup = fbm(vStatic * 0.9 + uTime * 0.2);
	float foam = clamp(edge + bands * 0.8, 0.0, 1.0) * smoothstep(0.25, 0.6, breakup + edge * 0.3);
	float around = stackFoam(vWorld.xz);
	foam = max(foam, around * smoothstep(0.3, 0.55, breakup + around * 0.25));
	col = mix(col, vec3(0.95, 0.97, 0.98), foam * 0.85);

	gl_FragColor = vec4(col, 1.0);
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
}
`;
