import * as THREE from 'three';
import { COLORS, ROAD_HALF_WIDTH, SEA_LEVEL, SUN_DIR } from './config.js';

/**
 * Shader code shared by every material in the scene:
 *   - noise and the terrain height function terrainH(x, u)
 *   - bendWorld(), which curves the road left, right, up, and down
 *   - hazeColor(), the sky color at the horizon, also used for fog
 *
 * installWorldShaders() adds it to three.js's `common` chunk and patches the
 * vertex chunks so every vertex goes through bendWorld(). registerMaterial()
 * hooks the live uniforms into a material.
 */

export const worldUniforms = {
	uTime: { value: 0 },
	uScroll: { value: 0 },
	uBend: { value: new THREE.Vector2() },
};

export function installWorldShaders() {
	const chunks = THREE.ShaderChunk;
	chunks.common += WORLD_GLSL;

	chunks.project_vertex = /* glsl */ `
	vec4 bentPosition = vec4( transformed, 1.0 );
	#ifdef USE_INSTANCING
		bentPosition = instanceMatrix * bentPosition;
	#endif
	bentPosition = modelMatrix * bentPosition;
	bentPosition.xyz = bendWorld( bentPosition.xyz );
	vec4 mvPosition = viewMatrix * bentPosition;
	gl_Position = projectionMatrix * mvPosition;
	`;
	chunks.worldpos_vertex = chunks.worldpos_vertex.replace(
		'worldPosition = modelMatrix * worldPosition;',
		'worldPosition = modelMatrix * worldPosition;\n\tworldPosition.xyz = bendWorld( worldPosition.xyz );',
	);

	// Fog takes the horizon color in each view direction, so far terrain melts into the sky.
	chunks.fog_pars_vertex += '\n#ifdef USE_FOG\n\tvarying vec3 vFogDir;\n#endif';
	chunks.fog_vertex += '\n#ifdef USE_FOG\n\tvFogDir = transpose( mat3( viewMatrix ) ) * mvPosition.xyz;\n#endif';
	chunks.fog_pars_fragment += '\n#ifdef USE_FOG\n\tvarying vec3 vFogDir;\n#endif';
	chunks.fog_fragment = chunks.fog_fragment.replace(
		'mix( gl_FragColor.rgb, fogColor, fogFactor )',
		'mix( gl_FragColor.rgb, hazeColor( normalize( vFogDir ) ), fogFactor )',
	);
}

/** Give a material (and its depth material, if any) the shared uniforms. */
export function registerMaterial(material) {
	if (!material || material.userData.worldRegistered) return;
	material.userData.worldRegistered = true;
	const previous = material.onBeforeCompile;
	material.onBeforeCompile = (shader, renderer) => {
		Object.assign(shader.uniforms, worldUniforms);
		previous?.call(material, shader, renderer);
	};
}

export function registerScene(scene) {
	scene.traverse((o) => {
		if (!o.isMesh) return;
		for (const m of [o.material, o.customDepthMaterial].flat()) registerMaterial(m);
	});
}

/** Curvature that changes slowly with distance, so the road winds and climbs. */
export function updateBend(scroll) {
	worldUniforms.uBend.value.set(
		0.0011 * Math.sin(scroll / 310) + 0.0006 * Math.sin(scroll / 117 + 1.3),
		0.00025 * Math.sin(scroll / 190 + 2.1),
	);
}

const v3 = (c) => `vec3(${c.toArray().map((n) => n.toFixed(5)).join(', ')})`;

const WORLD_GLSL = /* glsl */ `
uniform float uTime;
uniform float uScroll;
uniform vec2 uBend;

#define SEA_LEVEL ${SEA_LEVEL.toFixed(2)}
#define ROAD_EDGE ${ROAD_HALF_WIDTH.toFixed(2)}

float hash12(vec2 p) {
	vec3 p3 = fract(vec3(p.xyx) * 0.1031);
	p3 += dot(p3, p3.yzx + 33.33);
	return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 w = f * f * (3.0 - 2.0 * f);
	float a = hash12(i);
	float b = hash12(i + vec2(1.0, 0.0));
	float c = hash12(i + vec2(0.0, 1.0));
	float d = hash12(i + vec2(1.0, 1.0));
	return mix(mix(a, b, w.x), mix(c, d, w.x), w.y);
}

float fbm(vec2 p) {
	float s = 0.0;
	float a = 0.5;
	for (int i = 0; i < 4; i++) {
		s += a * vnoise(p);
		p = p * 2.03 + 17.1;
		a *= 0.5;
	}
	return s;
}

float noise1(float x) {
	return vnoise(vec2(x, 7.31));
}

// What the coast is like at u, as weights that sum to 1:
//   x = limestone cliff a few meters from the road,
//   y = grassy slope down to a low rocky shore,
//   z = sandy beach below a dune bank.
// Each kind runs for a few hundred meters, with short blends between.
vec3 coastKind(float u) {
	float n = noise1(u / 240.0 + 3.0);
	float cliff = 1.0 - smoothstep(0.36, 0.44, n);
	float beach = smoothstep(0.54, 0.62, n);
	return vec3(cliff, 1.0 - cliff - beach, beach);
}

// Where the cliff top ends, with bays and points along it. Never closer
// than 1.2 m to the road edge.
float cliffEdgeX(float u) {
	float x = -7.0 - 3.5 * noise1(u / 60.0 + 40.0) - 6.0 * (fbm(vec2(u * 0.07, 2.0)) - 0.5);
	return min(x, -ROAD_EDGE - 1.2);
}

// Top of the low rocky bluff at the bottom of a grassy slope. Coves and
// points make the bluff face visible from the road.
float shoreX(float u) {
	return -42.0 - 14.0 * noise1(u / 80.0 + 11.0) - 16.0 * (fbm(vec2(u * 0.04, 5.0)) - 0.5);
}

// Foot of the dune bank, where the flat sand starts.
float bankEndX(float u) {
	return -17.0 - 5.0 * noise1(u / 70.0 + 21.0);
}

// Seaward end of ground where coastal plants grow.
float coastLandEnd(float u) {
	vec3 k = coastKind(u);
	return k.x * (cliffEdgeX(u) + 1.2) + k.y * (shoreX(u) + 3.5) + k.z * (bankEndX(u) + 1.5);
}

// Seabed off rocky shores: a broken rock platform at the waterline out to
// foot, then deeper water. Bits of the platform break the surface and catch
// foam, so the shore reads as rock, not grass running into the sea.
float rockyShelf(float x, float u, float foot) {
	float rocks = (fbm(vec2(x, u) * 0.2) - 0.5) * 1.6;
	float offshore = max(foot - x, 0.0);
	return max(SEA_LEVEL - 0.3 - offshore * 0.4 + rocks * (1.0 - smoothstep(4.0, 14.0, offshore)), SEA_LEVEL - 14.0);
}

float cliffH(float x, float u) {
	float edge = cliffEdgeX(u);
	float d = -ROAD_EDGE - x;
	float top = -0.4 * smoothstep(0.0, -ROAD_EDGE - edge, d) + 0.5 * (fbm(vec2(x, u) * 0.15) - 0.5) * smoothstep(0.5, 2.0, d);
	float drop = 1.0 - smoothstep(edge - 2.2, edge + 0.3, x);
	return mix(top, rockyShelf(x, u, edge - 4.0 - 3.0 * noise1(u / 40.0 + 8.1)), drop);
}

float grassH(float x, float u) {
	float d = -ROAD_EDGE - x;
	float shore = shoreX(u);
	float roll = (fbm(vec2(x * 0.05, u * 0.03)) - 0.5) * 3.0 * smoothstep(0.0, 8.0, d);
	float bumps = 0.4 * (fbm(vec2(x, u) * 0.2) - 0.5);
	float land = -d * 0.2 + roll + bumps;
	float drop = 1.0 - smoothstep(shore - 2.5, shore + 0.5, x);
	return mix(land, rockyShelf(x, u, shore - 9.0 - 6.0 * noise1(u / 50.0 + 3.3)), drop);
}

float beachH(float x, float u) {
	float end = bankEndX(u);
	float bank = 1.0 - smoothstep(end, -ROAD_EDGE - 0.2, x);
	float sand = SEA_LEVEL + 2.2 + (x - end) * 0.045 + 0.3 * fbm(vec2(x, u) * 0.05);
	float dune = (fbm(vec2(x, u) * 0.08) - 0.5) * 1.6 * bank * (1.0 - bank) * 4.0;
	return mix(0.0, sand, bank) + dune;
}

float seaSideH(float x, float u) {
	vec3 k = coastKind(u);
	float h = 0.0;
	if (k.x > 0.0) h += k.x * cliffH(x, u);
	if (k.y > 0.0) h += k.y * grassH(x, u);
	if (k.z > 0.0) h += k.z * beachH(x, u);
	return h;
}

float landH(float x, float u) {
	float d = x - ROAD_EDGE;
	float bank = smoothstep(0.0, 7.0, d) * (0.8 + 2.8 * noise1(u / 45.0 + 9.0));
	float hills = pow(fbm(vec2(x * 0.007, u * 0.005) + 3.0), 1.6) * 110.0 * smoothstep(10.0, 160.0, d);
	float bumps = (fbm(vec2(x, u) * 0.09) - 0.45) * 1.4 * smoothstep(0.0, 5.0, d);
	return bank + hills + bumps;
}

float terrainH(float x, float u) {
	if (x > ROAD_EDGE) return landH(x, u);
	if (x < -ROAD_EDGE) return seaSideH(x, u);
	return 0.0;
}

vec3 terrainNormal(float x, float u) {
	float e = 0.4;
	float hx = terrainH(x + e, u) - terrainH(x - e, u);
	float hu = terrainH(x, u + e) - terrainH(x, u - e);
	return normalize(vec3(-hx, 2.0 * e, -hu));
}

// Bend the world around the bike. The sideways bend grows with distance
// squared, then linearly past 260 m so the far hills do not swing too far.
// The vertical bend stops growing at 200 m, so the far sea stays at the horizon.
vec3 bendWorld(vec3 p) {
	float d = abs(p.z);
	float k = d < 260.0 ? d * d : 260.0 * 260.0 + 520.0 * (d - 260.0);
	float kv = min(d, 200.0);
	p.x += uBend.x * k;
	p.y += uBend.y * kv * kv;
	return p;
}

vec3 hazeColor(vec3 dir) {
	vec3 flatDir = normalize(vec3(dir.x, 0.0, dir.z) + 1e-5);
	float s = max(dot(flatDir, normalize(${v3(SUN_DIR)})), 0.0);
	return mix(${v3(COLORS.haze)}, ${v3(COLORS.sunHaze)}, pow(s, 4.0) * 0.6);
}
`;
