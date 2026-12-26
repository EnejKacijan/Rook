# Launch motion

ROOK opens on its own surface: the same dark square as the home-screen icon,
with the R rising into it on one straight vertical line, the way a rook moves.
Today then rises into place top to bottom: calendar, notices, the day, the
workout and its main action. The whole moment is about one second and
overlaps the app's real loading time.

## When it plays

| Cold start | What plays |
|---|---|
| First of the local day | The brand moment: square, rising R, a greeting by name and time of day ("Good morning, Enej"), then Today settles in (about 1.1 s). |
| Later the same day | No mark unless loading takes longer than 280 ms; Today settles in with a shorter, smaller motion. |
| Unfinished workout | No ceremony. A plain surface in the theme's background fades out as soon as the app is ready, straight to Resume. |
| First launch ever | The mark without a greeting, into the welcome. |

Tab changes, closing sheets, returning from the background, unlocking the
phone and re-renders never reload the page, so they never reach the launch.

## How it works

- `index.html` paints the surface with the first frame. Its pre-paint script
  reads `rook.launch.v1` (written by `src/launchMotion.js` after every
  hydration: theme colors for Light and Dark, wash, letter color, first name,
  whether a workout is unfinished) and decides the mode. The same cache keeps
  the chosen appearance when the main state is stored compressed and cannot be
  read before React, which used to flash the device default.
- `src/launchMotion.js` hands off once the app has rendered something real:
  Today (`HydratedApp`), a recovery screen (`StartupBoundary`) or the error
  boundary. No React state; Today's blocks get short Web Animations with
  `fill: backwards` that leave nothing behind.
- Motion tokens live with the others in `src/theme.css`
  (`--rook-motion-launch-*`, `--rook-ease-launch`). Transform and opacity only,
  so the motion stays on the compositor while the bundle parses.
- `SeasonArrival` waits for the launch to end, so a season's arrival (garland
  lights, snow) is the closing note rather than competing with it.
- iOS ignores the manifest background and shows white while an installed app
  starts unless an `apple-touch-startup-image` matches the device.
  `public/startup/` holds plain Light and Dark backgrounds for current iPhones
  (`scripts/generate-launch-images.py`). The service worker leaves them out of
  the offline shell.

## Safety

- Reduced motion: the mark appears without movement only if loading is slow,
  no greeting, no hold, no Today movement; the surface simply fades.
- The brand hold (580 ms) counts loading time toward it and never applies to an
  unfinished workout. Later launches leave as soon as the app is ready.
- `index.html` reveals the app's own loading or recovery screen 3.2 s after the
  bundle has booted, and gives up on the surface after 12 s if it never boots.
- Colors from storage are validated (hex colors, gradient syntax). A seasonal
  palette past its last day falls back to the plain appearance colors.

## QA

`node scripts/launch-motion-qa.mjs` (see the header for the two preview
servers) checks every palette in both appearances, 320/393/430 px, same-day
relaunch, active workout, first launch, reduced motion, a damaged-data start,
a slow connection and an offline start from the cached shell, and writes stills.
