import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const stub = (file: string) => fileURLToPath(new URL(`./src/vendor/${file}`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      // pose-detection imports these packages, but only MoveNet on WebGL is used.
      '@mediapipe/pose': stub('mediapipe-pose-stub.ts'),
      '@tensorflow/tfjs-backend-webgpu': stub('tfjs-webgpu-stub.ts'),
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
  },
});
