import { describe, expect, it } from 'vitest';
import { moveNetLoader } from '../src/camera/movenetModel';

// The loader gets the file URLs from the game (Vite ?url imports there), so it works from a library too.
const FILES = {
  model: '/assets/model-abc.json',
  weights: { 'group1-shard1of3.bin': '/assets/s1.bin', 'group1-shard2of3.bin': '/assets/s2.bin', 'group1-shard3of3.bin': '/assets/s3.bin' },
};

interface HttpHandler {
  path: string;
  weightUrlConverter: (name: string) => Promise<string>;
}

describe('MoveNet loader', () => {
  it('loads model.json from the given URL', () => {
    expect((moveNetLoader(FILES) as unknown as HttpHandler).path).toBe('/assets/model-abc.json');
  });

  it('maps the three weight files to their URLs and refuses others', async () => {
    const convert = (moveNetLoader(FILES) as unknown as HttpHandler).weightUrlConverter;
    expect(await convert('group1-shard1of3.bin')).toBe('/assets/s1.bin');
    expect(await convert('group1-shard2of3.bin')).toBe('/assets/s2.bin');
    expect(await convert('group1-shard3of3.bin')).toBe('/assets/s3.bin');
    await expect(convert('group1-shard4of3.bin')).rejects.toThrow('Unknown MoveNet weight file: group1-shard4of3.bin');
  });
});
