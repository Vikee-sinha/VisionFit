import * as THREE from "three";
import type { NormalizedLandmark } from "@mediapipe/tasks-vision";

// MediaPipe eye-corner landmarks: 33/133 (one eye), 362/263 (other eye).
const LEFT_OUTER = 33;
const LEFT_INNER = 133;
const RIGHT_INNER = 362;
const RIGHT_OUTER = 263;
const NOSE_BRIDGE = 168;
const NOSE_TIP = 1;

function distance2D(a: NormalizedLandmark, b: NormalizedLandmark, width: number, height: number) {
  return Math.hypot((a.x - b.x) * width, (a.y - b.y) * height);
}

function makeRing(material: THREE.Material) {
  const geometry = new THREE.TorusGeometry(1, 0.035, 10, 72);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.scale.z = 0.7;
  return mesh;
}

function makeTube(points: THREE.Vector3[], radius: number, material: THREE.Material) {
  const curve = new THREE.CatmullRomCurve3(points);
  return new THREE.Mesh(new THREE.TubeGeometry(curve, 24, radius, 8, false), material);
}

export function createGlasses(): THREE.Group {
  const group = new THREE.Group();
  const frameMaterial = new THREE.MeshBasicMaterial({ color: 0x63f2c2 });
  const lensMaterial = new THREE.MeshBasicMaterial({
    color: 0x63f2c2,
    transparent: true,
    opacity: 0.075,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  for (const x of [-0.5, 0.5]) {
    const rim = makeRing(frameMaterial);
    rim.position.set(x, 0, 0);
    group.add(rim);

    const lens = new THREE.Mesh(new THREE.CircleGeometry(1, 48), lensMaterial);
    lens.scale.set(0.42, 0.29, 1);
    lens.position.set(x, 0, -0.012);
    group.add(lens);
  }

  group.add(makeTube(
    [new THREE.Vector3(-0.12, 0.015, 0.015), new THREE.Vector3(0, 0.075, 0.04), new THREE.Vector3(0.12, 0.015, 0.015)],
    0.035,
    frameMaterial,
  ));

  // Simple temple arms extend back from the outside corners.
  group.add(makeTube([
    new THREE.Vector3(-0.93, 0.02, 0),
    new THREE.Vector3(-1.05, 0.015, -0.08),
    new THREE.Vector3(-1.18, -0.015, -0.22),
  ], 0.025, frameMaterial));
  group.add(makeTube([
    new THREE.Vector3(0.93, 0.02, 0),
    new THREE.Vector3(1.05, 0.015, -0.08),
    new THREE.Vector3(1.18, -0.015, -0.22),
  ], 0.025, frameMaterial));

  group.visible = false;
  return group;
}

export function updateGlasses(
  group: THREE.Group,
  landmarks: NormalizedLandmark[] | undefined,
  width: number,
  height: number,
  smoothing = 0.32,
) {
  if (!landmarks || landmarks.length <= NOSE_TIP) {
    group.visible = false;
    return;
  }

  const leftOuter = landmarks[LEFT_OUTER];
  const leftInner = landmarks[LEFT_INNER];
  const rightInner = landmarks[RIGHT_INNER];
  const rightOuter = landmarks[RIGHT_OUTER];
  const noseBridge = landmarks[NOSE_BRIDGE];
  const noseTip = landmarks[NOSE_TIP];

  const leftCenter = {
    x: (leftOuter.x + leftInner.x) / 2,
    y: (leftOuter.y + leftInner.y) / 2,
  };
  const rightCenter = {
    x: (rightOuter.x + rightInner.x) / 2,
    y: (rightOuter.y + rightInner.y) / 2,
  };

  const eyeDistance = Math.hypot(
    (rightCenter.x - leftCenter.x) * width,
    (rightCenter.y - leftCenter.y) * height,
  );
  const eyeLineAngle = Math.atan2(
    (rightCenter.y - leftCenter.y) * height,
    (rightCenter.x - leftCenter.x) * width,
  );
  const leftEyeWidth = distance2D(leftOuter, leftInner, width, height);
  const rightEyeWidth = distance2D(rightInner, rightOuter, width, height);
  const averageEyeWidth = (leftEyeWidth + rightEyeWidth) / 2;

  if (!Number.isFinite(eyeDistance) || eyeDistance < 20) {
    group.visible = false;
    return;
  }

  const targetScale = eyeDistance;
  const targetAngle = -eyeLineAngle;

  // Estimate horizontal head rotation from how far the nose tip shifts
  // from the midpoint between the eyes. This makes the frame turn in 3D
  // as one side of the face becomes less visible.
  const eyeMidX = (leftCenter.x + rightCenter.x) / 2;
  const horizontalEyeSpan = Math.max(0.001, Math.abs(rightCenter.x - leftCenter.x));
  const noseOffset = (noseTip.x - eyeMidX) / horizontalEyeSpan;
  const targetYaw = THREE.MathUtils.clamp(-noseOffset * 1.7, -0.95, 0.95);

  // Anchor the raised centre of the glasses bridge to the nose-root landmark.
  // The small offset is the bridge's local height in createGlasses().
  const bridgeOffset = 0.075 * targetScale;
  const rotatedBridgeX = -Math.sin(targetAngle) * bridgeOffset;
  const rotatedBridgeY = Math.cos(targetAngle) * bridgeOffset;
  const noseX = (noseBridge.x - 0.5) * width;
  const noseY = (0.5 - noseBridge.y) * height;
  const targetX = noseX - rotatedBridgeX;
  const targetY = noseY - rotatedBridgeY;

  if (!group.userData.initialized) {
    group.position.set(targetX, targetY, 0);
    group.scale.set(targetScale, targetScale, targetScale);
    group.rotation.z = targetAngle;
    group.rotation.y = targetYaw;
    group.userData.initialized = true;
  } else {
    group.position.x += (targetX - group.position.x) * smoothing;
    group.position.y += (targetY - group.position.y) * smoothing;
    const currentScale = group.scale.x;
    const nextScale = currentScale + (targetScale - currentScale) * smoothing;
    group.scale.set(nextScale, nextScale, nextScale);

    let angleDelta = targetAngle - group.rotation.z;
    while (angleDelta > Math.PI) angleDelta -= Math.PI * 2;
    while (angleDelta < -Math.PI) angleDelta += Math.PI * 2;
    group.rotation.z += angleDelta * smoothing;
    group.rotation.y += (targetYaw - group.rotation.y) * smoothing;
  }

  const normalizedEyeWidth = Math.max(0.27, Math.min(0.48, (averageEyeWidth / eyeDistance) * 0.62));
  // Each rim is scaled to the measured eye width; the bridge spacing follows the eye centers.
  for (const child of group.children) {
    if (child instanceof THREE.Mesh && child.geometry instanceof THREE.TorusGeometry) {
      child.scale.set(normalizedEyeWidth, normalizedEyeWidth * 0.72, 0.7);
    }
  }

  group.visible = true;
}
