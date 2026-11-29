import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { ROAD_HALF_WIDTH, SEA_LEVEL } from './config.js';
import { windify, ZONE } from './wind.js';
import { mulberry32 } from './vegetation.js';
import { lighthouseGeometry } from './lighthouse.js';

const CELL = 2; // terrain grid spacing along Z; the mesh snaps to it so hills do not swim
const Z_NEAR = 120;
const Z_FAR = -760;
const ROAD_TILE = 24; // meters of road per texture repeat
const STACK_WRAP = { min: -800, len: 900 };
// The lighthouse islet comes round every third stack window, between two stack slots.
const ISLET = { x: -140, z: -320, wrapLen: STACK_WRAP.len * 3 };
const STACK_WATERLINE = 6; // height of sea level above a stack's base, in model units

/**
 * The ground on both sides of the road, the road itself, rocks at the
 * waterline, and limestone stacks out at sea.
 *
 * `stacks` lists each rock in the sea as (x, z, waterline radius, wrap
 * length) before wrapping, so the sea can draw foam around their bases.
 *
 * @returns {{ group: THREE.Group, stacks: { list: THREE.Vector4[], wrapMin: number }, update: (scroll: number) => void }}
 */
export function createTerrain(renderer) {
	const group = new THREE.Group();
	const ground = createGround();
	const road = createRoad(renderer);
	const stacks = createSeaStacks();
	group.add(ground, road.mesh, createRocks(), ...stacks.meshes);

	return {
		group,
		stacks: { list: stacks.list, wrapMin: STACK_WRAP.min },
		update(scroll) {
			ground.position.z = scroll % CELL;
			road.texture.offset.y = scroll / ROAD_TILE;
		},
	};
}

function createGround() {
	const geometry = groundGeometry();
	const material = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
	material.onBeforeCompile = (shader) => {
		shader.vertexShader = shader.vertexShader
			.replace('#include <common>', '#include <common>\nvarying vec3 vTerrain;\nvarying float vUp;')
			.replace('#include <beginnormal_vertex>', GROUND_NORMAL_GLSL)
			.replace('#include <begin_vertex>', 'vec3 transformed = vec3(position.x, groundH, position.z);');
		shader.fragmentShader = shader.fragmentShader
			.replace('#include <common>', `#include <common>\nvarying vec3 vTerrain;\nvarying float vUp;\n${GROUND_COLOR_GLSL}`)
			.replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( groundColor(), opacity );');
	};
	const mesh = new THREE.Mesh(geometry, material);
	mesh.receiveShadow = true;
	mesh.frustumCulled = false;
	return mesh;
}

/** A grid that is fine near the road and coarse far away. Heights come from the shader. */
function groundGeometry() {
	const xs = [];
	const spans = [
		[-260, -80, 5],
		[-80, -40, 1.2], // low bluffs and wide beaches
		[-40, -4, 0.6], // cliffs by the road
		[-4, 4, 4],
		[4, 30, 0.8],
		[30, 120, 3],
		[120, 520, 12],
	];
	for (const [from, to, step] of spans) {
		for (let x = from; x < to; x += step) xs.push(x);
	}
	xs.push(520);
	const rows = Math.round((Z_NEAR - Z_FAR) / CELL);
	const positions = [];
	for (let r = 0; r <= rows; r++) {
		for (const x of xs) positions.push(x, 0, Z_NEAR - r * CELL);
	}
	const index = [];
	const cols = xs.length;
	for (let r = 0; r < rows; r++) {
		for (let c = 0; c < cols - 1; c++) {
			const a = r * cols + c;
			index.push(a, a + 1, a + cols, a + 1, a + cols + 1, a + cols);
		}
	}
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
	geometry.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(positions.length), 3));
	geometry.setIndex(index);
	return geometry;
}

const GROUND_NORMAL_GLSL = /* glsl */ `
	float groundU = (modelMatrix * vec4(position, 1.0)).z - uScroll;
	float groundH = terrainH(position.x, groundU);
	vec3 objectNormal = terrainNormal(position.x, groundU);
	vTerrain = vec3(position.x, groundU, groundH);
	vUp = objectNormal.y;
`;

/** Grass, gravel shoulders, limestone cliff faces, sand, and wet sand. */
const GROUND_COLOR_GLSL = /* glsl */ `
vec3 groundColor() {
	float x = vTerrain.x;
	float u = vTerrain.y;
	float h = vTerrain.z;
	float n = fbm(vec2(x, u) * 0.12);
	float fine = vnoise(vec2(x, u) * 3.1) * 0.6 + vnoise(vec2(x, u) * 9.7) * 0.4;

	vec3 grass = mix(vec3(0.18, 0.27, 0.08), vec3(0.3, 0.36, 0.11), n);
	grass = mix(grass, vec3(0.42, 0.38, 0.2), smoothstep(0.55, 0.75, fbm(vec2(x, u) * 0.03)) * 0.6);
	// Deep inland the hills are covered in forest; darken toward canopy green.
	grass = mix(grass, vec3(0.07, 0.13, 0.05), smoothstep(30.0, 120.0, x) * (0.7 + 0.3 * n));
	vec3 col = grass;

	vec3 gravel = mix(vec3(0.32, 0.3, 0.27), vec3(0.42, 0.39, 0.34), fine);
	col = mix(gravel, col, smoothstep(0.2, 1.4, abs(x) - ROAD_EDGE));

	if (x < -ROAD_EDGE) {
		vec3 sand = mix(vec3(0.6, 0.47, 0.28), vec3(0.7, 0.57, 0.36), fine);
		vec3 wet = vec3(0.34, 0.26, 0.16);
		vec3 wetRock = vec3(0.16, 0.14, 0.11);
		// Sand from the foot of the dune bank down to the water.
		float sandy = coastKind(u).z * (1.0 - smoothstep(bankEndX(u) - 1.0, bankEndX(u) + 2.5, x));
		vec3 shore = mix(sand, wet, 1.0 - smoothstep(SEA_LEVEL + 0.1, SEA_LEVEL + 0.6, h));
		col = mix(col, shore, sandy);
		// Dune banks above the sand carry dry, yellower grass.
		col = mix(col, vec3(0.45, 0.42, 0.24), coastKind(u).z * (1.0 - sandy) * 0.5);
		// Splash zone: waves and salt spray keep the last few meters above the
		// sea bare, so grass never runs into the water. Beaches stay sand.
		float splashTop = SEA_LEVEL + 2.5 + 1.5 * fbm(vec2(x, u) * 0.1);
		float bare = (1.0 - smoothstep(splashTop - 1.2, splashTop, h)) * (1.0 - sandy);
		vec3 rock = mix(vec3(0.38, 0.33, 0.26), vec3(0.55, 0.48, 0.37), fine);
		col = mix(col, rock, bare);
		// Wind and rain strip a rim of soil bare along cliff and bluff edges.
		vec3 k = coastKind(u);
		float rocky = k.x + k.y;
		if (rocky > 0.01) {
			float edgeX = (k.x * cliffEdgeX(u) + k.y * shoreX(u)) / rocky;
			// Bluffs sit farther from the road, so their rim is wider to read at that distance.
			float rimWidth = mix(1.0, 2.5, k.y / rocky) + mix(2.0, 3.0, k.y / rocky) * fbm(vec2(x, u) * 0.3);
			float rim = (1.0 - smoothstep(edgeX + rimWidth * 0.5, edgeX + rimWidth, x)) * rocky;
			col = mix(col, mix(vec3(0.5, 0.37, 0.23), rock, fine * 0.6), rim);
		}
		// At the waterline: wet sand on beaches, dark wet rock elsewhere.
		col = mix(col, mix(wetRock, wet * 0.85, sandy), 1.0 - smoothstep(SEA_LEVEL - 0.5, SEA_LEVEL + 0.4, h));
	}

	// Steep faces are limestone with horizontal bands, darker near the sea.
	float steep = 1.0 - smoothstep(0.55, 0.8, vUp);
	float band = 0.5 + 0.5 * sin(h * 2.4 + n * 3.0);
	vec3 stone = mix(vec3(0.55, 0.29, 0.12), vec3(0.74, 0.47, 0.22), band);
	stone = mix(stone, vec3(0.2, 0.15, 0.1), 1.0 - smoothstep(SEA_LEVEL, SEA_LEVEL + 3.0, h));
	col = mix(col, stone, steep);

	return col * (0.88 + 0.24 * fine);
}
`;

function createRoad(renderer) {
	const texture = canvasTexture(1024, 2048, drawRoad, renderer);
	const length = Z_NEAR - Z_FAR;
	texture.repeat.set(1, length / ROAD_TILE);
	const geometry = new THREE.PlaneGeometry(ROAD_HALF_WIDTH * 2, length, 1, length / 2);
	geometry.rotateX(-Math.PI / 2);
	geometry.translate(0, 0.03, (Z_NEAR + Z_FAR) / 2);
	const mesh = new THREE.Mesh(
		geometry,
		new THREE.MeshStandardMaterial({ map: texture, roughness: 0.82, metalness: 0 }),
	);
	mesh.receiveShadow = true;
	mesh.frustumCulled = false;
	return { mesh, texture };
}

function drawRoad(ctx, w, h) {
	const px = w / (ROAD_HALF_WIDTH * 2); // pixels per meter across
	const py = h / ROAD_TILE; // pixels per meter along
	// Aggregate: per-pixel grain of light and dark stones on dark asphalt.
	const img = ctx.createImageData(w, h);
	for (let i = 0; i < img.data.length; i += 4) {
		const stone = Math.random();
		const v = stone > 0.97 ? 70 + Math.random() * 40 : 36 + Math.random() * 14;
		img.data[i] = v;
		img.data[i + 1] = v;
		img.data[i + 2] = v + 3;
		img.data[i + 3] = 255;
	}
	ctx.putImageData(img, 0, 0);
	// Patches of older, lighter asphalt.
	for (let i = 0; i < 14; i++) {
		ctx.fillStyle = `rgba(90,88,84,${0.05 + Math.random() * 0.06})`;
		ctx.beginPath();
		ctx.ellipse(Math.random() * w, Math.random() * h, 40 + Math.random() * 160, 80 + Math.random() * 300, 0, 0, Math.PI * 2);
		ctx.fill();
	}
	// Darker wheel tracks in each lane.
	ctx.fillStyle = 'rgba(0,0,0,0.12)';
	for (const lane of [-2.4, -1.0, 1.0, 2.4]) ctx.fillRect(w / 2 + (lane - 0.35) * px, 0, 0.7 * px, h);
	// Gravel shoulders outside the edge lines.
	const shoulder = 0.6 * px;
	ctx.fillStyle = 'rgba(105,98,86,0.85)';
	ctx.fillRect(0, 0, shoulder, h);
	ctx.fillRect(w - shoulder, 0, shoulder, h);
	// Solid white edge lines and a dashed white center line, as on Australian rural roads.
	ctx.fillStyle = '#e9e7e0';
	ctx.fillRect(shoulder, 0, 0.12 * px, h);
	ctx.fillRect(w - shoulder - 0.12 * px, 0, 0.12 * px, h);
	for (let y = 0; y < h; y += 12 * py) ctx.fillRect(w / 2 - 0.06 * px, y, 0.12 * px, 3 * py);
	// Wear the paint a little.
	for (let i = 0; i < 20000; i++) {
		ctx.fillStyle = 'rgba(42,43,46,0.5)';
		ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
	}
}

function createRocks() {
	const geometry = lumpyRock(1, 0.35, 3);
	const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
	const count = 120;
	const wrapLen = 420;
	const wrapMin = -350;
	const mesh = new THREE.InstancedMesh(geometry, material, count);
	mesh.customDepthMaterial = windify(material, { wrapLen, wrapMin, zone: ZONE.SHORE });
	const m = new THREE.Matrix4();
	const q = new THREE.Quaternion();
	const e = new THREE.Euler();
	for (let i = 0; i < count; i++) {
		const s = 0.4 + Math.pow(Math.random(), 2.5) * 2.6;
		q.setFromEuler(e.set(Math.random() * 6, Math.random() * 6, Math.random() * 6));
		const x = -10 - Math.random() * 30;
		m.compose(new THREE.Vector3(x, -s * 0.3, wrapMin + Math.random() * wrapLen), q, new THREE.Vector3(s, s * 0.55, s * 1.1));
		mesh.setMatrixAt(i, m);
	}
	mesh.castShadow = true;
	mesh.receiveShadow = true;
	mesh.frustumCulled = false;
	return mesh;
}

/**
 * Limestone stacks standing in the sea, like the Twelve Apostles. Three shapes,
 * three of each, spread through a 900 m window that wraps along the road.
 * Every third window also has a wide rocky islet with a lighthouse on it.
 */
function createSeaStacks() {
	const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
	const depthMaterial = windify(material, { wrapLen: STACK_WRAP.len, wrapMin: STACK_WRAP.min, ground: false });
	const shapes = [stackGeometry(11, 46), stackGeometry(23, 38), stackGeometry(37, 30)];
	const perShape = 3;
	const slots = shapes.length * perShape;
	const random = mulberry32(91);
	const list = [];
	const m = new THREE.Matrix4();
	const q = new THREE.Quaternion();
	const up = new THREE.Vector3(0, 1, 0);

	const meshes = shapes.map(({ geometry, waterRadius }, shape) => {
		const mesh = new THREE.InstancedMesh(geometry, material, perShape);
		mesh.customDepthMaterial = depthMaterial;
		for (let k = 0; k < perShape; k++) {
			const slot = k * shapes.length + shape; // alternate shapes along the road
			const s = 0.55 + random() * 0.45;
			const sy = s * (0.85 + random() * 0.35);
			const z = STACK_WRAP.min + (slot + random() * 0.6) * (STACK_WRAP.len / slots);
			// Stacks near the islet stand farther out, so they never overlap it.
			const nearIslet = Math.abs(z - ISLET.z) < 130;
			const x = nearIslet ? -205 - random() * 20 : -95 - random() * 125;
			q.setFromAxisAngle(up, random() * Math.PI * 2);
			// Sink the base so sea level meets the wave-cut notch at any scale.
			m.compose(new THREE.Vector3(x, SEA_LEVEL - STACK_WATERLINE * sy, z), q, new THREE.Vector3(s, sy, s));
			mesh.setMatrixAt(k, m);
			list.push(new THREE.Vector4(x, z, waterRadius * s, STACK_WRAP.len));
		}
		mesh.castShadow = true;
		mesh.receiveShadow = true;
		mesh.frustumCulled = false;
		return mesh;
	});
	meshes.push(...createLighthouseIslet(list));
	return { meshes, list };
}

/** A low, wide limestone islet with a flat grassy top, and a lighthouse on it. */
function createLighthouseIslet(list) {
	const wrap = { wrapLen: ISLET.wrapLen, wrapMin: STACK_WRAP.min, ground: false };
	const { geometry, waterRadius, top } = stackGeometry(53, 19, { width: 2.3, capHeight: 1.2, lean: 0 });
	const islet = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }), 1);
	islet.customDepthMaterial = windify(islet.material, wrap);
	const base = new THREE.Vector3(ISLET.x, SEA_LEVEL - STACK_WATERLINE, ISLET.z);
	islet.setMatrixAt(0, new THREE.Matrix4().makeTranslation(base));

	const tower = new THREE.InstancedMesh(lighthouseGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), 1);
	tower.customDepthMaterial = windify(tower.material, { ...wrap, height: 21 });
	tower.setMatrixAt(0, new THREE.Matrix4().makeTranslation(base.clone().add(top)));

	for (const mesh of [islet, tower]) {
		mesh.castShadow = true;
		mesh.receiveShadow = true;
		mesh.frustumCulled = false;
	}
	list.push(new THREE.Vector4(ISLET.x, ISLET.z, waterRadius, ISLET.wrapLen));
	return [islet, tower];
}

/**
 * One stack: a lumpy column with a wave-cut notch at the waterline, vertical
 * grooves, coarse rock layers, a rounded top with scrub on it, and a dark wet
 * band at the base. The seed picks the outline, lean, and grooves.
 *
 * Options override the seeded shape: `width` scales the radius, and
 * `capHeight` and `lean` replace the random ones.
 *
 * @returns {{ geometry: THREE.BufferGeometry, waterRadius: number, top: THREE.Vector3 }}
 *   waterRadius is the widest point at sea level; top is the center of the top
 */
function stackGeometry(seed, height, { width = 1, capHeight, lean: leanOverride } = {}) {
	const random = mulberry32(seed);
	const cols = 72;
	const wallRows = 64;
	const capRows = 8;
	const baseR = (6.5 + random() * 3) * width;
	const topR = baseR * (0.6 + random() * 0.55); // some stacks are wider at the top
	const bulge = -0.12 + random() * 0.25;
	const leanAngle = random() * Math.PI * 2;
	const lean = leanOverride ?? random() * height * 0.12;
	const capH = capHeight ?? 2 + random() * 3;
	const grooves = Array.from({ length: 3 + Math.floor(random() * 3) }, () => ({
		a: random() * Math.PI * 2,
		width: 0.06 + random() * 0.1,
		depth: 0.12 + random() * 0.2,
		from: random() * 0.5,
	}));
	const offset = seed * 3.7;

	const positions = [];
	const info = []; // per vertex: rock layer coordinate and how recessed the rock is
	let waterRadius = 0;
	for (let row = 0; row <= wallRows + capRows; row++) {
		const onCap = row > wallRows;
		const phi = onCap ? ((row - wallRows) / capRows) * (Math.PI / 2) : 0;
		const wallY = onCap ? height : (row / wallRows) * height;
		const t = wallY / height;
		const cx = Math.cos(leanAngle) * lean * Math.pow(t, 1.6);
		const cz = Math.sin(leanAngle) * lean * Math.pow(t, 1.6);
		for (let col = 0; col < cols; col++) {
			const a = (col / cols) * Math.PI * 2;
			const ca = Math.cos(a);
			const sa = Math.sin(a);
			let r = THREE.MathUtils.lerp(baseR, topR, t) * (1 + bulge * Math.sin(t * Math.PI));
			r *= 1 + 0.7 * (fbm3(ca * 1.1 + offset, sa * 1.1, wallY / 16) - 0.5);
			r *= 1 + 0.25 * (fbm3(ca * 3 + offset, sa * 3, wallY / 5) - 0.5);
			let recess = 0;

			// Rock layers every ~4.6 m, with ledges where a harder layer sticks out.
			const layer = wallY / 4.6 + 0.4 * fbm3(ca * 2, sa * 2, offset);
			// A ledge fades in and out around the stack, so layers do not read as rings.
			const ledgeDepth = 0.07 * THREE.MathUtils.smoothstep(fbm3(ca * 2.5 + offset, sa * 2.5, Math.floor(layer) * 3.1), 0.4, 0.7);
			const ledge = ledgeDepth * THREE.MathUtils.smoothstep(layer - Math.floor(layer), 0.78, 0.97);
			recess += ledge * 4;
			for (const g of grooves) {
				const da = Math.atan2(Math.sin(a - g.a), Math.cos(a - g.a));
				const cut = g.depth * Math.exp(-((da / g.width) ** 2)) * THREE.MathUtils.smoothstep(t, g.from, g.from + 0.15);
				r *= 1 - cut;
				recess += cut * 3;
			}
			const notch = 0.11 * Math.exp(-(((wallY - STACK_WATERLINE - 1) / 1.8) ** 2));
			recess += notch * 2.5;
			r *= 1 - ledge - notch;

			const y = onCap ? height + capH * Math.sin(phi) * (0.7 + 0.6 * fbm3(ca * 2, sa * 2, offset + 5)) : wallY;
			const capScale = Math.cos(phi);
			positions.push(cx + ca * r * capScale, y, cz + sa * r * capScale);
			info.push(layer, Math.min(recess, 1));
			if (!onCap && Math.abs(wallY - STACK_WATERLINE) < height / wallRows) waterRadius = Math.max(waterRadius, r);
		}
	}

	const index = [];
	for (let row = 0; row < wallRows + capRows; row++) {
		for (let col = 0; col < cols; col++) {
			const a = row * cols + col;
			const b = row * cols + ((col + 1) % cols);
			index.push(a, a + cols, b, b, a + cols, b + cols);
		}
	}
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
	geometry.setIndex(index);
	geometry.computeVertexNormals();
	geometry.setAttribute('color', new THREE.Float32BufferAttribute(stackColors(geometry, info, height, offset), 3));
	const top = new THREE.Vector3(Math.cos(leanAngle) * lean, height + capH * 0.7, Math.sin(leanAngle) * lean);
	return { geometry, waterRadius, top };
}

/** Orange-tan limestone, each layer a slightly different shade, darker in recesses, wet at the base, green on top. */
function stackColors(geometry, info, height, offset) {
	const pos = geometry.attributes.position;
	const normal = geometry.attributes.normal;
	const colors = [];
	const c = new THREE.Color();
	const wet = new THREE.Color().setRGB(0.24, 0.21, 0.15, THREE.SRGBColorSpace);
	const algae = new THREE.Color().setRGB(0.2, 0.24, 0.13, THREE.SRGBColorSpace);
	const scrub = new THREE.Color();
	for (let i = 0; i < pos.count; i++) {
		const x = pos.getX(i);
		const y = pos.getY(i);
		const z = pos.getZ(i);
		const [layer, recess] = [info[i * 2], info[i * 2 + 1]];
		const layerTone = hash1(Math.floor(layer) + offset) - 0.5;
		const blotch = fbm3(x * 0.25, y * 0.25, z * 0.25) - 0.5;
		c.setRGB(
			0.78 + layerTone * 0.2 + blotch * 0.12,
			0.5 + layerTone * 0.16 + blotch * 0.09,
			0.28 + layerTone * 0.1 + blotch * 0.06,
			THREE.SRGBColorSpace,
		);
		c.multiplyScalar(1 - recess * 0.5);

		const wetTop = STACK_WATERLINE + 3 + fbm3(x * 0.3, 0, z * 0.3) * 2;
		const wetness = 1 - THREE.MathUtils.smoothstep(y, wetTop - 1.5, wetTop);
		c.lerp(wet, wetness * 0.85);
		c.lerp(algae, (1 - THREE.MathUtils.smoothstep(y, STACK_WATERLINE - 1, STACK_WATERLINE + 1.5)) * 0.6);

		// Scrub on flat ground near the top, patchy where it meets the edge.
		const flat = THREE.MathUtils.smoothstep(normal.getY(i), 0.45, 0.75);
		const high = THREE.MathUtils.smoothstep(y, height - 1.5, height);
		const patch = THREE.MathUtils.smoothstep(fbm3(x * 0.4, y * 0.4, z * 0.4), 0.3, 0.5);
		scrub.setRGB(0.33 + blotch * 0.15, 0.42 + blotch * 0.12, 0.2, THREE.SRGBColorSpace);
		c.lerp(scrub, flat * high * patch);
		colors.push(c.r, c.g, c.b);
	}
	return colors;
}

/** Value noise in 3D, summed over four octaves. Returns roughly 0 to 1. */
function fbm3(x, y, z) {
	let sum = 0;
	let amp = 0.5;
	for (let i = 0; i < 4; i++) {
		sum += amp * valueNoise3(x, y, z);
		x = x * 2.03 + 17.1;
		y = y * 2.03 + 5.7;
		z = z * 2.03 + 11.3;
		amp *= 0.5;
	}
	return sum / 0.9375;
}

function valueNoise3(x, y, z) {
	const xi = Math.floor(x);
	const yi = Math.floor(y);
	const zi = Math.floor(z);
	const fx = smooth(x - xi);
	const fy = smooth(y - yi);
	const fz = smooth(z - zi);
	const lerp = THREE.MathUtils.lerp;
	const h = (dx, dy, dz) => hash3(xi + dx, yi + dy, zi + dz);
	return lerp(
		lerp(lerp(h(0, 0, 0), h(1, 0, 0), fx), lerp(h(0, 1, 0), h(1, 1, 0), fx), fy),
		lerp(lerp(h(0, 0, 1), h(1, 0, 1), fx), lerp(h(0, 1, 1), h(1, 1, 1), fx), fy),
		fz,
	);
}

function smooth(t) {
	return t * t * (3 - 2 * t);
}

function hash3(x, y, z) {
	let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647);
	h = Math.imul(h ^ (h >>> 13), 1274126177);
	return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function hash1(n) {
	return hash3(Math.floor(n * 7.13), 3, 9);
}

/** A sphere with noise pushed into it, for rounded boulders. */
function lumpyRock(radius, roughness, detail) {
	const base = new THREE.IcosahedronGeometry(radius, detail);
	base.deleteAttribute('normal');
	base.deleteAttribute('uv');
	const geometry = mergeVertices(base);
	const pos = geometry.attributes.position;
	const v = new THREE.Vector3();
	const colors = [];
	const c = new THREE.Color();
	for (let i = 0; i < pos.count; i++) {
		v.fromBufferAttribute(pos, i);
		const n = Math.sin(v.x * 3.1 + 1.7) * Math.sin(v.y * 2.7 + 3.1) * Math.sin(v.z * 3.3) * 0.5
			+ Math.sin(v.x * 7.3 + v.z * 5.1) * 0.15;
		v.multiplyScalar(1 + n * roughness);
		pos.setXYZ(i, v.x, v.y, v.z);
		const k = 0.5 + 0.5 * Math.sin(v.y * 6 + v.x * 2);
		c.setRGB(0.5 + k * 0.12, 0.44 + k * 0.1, 0.36 + k * 0.08, THREE.SRGBColorSpace);
		colors.push(c.r, c.g, c.b);
	}
	geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
	geometry.computeVertexNormals();
	return geometry;
}

function canvasTexture(w, h, draw, renderer) {
	const canvas = document.createElement('canvas');
	canvas.width = w;
	canvas.height = h;
	draw(canvas.getContext('2d'), w, h);
	const texture = new THREE.CanvasTexture(canvas);
	texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
	texture.colorSpace = THREE.SRGBColorSpace;
	texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
	return texture;
}
