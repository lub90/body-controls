# body-controls

Body controls for webcam games: children play with their whole body in front of a webcam, no controller needed.

- Camera access and choice, MoveNet MultiPose (TensorFlow.js, WebGL) with tracking
- Player tracking: sign in by holding one arm up, stable identities, drop-out when someone walks away
- Menu gestures: hold **one arm** up = confirm / ready, hold **both arms** up = back
- Locomotion: steering by leaning sideways, speed from the hopping cadence or from running on the spot, jumping
- Keyboard players (for testing without a camera)
- Sign-in UI parts: camera view with skeletons and progress rings, player cards, gesture hints, "that's you" portraits,
  split-screen layout

Extracted from [Giddy Hop](https://github.com/lub90/giddy-hop); the behaviour, thresholds and timings are exactly
Giddy Hop's.

**Privacy:** nothing is loaded from external servers. The game ships the model files itself, pose detection runs in
the browser, and the camera picture never leaves the device.

## Install

The package is installed straight from GitHub by tag (it is not on the npm registry):

```sh
npm install github:lub90/body-controls#v0.3.0
```

npm builds the package on install (`prepare` script). Newer npm versions list it as an install script to review:
allow it with `npm approve-scripts body-controls`.

TensorFlow.js is a peer dependency; the game installs it:

```sh
npm install @tensorflow-models/pose-detection @tensorflow/tfjs-core @tensorflow/tfjs-backend-webgl @tensorflow/tfjs-converter
```

## Vite setup

pose-detection imports `@mediapipe/pose` and `@tensorflow/tfjs-backend-webgpu`, which are never used (only MoveNet on
WebGL). The package ships stubs for them; add the aliases to the game's `vite.config.ts` (it also applies to Vitest):

```ts
import { defineConfig } from 'vite';
import { bodyControlsAliases } from 'body-controls/vite';

export default defineConfig({
  resolve: { alias: bodyControlsAliases() },
});
```

Combine with the game's own aliases: `alias: { ...bodyControlsAliases(), 'my-alias': '…' }`.

## What the game supplies

**The MoveNet model files.** The game ships MoveNet MultiPose Lightning (model.json and three weight files) and passes
their URLs, e.g. with Vite `?url` imports (hashed files in a normal build, data URLs in a single-file build):

```ts
import model from './assets/movenet-multipose-lightning/model.json?url';
import shard1 from './assets/movenet-multipose-lightning/group1-shard1of3.bin?url';
import shard2 from './assets/movenet-multipose-lightning/group1-shard2of3.bin?url';
import shard3 from './assets/movenet-multipose-lightning/group1-shard3of3.bin?url';
import { moveNetLoader, PoseService, startCamera, type MoveNetFiles } from 'body-controls/camera';
import { DEFAULT_CAMERA, DEFAULT_DETECTION } from 'body-controls/config';

const files: MoveNetFiles = {
  model,
  weights: { 'group1-shard1of3.bin': shard1, 'group1-shard2of3.bin': shard2, 'group1-shard3of3.bin': shard3 },
};
await startCamera(video, DEFAULT_CAMERA.width, DEFAULT_CAMERA.height, t);
const detection = structuredClone(DEFAULT_DETECTION);
const poses = new PoseService(video, detection, moveNetLoader(files));
await poses.init();
poses.start();
```

**The texts.** The library's English and German strings are plain objects. Add them to the game's i18next resources
and pass the game's `t` to the parts that show text:

```ts
import { bodyControlsTexts } from 'body-controls/texts';

i18next.init({
  resources: {
    en: { translation: { ...gameEn, ...bodyControlsTexts.en } },
    de: { translation: { ...gameDe, ...bodyControlsTexts.de } },
  },
});
```

Keys: `slot.*`, `register.gestureJoin`, `register.gestureReady`, `register.gestureBack`, `register.cameraFallback`,
`startup.noCameraApi`, `portrait.thatsYou`. Some texts contain `<b>` tags (set i18next `escapeValue: false`).

**Names, colours and icons** of the players (e.g. the game's own SVG icons) are passed to the UI parts.

## Configuration is read live

Every class takes its config objects in the constructor and reads them **every frame**. Keep one set of objects,
pass the same objects to the classes and to a tuning UI (e.g. lil-gui with `GESTURE_TUNABLES`), and changes take
effect at once. The `DEFAULT_*` constants are Giddy Hop's tuned values; clone them if you change values:

```ts
import { defaultBodyControlsConfig } from 'body-controls/config';
import { GestureAnalyzer } from 'body-controls/locomotion';
import { PlayerTracker } from 'body-controls/players';
import { Lobby } from 'body-controls/menu';

const config = defaultBodyControlsConfig(); // a fresh deep copy of all DEFAULT_* sections
const tracker = new PlayerTracker({ tracking: config.tracking, maxPlayers: 4, analyzer: () => new GestureAnalyzer(config) });
const lobby = new Lobby(tracker);

// every frame
const events = tracker.update(poses.latest, 'register');
const command = lobby.handle(events, 'register'); // 'startLoading' | 'cancelLoading' | null
```

## Gait: hopping or running on the spot

Each player's `GestureAnalyzer` has a `gait`, set by the game (not a player setting):

- `hop` (default, Giddy Hop): speed from the up/down bounce cadence of the body.
- `run`: speed from running on the spot: the knees (or, when missed, the ankles) lift in turn; two steps are one
  cycle. The knee difference is smoothed and a knee must stay up for `confirmFrames` frames, so keypoint jitter on a
  child standing still does not count as steps. Settings in `config.run` (`DEFAULT_RUN`); without a `run` section the
  defaults apply.

Steering and jumping work the same in both. Changing the gait forgets the cadence so far; `stepRate` and `steps` help
tuning.

```ts
for (const slot of tracker.slots) slot.gestures.gait = slot.number === 0 ? 'run' : 'hop';
```

## API overview

Every entry point is ESM with type declarations.

| Entry point | Contents |
|---|---|
| `body-controls/pose` | `KEYPOINT_NAMES`, `SKELETON_EDGES`, `EMPTY_FRAME`, `toDetectedPose`, `bodyMetrics`, `raisedArmCount`, `isArmRaised`; types `DetectedPose`, `PoseFrame`, `Keypoint`, `KeypointName`, `RawPose`, `BodyMetrics`; math `clamp`, `lerp`, `damp`, `approach`, `distance`, `midpoint`, `Point`; `escapeHtml`; type `Translate` |
| `body-controls/players` | `PlayerTracker` (sign-in by raising an arm, matching, drop-out; modes `register`, `loading`, `play`), `ArmGestureDetector`; types `PlayerSlot`, `SlotEvent`, `Candidate`, `PoseAnalyzer`, `TrackerOptions`, `TrackingConfig`, `TrackerMode`, `SlotKind`, `ArmAction` |
| `body-controls/menu` | `Lobby` (ready, take back, leave, start and cancel loading), `LobbyCommand` |
| `body-controls/locomotion` | `GestureAnalyzer` (lean → steer, hopping or running cadence → drive, jump; `gait`), `mergeInputs`, `NEUTRAL_INPUT`; types `PlayerInput`, `Gait`, `GestureConfig`, `SteerConfig`, `GallopConfig`, `RunConfig`, `JumpConfig` |
| `body-controls/keys` | `KeyboardInput`, `KEY_BINDINGS`, `readPlayerInputs` (body + keys per player), `KeyBinding` |
| `body-controls/camera` | `startCamera`, `stopCamera`, `listCameras`, `activeCameraId`, `chooseCamera`, `PoseService`, `moveNetLoader`; types `CameraInfo`, `MoveNetFiles`, `DetectionConfig` |
| `body-controls/ui` | `CameraView`, `placeLabel`, `placeRing`, `cardStatus`, `slotCards`, `gestureHints`, `cameraArea`, `RiderPortraits`, `portraitCrop`, `followCrop`, `splitLayout`; types `CardStatus`, `SignInPlayer`, `CropRect`, `Rect`, `SplitLayout` |
| `body-controls/debug` | `GESTURE_TUNABLES` (slider ranges for the body-control settings), `Range` |
| `body-controls/texts` | `TEXTS_EN`, `TEXTS_DE`, `bodyControlsTexts` |
| `body-controls/config` | `DEFAULT_TRACKING`, `DEFAULT_DETECTION`, `DEFAULT_STEER`, `DEFAULT_GALLOP`, `DEFAULT_RUN`, `DEFAULT_JUMP`, `DEFAULT_CAMERA`, `defaultBodyControlsConfig()`, `BodyControlsConfig`, `CameraConfig` |
| `body-controls/testing` | For the game's own tests: `makePose`, `makeFrame`, `simulate`, `FRAME_W`, `FRAME_H`, `POSE_FPS`, `PersonSpec`, `newTracker`, `feed` |
| `body-controls/vite` | `bodyControlsAliases()` |

`pose`, `players`, `menu`, `locomotion`, `config`, `texts` and `testing` need neither the DOM nor TensorFlow.

## Development

```sh
npm install
npm run typecheck
npm test
npm run build
```

## License

MIT, see [LICENSE](LICENSE).
