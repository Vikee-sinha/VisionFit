import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CameraOff, ScanFace, ShieldCheck, Sparkles, Glasses } from "lucide-react";
import { loadFaceLandmarker } from "./vision/faceLandmarker";
import * as THREE from "three";
import { createGlasses, updateGlasses, type FrameStyle } from "./vision/glasses";

type CameraStatus = "idle" | "loading" | "running" | "error";

const FRAME_STYLES: { id: FrameStyle; name: string; detail: string }[] = [
  { id: "classic", name: "Classic", detail: "Soft rectangular" },
  { id: "round", name: "Round", detail: "Thin metal look" },
  { id: "square", name: "Square", detail: "Bold geometric" },
];
const FRAME_COLORS = [
  { name: "Onyx", value: "#252a35" },
  { name: "Gold", value: "#c9a45c" },
  { name: "Silver", value: "#b9c4d0" },
  { name: "Ocean", value: "#4b91bd" },
  { name: "Mint", value: "#63f2c2" },
];

export default function App() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const glassesCanvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const glassesGroupRef = useRef<THREE.Group | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animationRef = useRef<number | null>(null);
  const lastVideoTimeRef = useRef(-1);
  const lastFaceSeenAtRef = useRef(0);
  const [status, setStatus] = useState<CameraStatus>("idle");
  const [message, setMessage] = useState("Camera is off. Start when you're ready.");
  const [faceDetected, setFaceDetected] = useState(false);
  const [fps, setFps] = useState(0);
  const [frameStyle, setFrameStyle] = useState<FrameStyle>("classic");
  const [frameColor, setFrameColor] = useState("#252a35");

  const replaceGlasses = (nextStyle: FrameStyle, nextColor: string) => {
    setFrameStyle(nextStyle);
    setFrameColor(nextColor);
    const scene = sceneRef.current;
    const previous = glassesGroupRef.current;
    if (!scene || !previous) return;

    const next = createGlasses(nextStyle, nextColor);
    next.position.copy(previous.position);
    next.quaternion.copy(previous.quaternion);
    next.scale.copy(previous.scale);
    next.visible = previous.visible;
    next.userData.initialized = previous.userData.initialized;
    scene.remove(previous);
    previous.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach((material) => material.dispose());
      }
    });
    scene.add(next);
    glassesGroupRef.current = next;
    if (rendererRef.current) rendererRef.current.render(scene, new THREE.OrthographicCamera(
      -(videoRef.current?.videoWidth || 1280) / 2,
      (videoRef.current?.videoWidth || 1280) / 2,
      (videoRef.current?.videoHeight || 720) / 2,
      -(videoRef.current?.videoHeight || 720) / 2,
      0.1,
      1000,
    ));
  };

  const stopCamera = useCallback(() => {
    if (animationRef.current !== null) {
      cancelAnimationFrame(animationRef.current);
      animationRef.current = null;
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    rendererRef.current?.dispose();
    rendererRef.current = null;
    sceneRef.current = null;
    glassesGroupRef.current = null;
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (canvas && context) context.clearRect(0, 0, canvas.width, canvas.height);
    lastFaceSeenAtRef.current = 0;
    setFaceDetected(false);
    setFps(0);
    setStatus("idle");
    setMessage("Camera is off. Start when you're ready.");
  }, []);

  const startCamera = async () => {
    try {
      setStatus("loading");
      setMessage("Requesting camera permission…");

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Camera access requires HTTPS or localhost in a supported browser.");
      }

      const [stream, landmarker] = await Promise.all([
        navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: "user",
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30, max: 30 },
          },
        }),
        loadFaceLandmarker(),
      ]);

      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) throw new Error("Camera preview is not available.");
      video.srcObject = stream;
      await video.play();

      setStatus("running");
      setMessage("Choose a frame, then turn your head slowly to test the fit.");

      const canvas = canvasRef.current;
      const context = canvas?.getContext("2d");
      const glassesCanvas = glassesCanvasRef.current;
      if (!canvas || !context || !glassesCanvas) throw new Error("Could not initialize the camera overlays.");

      const scene = new THREE.Scene();
      const camera = new THREE.OrthographicCamera(-video.videoWidth / 2, video.videoWidth / 2, video.videoHeight / 2, -video.videoHeight / 2, 0.1, 1000);
      camera.position.z = 100;
      const renderer = new THREE.WebGLRenderer({ canvas: glassesCanvas, alpha: true, antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(video.videoWidth, video.videoHeight, false);
      renderer.setClearColor(0x000000, 0);
      const glassesGroup = createGlasses(frameStyle, frameColor);
      scene.add(glassesGroup);
      rendererRef.current = renderer;
      sceneRef.current = scene;
      glassesGroupRef.current = glassesGroup;

      let frames = 0;
      let lastFpsUpdate = performance.now();

      const detect = () => {
        const currentVideo = videoRef.current;
        const currentCanvas = canvasRef.current;
        const ctx = currentCanvas?.getContext("2d");
        if (!currentVideo || !currentCanvas || !ctx) return;

        if (currentVideo.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
          if (
            currentCanvas.width !== currentVideo.videoWidth ||
            currentCanvas.height !== currentVideo.videoHeight
          ) {
            currentCanvas.width = currentVideo.videoWidth;
            currentCanvas.height = currentVideo.videoHeight;
          }

          if (currentVideo.currentTime !== lastVideoTimeRef.current) {
            lastVideoTimeRef.current = currentVideo.currentTime;
            const result = landmarker.detectForVideo(currentVideo, performance.now());
            ctx.clearRect(0, 0, currentCanvas.width, currentCanvas.height);

            const landmarks = result.faceLandmarks[0];
            const now = performance.now();
            setFaceDetected(Boolean(landmarks));

            if (landmarks) {
              lastFaceSeenAtRef.current = now;
              if (glassesGroupRef.current) {
                updateGlasses(
                  glassesGroupRef.current,
                  landmarks,
                  currentCanvas.width,
                  currentCanvas.height,
                  result.facialTransformationMatrixes[0],
                );
              }
              ctx.fillStyle = "rgba(98, 245, 196, 0.72)";
              for (const point of landmarks) {
                ctx.beginPath();
                ctx.arc(point.x * currentCanvas.width, point.y * currentCanvas.height, 1.35, 0, Math.PI * 2);
                ctx.fill();
              }
            } else if (now - lastFaceSeenAtRef.current > 280) {
              if (glassesGroupRef.current) glassesGroupRef.current.visible = false;
            }

            if (rendererRef.current && sceneRef.current) {
              rendererRef.current.render(sceneRef.current, camera);
            }

            frames += 1;
            if (now - lastFpsUpdate >= 1000) {
              setFps(Math.round((frames * 1000) / (now - lastFpsUpdate)));
              frames = 0;
              lastFpsUpdate = now;
            }
          }
        }
        animationRef.current = requestAnimationFrame(detect);
      };

      animationRef.current = requestAnimationFrame(detect);
    } catch (error) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "Unable to start face tracking.");
    }
  };

  useEffect(() => () => {
    if (animationRef.current !== null) cancelAnimationFrame(animationRef.current);
    streamRef.current?.getTracks().forEach((track) => track.stop());
    rendererRef.current?.dispose();
  }, []);

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="VisionFit home">
          <span className="brand-mark"><ScanFace size={21} /></span>
          <span>vision<span className="brand-accent">fit</span></span>
        </a>
        <div className="topbar-note"><span className="live-dot" /> LIVE VIRTUAL EYEWEAR STUDIO</div>
      </header>

      <section className="hero">
        <div className="eyebrow"><Sparkles size={14} /> VISIONFIT · VIRTUAL TRY-ON STUDIO</div>
        <h1>Find your frame.<br /><span>Make it move with you.</span></h1>
        <p className="hero-copy">
          Try three 3D eyewear styles in real time. Frames follow your eye line and nose position
          as you move. Camera processing stays in your browser.
        </p>
      </section>

      <section className="workspace">
        <div className="camera-panel">
          <div className="panel-heading">
            <div>
              <span className="panel-kicker">VIRTUAL TRY-ON</span>
              <h2>Live fitting room</h2>
            </div>
            <span className={`status-pill status-${status}`}>
              <span className="status-dot" />
              {status === "running" ? "LIVE TRY-ON" : status === "loading" ? "STARTING" : status === "error" ? "ERROR" : "STANDBY"}
            </span>
          </div>

          <div className="camera-stage">
            <video ref={videoRef} className="camera-video" playsInline muted />
            <canvas ref={canvasRef} className="landmark-canvas" />
            <canvas ref={glassesCanvasRef} className="glasses-canvas" />
            {status !== "running" && (
              <div className="camera-placeholder">
                <div className="placeholder-icon"><Camera size={30} /></div>
                <strong>{status === "loading" ? "Preparing your fitting room" : "Your live preview starts here"}</strong>
                <span>{status === "loading" ? "Loading the face tracking model…" : "Start the camera to try on your selected frame."}</span>
              </div>
            )}
            <div className="camera-corner corner-tl" />
            <div className="camera-corner corner-tr" />
            <div className="camera-corner corner-bl" />
            <div className="camera-corner corner-br" />
            {status === "running" && <div className="view-label"><span className="live-dot" /> LIVE</div>}
          </div>

          <div className="camera-actions">
            <button className="primary-button" onClick={status === "running" ? stopCamera : startCamera} disabled={status === "loading"}>
              {status === "running" ? <CameraOff size={17} /> : <Camera size={17} />}
              {status === "running" ? "Stop camera" : status === "loading" ? "Starting…" : "Start virtual try-on"}
            </button>
            <p className="camera-message" role="status">{message}</p>
          </div>

          <div className="eyewear-controls">
            <div className="control-heading">
              <div><span className="panel-kicker">COLLECTION</span><h3>Choose your frame</h3></div>
              <span className="selection-count">03 STYLES</span>
            </div>
            <div className="style-grid">
              {FRAME_STYLES.map((style) => (
                <button
                  type="button"
                  key={style.id}
                  className={`style-option ${frameStyle === style.id ? "selected" : ""}`}
                  onClick={() => replaceGlasses(style.id, frameColor)}
                  aria-pressed={frameStyle === style.id}
                >
                  <span className={`frame-preview preview-${style.id}`}><i /><i /></span>
                  <span className="style-name">{style.name}</span>
                  <span className="style-detail">{style.detail}</span>
                </button>
              ))}
            </div>
            <div className="color-row">
              <div><strong>Frame colour</strong><span>Choose a finish</span></div>
              <div className="color-options">
                {FRAME_COLORS.map((color) => (
                  <button
                    key={color.value}
                    type="button"
                    className={`color-swatch ${frameColor === color.value ? "active" : ""}`}
                    style={{ "--swatch": color.value } as React.CSSProperties}
                    onClick={() => replaceGlasses(frameStyle, color.value)}
                    aria-label={color.name}
                    aria-pressed={frameColor === color.value}
                    title={color.name}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>

        <aside className="metrics-panel">
          <span className="panel-kicker">LIVE SYSTEM</span>
          <h2>Fit diagnostics</h2>
          <div className="metric-card">
            <span className="metric-label">FACE TRACKING</span>
            <strong className={faceDetected ? "metric-good" : ""}>{faceDetected ? "Locked on" : "Waiting"}</strong>
            <span className="metric-foot">{faceDetected ? "Eye and nose landmarks detected" : "Look toward the camera to begin"}</span>
          </div>
          <div className="metric-card">
            <span className="metric-label">FRAME RATE</span>
            <strong>{fps}<small> FPS</small></strong>
            <span className="metric-foot">Face detection loop rate</span>
          </div>
          <div className="metric-card">
            <span className="metric-label">SELECTED STYLE</span>
            <strong className="model-name">{FRAME_STYLES.find((item) => item.id === frameStyle)?.name}</strong>
            <span className="metric-foot">{FRAME_COLORS.find((item) => item.value === frameColor)?.name} finish</span>
          </div>
          <div className="fit-tip">
            <Glasses size={18} />
            <span><strong>Fit tip</strong>Face the camera first, then slowly turn left and right to preview the frame from different angles.</span>
          </div>
          <div className="privacy-note">
            <ShieldCheck size={18} />
            <span><strong>Private by design</strong>Camera frames are processed locally in your browser.</span>
          </div>
        </aside>
      </section>

      <footer className="footer">
        <span>VISIONFIT <span className="footer-muted">· VIRTUAL EYEWEAR STUDIO</span></span>
        <span>REACT · MEDIAPIPE · THREE.JS</span>
      </footer>
    </main>
  );
}
