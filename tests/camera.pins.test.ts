// Characterization tests: pin the webcam start/stop/list behaviour of src/pose/camera.ts
// with hand-made fakes for navigator.mediaDevices, MediaStream and the video element.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { activeCameraId, listCameras, startCamera, stopCamera } from '../src/camera/camera';
import { setLanguage, t } from './helpers/texts';

class FakeTrack {
  readonly stop = vi.fn();
  constructor(private readonly deviceId?: string) {}
  getSettings() {
    return this.deviceId === undefined ? {} : { deviceId: this.deviceId };
  }
}

/** Stand-in for MediaStream; camera.ts checks `instanceof MediaStream`. */
class FakeMediaStream {
  constructor(readonly tracks: FakeTrack[] = [new FakeTrack('cam-1')]) {}
  getTracks() {
    return this.tracks;
  }
  getVideoTracks() {
    return this.tracks;
  }
}

function fakeVideo(readyState = 1) {
  return {
    srcObject: null as unknown,
    muted: false,
    playsInline: false,
    readyState,
    onloadedmetadata: null as null | (() => void),
    play: vi.fn(async () => {}),
  };
}
const asVideo = (v: ReturnType<typeof fakeVideo>) => v as unknown as HTMLVideoElement;

let getUserMedia: ReturnType<typeof vi.fn>;
let enumerateDevices: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.stubGlobal('MediaStream', FakeMediaStream);
  getUserMedia = vi.fn(async () => new FakeMediaStream());
  enumerateDevices = vi.fn(async () => []);
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia, enumerateDevices } });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('startCamera – constraints', () => {
  it('with a device id: deviceId exact, no facingMode, ideal width/height, no audio', async () => {
    const v = fakeVideo();
    await startCamera(asVideo(v), 1280, 720, t, 'usb-cam');
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(getUserMedia.mock.calls[0][0]).toEqual({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, deviceId: { exact: 'usb-cam' } },
      audio: false,
    });
    expect('facingMode' in getUserMedia.mock.calls[0][0].video).toBe(false);
  });

  it.each([[undefined], [null], ['']])('without a device id (%j): facingMode "user", no deviceId', async (id) => {
    const v = fakeVideo();
    await startCamera(asVideo(v), 640, 480, t, id as string | null | undefined);
    expect(getUserMedia.mock.calls[0][0]).toEqual({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
      audio: false,
    });
  });

  it('attaches the stream, mutes, sets playsInline and plays', async () => {
    const v = fakeVideo();
    await startCamera(asVideo(v), 1280, 720, t);
    expect(v.srcObject).toBeInstanceOf(FakeMediaStream);
    expect(v.muted).toBe(true);
    expect(v.playsInline).toBe(true);
    expect(v.play).toHaveBeenCalledTimes(1);
  });

  it('waits for loadedmetadata when readyState is 0 before playing', async () => {
    const v = fakeVideo(0);
    const started = startCamera(asVideo(v), 1280, 720, t);
    await vi.waitFor(() => expect(v.onloadedmetadata).toBeTypeOf('function'));
    expect(v.play).not.toHaveBeenCalled();
    v.onloadedmetadata!();
    await started;
    expect(v.play).toHaveBeenCalledTimes(1);
  });

  it('stops the tracks of the previous stream when starting again', async () => {
    const v = fakeVideo();
    const first = new FakeMediaStream([new FakeTrack('a'), new FakeTrack('a2')]);
    getUserMedia.mockResolvedValueOnce(first);
    await startCamera(asVideo(v), 1280, 720, t, 'a');
    expect(first.tracks[0].stop).not.toHaveBeenCalled();
    await startCamera(asVideo(v), 1280, 720, t, 'b');
    expect(first.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(first.tracks[1].stop).toHaveBeenCalledTimes(1);
    expect(v.srcObject).not.toBe(first);
  });

  it('propagates getUserMedia rejections (e.g. permission denied)', async () => {
    getUserMedia.mockRejectedValueOnce(new Error('NotAllowedError'));
    await expect(startCamera(asVideo(fakeVideo()), 1280, 720, t)).rejects.toThrow('NotAllowedError');
  });
});

describe('startCamera – no camera API', () => {
  const germanText = 'Dieser Browser erlaubt hier keinen Kamerazugriff (localhost oder https nötig).';

  it('throws the German startup.noCameraApi text when mediaDevices is missing', async () => {
    vi.stubGlobal('navigator', {});
    await expect(startCamera(asVideo(fakeVideo()), 1280, 720, t)).rejects.toThrow(germanText);
  });

  it('throws the same when getUserMedia is missing', async () => {
    vi.stubGlobal('navigator', { mediaDevices: {} });
    await expect(startCamera(asVideo(fakeVideo()), 1280, 720, t)).rejects.toThrow(germanText);
  });

  it('does not touch a running stream when the API is missing', async () => {
    const v = fakeVideo();
    const running = new FakeMediaStream();
    v.srcObject = running;
    vi.stubGlobal('navigator', {});
    await expect(startCamera(asVideo(v), 1280, 720, t)).rejects.toThrow();
    expect(v.srcObject).toBe(running);
    expect(running.tracks[0].stop).not.toHaveBeenCalled();
  });

  it('uses the current UI language (English)', async () => {
    setLanguage('en');
    vi.stubGlobal('navigator', {});
    await expect(startCamera(asVideo(fakeVideo()), 1280, 720, t)).rejects.toThrow(
      'This browser does not allow camera access here (localhost or https required).',
    );
  });
});

describe('stopCamera', () => {
  it('stops every track and clears srcObject', () => {
    const v = fakeVideo();
    const s = new FakeMediaStream([new FakeTrack('a'), new FakeTrack('b')]);
    v.srcObject = s;
    stopCamera(asVideo(v));
    expect(s.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(s.tracks[1].stop).toHaveBeenCalledTimes(1);
    expect(v.srcObject).toBeNull();
  });

  it('without a stream it only sets srcObject to null', () => {
    const v = fakeVideo();
    expect(() => stopCamera(asVideo(v))).not.toThrow();
    expect(v.srcObject).toBeNull();
  });

  it('a non-MediaStream srcObject is cleared without calling anything on it', () => {
    const v = fakeVideo();
    const notAStream = { getTracks: vi.fn(() => []) };
    v.srcObject = notAStream;
    stopCamera(asVideo(v));
    expect(notAStream.getTracks).not.toHaveBeenCalled();
    expect(v.srcObject).toBeNull();
  });
});

describe('activeCameraId', () => {
  it('is the deviceId of the first video track', () => {
    const v = fakeVideo();
    v.srcObject = new FakeMediaStream([new FakeTrack('front'), new FakeTrack('back')]);
    expect(activeCameraId(asVideo(v))).toBe('front');
  });

  it('is null without a stream, without tracks, or without deviceId in the settings', () => {
    const v = fakeVideo();
    expect(activeCameraId(asVideo(v))).toBeNull();
    v.srcObject = new FakeMediaStream([]);
    expect(activeCameraId(asVideo(v))).toBeNull();
    v.srcObject = new FakeMediaStream([new FakeTrack(undefined)]);
    expect(activeCameraId(asVideo(v))).toBeNull();
    v.srcObject = { getVideoTracks: () => [new FakeTrack('x')] };
    expect(activeCameraId(asVideo(v))).toBeNull();
  });
});

describe('listCameras', () => {
  it('keeps only videoinput devices and labels unlabeled ones "Kamera <n>" by index among cameras', async () => {
    enumerateDevices.mockResolvedValueOnce([
      { kind: 'audioinput', deviceId: 'mic', label: 'Mic' },
      { kind: 'videoinput', deviceId: 'c1', label: '' },
      { kind: 'audiooutput', deviceId: 'spk', label: 'Speaker' },
      { kind: 'videoinput', deviceId: 'c2', label: 'USB Webcam' },
      { kind: 'videoinput', deviceId: 'c3', label: '' },
    ]);
    expect(await listCameras(t)).toEqual([
      { id: 'c1', label: 'Kamera 1' },
      { id: 'c2', label: 'USB Webcam' },
      { id: 'c3', label: 'Kamera 3' },
    ]);
  });

  it('English fallback label is "Camera <n>"', async () => {
    setLanguage('en');
    enumerateDevices.mockResolvedValueOnce([{ kind: 'videoinput', deviceId: 'c1', label: '' }]);
    expect(await listCameras(t)).toEqual([{ id: 'c1', label: 'Camera 1' }]);
  });

  it('returns [] when enumerateDevices or mediaDevices is missing', async () => {
    vi.stubGlobal('navigator', { mediaDevices: {} });
    expect(await listCameras(t)).toEqual([]);
    vi.stubGlobal('navigator', {});
    expect(await listCameras(t)).toEqual([]);
  });
});
