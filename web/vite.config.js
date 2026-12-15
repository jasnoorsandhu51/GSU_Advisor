import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// envDir: one root .env for the whole repo; Vite only exposes its VITE_ variables.
export default defineConfig({
  envDir: '..',
  plugins: [react(), tailwindcss()],
});
