# body-controls

Body controls for webcam games: children play with their whole body in front of a webcam, no controller needed.

- Camera access and choice, MoveNet MultiPose (TensorFlow.js, WebGL) with tracking
- Player tracking: sign in by holding one arm up, stable identities, drop-out when someone walks away
- Menu gestures: hold **one arm** up = confirm / ready, hold **both arms** up = back
- Locomotion: steering by leaning sideways, speed from the hopping cadence or from running on the spot, jumping
- Actions: bite (both hands snap together) and hit (a punch in any direction, also at the camera), one frame each, with keys too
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

## Actions: bite and hit

`PlayerInput.action` is a `PlayerAction` (`{ kind: 'bite' | 'hit', direction: 'left' | 'right' | 'front' }`) for
exactly one frame, else `null` (`GestureAnalyzer.consumeAction()`, or `read()`). Directions are as the player sees
them in the mirrored picture.

- **Bite**: both wrists at chest height in front of the torso go from apart (`openRatio`, 0.9 shoulder widths) to
  together (`closeRatio`, 0.35) within `windowSeconds` (0.35 s); both hands must move. A slow clap is no bite; holding the hands together
  bites once. Direction always `front`.
- **Hit**: a fist goes out, whichever way: a hook or swing across the picture, an uppercut, a blow from above, or a
  straight punch at the camera. Either the wrist moves faster than `minSpeed` (2.3 torso lengths per second, relative
  to the shoulders over `windowSeconds`, 0.1 s), or – straight at the camera the hand hardly moves in the picture – the
  elbow comes up while the forearm gets short (`minThrust`, 2). The fist must be at punching height (at most 0.45
  torso lengths below the shoulders). No hit: hands pumping while running, both hands moving alike (a clap), a hand
  dropping, the fist coming back. A hand lost for up to 0.25 s (motion blur) is bridged. Direction: sideways
  `left` / `right`, else `front`; `hand` says which fist.
- Duck: `duck` is true for as long as the shoulders are clearly below the standing height (a squat); it is left out of
  the input otherwise, so games without ducking see no change. Settings in `config.duck` (`DEFAULT_DUCK`).
- Arms up: `armsUp` is true for as long as both hands are clearly above the shoulders (carrying something over the
  head); left out otherwise. On the keyboard: the hit key held down. Settings in `config.armsUp` (`DEFAULT_ARMS_UP`).
- Each has a cooldown (`cooldownSeconds`, 0.4 s). Settings in `config.actions.bite` / `config.actions.hit`
  (`DEFAULT_ACTIONS`, sliders in `ACTION_TUNABLES`), read live; without an `actions` section the defaults apply.
- Keys (direction `front`): player 1 Q / E (bite / hit), player 2 U / O, player 3 . / -, player 4 numpad 7 / 9.
  `KeyBinding.bite` and `hit` are optional, so custom bindings without them keep working.
- `mergeInputs` takes the body's action, else the keys'. `handGap` and `wristSpeed` on the analyzer help tuning.

Games that do not use actions can ignore the field; nothing else changes.

## Menu gestures: swipe and side choice

- **Swipe** (`SwipeDetector`, e.g. to turn a carousel of figures): a wrist between the shoulder line and the hips is
  pulled sideways at least `minDistance` (0.8 torso lengths) faster than `minSpeed` (2.5 torso lengths per second),
  measured over `windowSeconds` (0.35 s), at least `minSideways` (2) times as far sideways as up or down, and not
  within `afterRaiseSeconds` (0.4 s) after that hand was above the shoulders. `update(pose, t)` returns `'left'` or `'right'` (as the player sees it in
  the mirrored picture) in that frame, else `null`. A raised arm (sign-in, ready, back) is above the shoulders and never
  swipes. Then `cooldownSeconds` (0.5 s) of quiet. Settings in `config.swipe` (`DEFAULT_SWIPE`).
- **Side choice** (`SideChoice`, two options shown left and right): one hand up on that side of the body, held for
  `holdSeconds` (1 s) while `progress` fills a ring; both hands up choose nothing. The hands come down before the next
  choice. Settings in `config.sideChoice` (`DEFAULT_SIDE_CHOICE`). Sliders for both in `MENU_TUNABLES`.
- `PlayerTracker.setMaxPlayers(n)` changes how many may sign in, e.g. one in a menu and two before a round.

## API overview

Every entry point is ESM with type declarations.

| Entry point | Contents |
|---|---|
| `body-controls/pose` | `KEYPOINT_NAMES`, `SKELETON_EDGES`, `EMPTY_FRAME`, `toDetectedPose`, `bodyMetrics`, `raisedArmCount`, `isArmRaised`; types `DetectedPose`, `PoseFrame`, `Keypoint`, `KeypointName`, `RawPose`, `BodyMetrics`; math `clamp`, `lerp`, `damp`, `approach`, `distance`, `midpoint`, `Point`; `escapeHtml`; type `Translate` |
| `body-controls/players` | `PlayerTracker` (sign-in by raising an arm, matching, drop-out; modes `register`, `loading`, `play`), `ArmGestureDetector`; types `PlayerSlot`, `SlotEvent`, `Candidate`, `PoseAnalyzer`, `TrackerOptions`, `TrackingConfig`, `TrackerMode`, `SlotKind`, `ArmAction` |
| `body-controls/menu` | `Lobby` (ready, take back, leave, start and cancel loading), `LobbyCommand`, `SwipeDetector`, `SideChoice`; types `SwipeDirection`, `SwipeConfig`, `SideChoiceConfig` |
| `body-controls/locomotion` | `GestureAnalyzer` (lean → steer, hopping or running cadence → drive, jump; `gait`; bite and hit → `action`), `ActionDetector`, `mergeInputs`, `NEUTRAL_INPUT`; types `PlayerInput`, `PlayerAction`, `Gait`, `GestureConfig`, `SteerConfig`, `GallopConfig`, `RunConfig`, `JumpConfig`, `ActionsConfig`, `BiteConfig`, `HitConfig` |
| `body-controls/keys` | `KeyboardInput`, `KEY_BINDINGS`, `readPlayerInputs` (body + keys per player), `KeyBinding` |
| `body-controls/camera` | `startCamera`, `stopCamera`, `listCameras`, `activeCameraId`, `chooseCamera`, `PoseService`, `moveNetLoader`; types `CameraInfo`, `MoveNetFiles`, `DetectionConfig` |
| `body-controls/ui` | `CameraView`, `placeLabel`, `placeRing`, `cardStatus`, `slotCards`, `gestureHints`, `cameraArea`, `RiderPortraits`, `portraitCrop`, `followCrop`, `splitLayout`; types `CardStatus`, `SignInPlayer`, `CropRect`, `Rect`, `SplitLayout` |
| `body-controls/debug` | `GESTURE_TUNABLES` (slider ranges for the body-control settings), `ACTION_TUNABLES` (for `config.actions`), `MENU_TUNABLES` (for `config.swipe`, `config.sideChoice`), `Range` |
| `body-controls/texts` | `TEXTS_EN`, `TEXTS_DE`, `bodyControlsTexts` |
| `body-controls/config` | `DEFAULT_TRACKING`, `DEFAULT_DETECTION`, `DEFAULT_STEER`, `DEFAULT_GALLOP`, `DEFAULT_RUN`, `DEFAULT_JUMP`, `DEFAULT_ACTIONS`, `DEFAULT_CAMERA`, `defaultBodyControlsConfig()`, `BodyControlsConfig`, `CameraConfig` |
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
