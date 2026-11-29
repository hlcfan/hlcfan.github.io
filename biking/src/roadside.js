import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ROAD_HALF_WIDTH } from './config.js';
import { canvasTexture } from './vegetation.js';
import { windify, ZONE } from './wind.js';

const EDGE = ROAD_HALF_WIDTH;

/**
 * Things by the road that say "Australia": white guide posts, yellow
 * kangaroo warning signs, and lookouts with a timber fence on the cliff tops.
 * Traffic drives on the left, so signs for the rider stand on the sea side
 * and face +Z, toward the bike.
 */
export function createRoadside() {
	const group = new THREE.Group();
	group.add(...guidePosts(), ...kangarooSigns(), ...lookout());
	return group;
}

/** Guide posts every 30 m on both sides: red reflectors on the left, white on the right. */
function guidePosts() {
	const wrap = { wrapLen: 300, wrapMin: -250 };
	return [
		{ x: -EDGE - 0.5, reflector: [0.85, 0.08, 0.05] },
		{ x: EDGE + 0.5, reflector: [0.92, 0.92, 0.88] },
	].map(({ x, reflector }) => {
		const geometry = mergeGeometries([
			colored(new THREE.BoxGeometry(0.1, 1.05, 0.1).translate(0, 0.52, 0), [0.92, 0.92, 0.9]),
			colored(new THREE.BoxGeometry(0.07, 0.16, 0.012).translate(0, 0.86, 0.056), reflector),
		]);
		const count = wrap.wrapLen / 30;
		return instanced(geometry, plainMaterial(), { ...wrap, height: 1 }, (i, m) =>
			m.makeTranslation(x, 0, wrap.wrapMin + i * 30 + (x < 0 ? 0 : 15)), count);
	});
}

/**
 * A yellow diamond with a kangaroo, on a grey pole. One faces the rider on
 * the sea side. One stands on the far side for oncoming traffic, so the rider
 * sees its back.
 */
function kangarooSigns() {
	const wrap = { wrapLen: 640, wrapMin: -520 };
	const face = canvasTexture(256, 256, drawKangarooSign);
	const mask = canvasTexture(256, 256, (ctx, w, h) => {
		ctx.fillStyle = '#000';
		ctx.fillRect(0, 0, w, h);
		diamond(ctx, w, h, 4);
		ctx.fillStyle = '#fff';
		ctx.fill();
	});
	const plate = new THREE.PlaneGeometry(1, 1).translate(0, 2.1, 0.05);
	const back = plate.clone().rotateY(Math.PI).translate(0, 0, 0.09);
	const pole = colored(new THREE.CylinderGeometry(0.035, 0.035, 2.3, 8).translate(0, 1.15, 0), [0.55, 0.56, 0.57]);
	const placements = [
		{ x: -EDGE - 0.9, z: -260, turn: 0, zone: ZONE.COAST },
		{ x: EDGE + 0.9, z: -40, turn: Math.PI, zone: ZONE.LAND },
	];
	const parts = [
		{ geometry: plate, material: new THREE.MeshLambertMaterial({ map: face, alphaTest: 0.5 }) },
		{ geometry: back, material: new THREE.MeshLambertMaterial({ color: '#9a9ea2', alphaMap: mask, alphaTest: 0.5 }) },
		{ geometry: pole, material: plainMaterial() },
	];
	return placements.flatMap(({ x, z, turn, zone }) =>
		parts.map(({ geometry, material }) =>
			instanced(geometry, material.clone(), { ...wrap, zone, height: 3, amp: 0.02 }, (i, m) =>
				m.makeRotationY(turn).setPosition(x, 0, z))));
}

/**
 * A lookout on the cliff top: a post-and-rail timber fence along the edge, a
 * bench facing the sea, and a brown tourist sign at the roadside. Parts are
 * placed from the cliff edge, so the fence follows it.
 */
function lookout() {
	const wrap = { wrapLen: 700, wrapMin: -560 };
	const z0 = -330;
	const length = 24;
	const span = 2.4;
	const posts = length / span + 1;
	const timber = [0.42, 0.3, 0.2];
	const edgeOpts = { ...wrap, zone: ZONE.CLIFF, edge: true, height: 1.2 };

	const post = colored(new THREE.BoxGeometry(0.14, 1.15, 0.14).translate(0, 0.45, 0), timber);
	const rail = mergeGeometries([
		colored(new THREE.BoxGeometry(0.07, 0.1, span).translate(0, 0.55, 0), timber),
		colored(new THREE.BoxGeometry(0.07, 0.1, span).translate(0, 0.95, 0), timber),
	]);
	const bench = mergeGeometries([
		colored(new THREE.BoxGeometry(0.45, 0.06, 1.8).translate(0, 0.45, 0), timber),
		colored(new THREE.BoxGeometry(0.06, 0.4, 1.8).translate(0.24, 0.75, 0), timber),
		...[-0.75, 0.75].map((dz) => colored(new THREE.BoxGeometry(0.4, 0.45, 0.08).translate(0, 0.22, dz), [0.3, 0.3, 0.3])),
	]);

	const sign = canvasTexture(512, 256, drawLookoutSign);
	const board = new THREE.PlaneGeometry(1.6, 0.8).translate(0, 1.9, 0.04);
	const signPosts = mergeGeometries([-0.6, 0.6].map((dx) =>
		colored(new THREE.BoxGeometry(0.08, 2.3, 0.08).translate(dx, 1.15, 0), [0.35, 0.33, 0.3])));
	const roadsideOpts = { ...wrap, zone: ZONE.CLIFF, height: 2.3 };

	return [
		instanced(post, plainMaterial(), edgeOpts, (i, m) => m.makeTranslation(0.9, 0, z0 - i * span), posts),
		instanced(rail, plainMaterial(), edgeOpts, (i, m) => m.makeTranslation(0.9, 0, z0 - (i + 0.5) * span), posts - 1),
		instanced(bench, plainMaterial(), edgeOpts, (i, m) => m.makeTranslation(2.4, 0, z0 - length / 2), 1),
		instanced(board, new THREE.MeshLambertMaterial({ map: sign, side: THREE.DoubleSide }), roadsideOpts,
			(i, m) => m.makeTranslation(-EDGE - 1.1, 0, z0 + 40), 1),
		instanced(signPosts, plainMaterial(), roadsideOpts, (i, m) => m.makeTranslation(-EDGE - 1.1, 0, z0 + 40), 1),
	];
}

// --- Helpers ---------------------------------------------------------------------

/** An instanced mesh of `count` copies, placed by `place(i, matrix)`, that wraps and sits on the ground. */
function instanced(geometry, material, opts, place, count = 1) {
	const mesh = new THREE.InstancedMesh(geometry, material, count);
	mesh.customDepthMaterial = windify(material, opts);
	const m = new THREE.Matrix4();
	for (let i = 0; i < count; i++) {
		place(i, m.identity());
		mesh.setMatrixAt(i, m);
	}
	mesh.castShadow = true;
	mesh.receiveShadow = true;
	mesh.frustumCulled = false;
	return mesh;
}

function plainMaterial() {
	return new THREE.MeshLambertMaterial({ vertexColors: true });
}

/** Give a geometry one vertex color, written as sRGB. */
function colored(geometry, rgb) {
	const c = new THREE.Color().setRGB(...rgb, THREE.SRGBColorSpace);
	const colors = new Float32Array(geometry.attributes.position.count * 3);
	for (let i = 0; i < colors.length; i += 3) colors.set([c.r, c.g, c.b], i);
	geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
	if (geometry.attributes.uv) geometry.deleteAttribute('uv');
	return geometry;
}

// --- Sign faces ----------------------------------------------------------------------

function diamond(ctx, w, h, inset) {
	ctx.beginPath();
	ctx.moveTo(w / 2, inset);
	ctx.lineTo(w - inset, h / 2);
	ctx.lineTo(w / 2, h - inset);
	ctx.lineTo(inset, h / 2);
	ctx.closePath();
}

/** Australian warning sign: a yellow diamond, black border, and a kangaroo mid-hop. */
function drawKangarooSign(ctx, w, h) {
	ctx.clearRect(0, 0, w, h);
	diamond(ctx, w, h, 4);
	ctx.fillStyle = '#111';
	ctx.fill();
	diamond(ctx, w, h, 14);
	ctx.fillStyle = '#f2c318';
	ctx.fill();

	ctx.save();
	ctx.translate(w / 2 + 6, h / 2 + 6);
	ctx.scale(0.62, 0.62);
	ctx.fillStyle = '#111';
	ctx.strokeStyle = '#111';
	ctx.lineCap = 'round';
	ctx.beginPath(); // body, leaning forward
	ctx.ellipse(-5, 0, 42, 26, -0.55, 0, Math.PI * 2);
	ctx.fill();
	ctx.beginPath(); // head
	ctx.ellipse(38, -48, 16, 10, -0.35, 0, Math.PI * 2);
	ctx.fill();
	ctx.beginPath(); // neck
	ctx.moveTo(18, -22);
	ctx.lineTo(30, -52);
	ctx.lineTo(44, -40);
	ctx.lineTo(30, -12);
	ctx.fill();
	ctx.beginPath(); // ears
	ctx.moveTo(28, -55);
	ctx.lineTo(22, -78);
	ctx.lineTo(36, -58);
	ctx.fill();
	ctx.lineWidth = 14; // tail, sweeping back and down
	ctx.beginPath();
	ctx.moveTo(-36, 16);
	ctx.quadraticCurveTo(-80, 40, -112, 70);
	ctx.stroke();
	ctx.lineWidth = 16; // hind leg and long foot
	ctx.beginPath();
	ctx.moveTo(-14, 18);
	ctx.lineTo(-4, 52);
	ctx.lineTo(-48, 62);
	ctx.stroke();
	ctx.lineWidth = 6; // forearms
	ctx.beginPath();
	ctx.moveTo(24, -6);
	ctx.lineTo(38, 12);
	ctx.stroke();
	ctx.restore();
}

/** Brown tourist sign: white border, the word Lookout, and an arrow. */
function drawLookoutSign(ctx, w, h) {
	ctx.fillStyle = '#5b3a24';
	ctx.fillRect(0, 0, w, h);
	ctx.strokeStyle = '#f3efe6';
	ctx.lineWidth = 10;
	ctx.strokeRect(14, 14, w - 28, h - 28);
	ctx.fillStyle = '#f3efe6';
	ctx.font = 'bold 92px system-ui, sans-serif';
	ctx.textAlign = 'center';
	ctx.textBaseline = 'middle';
	ctx.fillText('Lookout', w / 2 + 36, h / 2 + 4);
	ctx.beginPath(); // arrow pointing left, toward the sea
	ctx.moveTo(50, h / 2);
	ctx.lineTo(90, h / 2 - 34);
	ctx.lineTo(90, h / 2 + 34);
	ctx.closePath();
	ctx.fill();
}
