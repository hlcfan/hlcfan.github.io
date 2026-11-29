import * as THREE from 'three';
import { COLORS, FOG_DENSITY, SPEED, SUN_DIR } from './config.js';
import { installWorldShaders, registerScene, updateBend, worldUniforms } from './world.js';
import { createEnvironment, createSky } from './sky.js';
import { createOcean } from './ocean.js';
import { createTerrain } from './terrain.js';
import { createVegetation } from './vegetation.js';
import { createRider } from './rider.js';
import { createRoadside } from './roadside.js';
import { createBirds } from './birds.js';
import { createAmbience } from './audio.js';
import { createControls } from './controls.js';
import './style.css';

// Frame rate caps. A 120 Hz screen would otherwise draw every frame twice as
// often for no visible gain. A window in the background drops to 30 fps.
const FPS_FOCUSED = 60;
const FPS_BACKGROUND = 30;

// Each camera is an offset from the bike and a point to look at, also relative to the bike.
const CAMERAS = [
	{ name: 'Chase', eye: [1.4, 2.0, 6.0], look: [-0.8, 1.0, -9] },
	{ name: 'Roadside', eye: [3.2, 1.2, -5], look: [0, 0.9, 0] },
	{ name: 'Front', eye: [-1.2, 0.8, -5.5], look: [0, 1, 1] },
	{ name: 'Coast', eye: [6, 9, 15], look: [-8, 0, -22] },
];

// The nav comes from the Jekyll layout, so it works without WebGL.
// If the scene cannot start, hide the loading text and the controls.
main().catch((error) => {
	console.error(error);
	document.body.classList.add('biking-failed');
});

async function main() {
	// Start the model download first, so it runs while the world is built.
	const riderLoading = createRider();
	installWorldShaders();

	const canvas = document.querySelector('#biking');
	const renderer = createRenderer(canvas);
	const scene = new THREE.Scene();
	scene.fog = new THREE.FogExp2(COLORS.haze, FOG_DENSITY);
	scene.environment = createEnvironment(renderer);
	scene.environmentIntensity = 0.7;
	const camera = new THREE.PerspectiveCamera(52, innerWidth / innerHeight, 0.1, 3000);

	const sky = createSky();
	const terrain = createTerrain(renderer);
	const ocean = createOcean(terrain.stacks);
	const birds = createBirds();
	scene.add(sky, ocean.mesh, terrain.group, createVegetation(), createRoadside(), birds.mesh, ...createLights());

	const rider = await riderLoading;
	scene.add(rider.root);
	registerScene(scene);
	await Promise.all([renderer.compileAsync(scene, camera), compileShadowPass(renderer, scene, camera)]);

	const params = new URLSearchParams(location.search);
	const state = { speed: SPEED.cruise, scroll: Number(params.get('at')) || 0, camera: 0, paused: false };
	const ambience = createAmbience();
	const soundButton = document.querySelector('#sound');
	const toggleSound = () => {
		const on = ambience.toggle();
		soundButton.textContent = on ? 'Sound on' : 'Sound off';
		soundButton.setAttribute('aria-pressed', String(on));
	};
	soundButton.addEventListener('click', toggleSound);
	const controls = createControls({
		onCamera: () => (state.camera = (state.camera + 1) % CAMERAS.length),
		onPause: () => (state.paused = !state.paused),
		onToggleUI: () => document.body.classList.toggle('ui-hidden'),
		onSound: toggleSound,
	});
	if (matchMedia('(prefers-reduced-motion: reduce)').matches) state.speed = SPEED.min;

	addEventListener('resize', () => {
		camera.aspect = innerWidth / innerHeight;
		camera.updateProjectionMatrix();
		renderer.setSize(innerWidth, innerHeight);
	});

	const speedEl = document.querySelector('#speed');
	const timer = new THREE.Timer();
	let lastFrame = -Infinity;
	let started = false;
	renderer.setAnimationLoop((now) => {
		// Skip a display refresh when it comes sooner than the cap allows. The
		// 0.8 slack keeps a 60 Hz screen at 60 fps despite timing jitter.
		const fps = document.hasFocus() ? FPS_FOCUSED : FPS_BACKGROUND;
		if (now - lastFrame < (1000 / fps) * 0.8) return;
		lastFrame = now;
		timer.update(now);
		const dt = Math.min(timer.getDelta(), 1 / 20);
		if (!state.paused) {
			const target = controls.throttle > 0 ? SPEED.max : controls.throttle < 0 ? SPEED.min : SPEED.cruise;
			state.speed = THREE.MathUtils.damp(state.speed, target, controls.throttle ? 0.9 : 0.4, dt);
			state.scroll += state.speed * dt;
			worldUniforms.uTime.value += dt;
			worldUniforms.uScroll.value = state.scroll;
			updateBend(state.scroll);
			terrain.update(state.scroll);
			ocean.update(state.scroll);
			birds.update(state.scroll, worldUniforms.uTime.value);
			rider.update(dt, state.speed, controls.steer, worldUniforms.uBend.value.x);
		}
		updateCamera(camera, rider.root.position, CAMERAS[state.camera], controls.pointer, dt);
		sky.position.copy(camera.position);
		ambience.update(state.paused ? SPEED.min : state.speed);
		speedEl.textContent = Math.round(state.speed * 3.6);
		renderer.render(scene, camera);
		// The first draw still does some shader work in the GPU driver, so the
		// loading text stays up until it is done.
		if (!started) {
			started = true;
			document.body.classList.add('ready');
		}
	});
}

const SHADOW_SIDE = {
	[THREE.FrontSide]: THREE.BackSide,
	[THREE.BackSide]: THREE.FrontSide,
	[THREE.DoubleSide]: THREE.DoubleSide,
};

/**
 * compileAsync() compiles only the scene's own materials. The shadow pass
 * would then compile its depth programs one at a time in the first frame,
 * which blocks the page for seconds when the GPU shader cache is cold.
 *
 * This compiles a stand-in for each shadow caster that carries the depth
 * material the shadow pass will use, set up the same way as getDepthMaterial()
 * in three's WebGLShadowMap. It compiles them as the shadow pass draws:
 * into a render target, without fog.
 */
async function compileShadowPass(renderer, scene, camera) {
	const casters = new THREE.Group();
	scene.traverse((o) => {
		if (!o.isMesh || !o.castShadow || Array.isArray(o.material)) return;
		const depth = o.customDepthMaterial ?? new THREE.MeshDepthMaterial();
		depth.side = o.material.shadowSide ?? SHADOW_SIDE[o.material.side];
		depth.map = o.material.map;
		depth.alphaMap = o.material.alphaMap;
		depth.alphaTest = o.material.alphaTest;
		// Inherits the geometry and instancing of the real mesh without copying them.
		const standIn = Object.create(o);
		standIn.material = depth;
		standIn.children = [];
		casters.children.push(standIn);
	});

	const fog = scene.fog;
	const target = new THREE.WebGLRenderTarget(1, 1);
	scene.fog = null;
	renderer.setRenderTarget(target);
	const compiling = renderer.compileAsync(casters, camera, scene);
	renderer.setRenderTarget(null);
	scene.fog = fog;
	await compiling;
	target.dispose();
}

function createRenderer(canvas) {
	const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
	// Above 1.5 the extra pixels cost about 3 ms per frame and look the same with MSAA on.
	renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
	renderer.setSize(innerWidth, innerHeight);
	renderer.toneMapping = THREE.ACESFilmicToneMapping;
	renderer.toneMappingExposure = 0.85;
	renderer.shadowMap.enabled = true;
	renderer.shadowMap.type = THREE.PCFShadowMap;
	return renderer;
}

/** Morning sun from behind the rider, plus sky and ground bounce light. */
function createLights() {
	const sun = new THREE.DirectionalLight(COLORS.sun, 2.9);
	sun.target.position.set(0, 0, -22);
	sun.position.copy(SUN_DIR).multiplyScalar(120).add(sun.target.position);
	sun.castShadow = true;
	sun.shadow.mapSize.set(2048, 2048);
	Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 300 });
	sun.shadow.bias = -0.0004;
	sun.shadow.normalBias = 0.04;
	sun.shadow.radius = 2;

	const fill = new THREE.HemisphereLight('#bcd6ff', '#5b5a3c', 0.6);
	return [sun, sun.target, fill];
}

const eye = new THREE.Vector3();
const look = new THREE.Vector3();
const currentLook = new THREE.Vector3(0, 1, -8);

function updateCamera(camera, bike, view, pointer, dt) {
	eye.set(...view.eye).add(bike);
	eye.x += pointer.x * 1.2;
	eye.y += -pointer.y * 0.6;
	look.set(...view.look).add(bike);
	camera.position.x = THREE.MathUtils.damp(camera.position.x, eye.x, 3, dt);
	camera.position.y = THREE.MathUtils.damp(camera.position.y, eye.y, 3, dt);
	camera.position.z = THREE.MathUtils.damp(camera.position.z, eye.z, 3, dt);
	currentLook.lerp(look, 1 - Math.exp(-4 * dt));
	camera.lookAt(currentLook);
}
