// Lets the server type check follow src/ imports of Vite asset URLs (e.g. the PDF worker in src/material.ts).
declare module '*?url' { const url: string; export default url }
