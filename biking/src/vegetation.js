import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ROAD_HALF_WIDTH } from './config.js';
import { windify, ZONE } from './wind.js';

const EDGE = ROAD_HALF_WIDTH;

/**
 * A eucalyptus forest inland with young gums and shrubs under it, coastal
 * heath on the cliff tops, dune grass on the beaches, and grass and
 * wildflowers along the road.
 */
export function createVegetation() {
	const leafTexture = canvasTexture(512, 512, drawEucalyptusLeaves);
	const heathTexture = canvasTexture(256, 256, drawHeathLeaves);
	const random = mulberry32(7);

	const group = new THREE.Group();
	for (let variant = 0; variant < 3; variant++) {
		group.add(...trees(eucalyptus(random, 24 + variant * 3), leafTexture, {
			count: 150,
			wrapLen: 440,
			wrapMin: -380,
			zone: ZONE.LAND,
			x: () => EDGE + 5 + Math.pow(Math.random(), 1.2) * 135,
			scale: () => 0.75 + Math.random() * 0.5,
			amp: 0.4,
		}));
	}
	// Windswept gums on the sea side, shorter and leaning inland.
	group.add(...trees(eucalyptus(random, 13, 0.35), leafTexture, {
		count: 90,
		wrapLen: 440,
		wrapMin: -380,
		zone: ZONE.COAST,
		x: () => -EDGE - 2.5 - Math.random() * 45,
		scale: () => 0.6 + Math.random() * 0.4,
		amp: 0.28,
	}));
	// Young gums between the big trees fill the middle layer of the forest.
	group.add(...trees(eucalyptus(random, 9), leafTexture, {
		count: 160,
		wrapLen: 300,
		wrapMin: -250,
		zone: ZONE.LAND,
		x: () => EDGE + 3 + Math.random() * 40,
		scale: () => 0.6 + Math.random() * 0.6,
		amp: 0.16,
	}));
	group.add(...trees(shrub(random, 1.1, '#9db07a'), leafTexture, {
		count: 650,
		wrapLen: 300,
		wrapMin: -250,
		zone: ZONE.LAND,
		x: () => EDGE + 1.2 + Math.pow(Math.random(), 1.6) * 50,
		scale: () => 0.6 + Math.random() * 0.8,
		amp: 0.07,
		flutter: 0.02,
	}));
	group.add(...trees(shrub(random, 0.8, '#c3c9a0'), heathTexture, {
		count: 700,
		wrapLen: 300,
		wrapMin: -250,
		zone: ZONE.COAST,
		x: () => -EDGE - 1 - Math.pow(Math.random(), 1.4) * 50,
		scale: () => 0.5 + Math.random() * 0.7,
		amp: 0.06,
		flutter: 0.02,
	}));
	group.add(...trees(shrub(random, 0.7, '#b7bb8a'), heathTexture, {
		count: 220,
		wrapLen: 300,
		wrapMin: -250,
		zone: ZONE.SAND,
		x: () => -16 - Math.random() * 40,
		scale: () => 0.5 + Math.random() * 0.5,
		amp: 0.06,
		flutter: 0.02,
	}));

	group.add(
		grass({ count: 70000, xMin: EDGE + 0.3, xMax: 30, zone: ZONE.LAND, colors: ['#2c3d12', '#7d8f34', '#a8a04e'] }),
		grass({ count: 40000, xMin: -EDGE - 0.4, xMax: -58, zone: ZONE.COAST, colors: ['#39441c', '#8f9550', '#b6ad6a'] }),
		grass({ count: 14000, xMin: -15, xMax: -55, zone: ZONE.SAND, colors: ['#5d6234', '#a9a467', '#d2c690'], size: 1.3 }),
		...flowers(1800),
	);
	return group;
}

/**
 * Two instanced meshes, bark and foliage, that share matrices so they sway together.
 * @param {{ bark: THREE.BufferGeometry, leaves: THREE.BufferGeometry, height: number }} model
 */
function trees(model, texture, { count, wrapLen, wrapMin, zone, x, scale, amp, flutter = 0.025 }) {
	const bark = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
	const leaves = foliageMaterial(texture);
	const barkMesh = new THREE.InstancedMesh(model.bark, bark, count);
	const leafMesh = new THREE.InstancedMesh(model.leaves, leaves, count);
	const opts = { height: model.height, amp, wrapLen, wrapMin, zone };
	barkMesh.customDepthMaterial = windify(bark, opts);
	leafMesh.customDepthMaterial = windify(leaves, { ...opts, flutter });

	const m = new THREE.Matrix4();
	const q = new THREE.Quaternion();
	const up = new THREE.Vector3(0, 1, 0);
	const tint = new THREE.Color();
	for (let i = 0; i < count; i++) {
		const s = scale();
		q.setFromAxisAngle(up, Math.random() * Math.PI * 2);
		const z = wrapMin + Math.random() * wrapLen;
		m.compose(new THREE.Vector3(x(), -0.1, z), q, new THREE.Vector3(s, s, s));
		barkMesh.setMatrixAt(i, m);
		leafMesh.setMatrixAt(i, m);
		leafMesh.setColorAt(i, tint.setHSL(0.2 + Math.random() * 0.08, 0.3, 0.72 + Math.random() * 0.2));
	}
	for (const mesh of [barkMesh, leafMesh]) {
		mesh.castShadow = true;
		mesh.receiveShadow = true;
		mesh.frustumCulled = false;
	}
	return [barkMesh, leafMesh];
}

/** Leaf cards: alpha-tested, both sides lit the same, normals pointing out of the clump. */
function foliageMaterial(texture) {
	const material = new THREE.MeshLambertMaterial({
		map: texture,
		alphaTest: 0.5,
		side: THREE.DoubleSide,
		vertexColors: true,
	});
	litFromBothSides(material);
	return material;
}

function litFromBothSides(material) {
	const previous = material.onBeforeCompile;
	material.onBeforeCompile = (shader, renderer) => {
		previous?.call(material, shader, renderer);
		shader.fragmentShader = shader.fragmentShader.replace(
			'#include <normal_fragment_begin>',
			'#include <normal_fragment_begin>\n\tnormal = normalize( vNormal );',
		);
	};
}

// --- Geometry builders ------------------------------------------------------------

/**
 * A tall gum: pale trunk with dark stringy bark at the base, branches that
 * reach up and out, and clumps of leaves at the branch ends.
 */
function eucalyptus(random, height, lean = 0) {
	const barkParts = [];
	const clumps = [];
	const trunk = [];
	const radii = [];
	const segments = 12;
	for (let i = 0; i <= segments; i++) {
		const t = i / segments;
		trunk.push(new THREE.Vector3(
			Math.sin(t * 2.3 + random() * 0.3) * 0.35 + lean * t * t * height * 0.25,
			t * height,
			Math.cos(t * 1.7) * 0.25,
		));
		radii.push(THREE.MathUtils.lerp(0.42, 0.1, Math.pow(t, 0.8)) * (i === 0 ? 1.15 : 1));
	}
	barkParts.push(taperedTube(trunk, radii, 10, barkColor));

	const branches = 7 + Math.floor(random() * 3);
	for (let b = 0; b < branches; b++) {
		const t = 0.38 + (b / branches) * 0.52 + random() * 0.05;
		const start = pointOnPath(trunk, t);
		const angle = random() * Math.PI * 2;
		const rise = THREE.MathUtils.lerp(0.55, 1.1, random());
		const length = height * (0.14 + random() * 0.12) * (1.15 - t * 0.5);
		const dir = new THREE.Vector3(Math.cos(angle) + lean * 0.8, rise, Math.sin(angle)).normalize();
		const mid = start.clone().addScaledVector(dir, length * 0.55);
		mid.y += length * 0.12;
		const end = start.clone().addScaledVector(dir, length);
		end.y += length * 0.25;
		barkParts.push(taperedTube([start, mid, end], [0.16 * (1.2 - t * 0.6), 0.09, 0.035], 6, barkColor));
		clumps.push([end, 1.7 + random() * 0.8]);
		clumps.push([mid.clone().lerp(end, 0.4).add(new THREE.Vector3(0, 0.6, 0)), 1.2 + random() * 0.5]);
	}
	clumps.push([pointOnPath(trunk, 1).add(new THREE.Vector3(0, 0.8, 0)), 1.8]);
	return {
		bark: mergeGeometries(barkParts),
		leaves: leafClumps(clumps, random, 30, 1.8),
		height,
	};
}

function shrub(random, size, tint) {
	const twigs = [];
	for (let i = 0; i < 4; i++) {
		const a = random() * Math.PI * 2;
		twigs.push(taperedTube(
			[new THREE.Vector3(0, 0, 0), new THREE.Vector3(Math.cos(a) * 0.3 * size, 0.6 * size, Math.sin(a) * 0.3 * size)],
			[0.04, 0.015], 4, () => srgb([0.35, 0.28, 0.2])));
	}
	const clumps = [];
	for (let i = 0; i < 4; i++) {
		const a = random() * Math.PI * 2;
		clumps.push([new THREE.Vector3(Math.cos(a) * 0.4 * size, (0.5 + random() * 0.4) * size, Math.sin(a) * 0.4 * size), 0.6 * size]);
	}
	const leaves = leafClumps(clumps, random, 10, 0.9 * size);
	const c = new THREE.Color(tint);
	const color = leaves.attributes.color;
	for (let i = 0; i < color.count; i++) color.setXYZ(i, color.getX(i) * c.r, color.getY(i) * c.g, color.getZ(i) * c.b);
	return { bark: mergeGeometries(twigs), leaves, height: 1.4 * size };
}

/**
 * Leaf cards scattered in spheres. Each card is a textured quad with a random
 * orientation. Normals point out from the clump center so the clump shades
 * like a soft ball instead of a pile of flat cards.
 */
function leafClumps(clumps, random, cardsPerClump, cardSize) {
	const positions = [];
	const normals = [];
	const uvs = [];
	const colors = [];
	const index = [];
	const corners = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];
	const euler = new THREE.Euler();
	const q = new THREE.Quaternion();
	const p = new THREE.Vector3();
	const n = new THREE.Vector3();
	for (const [center, radius] of clumps) {
		for (let c = 0; c < cardsPerClump; c++) {
			const offset = randomInSphere(random).multiplyScalar(radius * 0.75);
			offset.y *= 0.6; // clumps are wider than tall
			q.setFromEuler(euler.set(random() * Math.PI, random() * Math.PI * 2, random() * Math.PI));
			const size = cardSize * (0.8 + random() * 0.5);
			const shade = 0.8 + random() * 0.35;
			const first = positions.length / 3;
			for (const [cx, cy] of corners) {
				p.set(cx * size, cy * size, 0).applyQuaternion(q).add(offset);
				n.copy(p).normalize().lerp(new THREE.Vector3(0, 1, 0), 0.35).normalize();
				p.add(center);
				positions.push(p.x, p.y, p.z);
				normals.push(n.x, n.y, n.z);
				uvs.push(cx + 0.5, cy + 0.5);
				// Inner cards are darker: light does not reach the middle of a clump.
				const depth = 0.75 + 0.25 * Math.min(offset.length() / (radius * 0.75), 1);
				colors.push(shade * depth, shade * depth, shade * depth);
			}
			index.push(first, first + 1, first + 2, first, first + 2, first + 3);
		}
	}
	const g = new THREE.BufferGeometry();
	g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
	g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
	g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
	g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
	g.setIndex(index);
	return g;
}

/** A tube through `points` whose radius goes through `radii`, colored per vertex. */
function taperedTube(points, radii, radial, colorAt) {
	const curve = new THREE.CatmullRomCurve3(points);
	const rings = Math.max(points.length * 3, 6);
	const positions = [];
	const colors = [];
	const index = [];
	const up = new THREE.Vector3(0, 1, 0);
	const side = new THREE.Vector3(1, 0, 0);
	const nrm = new THREE.Vector3();
	const bin = new THREE.Vector3();
	for (let i = 0; i <= rings; i++) {
		const t = i / rings;
		const p = curve.getPointAt(t);
		const tangent = curve.getTangentAt(t);
		const ref = Math.abs(tangent.dot(up)) > 0.9 ? side : up;
		nrm.crossVectors(tangent, ref).normalize();
		bin.crossVectors(tangent, nrm).normalize();
		const r = sampleRadius(radii, t);
		for (let j = 0; j <= radial; j++) {
			const a = (j / radial) * Math.PI * 2;
			const x = p.x + (nrm.x * Math.cos(a) + bin.x * Math.sin(a)) * r;
			const y = p.y + (nrm.y * Math.cos(a) + bin.y * Math.sin(a)) * r;
			const z = p.z + (nrm.z * Math.cos(a) + bin.z * Math.sin(a)) * r;
			positions.push(x, y, z);
			colors.push(...colorAt(x, y, z));
		}
	}
	for (let i = 0; i < rings; i++) {
		for (let j = 0; j < radial; j++) {
			const a = i * (radial + 1) + j;
			const b = a + radial + 1;
			index.push(a, b, a + 1, a + 1, b, b + 1);
		}
	}
	const g = new THREE.BufferGeometry();
	g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
	g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
	g.setIndex(index);
	g.computeVertexNormals();
	return g;
}

/** Pale, patchy gum bark, with dark fibrous bark on the lowest few meters. */
function barkColor(x, y, z) {
	const patch = 0.5 + 0.5 * Math.sin(x * 9 + y * 1.7) * Math.sin(z * 8 - y * 2.3);
	const streak = 0.5 + 0.5 * Math.sin(Math.atan2(z, x) * 11 + y * 0.4);
	const pale = [0.6 - patch * 0.16 - streak * 0.08, 0.56 - patch * 0.16 - streak * 0.08, 0.48 - patch * 0.14 - streak * 0.06];
	const base = THREE.MathUtils.smoothstep(y, 0.3, 2.2);
	return srgb(pale.map((c, i) => THREE.MathUtils.lerp([0.34, 0.28, 0.22][i], c, base)));
}

function grass({ count, xMin, xMax, zone, colors, size = 1 }) {
	const height = 1;
	const geometry = bladeGeometry(height, colors);
	const material = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8 });
	litFromBothSides(material);
	windify(material, { height, amp: 0.3, wrapLen: 150, wrapMin: -125, zone });
	const mesh = new THREE.InstancedMesh(geometry, material, count);
	const m = new THREE.Matrix4();
	const q = new THREE.Quaternion();
	const up = new THREE.Vector3(0, 1, 0);
	const tint = new THREE.Color();
	for (let i = 0; i < count; i++) {
		// Denser near the road, where the camera looks.
		const x = xMin + (xMax - xMin) * Math.pow(Math.random(), 1.6);
		const s = (0.25 + Math.random() * 0.5) * size;
		q.setFromAxisAngle(up, Math.random() * Math.PI * 2);
		m.compose(new THREE.Vector3(x, 0, -125 + Math.random() * 150), q, new THREE.Vector3(s * 0.8, s, s * 0.8));
		mesh.setMatrixAt(i, m);
		mesh.setColorAt(i, tint.setHSL(0, 0, 0.8 + Math.random() * 0.35));
	}
	mesh.receiveShadow = true;
	mesh.frustumCulled = false;
	return mesh;
}

/** A thin curved blade. Normals point up so blades light like the ground under them. */
function bladeGeometry(height, [base, mid, tip]) {
	const segments = 5;
	const positions = [];
	const colors = [];
	const c = new THREE.Color();
	const c0 = new THREE.Color(base);
	const c1 = new THREE.Color(mid);
	const c2 = new THREE.Color(tip);
	for (let i = 0; i <= segments; i++) {
		const t = i / segments;
		const w = 0.028 * (1 - t * 0.9);
		const lean = t * t * 0.3;
		positions.push(-w, t * height, lean, w, t * height, lean);
		if (t < 0.5) c.lerpColors(c0, c1, t * 2);
		else c.lerpColors(c1, c2, (t - 0.5) * 2);
		colors.push(c.r, c.g, c.b, c.r, c.g, c.b);
	}
	const index = [];
	for (let i = 0; i < segments; i++) {
		const a = i * 2;
		index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
	}
	const g = new THREE.BufferGeometry();
	g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
	g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
	g.setAttribute('normal', new THREE.Float32BufferAttribute(positions.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
	g.setIndex(index);
	return g;
}

/** Stems and heads are two instanced meshes with the same matrices, so they sway together. */
function flowers(count) {
	const height = 0.45;
	const stemGeo = new THREE.CylinderGeometry(0.006, 0.009, height, 4).translate(0, height / 2, 0);
	const headGeo = new THREE.SphereGeometry(0.035, 8, 5).scale(1, 0.55, 1).translate(0, height, 0);
	const stemMat = new THREE.MeshStandardMaterial({ color: '#4f6a2a', roughness: 0.8 });
	const headMat = new THREE.MeshStandardMaterial({ roughness: 0.55 });
	const wrap = { wrapLen: 150, wrapMin: -125, zone: ZONE.LAND };
	windify(stemMat, { height, amp: 0.14, ...wrap });
	windify(headMat, { height, amp: 0.14, flutter: 0.01, ...wrap });

	const stems = new THREE.InstancedMesh(stemGeo, stemMat, count);
	const heads = new THREE.InstancedMesh(headGeo, headMat, count);
	const palette = ['#f2d14a', '#f4f1e8', '#c77ad6', '#f5a63c', '#e9e46a'].map((c) => new THREE.Color(c));
	const patches = Array.from({ length: 60 }, () => ({
		x: EDGE + 0.8 + Math.pow(Math.random(), 2) * 22,
		z: -125 + Math.random() * 150,
		r: 0.8 + Math.random() * 2,
		color: palette[Math.floor(Math.random() * palette.length)],
	}));
	const m = new THREE.Matrix4();
	const q = new THREE.Quaternion();
	for (let i = 0; i < count; i++) {
		const patch = patches[i % patches.length];
		const a = Math.random() * Math.PI * 2;
		const d = Math.sqrt(Math.random()) * patch.r;
		const x = Math.max(patch.x + Math.cos(a) * d, EDGE + 0.4);
		const s = 0.7 + Math.random() * 0.7;
		m.compose(new THREE.Vector3(x, 0, patch.z + Math.sin(a) * d), q, new THREE.Vector3(s, s, s));
		stems.setMatrixAt(i, m);
		heads.setMatrixAt(i, m);
		heads.setColorAt(i, patch.color);
	}
	for (const mesh of [stems, heads]) {
		mesh.frustumCulled = false;
		mesh.receiveShadow = true;
	}
	return [stems, heads];
}

// --- Textures ------------------------------------------------------------------------

/** Drooping, sickle-shaped gum leaves on thin twigs, in olive and blue-green. */
function drawEucalyptusLeaves(ctx, w, h) {
	const random = mulberry32(3);
	const greens = ['#5f7445', '#6f8350', '#4e623c', '#7f9160', '#667a55', '#8a9a6a'];
	for (let twig = 0; twig < 16; twig++) {
		let x = w * (0.12 + random() * 0.76);
		let y = h * (0.05 + random() * 0.3);
		const angle = Math.PI / 2 + (random() - 0.5) * 1.2;
		ctx.strokeStyle = '#6b5136';
		ctx.lineWidth = 2;
		ctx.beginPath();
		ctx.moveTo(x, y);
		const steps = 7;
		const leaves = [];
		for (let i = 0; i < steps; i++) {
			x += Math.cos(angle) * h * 0.08;
			y += Math.sin(angle) * h * 0.08;
			ctx.lineTo(x, y);
			leaves.push([x, y]);
		}
		ctx.stroke();
		for (const [lx, ly] of leaves) {
			for (const s of [-1, 1]) {
				const a = angle + s * (0.5 + random() * 0.6);
				const len = h * (0.11 + random() * 0.08);
				leaf(ctx, lx, ly, a, len, len * 0.2, greens[Math.floor(random() * greens.length)]);
			}
		}
	}
}

function drawHeathLeaves(ctx, w, h) {
	const random = mulberry32(5);
	const greens = ['#8e9a6b', '#a4ad80', '#7d8a5d', '#b5b98f'];
	for (let i = 0; i < 260; i++) {
		const x = w * (0.1 + random() * 0.8);
		const y = h * (0.1 + random() * 0.8);
		leaf(ctx, x, y, random() * Math.PI * 2, w * 0.06, w * 0.02, greens[i % greens.length]);
	}
	// A few small white and pink coastal flowers.
	for (let i = 0; i < 30; i++) {
		ctx.fillStyle = i % 3 ? '#f4f0ea' : '#e6a9c4';
		ctx.beginPath();
		ctx.arc(w * (0.15 + random() * 0.7), h * (0.15 + random() * 0.7), 3, 0, Math.PI * 2);
		ctx.fill();
	}
}

function leaf(ctx, x, y, angle, length, width, color) {
	ctx.save();
	ctx.translate(x, y);
	ctx.rotate(angle);
	ctx.fillStyle = color;
	ctx.beginPath();
	ctx.moveTo(0, 0);
	ctx.quadraticCurveTo(length * 0.4, -width, length, width * 0.6);
	ctx.quadraticCurveTo(length * 0.45, width * 0.9, 0, 0);
	ctx.fill();
	ctx.strokeStyle = 'rgba(40,50,25,0.35)';
	ctx.lineWidth = 0.8;
	ctx.beginPath();
	ctx.moveTo(0, 0);
	ctx.lineTo(length * 0.95, width * 0.4);
	ctx.stroke();
	ctx.restore();
}

// --- Helpers ---------------------------------------------------------------------------

/** Vertex colors are linear. Convert hand-picked sRGB values so they look as written. */
function srgb(rgb) {
	return rgb.map((c) => THREE.MathUtils.clamp(c, 0, 1) ** 2.2);
}

/** A texture drawn on a canvas by `draw(ctx, w, h)`. */
export function canvasTexture(w, h, draw) {
	const canvas = document.createElement('canvas');
	canvas.width = w;
	canvas.height = h;
	draw(canvas.getContext('2d'), w, h);
	const texture = new THREE.CanvasTexture(canvas);
	texture.colorSpace = THREE.SRGBColorSpace;
	texture.anisotropy = 4;
	return texture;
}

function pointOnPath(points, t) {
	return new THREE.CatmullRomCurve3(points).getPointAt(Math.min(t, 1));
}

function sampleRadius(radii, t) {
	const f = t * (radii.length - 1);
	const i = Math.min(Math.floor(f), radii.length - 2);
	return THREE.MathUtils.lerp(radii[i], radii[i + 1], f - i);
}

function randomInSphere(random) {
	const v = new THREE.Vector3();
	do v.set(random() * 2 - 1, random() * 2 - 1, random() * 2 - 1);
	while (v.lengthSq() > 1);
	return v;
}

/** Small seeded random generator, so tree shapes are the same on every load. */
/** Small seeded random number generator, so shapes come out the same on every load. */
export function mulberry32(seed) {
	return () => {
		seed |= 0;
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
