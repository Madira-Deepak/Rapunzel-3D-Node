# Language of Love — portrait edition
React + Three.js. ~30k "I love you" phrases in many languages fly in and assemble into a 3D relief of the portrait in `public/girl.jpeg`.

1. Install Node.js 18+ (https://nodejs.org)
2. `npm install`
3. `npm run dev`  → open http://localhost:5173

Rapunzel is the default (35,000 sentences); open `/?img=girl` for the other portrait. Tweak `PRESETS` (image + sentence count) at the top of `src/scene.js`; add languages in `src/languages.js`; swap the photo by replacing `public/girl.jpeg`.
The first run downloads a small depth AI model (~30 MB, needs internet); it runs fully in your browser, and your photo never leaves your machine.
