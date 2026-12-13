import * as THREE from "three";
import type { Matrix, NormalizedLandmark } from "@mediapipe/tasks-vision";

export type FrameStyle = "classic" | "round" | "square";

const LEFT_OUTER = 33;
const LEFT_INNER = 133;
const RIGHT_INNER = 362;
const RIGHT_OUTER = 263;
const NOSE_BRIDGE = 168;

function distance2D(a: NormalizedLandmark, b: NormalizedLandmark, width: number, height: number) {
  return Math.hypot((a.x - b.x) * width, (a.y - b.y) * height);
}

function makeTube(points: THREE.Vector3[], radius: number, material: THREE.Material, closed = false) {
  const curve = new THREE.CatmullRomCurve3(points, closed, "centripetal");
  return new THREE.Mesh(new THREE.TubeGeometry(curve, closed ? 72 : 24, radius, 8, closed), material);
}

function roundedFramePoints(centerX: number, width: number, height: number, radius: number) {
  const points: THREE.Vector3[] = [];
  const corners = [
    { x: centerX + width / 2 - radius, y: height / 2 - radius, start: 0 },
    { x: centerX - width / 2 + radius, y: height / 2 - radius, start: 90 },
    { x: centerX - width / 2 + radius, y: -height / 2 + radius, start: 180 },
    { x: centerX + width / 2 - radius, y: -height / 2 + radius, start: 270 },
  ];
  for (const corner of corners) {
    for (let i = 0; i <= 8; i++) {
      const angle = THREE.MathUtils.degToRad(corner.start + i * 90 / 8);
      points.push(new THREE.Vector3(
        corner.x + Math.cos(angle) * radius,
        corner.y + Math.sin(angle) * radius,
        0,
      ));
    }
  }
  return points;
}

export function createGlasses(style: FrameStyle = "classic", color = "#63f2c2"): THREE.Group {
  const group = new THREE.Group();
  const frameMaterial = new THREE.MeshStandardMaterial({
    color,
    metalness: style === "round" ? 0.78 : 0.48,
    roughness: style === "round" ? 0.24 : 0.38,
  });
  const lensMaterial = new THREE.MeshBasicMaterial({
    color: 0xb8e8ff,
    transparent: true,
    opacity: 0.105,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  for (const centerX of [-0.5, 0.5]) {
    let rim: THREE.Mesh;
    if (style === "round") {
      rim = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.025, 12, 72), frameMaterial);
      rim.scale.set(1.08, 0.92, 1);
    } else {
      const width = style === "square" ? 0.47 : 0.43;
      const height = style === "square" ? 0.37 : 0.31;
      const radius = style === "square" ? 0.055 : 0.105;
      rim = makeTube(roundedFramePoints(centerX, width, height, radius), 0.026, frameMaterial, true);
    }
    rim.position.x = centerX;
    group.add(rim);

    const lens = new THREE.Mesh(new THREE.CircleGeometry(1, 56), lensMaterial);
    lens.scale.set(
      style === "round" ? 0.175 : style === "square" ? 0.205 : 0.185,
      style === "round" ? 0.16 : style === "square" ? 0.15 : 0.135,
      1,
    );
    lens.position.set(centerX, 0, -0.012);
    group.add(lens);
  }

  group.add(makeTube([
    new THREE.Vector3(-0.12, 0.015, 0.015),
    new THREE.Vector3(-0.065, 0.07, 0.045),
    new THREE.Vector3(0, 0.075, 0.05),
    new THREE.Vector3(0.065, 0.07, 0.045),
    new THREE.Vector3(0.12, 0.015, 0.015),
  ], style === "round" ? 0.022 : 0.03, frameMaterial));

  // Temples extend backwards from the outer corners, so they turn with the face.
  group.add(makeTube([
    new THREE.Vector3(-0.91, 0.015, 0),
    new THREE.Vector3(-1.02, 0.005, -0.07),
    new THREE.Vector3(-1.13, -0.025, -0.22),
    new THREE.Vector3(-1.17, -0.055, -0.31),
  ], 0.018, frameMaterial));
  group.add(makeTube([
    new THREE.Vector3(0.91, 0.015, 0),
    new THREE.Vector3(1.02, 0.005, -0.07),
    new THREE.Vector3(1.13, -0.025, -0.22),
    new THREE.Vector3(1.17, -0.055, -0.31),
  ], 0.018, frameMaterial));

  group.visible = false;
  group.userData.initialized = false;
  return group;
}

export function updateGlasses(
  group: THREE.Group,
  landmarks: NormalizedLandmark[] | undefined,
  width: number,
  height: number,
  facialTransform?: Matrix,
  smoothing = 0.32,
) {
  if (!landmarks || landmarks.length <= NOSE_BRIDGE) {
    group.visible = false;
    return;
  }

  const leftOuter = landmarks[LEFT_OUTER];
  const leftInner = landmarks[LEFT_INNER];
  const rightInner = landmarks[RIGHT_INNER];
  const rightOuter = landmarks[RIGHT_OUTER];
  const noseBridge = landmarks[NOSE_BRIDGE];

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
  const averageEyeWidth = (
    distance2D(leftOuter, leftInner, width, height) +
    distance2D(rightInner, rightOuter, width, height)
  ) / 2;

  if (!Number.isFinite(eyeDistance) || eyeDistance < 20 || !Number.isFinite(averageEyeWidth)) {
    return;
  }

  const targetScale = eyeDistance;
  const targetQuaternion = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(0, 0, -eyeLineAngle, "XYZ"),
  );
  let targetDepth = 0;

  if (
    facialTransform &&
    facialTransform.rows === 4 &&
    facialTransform.columns === 4 &&
    facialTransform.data.length === 16 &&
    facialTransform.data.every(Number.isFinite)
  ) {
    const transformMatrix = new THREE.Matrix4().fromArray(facialTransform.data);
    const matrixPosition = new THREE.Vector3();
    const matrixScale = new THREE.Vector3();
    transformMatrix.decompose(matrixPosition, targetQuaternion, matrixScale);
    targetDepth = THREE.MathUtils.clamp(matrixPosition.z, -250, 50);
  }

  // Use the nose-root landmark as the fit anchor, then rotate the offset with head pose.
  const bridgeOffset = new THREE.Vector3(0, 0.075 * targetScale, 0)
    .applyQuaternion(targetQuaternion);
  const noseX = (noseBridge.x - 0.5) * width;
  const noseY = (0.5 - noseBridge.y) * height;
  const targetX = noseX - bridgeOffset.x;
  const targetY = noseY - bridgeOffset.y;

  if (!group.userData.initialized) {
    group.position.set(targetX, targetY, targetDepth);
    group.scale.setScalar(targetScale);
    group.quaternion.copy(targetQuaternion);
    group.userData.initialized = true;
  } else {
    group.position.x += (targetX - group.position.x) * smoothing;
    group.position.y += (targetY - group.position.y) * smoothing;
    group.position.z += (targetDepth - group.position.z) * smoothing;
    group.scale.lerp(new THREE.Vector3(targetScale, targetScale, targetScale), smoothing);
    group.quaternion.slerp(targetQuaternion, smoothing);
  }

  group.visible = true;
}
