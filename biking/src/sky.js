import * as THREE from 'three';
import { COLORS, SUN_DIR } from './config.js';
import { worldUniforms } from './world.js';

/**
 * A morning sky: blue gradient, a sun disc, and a layer of drifting cumulus.
 * The horizon uses hazeColor() from world.js, the same color as the fog.
 */
export function createSky() {
	const material = new THREE.ShaderMaterial({
		uniforms: {
			...worldUniforms,
			uSunDir: { value: SUN_DIR },
			uZenith: { value: COLORS.zenith },
			uMid: { value: COLORS.skyMid },
			uSun: { value: COLORS.sun },
		},
		vertexShader: /* glsl */ `
			varying vec3 vDir;
			void main() {
				vDir = position;
				vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
				gl_Position = p.xyww; // pin the sky to the far plane
			}`,
		fragmentShader: FRAGMENT,
		side: THREE.BackSide,
		depthWrite: false,
	});
	const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 64, 32), material);
	sky.frustumCulled = false;
	sky.renderOrder = -1;
	return sky;
}

/**
 * Render the sky once into an environment map. Chrome and paint reflect it,
 * and it lights the scene with sky blue from above.
 */
export function createEnvironment(renderer) {
	const envScene = new THREE.Scene();
	envScene.add(createSky());
	const pmrem = new THREE.PMREMGenerator(renderer);
	const target = pmrem.fromScene(envScene, 0, 0.1, 2000);
	pmrem.dispose();
	return target.texture;
}

const FRAGMENT = /* glsl */ `
#include <common>
uniform vec3 uSunDir;
uniform vec3 uZenith;
uniform vec3 uMid;
uniform vec3 uSun;
varying vec3 vDir;

float cloudFbm(vec2 p) {
	float s = 0.0;
	float a = 0.5;
	for (int i = 0; i < 6; i++) {
		s += a * vnoise(p);
		p = p * 2.02 + vec2(13.7, 5.3);
		a *= 0.5;
	}
	return s;
}

void main() {
	vec3 d = normalize(vDir);
	float e = max(d.y, 0.0);
	float s = max(dot(d, uSunDir), 0.0);

	vec3 col = mix(hazeColor(d), uMid, smoothstep(0.0, 0.18, e));
	col = mix(col, uZenith, smoothstep(0.12, 0.7, e));
	col += uSun * (pow(s, 8.0) * 0.25 + pow(s, 64.0) * 0.4);

	// Clouds: noise on a flat layer above the camera, drifting with time.
	if (d.y > 0.0) {
		vec2 p = d.xz / (d.y + 0.08) * 0.9 + vec2(uTime * 0.006, uTime * 0.002);
		float n = cloudFbm(p * 1.4);
		float cover = smoothstep(0.5, 0.72, n) * smoothstep(0.02, 0.16, d.y);
		// Self-shadow: denser toward the sun means a darker cloud base.
		float toward = cloudFbm(p * 1.4 + uSunDir.xz * 0.08);
		float lit = clamp(0.62 + (n - toward) * 4.0, 0.0, 1.0);
		vec3 cloud = mix(vec3(0.62, 0.68, 0.78), vec3(1.0, 0.99, 0.97), lit);
		cloud += uSun * pow(s, 6.0) * 0.35 * (1.0 - cover); // bright edges near the sun
		col = mix(col, cloud, cover * 0.95);
	}

	col += uSun * smoothstep(0.9994, 0.9997, s) * 8.0; // sun disc
	gl_FragColor = vec4(col, 1.0);
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}
`;
