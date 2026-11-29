import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SEA_LEVEL } from './config.js';
import { mulberry32 } from './vegetation.js';

const COUNT = 16;
const WRAP = { min: -420, len: 520 };

/**
 * Seagulls circling over the coast. Each gull circles a point fixed to the
 * coast, so the flock drifts past as the bike rides. Gulls mostly glide and
 * flap now and then; the flap runs in the vertex shader.
 *
 * @returns {{ mesh: THREE.InstancedMesh, update: (scroll: number, time: number) => void }}
 */
export function createBirds() {
	const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
	material.onBeforeCompile = (shader) => {
		shader.vertexShader = shader.vertexShader
			.replace('#include <common>', '#include <common>\nattribute float aWing;')
			.replace('#include <begin_vertex>', FLAP_GLSL);
	};
	const mesh = new THREE.InstancedMesh(gullGeometry(), material, COUNT);
	mesh.frustumCulled = false;

	const random = mulberry32(17);
	const gulls = Array.from({ length: COUNT }, () => {
		const radius = 8 + random() * 22;
		return {
			x: -10 - random() * 55,
			z: WRAP.min + random() * WRAP.len,
			y: SEA_LEVEL + 12 + random() * 18,
			radius,
			omega: (6 + random() * 3) / radius * (random() < 0.5 ? -1 : 1), // about 7 m/s around the circle
			phase: random() * Math.PI * 2,
		};
	});

	const m = new THREE.Matrix4();
	const q = new THREE.Quaternion();
	const e = new THREE.Euler(0, 0, 0, 'YXZ');
	const p = new THREE.Vector3();
	const size = new THREE.Vector3(1, 1, 1).multiplyScalar(1.6); // a little larger than life, to read at a distance
	return {
		mesh,
		update(scroll, time) {
			gulls.forEach((g, i) => {
				const a = g.phase + g.omega * time;
				const z = THREE.MathUtils.euclideanModulo(g.z + scroll - WRAP.min, WRAP.len) + WRAP.min;
				p.set(g.x + Math.cos(a) * g.radius, g.y + Math.sin(time * 0.3 + g.phase) * 2, z + Math.sin(a) * g.radius);
				// Fly along the circle and bank into it. The model faces -Z.
				const s = Math.sign(g.omega);
				const heading = Math.atan2(s * Math.sin(a), -s * Math.cos(a));
				e.set(0, heading, -0.35 * s);
				m.compose(p, q.setFromEuler(e), size);
				mesh.setMatrixAt(i, m);
			});
			mesh.instanceMatrix.needsUpdate = true;
		},
	};
}

// Wings beat in bursts: a few flaps, then a glide. Each gull has its own rhythm.
const FLAP_GLSL = /* glsl */ `
	#include <begin_vertex>
	float id = float(gl_InstanceID);
	float burst = smoothstep(0.2, 0.7, sin(uTime * 0.5 + id * 2.3));
	float beat = sin(uTime * 9.0 + id * 1.7);
	float span = abs(aWing);
	transformed.y += (beat * burst * 0.45 + 0.08) * span * span * 1.6;
	transformed.x *= 1.0 - 0.12 * burst * abs(beat) * step(0.01, span);
`;

/** A gull about 1.2 m across: white body, grey wings with black tips. Faces -Z. */
function gullGeometry() {
	const white = [0.95, 0.95, 0.93];
	const grey = [0.62, 0.65, 0.68];
	const black = [0.08, 0.08, 0.08];
	const body = withWing(colored(new THREE.SphereGeometry(0.09, 10, 6).scale(1, 0.9, 3.2), white), () => 0);
	const head = withWing(colored(new THREE.SphereGeometry(0.06, 8, 6).translate(0, 0.04, -0.27), white), () => 0);
	const beak = withWing(colored(new THREE.ConeGeometry(0.018, 0.07, 5).rotateX(-Math.PI / 2).translate(0, 0.03, -0.35), [0.95, 0.75, 0.2]), () => 0);
	const tail = withWing(colored(triangle([0, 0, 0.2], [-0.07, 0, 0.36], [0.07, 0, 0.36]), white), () => 0);
	const wings = [-1, 1].flatMap((side) => [
		// Inner wing rises a little, outer wing droops: the gull's shallow M.
		wingPanel(side, 0.06, 0.32, 0.0, 0.06, grey),
		wingPanel(side, 0.32, 0.52, 0.06, 0.02, grey),
		wingPanel(side, 0.52, 0.62, 0.02, -0.02, black),
	]);
	return mergeGeometries([body, head, beak, tail, ...wings]);
}

function wingPanel(side, from, to, yFrom, yTo, rgb) {
	const chord = (x) => 0.16 * (1 - x * 0.9); // narrower toward the tip
	const a = [side * from, yFrom, -0.06];
	const b = [side * to, yTo, -0.05];
	const c = [side * to, yTo, -0.05 + chord(to)];
	const d = [side * from, yFrom, -0.06 + chord(from)];
	const geometry = mergeGeometries([triangle(a, b, c), triangle(a, c, d)]);
	return withWing(colored(geometry, rgb), (x) => x / 0.62);
}

function triangle(a, b, c) {
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c], 3));
	geometry.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
	return geometry;
}

/** Store each vertex's signed distance out along the wing, 0 on the body and ±1 at the tips. */
function withWing(geometry, f) {
	const pos = geometry.attributes.position;
	const wing = new Float32Array(pos.count);
	for (let i = 0; i < pos.count; i++) wing[i] = f(pos.getX(i));
	geometry.setAttribute('aWing', new THREE.BufferAttribute(wing, 1));
	return geometry.index ? geometry.toNonIndexed() : geometry;
}

function colored(geometry, rgb) {
	const c = new THREE.Color().setRGB(...rgb, THREE.SRGBColorSpace);
	const colors = new Float32Array(geometry.attributes.position.count * 3);
	for (let i = 0; i < colors.length; i += 3) colors.set([c.r, c.g, c.b], i);
	geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
	if (geometry.attributes.uv) geometry.deleteAttribute('uv');
	return geometry;
}
