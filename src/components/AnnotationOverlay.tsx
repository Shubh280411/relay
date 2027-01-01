import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ANNOTATION_COLORS,
  type AnnotationPoint,
  type AnnotationStroke,
  type AnnotationTool,
} from '../shared/types';
import {
  ArrowUpRight,
  Download,
  Highlighter,
  Maximize2,
  Minimize2,
  PenLine,
  Square,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';

interface AnnotationOverlayProps {
  strokes: AnnotationStroke[];
  enabled: boolean;
  selfId: string;
  selfName: string;
  canClearAll: boolean;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  onAddStroke: (stroke: AnnotationStroke) => void;
  onUndo: () => void;
  onClearAll: () => void;
  onClose: () => void;
}

function drawStroke(
  ctx: CanvasRenderingContext2D,
  stroke: AnnotationStroke,
  width: number,
  height: number
): void {
  const { points, tool, color, width: strokeWidth } = stroke;
  if (points.length < 2) return;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.globalAlpha = tool === 'highlighter' ? 0.38 : 1;
  ctx.lineWidth = strokeWidth;

  const first = points[0];
  const last = points[points.length - 1];

  if (tool === 'pen' || tool === 'highlighter') {
    ctx.beginPath();
    ctx.moveTo(first.x * width, first.y * height);
    for (let i = 1; i < points.length; i += 1) {
      const prev = points[i - 1];
      const curr = points[i];
      const midX = ((prev.x + curr.x) / 2) * width;
      const midY = ((prev.y + curr.y) / 2) * height;
      ctx.quadraticCurveTo(prev.x * width, prev.y * height, midX, midY);
    }
    ctx.lineTo(last.x * width, last.y * height);
    ctx.stroke();
  } else if (tool === 'rect') {
    const x = first.x * width;
    const y = first.y * height;
    const w = (last.x - first.x) * width;
    const h = (last.y - first.y) * height;
    ctx.strokeRect(x, y, w, h);
  } else if (tool === 'arrow') {
    const x1 = first.x * width;
    const y1 = first.y * height;
    const x2 = last.x * width;
    const y2 = last.y * height;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    const angle = Math.atan2(y2 - y1, x2 - x1);
    const headLen = Math.max(12, strokeWidth * 3.8);
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(
      x2 - headLen * Math.cos(angle - Math.PI / 6),
      y2 - headLen * Math.sin(angle - Math.PI / 6)
    );
    ctx.lineTo(
      x2 - headLen * Math.cos(angle + Math.PI / 6),
      y2 - headLen * Math.sin(angle + Math.PI / 6)
    );
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

export const AnnotationOverlay: React.FC<AnnotationOverlayProps> = ({
  strokes,
  enabled,
  selfId,
  selfName,
  canClearAll,
  isFullscreen = false,
  onToggleFullscreen,
  onAddStroke,
  onUndo,
  onClearAll,
  onClose,
}) => {
  const [tool, setTool] = useState<AnnotationTool>('pen');
  const [color, setColor] = useState<string>(ANNOTATION_COLORS[0].hex);
  const [isBold, setIsBold] = useState<boolean>(false);
  const [showColorPopover, setShowColorPopover] = useState<boolean>(false);
  const [draftStroke, setDraftStroke] = useState<AnnotationStroke | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef<AnnotationStroke | null>(null);
  const sizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });

  const renderCanvas = useCallback(
    (activeDraft: AnnotationStroke | null) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const { width, height } = sizeRef.current;
      ctx.clearRect(0, 0, width, height);

      for (const stroke of strokes) {
        drawStroke(ctx, stroke, width, height);
      }
      if (activeDraft) {
        drawStroke(ctx, activeDraft, width, height);
      }
    },
    [strokes]
  );

  // Sync canvas dimensions cleanly with container using ResizeObserver + DPR
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      sizeRef.current = { width: rect.width, height: rect.height };
      canvas.width = Math.max(1, Math.round(rect.width * dpr));
      canvas.height = Math.max(1, Math.round(rect.height * dpr));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      renderCanvas(drawingRef.current);
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [renderCanvas]);

  useEffect(() => {
    renderCanvas(draftStroke);
  }, [strokes, draftStroke, renderCanvas]);

  const toNormalizedPoint = (event: React.PointerEvent<HTMLCanvasElement>): AnnotationPoint => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = rect.width > 0 ? Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) : 0;
    const y = rect.height > 0 ? Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)) : 0;
    return { x, y };
  };

  const getStrokeWidth = (activeTool: AnnotationTool): number => {
    if (activeTool === 'highlighter') return isBold ? 20 : 12;
    return isBold ? 6 : 3;
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!enabled) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = toNormalizedPoint(event);
    const next: AnnotationStroke = {
      id: crypto.randomUUID(),
      senderId: selfId,
      senderName: selfName,
      tool,
      color,
      width: getStrokeWidth(tool),
      points: [point, point],
      timestamp: Date.now(),
    };
    drawingRef.current = next;
    setDraftStroke(next);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const current = drawingRef.current;
    if (!current || !enabled) return;
    event.preventDefault();
    const point = toNormalizedPoint(event);

    let updatedPoints: AnnotationPoint[];
    if (current.tool === 'arrow' || current.tool === 'rect') {
      updatedPoints = [current.points[0], point];
    } else {
      const last = current.points[current.points.length - 1];
      const dist = Math.hypot(point.x - last.x, point.y - last.y);
      if (dist < 0.0025 || current.points.length >= 490) return;
      updatedPoints = [...current.points, point];
    }

    const updated: AnnotationStroke = { ...current, points: updatedPoints };
    drawingRef.current = updated;
    setDraftStroke(updated);
  };

  const finishStroke = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const current = drawingRef.current;
    if (!current) return;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore if capture was already released
    }
    drawingRef.current = null;
    setDraftStroke(null);
    if (current.points.length >= 2) {
      onAddStroke(current);
    }
  };

  const handleDownloadSnapshot = () => {
    const outCanvas = document.createElement('canvas');
    const targetW = Math.max(1280, Math.round(sizeRef.current.width * (window.devicePixelRatio || 1)));
    const targetH = Math.max(720, Math.round(sizeRef.current.height * (window.devicePixelRatio || 1)));
    outCanvas.width = targetW;
    outCanvas.height = targetH;
    const ctx = outCanvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#090d14';
    ctx.fillRect(0, 0, targetW, targetH);

    const screenVideo = document.querySelector('video[data-screen-share="true"]') as HTMLVideoElement | null;
    if (screenVideo && screenVideo.readyState >= 2 && screenVideo.videoWidth > 0) {
      const vRatio = screenVideo.videoWidth / (screenVideo.videoHeight || 1);
      const cRatio = targetW / targetH;
      let drawW = targetW;
      let drawH = targetH;
      let ox = 0;
      let oy = 0;
      if (vRatio > cRatio) {
        drawH = targetW / vRatio;
        oy = (targetH - drawH) / 2;
      } else {
        drawW = targetH * vRatio;
        ox = (targetW - drawW) / 2;
      }
      ctx.drawImage(screenVideo, ox, oy, drawW, drawH);
    }

    for (const stroke of strokes) {
      drawStroke(ctx, stroke, targetW, targetH);
    }

    const url = outCanvas.toDataURL('image/png');
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `relay-annotated-${Date.now()}.png`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  };

  const hasOwnStroke = strokes.some((s) => s.senderId === selfId);

  return (
    <div className="pointer-events-none absolute inset-0 z-10">
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
        className={`h-full w-full ${
          enabled ? 'pointer-events-auto cursor-crosshair touch-none' : 'pointer-events-none'
        }`}
      />

      {enabled && (
        <div
          className="animate-scale-in pointer-events-auto absolute left-3 top-1/2 z-20 flex -translate-y-1/2 flex-col items-center gap-1 rounded-xl border border-white/[0.14] bg-[#1e1e1e]/95 p-1.5 shadow-2xl backdrop-blur-md"
          role="toolbar"
          aria-label="Screen share annotation tools"
          title="Tip: use Fullscreen for edge-to-edge drawing; browsers restrict overlays outside this tab"
        >
          {/* Drawing Tools */}
          {(
            [
              { id: 'pen', label: 'Pen', Icon: PenLine },
              { id: 'highlighter', label: 'Highlighter', Icon: Highlighter },
              { id: 'arrow', label: 'Arrow', Icon: ArrowUpRight },
              { id: 'rect', label: 'Rectangle', Icon: Square },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTool(id)}
              title={label}
              aria-label={label}
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors sm:h-9 sm:w-9 ${
                tool === id
                  ? 'bg-blue-600 text-white'
                  : 'text-neutral-300 hover:bg-white/[0.1] hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4" />
            </button>
          ))}

          <span className="my-0.5 h-px w-6 bg-white/[0.14]" aria-hidden="true" />

          {/* Active Color Swatch + Flyout Picker */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowColorPopover((prev) => !prev)}
              aria-label="Choose color and thickness"
              title="Color & line weight"
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-white/[0.1] sm:h-9 sm:w-9 ${
                showColorPopover ? 'bg-white/[0.12]' : ''
              }`}
            >
              <span
                className="h-4 w-4 rounded-full ring-2 ring-white/40"
                style={{ backgroundColor: color }}
              />
            </button>

            {showColorPopover && (
              <div className="animate-scale-in absolute left-full top-1/2 ml-2.5 flex -translate-y-1/2 flex-col gap-2 rounded-xl border border-white/[0.14] bg-[#1e1e1e]/95 p-2.5 shadow-2xl backdrop-blur-md">
                <div className="grid grid-cols-3 gap-1.5">
                  {ANNOTATION_COLORS.map((swatch) => (
                    <button
                      key={swatch.hex}
                      type="button"
                      onClick={() => {
                        setColor(swatch.hex);
                        setShowColorPopover(false);
                      }}
                      aria-label={`Color ${swatch.label}`}
                      title={swatch.label}
                      className={`flex h-7 w-7 items-center justify-center rounded-full transition-transform ${
                        color === swatch.hex ? 'scale-110 ring-2 ring-white' : 'hover:scale-105'
                      }`}
                    >
                      <span
                        className="h-4 w-4 rounded-full border border-black/25"
                        style={{ backgroundColor: swatch.hex }}
                      />
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-1 border-t border-white/[0.1] pt-2">
                  <button
                    type="button"
                    onClick={() => setIsBold(false)}
                    className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                      !isBold ? 'bg-blue-600 text-white' : 'bg-white/[0.06] text-neutral-300 hover:bg-white/[0.12]'
                    }`}
                  >
                    Thin
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsBold(true)}
                    className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                      isBold ? 'bg-blue-600 text-white' : 'bg-white/[0.06] text-neutral-300 hover:bg-white/[0.12]'
                    }`}
                  >
                    Bold
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Undo */}
          <button
            type="button"
            onClick={onUndo}
            disabled={!hasOwnStroke}
            title="Undo my last stroke"
            aria-label="Undo last stroke"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-300 transition-colors hover:bg-white/[0.1] hover:text-white disabled:opacity-35 sm:h-9 sm:w-9"
          >
            <Undo2 className="h-4 w-4" />
          </button>

          {/* Clear All (Host or Active Presenter) */}
          {canClearAll && (
            <button
              type="button"
              onClick={onClearAll}
              disabled={strokes.length === 0}
              title="Clear all annotations"
              aria-label="Clear all annotations"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-300 transition-colors hover:bg-red-500/20 hover:text-red-300 disabled:opacity-35 sm:h-9 sm:w-9"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}

          {/* Download PNG snapshot */}
          <button
            type="button"
            onClick={handleDownloadSnapshot}
            title="Save annotated PNG snapshot"
            aria-label="Save annotated PNG snapshot"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-300 transition-colors hover:bg-white/[0.1] hover:text-white sm:h-9 sm:w-9"
          >
            <Download className="h-4 w-4" />
          </button>

          {/* Fullscreen present */}
          {onToggleFullscreen && (
            <button
              type="button"
              onClick={onToggleFullscreen}
              title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen annotate'}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen annotate'}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-300 transition-colors hover:bg-white/[0.1] hover:text-white sm:h-9 sm:w-9"
            >
              {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
          )}

          <span className="my-0.5 h-px w-6 bg-white/[0.14]" aria-hidden="true" />

          {/* Red Close Button matching Zoom annotation bar */}
          <button
            type="button"
            onClick={onClose}
            title="Close annotation toolbar"
            aria-label="Close annotation toolbar"
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-600 text-white transition-colors hover:bg-red-500 sm:h-9 sm:w-9"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
};
