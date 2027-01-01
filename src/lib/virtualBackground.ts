import { VIRTUAL_BACKGROUNDS, type VirtualBackgroundId } from '../shared/types';

export interface VirtualBackgroundController {
  stream: MediaStream;
  setBackground: (bg: VirtualBackgroundId) => void;
  setRawStream: (rawStream: MediaStream | null) => void;
  dispose: () => void;
}

const imageCache = new Map<string, HTMLImageElement>();

function loadBackgroundImage(url: string): Promise<HTMLImageElement | null> {
  const existing = imageCache.get(url);
  if (existing && existing.complete && existing.naturalWidth > 0) {
    return Promise.resolve(existing);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      imageCache.set(url, img);
      resolve(img);
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): void {
  if (srcW <= 0 || srcH <= 0) return;
  const srcRatio = srcW / srcH;
  const dstRatio = dstW / dstH;
  let drawW = dstW;
  let drawH = dstH;
  let offsetX = 0;
  let offsetY = 0;

  if (srcRatio > dstRatio) {
    drawW = dstH * srcRatio;
    offsetX = (dstW - drawW) / 2;
  } else {
    drawH = dstW / srcRatio;
    offsetY = (dstH - drawH) / 2;
  }
  ctx.drawImage(source, offsetX, offsetY, drawW, drawH);
}

/**
 * Draws a soft upper-body portrait matte (head + shoulders silhouette) on the
 * mask canvas so the presenter stays crisp while the surrounding room is
 * blurred or replaced with a preset backdrop.
 */
function buildPortraitMask(
  maskCtx: CanvasRenderingContext2D,
  width: number,
  height: number
): void {
  maskCtx.clearRect(0, 0, width, height);

  // Shoulders / torso soft ellipse
  const torsoCx = width * 0.5;
  const torsoCy = height * 0.94;
  const torsoRx = width * 0.34;
  const torsoRy = height * 0.44;
  maskCtx.save();
  maskCtx.translate(torsoCx, torsoCy);
  maskCtx.scale(torsoRx, torsoRy);
  const torsoGrad = maskCtx.createRadialGradient(0, 0, 0.52, 0, 0, 1);
  torsoGrad.addColorStop(0, 'rgba(255,255,255,1)');
  torsoGrad.addColorStop(0.75, 'rgba(255,255,255,0.92)');
  torsoGrad.addColorStop(1, 'rgba(255,255,255,0)');
  maskCtx.fillStyle = torsoGrad;
  maskCtx.beginPath();
  maskCtx.arc(0, 0, 1, 0, Math.PI * 2);
  maskCtx.fill();
  maskCtx.restore();

  // Head + upper chest soft oval
  const headCx = width * 0.5;
  const headCy = height * 0.44;
  const headRx = width * 0.21;
  const headRy = height * 0.33;
  maskCtx.save();
  maskCtx.translate(headCx, headCy);
  maskCtx.scale(headRx, headRy);
  const headGrad = maskCtx.createRadialGradient(0, 0, 0.58, 0, 0, 1);
  headGrad.addColorStop(0, 'rgba(255,255,255,1)');
  headGrad.addColorStop(0.78, 'rgba(255,255,255,0.94)');
  headGrad.addColorStop(1, 'rgba(255,255,255,0)');
  maskCtx.fillStyle = headGrad;
  maskCtx.beginPath();
  maskCtx.arc(0, 0, 1, 0, Math.PI * 2);
  maskCtx.fill();
  maskCtx.restore();
}

export function createVirtualBackgroundProcessor(
  initialRawStream: MediaStream,
  initialBackground: VirtualBackgroundId
): VirtualBackgroundController {
  const outCanvas = document.createElement('canvas');
  const fgCanvas = document.createElement('canvas');
  const maskCanvas = document.createElement('canvas');

  let width = 1280;
  let height = 720;

  const rawSettings = initialRawStream.getVideoTracks()[0]?.getSettings();
  if (rawSettings?.width && rawSettings?.height) {
    // Cap processing canvas at 1280px wide for smooth 30fps compositing on all laptops
    const scale = Math.min(1, 1280 / rawSettings.width);
    width = Math.max(320, Math.round(rawSettings.width * scale));
    height = Math.max(180, Math.round(rawSettings.height * scale));
  }

  outCanvas.width = width;
  outCanvas.height = height;
  fgCanvas.width = width;
  fgCanvas.height = height;
  maskCanvas.width = width;
  maskCanvas.height = height;

  const outCtx = outCanvas.getContext('2d');
  const fgCtx = fgCanvas.getContext('2d');
  const maskCtx = maskCanvas.getContext('2d');

  if (maskCtx) {
    buildPortraitMask(maskCtx, width, height);
  }

  const videoEl = document.createElement('video');
  videoEl.muted = true;
  videoEl.playsInline = true;
  videoEl.autoplay = true;
  videoEl.srcObject = initialRawStream;
  void videoEl.play().catch(() => undefined);

  let currentBg: VirtualBackgroundId = initialBackground;
  let activeImage: HTMLImageElement | null = null;
  let currentRawStream: MediaStream | null = initialRawStream;
  let rafId: number | null = null;
  let disposed = false;

  const ensureImage = (bgId: VirtualBackgroundId) => {
    const preset = VIRTUAL_BACKGROUNDS.find((item) => item.id === bgId);
    if (!preset || preset.kind !== 'image' || !preset.imageUrl) {
      activeImage = null;
      return;
    }
    const cached = imageCache.get(preset.imageUrl);
    if (cached && cached.complete && cached.naturalWidth > 0) {
      activeImage = cached;
      return;
    }
    void loadBackgroundImage(preset.imageUrl).then((loaded) => {
      if (!disposed && currentBg === bgId) {
        activeImage = loaded;
      }
    });
  };

  ensureImage(initialBackground);

  const render = () => {
    if (disposed) return;

    if (outCtx && fgCtx && videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
      const vw = videoEl.videoWidth;
      const vh = videoEl.videoHeight;

      if (currentBg === 'none') {
        outCtx.save();
        outCtx.filter = 'none';
        drawCover(outCtx, videoEl, vw, vh, width, height);
        outCtx.restore();
      } else {
        // 1. Draw background layer
        outCtx.save();
        if (currentBg === 'blur-light' || currentBg === 'blur-strong') {
          const blurPx = currentBg === 'blur-light' ? 10 : 22;
          outCtx.filter = `blur(${blurPx}px)`;
          // Slight overscan hides soft edge bleed from canvas blur
          const pad = blurPx * 1.4;
          outCtx.drawImage(videoEl, -pad, -pad, width + pad * 2, height + pad * 2);
          outCtx.filter = 'none';
          // Subtle cool-neutral depth veil helps separate speaker naturally
          outCtx.fillStyle = currentBg === 'blur-light' ? 'rgba(15,23,42,0.06)' : 'rgba(15,23,42,0.14)';
          outCtx.fillRect(0, 0, width, height);
        } else if (activeImage) {
          outCtx.filter = 'none';
          drawCover(outCtx, activeImage, activeImage.naturalWidth, activeImage.naturalHeight, width, height);
          outCtx.fillStyle = 'rgba(15,23,42,0.08)';
          outCtx.fillRect(0, 0, width, height);
        } else {
          // Fallback gradient while preset image loads
          const grad = outCtx.createLinearGradient(0, 0, width, height);
          grad.addColorStop(0, '#1e293b');
          grad.addColorStop(1, '#0f172a');
          outCtx.fillStyle = grad;
          outCtx.fillRect(0, 0, width, height);
        }
        outCtx.restore();

        // 2. Compose sharp foreground presenter using feathered portrait mask
        fgCtx.save();
        fgCtx.globalCompositeOperation = 'source-over';
        fgCtx.clearRect(0, 0, width, height);
        drawCover(fgCtx, videoEl, vw, vh, width, height);
        fgCtx.globalCompositeOperation = 'destination-in';
        fgCtx.drawImage(maskCanvas, 0, 0, width, height);
        fgCtx.restore();

        outCtx.drawImage(fgCanvas, 0, 0, width, height);
      }
    }

    rafId = requestAnimationFrame(render);
  };

  rafId = requestAnimationFrame(render);

  const capturedStream =
    typeof outCanvas.captureStream === 'function'
      ? outCanvas.captureStream(30)
      : new MediaStream(initialRawStream.getVideoTracks());

  // Preserve original audio tracks on the processed stream so consumers can use it directly
  const outputStream = new MediaStream();
  capturedStream.getVideoTracks().forEach((track) => {
    outputStream.addTrack(track);
  });
  initialRawStream.getAudioTracks().forEach((track) => {
    outputStream.addTrack(track);
  });

  return {
    stream: outputStream,
    setBackground(bg: VirtualBackgroundId) {
      currentBg = bg;
      ensureImage(bg);
    },
    setRawStream(nextRaw: MediaStream | null) {
      currentRawStream = nextRaw;
      videoEl.srcObject = nextRaw;
      if (nextRaw) {
        void videoEl.play().catch(() => undefined);
      }
      // Sync audio tracks if caller switched microphones
      outputStream.getAudioTracks().forEach((old) => outputStream.removeTrack(old));
      currentRawStream?.getAudioTracks().forEach((track) => outputStream.addTrack(track));
    },
    dispose() {
      disposed = true;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      videoEl.srcObject = null;
      // Stop ONLY the synthetic canvas-captured video tracks, never the raw camera/mic tracks
      capturedStream.getVideoTracks().forEach((track) => track.stop());
    },
  };
}
