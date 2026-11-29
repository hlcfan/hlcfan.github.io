import { defineConfig } from 'vite';

// Builds the home page biking scene into assets/biking/ for Jekyll to serve.
// The page HTML is _layouts/biking.html, so Vite builds from the JS entry
// and writes files with fixed names that the layout can link to.
export default defineConfig({
	root: import.meta.dirname,
	base: '/assets/biking/',
	build: {
		outDir: '../assets/biking',
		emptyOutDir: true,
		chunkSizeWarningLimit: 1000,
		rolldownOptions: {
			input: 'src/main.js',
			output: {
				entryFileNames: 'main.js',
				chunkFileNames: '[name]-[hash].js',
				assetFileNames: '[name][extname]',
			},
		},
	},
});
