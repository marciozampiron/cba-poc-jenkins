import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Em dev, /api vai para o BFF rodando localmente (repositorio ${{ values.name }}-bff).
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://localhost:3001' } },
});
