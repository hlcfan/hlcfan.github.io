import * as THREE from 'three';

// Units are meters. The bike stays near the origin and rides toward -Z.
// The world scrolls toward +Z under it. A point fixed in the world has the
// "static" coordinate u = z - scroll, and the terrain is a function of (x, u).

export const ROAD_HALF_WIDTH = 4.6; // asphalt plus gravel shoulder
export const SEA_LEVEL = -14; // the road is at 0, so cliffs by the road drop about 14 m

export const SPEED = { min: 6, cruise: 22, max: 42 };

// Morning sun, behind and to the right of the rider, about 34° up.
export const SUN_DIR = new THREE.Vector3(0.5, 0.5, 0.55).normalize();

export const COLORS = {
	zenith: new THREE.Color('#2f6fd0'),
	skyMid: new THREE.Color('#6aa5e6'),
	haze: new THREE.Color('#c9dcec'), // the horizon, and the fog color
	sunHaze: new THREE.Color('#f3e6d0'),
	sun: new THREE.Color('#fff2de'),
};

export const FOG_DENSITY = 0.0034;
