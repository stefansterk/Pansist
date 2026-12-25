import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

// GitHub Pages zet de site onder /<repository>, bijvoorbeeld /pansist.
// De workflow geeft BASE_PATH mee; lokaal is die leeg.
const base = (process.env.BASE_PATH ?? '') as '' | `/${string}`;

import pkg from './package.json' with { type: 'json' };

export default defineConfig({
	define: { __APP_VERSION__: JSON.stringify(pkg.version) },
	plugins: [
		sveltekit({
			compilerOptions: {
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// Eén-pagina-app: GitHub Pages toont 404.html voor elk onbekend pad,
			// en SvelteKit pakt de route daarna zelf op.
			adapter: adapter({ fallback: '404.html' }),
			paths: { base }
		})
	]
});
