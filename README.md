# Ergosphere

[Open the live demo](https://videogameoutlaw.github.io/ergosphere/)

A real-time Kerr black hole rendered by tracing null geodesics per pixel in a WebGL2 fragment shader.

![Ergosphere, a spinning black hole with a warm accretion disk, lensed stars, and the instrument readout](docs/hero.png)

More frames: [edge-on](docs/edge-on.png), [face-on](docs/face-on.png), [lensed sky grid](docs/sky-grid.png), and [mobile](docs/mobile.png).

> Built by Claude Sonnet 5.5 and DeepSeek V4.1 Flash; the Kerr-Schild tracer was written by Claude Opus 5.5, which directed and reviewed the project. Published as an experiment.

Ergosphere opens straight into the working instrument. Drag the sky to orbit, scroll to zoom, and open the controls to change spin, inclination, the disk, and the render quality. The URL hash carries the whole view, so a link is a reproducible frame.

## Features

- Kerr null geodesics integrated per pixel, with spin from 0 to 0.998 in units where G = c = M = 1.
- Correct Schwarzschild limit: the capture boundary is at the critical impact parameter sqrt(27).
- Asymmetric Kerr shadow and higher-order disk images, including the photon ring.
- Thin, semi-transparent Shakura–Sunyaev accretion disk with a turbulent, Keplerian-advected pattern.
- Planck blackbody colour from a 256-entry CIE-fit lookup table, with gravitational and Doppler shift and bolometric g⁴ beaming.
- Procedural star field, faint Milky Way band, and an optional lensed celestial grid.
- HDR bloom, filmic tone mapping, four-sample supersampling at high quality, and GPU-measured adaptive resolution while interacting.
- Instrument readout for the horizon, ISCO, photon orbits, and the redshift under the pointer. Pointer redshifts are computed in JavaScript with the same geodesic integrator as the shader.
- PNG export, shareable hash state, keyboard orbit, and a mobile bottom sheet.

## How it works

The camera is a static observer in Cartesian Kerr–Schild coordinates. In Kerr–Schild form the metric is g = η + f l l with l null, so the photon Hamiltonian is

- H = ½(−E² + p·p − f (E + l·p)²)

and the equations of motion are regular on the spin axis and across the horizon. For every pixel the shader builds a local direction and launches a photon from the camera with the spin reversed. A forward ray in Kerr(−a) is the time reverse of the physical ray in Kerr(a); E is unchanged and the physical angular momentum is minus the traced one.

The shader integrates the Hamiltonian with an adaptive RK4 step. Disk crossings use cubic Hermite interpolation of the Kerr–Schild coordinates. Every crossing from ISCO to the outer edge accumulates emission with optical depth, which produces the secondary image and the photon ring. There is no screen-space distortion: the image is the result of the geodesics themselves.

The disk temperature follows the Shakura–Sunyaev flux profile, normalised to peak at 49/36 of the inner radius. The observed temperature is T_obs = g T_emit, the colour comes from a Planck spectrum integrated against CIE colour-matching functions, and the bolometric intensity is beamed by g⁴. The camera frame, launch, redshift, step size and disk model are mirrored in src/kerr.ts, which drives the live pointer readout. The unit tests in tests/unit/kerr.test.ts check the Hamiltonian constraint, conserved H and Lz, analytic critical impact parameters, the Schwarzschild shadow edge, and the Doppler signs.

## Run

```sh
npm ci
npm run dev
```

The dev server uses port 5200. The production build is `npm run build`; `npm run preview` serves it on port 5201.

## Test

```sh
npm test          # node --test, no browser required
npm run typecheck # tsc --noEmit
npm run test:browser # Playwright 1.65.0 + Chromium with SwiftShader
npm run shots     # regenerate the images in docs/
```

The browser tests use a 900x600 viewport, one worker, and the software WebGL2 renderer. Their timings are not a measure of GPU performance.

## Controls

- Drag to orbit; scroll or use `+`/`-` to change the field of view.
- Arrow keys orbit while the canvas has focus.
- Spin sets the Kerr parameter. The inner disk edge is kept at or outside the ISCO.
- Inclination and field of view control the camera. The presets set both.
- Temperature sets the emitted blackbody temperature; exposure is in EV.
- Doppler toggles the frequency shift and beaming.
- Disk and celestial grid are independent toggles.
- Quality sets the maximum integration steps and step size. The renderer also scales resolution while interacting and supersamples when still.
- Export writes a PNG at the current view. Copy link writes the compact hash state to the clipboard.
- `0` on the focused canvas resets the view.

## Limitations

- The disk is geometrically thin and semi-transparent. The optical depth is a simple density model rather than a full radiative-transfer solution.
- There is no polarisation, no radiative transfer, no disk self-illumination, and no returning radiation. The disk does not heat the corona or the black hole.
- The star field and Milky Way are procedural, not a real sky catalogue.
- The camera is a static observer at a fixed radius of 48 M. Zoom changes the field of view rather than the observer's distance.
- The star field uses a fixed angular kernel. Extreme lensing magnification can stretch stars into short arcs, and the grid can alias where its lines are compressed.
- The disk turbulence is advected by a single Keplerian phase. Over very long runs the pattern slowly winds up into fine rings; reload to reset it.
- The integration has a bounded step count. Rays within a very small neighbourhood of the critical curve can alias or terminate early at low quality.
- The camera applies a fixed 4 degree roll so the projected spin axis does not coincide with a pixel column.
- The disk pattern is advected in coordinate azimuth. Light-travel-time and Kerr–Schild azimuth offsets are not applied to the pattern.
- Temperature and exposure are physical in form but not calibrated to a particular observation.
- All quantities are in G = c = M = 1.

## License

MIT. Copyright (c) 2026 VideoGameOutlaw.
