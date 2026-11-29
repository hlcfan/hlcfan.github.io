/**
 * Keyboard and pointer input.
 *   W / ↑      throttle      S / ↓   brake
 *   A / ←      steer left    D / →   steer right
 *   C          next camera   Space   pause
 *   H          hide or show the page overlay
 *   M          sound on or off
 */
export function createControls({ onCamera, onPause, onToggleUI, onSound }) {
	const keys = new Set();
	const pointer = { x: 0, y: 0 };

	addEventListener('keydown', (e) => {
		if (e.target.closest?.('input, textarea, [contenteditable]')) return;
		const key = e.key.toLowerCase();
		if (key === 'c') onCamera();
		else if (key === ' ') {
			e.preventDefault();
			onPause();
		} else if (key === 'h') onToggleUI();
		else if (key === 'm' && !e.repeat) onSound();
		else if (key.startsWith('arrow')) e.preventDefault();
		keys.add(key);
	});
	addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
	addEventListener('blur', () => keys.clear());
	addEventListener('pointermove', (e) => {
		pointer.x = (e.clientX / innerWidth) * 2 - 1;
		pointer.y = (e.clientY / innerHeight) * 2 - 1;
	});

	const down = (...names) => names.some((n) => keys.has(n));
	return {
		pointer,
		get throttle() {
			return (down('w', 'arrowup') ? 1 : 0) - (down('s', 'arrowdown') ? 1 : 0);
		},
		get steer() {
			return (down('d', 'arrowright') ? 1 : 0) - (down('a', 'arrowleft') ? 1 : 0);
		},
	};
}
