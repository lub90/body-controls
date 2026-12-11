import * as tf from '@tensorflow/tfjs-core';

/**
 * Where the MoveNet MultiPose Lightning files are. The game ships them itself (Apache 2.0, see
 * src/assets/models/movenet-multipose-lightning/README.md) instead of loading them from tfhub.dev, so it never
 * contacts an external server; it passes the URLs its bundler made (e.g. Vite `?url` imports: hashed files in
 * the normal build, data URLs in the single-file build).
 */
export interface MoveNetFiles {
  /** URL of model.json. */
  model: string;
  /** URL per weight file name as listed in model.json (group1-shard1of3.bin …). */
  weights: Record<string, string>;
}

/** Model loader for pose-detection's `modelUrl` option. */
export function moveNetLoader(files: MoveNetFiles): tf.io.IOHandler {
  return tf.io.http(files.model, {
    weightUrlConverter: async (name: string) => {
      const url = files.weights[name];
      if (!url) throw new Error(`Unknown MoveNet weight file: ${name}`);
      return url;
    },
  });
}
