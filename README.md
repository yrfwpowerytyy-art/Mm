# UNDERGROUND TRIALS — WebGL Motorcycle Game

A mobile-first browser game built with **Three.js + WebGL** and **Rapier 3D physics**.

## Current build

- Third-person trials motorcycle prototype with a physics-driven chassis, suspension raycasts, lean input, acceleration and braking.
- Procedurally built underground parking garage with ramps, concrete obstacles, containers, graffiti panels, decals and checkpoint gates.
- Touch controls for phones and keyboard controls for desktop.
- Three-player room server using Socket.IO. The multiplayer server is a separate Node process and must be deployed to enable online rooms.
- Responsive menu, pause screen, speed HUD and checkpoint feedback.

> This is an early playable foundation, not a finished commercial game. The motorcycle physics and multiplayer synchronization need real-device testing and further tuning. The current multiplayer sync sends transforms; it does not yet provide authoritative server-side physics or cooperative puzzle logic.

## Run locally

Requirements: Node.js 20+

```bash
npm install
npm run dev
```

Open the Vite URL shown in the terminal. For local co-op, start the multiplayer server in another terminal:

```bash
npm run server
```

Set the client environment variable in a `.env` file:

```
VITE_MULTIPLAYER_URL=http://localhost:3001
```

Restart Vite after changing environment variables.

## Production build

```bash
npm run build
npm run preview
```

The static website output is written to `dist/`. Upload the contents of `dist/` to any static web host that supports HTTPS.

## Online co-op deployment

Deploy `server/server.js` as a persistent Node.js service (Render, Railway, Fly.io, or your own VPS). Set:

- `PORT` — provided by most hosting platforms.
- `CLIENT_ORIGIN` — your website origin, for example `https://yourdomain.com`.

Set `VITE_MULTIPLAYER_URL` to the public HTTPS URL of the multiplayer service before building the frontend. Rebuild and redeploy the static site. WebSocket connections require the multiplayer service to remain online.

## Controls

- W / Up: throttle
- S / Down: brake
- A / Left and D / Right: lean
- Mobile: on-screen gas, brake and lean buttons

## Performance notes

The renderer caps device pixel ratio at 1.5 and uses a compact procedural environment. For lower-end phones, reduce shadow resolution, disable shadows, and lower pixel ratio further.

## Next development milestones

1. Replace the prototype chassis approximation with a tuned two-wheel suspension and traction model.
2. Add a detailed rider rig, wheel animation driven by actual angular velocity, and better crash/recovery behavior.
3. Build a full multi-section course with ramps, narrow beams, moving obstacles and cooperative switches.
4. Add server-authoritative room state, reconnect handling, lobby UI and synchronized checkpoints.
5. Add sound, gamepad support, settings, progression and performance profiling on Android devices.
