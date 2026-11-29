import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * A white lighthouse with a black lantern room and a keeper's cottage, as one
 * vertex-colored geometry. The base is at y = 0, and the plinth reaches 3 m
 * below it so the tower sits into uneven ground.
 */
export function lighthouseGeometry() {
	const white = [0.94, 0.93, 0.9];
	const black = [0.1, 0.1, 0.11];
	const glass = [0.2, 0.28, 0.3];
	const parts = [
		colored(new THREE.CylinderGeometry(2.8, 3.1, 4.2, 32).translate(0, -1.4, 0), [0.8, 0.79, 0.76]),
		colored(new THREE.CylinderGeometry(1.6, 2.3, 16, 32).translate(0, 8.7, 0), white),
		colored(new THREE.BoxGeometry(0.9, 1.9, 0.2).translate(0, 1.6, 2.25), [0.5, 0.12, 0.1]), // door
		...[6, 11].map((y) => colored(new THREE.BoxGeometry(0.5, 0.8, 0.2).translate(0, y, 2.0 - y * 0.025), black)), // windows
		colored(new THREE.CylinderGeometry(2.3, 2.3, 0.3, 32).translate(0, 16.8, 0), black), // gallery floor
		colored(new THREE.CylinderGeometry(2.3, 2.3, 0.9, 32, 1, true).translate(0, 17.4, 0), black), // gallery rail
		colored(new THREE.CylinderGeometry(1.25, 1.25, 2.1, 16).translate(0, 18.0, 0), glass), // lantern room
		colored(new THREE.SphereGeometry(1.35, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 19.05, 0), black), // dome
		colored(new THREE.ConeGeometry(0.15, 0.8, 8).translate(0, 20.7, 0), black), // vent
		// Keeper's cottage, white walls and a red roof.
		// The walls reach 2 m below the base, because the islet top is domed.
		colored(new THREE.BoxGeometry(7, 5, 4.5).translate(8, 0.8, 1), white),
		...[6, 10].map((x) => colored(new THREE.BoxGeometry(0.9, 0.9, 0.1).translate(x, 1.9, 3.26), black)),
		// Gable roof: a box turned 45° so its top half forms the ridge, flattened to a gentler pitch.
		colored(new THREE.BoxGeometry(7.6, 3.4, 3.4).rotateX(Math.PI / 4).scale(1, 0.55, 1).translate(8, 3.3, 1), [0.62, 0.17, 0.12]),
		colored(new THREE.BoxGeometry(0.7, 1.6, 0.7).translate(10, 4.4, 0.2), white), // chimney
	];
	return mergeGeometries(parts);
}

function colored(geometry, rgb) {
	const c = new THREE.Color().setRGB(...rgb, THREE.SRGBColorSpace);
	const colors = new Float32Array(geometry.attributes.position.count * 3);
	for (let i = 0; i < colors.length; i += 3) colors.set([c.r, c.g, c.b], i);
	geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
	if (geometry.attributes.uv) geometry.deleteAttribute('uv');
	return geometry;
}
