import { SPEED } from './config.js';

/**
 * Wave and wind sounds, made from filtered noise with Web Audio, so there are
 * no audio files to download. Sound starts off: browsers only allow audio
 * after a click or key press, and a blog should not make noise unasked.
 *
 *   waves: low rumble that swells every 5 to 9 s, with a hiss as each wave breaks
 *   wind:  band-passed noise that grows louder and brighter with speed, in gusts
 *
 * @returns {{ readonly on: boolean, toggle: () => boolean, update: (speed: number) => void }}
 */
export function createAmbience() {
	let graph = null;
	let on = false;

	return {
		get on() {
			return on;
		},
		toggle() {
			graph ??= buildGraph(new AudioContext());
			on = !on;
			const { ctx, master } = graph;
			const now = ctx.currentTime;
			if (on) ctx.resume();
			master.gain.cancelScheduledValues(now);
			master.gain.setTargetAtTime(on ? 0.8 : 0, now, 0.4);
			// After the fade-out, stop the audio thread so silence costs no CPU.
			if (!on) setTimeout(() => on || ctx.suspend(), 2500);
			return on;
		},
		update(speed) {
			if (!on || !graph) return;
			const { ctx, wind, windFilter, waves, hiss } = graph;
			const now = ctx.currentTime;
			const fast = (speed - SPEED.min) / (SPEED.max - SPEED.min);
			const gust = 0.75 + 0.25 * Math.sin(now * 0.37) * Math.sin(now * 0.13 + 1);
			wind.gain.setTargetAtTime((0.05 + 0.3 * fast) * gust, now, 0.5);
			windFilter.frequency.setTargetAtTime(350 + 900 * fast, now, 0.5);

			if (now >= graph.nextWave) {
				// The swell builds, the wave breaks with a hiss, and both fade.
				const rise = 2 + Math.random();
				waves.gain.setTargetAtTime(0.55 + Math.random() * 0.3, now, rise / 3);
				waves.gain.setTargetAtTime(0.12, now + rise, 1.6);
				hiss.gain.setTargetAtTime(0.12 + Math.random() * 0.08, now + rise - 0.3, 0.25);
				hiss.gain.setTargetAtTime(0, now + rise + 0.6, 1.2);
				graph.nextWave = now + 5 + Math.random() * 4;
			}
		},
	};
}

function buildGraph(ctx) {
	const master = ctx.createGain();
	master.gain.value = 0;
	master.connect(ctx.destination);

	const brown = noiseSource(ctx, brownNoise);
	const white = noiseSource(ctx, whiteNoise);

	const waveFilter = ctx.createBiquadFilter();
	waveFilter.type = 'lowpass';
	waveFilter.frequency.value = 600;
	const waves = ctx.createGain();
	waves.gain.value = 0.12;
	brown.connect(waveFilter).connect(waves).connect(master);

	const hissFilter = ctx.createBiquadFilter();
	hissFilter.type = 'bandpass';
	hissFilter.frequency.value = 2200;
	hissFilter.Q.value = 0.4;
	const hiss = ctx.createGain();
	hiss.gain.value = 0;
	white.connect(hissFilter).connect(hiss).connect(master);

	const windFilter = ctx.createBiquadFilter();
	windFilter.type = 'bandpass';
	windFilter.Q.value = 0.8;
	const wind = ctx.createGain();
	wind.gain.value = 0;
	white.connect(windFilter).connect(wind).connect(master);

	brown.start();
	white.start();
	return { ctx, master, waves, hiss, wind, windFilter, nextWave: 0 };
}

/** A looping 6-second buffer filled by `fill`. */
function noiseSource(ctx, fill) {
	const buffer = ctx.createBuffer(1, ctx.sampleRate * 6, ctx.sampleRate);
	fill(buffer.getChannelData(0));
	const source = ctx.createBufferSource();
	source.buffer = buffer;
	source.loop = true;
	return source;
}

function whiteNoise(data) {
	for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
}

/** Noise with more energy in the low end, like surf. */
function brownNoise(data) {
	let last = 0;
	for (let i = 0; i < data.length; i++) {
		last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
		data[i] = last * 3.5;
	}
}
