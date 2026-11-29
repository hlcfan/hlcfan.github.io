import * as THREE from 'three';

/** Where a kind of prop may grow. Instances outside their zone collapse to nothing. */
export const ZONE = {
	ANY: 0,
	LAND: 1, // inland side of the road
	COAST: 2, // sea side, on cliff tops, grassy slopes, and dune banks
	SAND: 3, // beach sand above the waterline
	SHORE: 4, // around the waterline, beach or rocky shore
	CLIFF: 5, // the strip between the road and the cliff edge, on cliff sections only
};

/**
 * Patch a built-in material so its instances
 *  1. wrap along Z through a window of `wrapLen` meters as the world scrolls,
 *  2. sit on the terrain (instance Y is an offset above the ground),
 *  3. vanish outside their zone, and
 *  4. bend in the wind, more toward the top.
 *
 * With `edge: true`, an instance's X is an offset from the cliff edge
 * (cliffEdgeX() in world.js) instead of from the road center.

 *
 * The shift goes into `transformed` in local space, so lighting, shadows,
 * and fog all see the moved vertex.
 *
 * @returns {THREE.MeshDepthMaterial} a depth material with the same patch, for shadows
 */
export function windify(material, opts) {
	patch(material, opts);
	const depth = new THREE.MeshDepthMaterial({
		depthPacking: THREE.RGBADepthPacking,
		map: material.map ?? null,
		alphaTest: material.alphaTest,
	});
	patch(depth, opts);
	return depth;
}

function patch(material, { height = 1, amp = 0, flutter = 0, wrapLen, wrapMin, zone = ZONE.ANY, ground = true, edge = false }) {
	const defs = `
const float uHeight = ${height.toFixed(4)};
const float uAmp = ${amp.toFixed(4)};
const float uFlutter = ${flutter.toFixed(4)};
const float uWrapLen = ${wrapLen.toFixed(1)};
const float uWrapMin = ${wrapMin.toFixed(1)};
#define PROP_ZONE ${zone}
#define PROP_GROUND ${ground ? 1 : 0}
#define PROP_EDGE ${edge ? 1 : 0}
`;
	const previous = material.onBeforeCompile;
	material.onBeforeCompile = (shader, renderer) => {
		previous?.call(material, shader, renderer);
		shader.vertexShader = shader.vertexShader
			.replace('#include <common>', `#include <common>\n${defs}\n${ZONE_GLSL}`)
			.replace('#include <begin_vertex>', `#include <begin_vertex>\n${PROP_GLSL}`);
	};
	material.customProgramCacheKey = () => `prop:${defs}`;
}

const ZONE_GLSL = /* glsl */ `
bool inZone(float x, float u, float h) {
#if PROP_ZONE == 1
	return x > ROAD_EDGE + 0.3;
#elif PROP_ZONE == 2
	return x < -ROAD_EDGE - 0.6 && x > coastLandEnd(u) && h > SEA_LEVEL + 4.0; // above the bare splash zone
#elif PROP_ZONE == 3
	return coastKind(u).z > 0.5 && x < bankEndX(u) + 0.5 && h > SEA_LEVEL + 0.5;
#elif PROP_ZONE == 4
	return h > SEA_LEVEL - 1.2 && h < SEA_LEVEL + 0.6;
#elif PROP_ZONE == 5
	return coastKind(u).x > 0.95 && x > cliffEdgeX(u) && x < -ROAD_EDGE - 0.3;
#else
	return true;
#endif
}
`;

const PROP_GLSL = /* glsl */ `
#ifdef USE_INSTANCING
	vec3 iPos = instanceMatrix[3].xyz;
	mat3 iRot = mat3(instanceMatrix);
#else
	vec3 iPos = vec3(0.0);
	mat3 iRot = mat3(1.0);
#endif
	vec3 shift = vec3(0.0);
	shift.z = mod(iPos.z + uScroll - uWrapMin, uWrapLen) + uWrapMin - iPos.z;

	float staticU = iPos.z + shift.z - uScroll;
#if PROP_EDGE == 1
	shift.x += cliffEdgeX(staticU);
#endif
	vec3 wp = iPos + shift;
#if PROP_GROUND == 1
	float groundH = terrainH(wp.x, staticU);
	shift.y += groundH;
#else
	float groundH = iPos.y;
#endif
	bool visible = inZone(wp.x, staticU, groundH);

	float h = clamp(position.y / uHeight, 0.0, 1.4);
	float gust = 0.55 + 0.45 * sin(uTime * 0.45 + wp.z * 0.02 + wp.x * 0.04);
	float sway = sin(uTime * 1.6 + wp.x * 0.35 + wp.z * 0.21) * 0.55
		+ sin(uTime * 2.9 + wp.z * 0.63) * 0.2;
	float bend = (0.7 + sway) * gust * uAmp * h * h;
	// Wind comes off the sea (-X) and pushes inland (+X).
	shift.x += bend;
	shift.z += bend * 0.35 * sin(uTime * 1.1 + wp.x * 0.5);
	shift.y -= bend * bend / max(uHeight * 2.0, 0.001);
	shift += uFlutter * h * vec3(
		sin(uTime * 7.0 + position.x * 5.0 + wp.z),
		sin(uTime * 6.3 + position.z * 4.0 + wp.x) * 0.5,
		sin(uTime * 8.1 + position.y * 3.0 + wp.x));

	transformed += inverse(iRot) * shift;
	if (!visible) transformed = vec3(0.0, -500.0, 0.0);
`;
