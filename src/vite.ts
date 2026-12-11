import { fileURLToPath } from 'node:url';

const stub = (file: string) => fileURLToPath(new URL(`./vendor/${file}`, import.meta.url));

/**
 * Aliases for a game's Vite config (`resolve: { alias: bodyControlsAliases() }`).
 * pose-detection imports these packages, but only MoveNet on WebGL is used; the stubs keep them out of the bundle.
 */
export function bodyControlsAliases(): Record<string, string> {
  return {
    '@mediapipe/pose': stub('mediapipe-pose-stub.js'),
    '@tensorflow/tfjs-backend-webgpu': stub('tfjs-webgpu-stub.js'),
  };
}
