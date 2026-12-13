import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CameraOff, ScanFace, ShieldCheck, Sparkles } from "lucide-react";
import { loadFaceLandmarker } from "./vision/faceLandmarker";

type CameraStatus = "idle" | "loading" | "running" | "error";

export default function App() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animationRef = useRef<number | null>(null);
  const lastVideoTimeRef = useRef(-1);
  const [status, setStatus] = useState<CameraStatus>("idle");
  const [message, setMessage] = useState("Camera is off. Start when you're ready.");
  const [faceDetected, setFaceDetected] = useState(false);
  const [fps, setFps] = useState(0);

  const stopCamera = useCallback(() => {
    if (animationRef.current !== null) {
      cancelAnimationFrame(animationRef.current);
      animationRef.current = null;
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (canvas && context) context.clearRect(0, 0, canvas.width, canvas.height);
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
      setMessage("Look straight at the camera and keep your face visible.");

      const canvas = canvasRef.current;
      const context = canvas?.getContext("2d");
      if (!canvas || !context) throw new Error("Could not initialize the landmark canvas.");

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
            setFaceDetected(Boolean(landmarks));

            if (landmarks) {
              ctx.fillStyle = "#62f5c4";
              for (const point of landmarks) {
                ctx.beginPath();
                ctx.arc(
                  point.x * currentCanvas.width,
                  point.y * currentCanvas.height,
                  1.65,
                  0,
                  Math.PI * 2,
                );
                ctx.fill();
              }
            }

            frames += 1;
            const now = performance.now();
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
  }, []);

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="VisionFit home">
          <span className="brand-mark"><ScanFace size={21} /></span>
          <span>vision<span className="brand-accent">fit</span></span>
        </a>
        <div className="topbar-note"><span className="live-dot" /> REAL-TIME FACE TRACKING LAB</div>
      </header>

      <section className="hero">
        <div className="eyebrow"><Sparkles size={14} /> MILESTONE 01 · FACE TRACKING</div>
        <h1>See the face.<br /><span>Understand its motion.</span></h1>
        <p className="hero-copy">
          A browser-based face tracking foundation for natural, accurately positioned 3D eyewear.
          Your camera feed stays on this device.
        </p>
      </section>

      <section className="workspace">
        <div className="camera-panel">
          <div className="panel-heading">
            <div>
              <span className="panel-kicker">LIVE VIEW</span>
              <h2>Face landmark detection</h2>
            </div>
            <span className={`status-pill status-${status}`}>
              <span className="status-dot" />
              {status === "running" ? "TRACKING" : status === "loading" ? "STARTING" : status === "error" ? "ERROR" : "STANDBY"}
            </span>
          </div>

          <div className="camera-stage">
            <video ref={videoRef} className="camera-video" playsInline muted />
            <canvas ref={canvasRef} className="landmark-canvas" />
            {status !== "running" && (
              <div className="camera-placeholder">
                <div className="placeholder-icon"><Camera size={30} /></div>
                <strong>{status === "loading" ? "Preparing your camera" : "Your camera preview will appear here"}</strong>
                <span>{status === "loading" ? "Loading Google's face landmark model…" : "Allow camera access to begin face tracking."}</span>
              </div>
            )}
            <div className="camera-corner corner-tl" />
            <div className="camera-corner corner-tr" />
            <div className="camera-corner corner-bl" />
            <div className="camera-corner corner-br" />
            {status === "running" && (
              <div className="view-label"><span className="live-dot" /> LIVE</div>
            )}
          </div>

          <div className="camera-actions">
            <button className="primary-button" onClick={status === "running" ? stopCamera : startCamera} disabled={status === "loading"}>
              {status === "running" ? <CameraOff size={17} /> : <Camera size={17} />}
              {status === "running" ? "Stop camera" : status === "loading" ? "Starting…" : "Start camera"}
            </button>
            <p className="camera-message" role="status">{message}</p>
          </div>
        </div>

        <aside className="metrics-panel">
          <span className="panel-kicker">TRACKING DATA</span>
          <h2>Live diagnostics</h2>
          <div className="metric-card">
            <span className="metric-label">FACE STATUS</span>
            <strong className={faceDetected ? "metric-good" : ""}>{faceDetected ? "Detected" : "Not detected"}</strong>
            <span className="metric-foot">{faceDetected ? "Facial landmarks are being tracked" : "Position your face in the camera view"}</span>
          </div>
          <div className="metric-card">
            <span className="metric-label">DETECTION RATE</span>
            <strong>{fps}<small> FPS</small></strong>
            <span className="metric-foot">Processed video frames per second</span>
          </div>
          <div className="metric-card">
            <span className="metric-label">VISION MODEL</span>
            <strong className="model-name">Face Landmarker</strong>
            <span className="metric-foot">MediaPipe · 478 facial landmarks</span>
          </div>
          <div className="privacy-note">
            <ShieldCheck size={18} />
            <span><strong>Private by design</strong>Camera frames are processed locally in your browser.</span>
          </div>
        </aside>
      </section>

      <footer className="footer">
        <span>VISIONFIT <span className="footer-muted">· BUILDING THE FOUNDATION</span></span>
        <span>REACT · MEDIAPIPE · THREE.JS</span>
      </footer>
    </main>
  );
}