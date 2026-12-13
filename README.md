# VisionFit

Real-time 3D eyewear try-on, beginning with browser-based face tracking using MediaPipe Face Landmarker and Three.js.

## Current milestone

- [x] Project scaffold
- [ ] Camera access and live face landmarks
- [ ] 3D eyewear placement
- [ ] Smooth head-pose tracking

## Requirements

- Node.js 20+
- A modern browser with camera access (localhost is allowed)

## Run locally

```bash
npm install
npm run dev
```

Open the local URL printed by Vite and allow camera access. The first milestone displays face landmarks over the live camera feed. The MediaPipe model and WASM runtime are loaded by the browser; camera frames are processed locally.

## Tech stack

- React + TypeScript + Vite
- MediaPipe Tasks Vision Face Landmarker
- Three.js (next milestone)

## Privacy

Camera frames are processed in the browser and are not uploaded by this starter project. The camera is used only after the user presses **Start camera**.
