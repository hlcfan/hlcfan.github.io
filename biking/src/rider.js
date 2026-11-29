import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { ROAD_HALF_WIDTH } from './config.js';

const WHEEL_RADIUS = 0.335; // matches WHEEL_R in blender/build_rider.py
const LANE_LIMIT = ROAD_HALF_WIDTH - 1.3;
const HOME_X = 2; // middle of the left lane: Australia drives on the left, the sea is on the left

/**
 * The bike and rider from public/models/rider.glb.
 * The model faces -Z. `root` moves sideways and leans; the wheels spin.
 */
export async function createRider() {
	const draco = new DRACOLoader(); // decoder files come bundled with three
	const loader = new GLTFLoader().setDRACOLoader(draco);
	const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}models/rider.glb`);
	draco.dispose();

	const model = gltf.scene;
	model.traverse((o) => {
		if (!o.isMesh) return;
		o.castShadow = true;
		o.receiveShadow = true;
	});

	const root = new THREE.Group();
	const lean = new THREE.Group(); // leans around the tire contact line
	lean.add(model);
	root.add(lean);

	const wheels = [model.getObjectByName('WheelFront'), model.getObjectByName('WheelBack')];
	const rider = model.getObjectByName('Rider');
	const state = { x: -HOME_X, vx: 0, t: 0 };

	return {
		root,
		/**
		 * @param {number} dt seconds
		 * @param {number} speed m/s
		 * @param {number} steer -1 (left) to 1 (right); 0 lets the bike drift in its lane
		 * @param {number} curve road curvature ahead; positive bends right
		 */
		update(dt, speed, steer, curve) {
			state.t += dt;
			for (const wheel of wheels) wheel.rotation.x -= (speed * dt) / WHEEL_RADIUS;

			const target = steer !== 0
				? THREE.MathUtils.clamp(state.x + steer * 3, -LANE_LIMIT, LANE_LIMIT)
				: -HOME_X + Math.sin(state.t * 0.3) * 0.5;
			const accel = (target - state.x) * 2.2 - state.vx * 2.4;
			state.vx += accel * dt;
			state.x = THREE.MathUtils.clamp(state.x + state.vx * dt, -LANE_LIMIT, LANE_LIMIT);
			root.position.x = state.x;

			// Lean into lane changes and into the bend of the road ahead.
			const turn = state.vx * (0.05 + speed * 0.004) + curve * speed * speed * 0.35;
			lean.rotation.z = THREE.MathUtils.damp(lean.rotation.z, THREE.MathUtils.clamp(-turn, -0.45, 0.45), 6, dt);
			root.rotation.y = THREE.MathUtils.damp(root.rotation.y, -state.vx * 0.06 - curve * 40, 5, dt);

			// Road vibration, stronger at speed.
			lean.position.y = Math.sin(state.t * 31) * 0.003 * (speed / 20);
			if (rider) rider.position.y = Math.sin(state.t * 2.3) * 0.005;
		},
	};
}
