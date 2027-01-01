import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Download,
  Highlighter,
  PenTool,
  Square,
  StickyNote,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import {
  STICKY_COLORS,
  WHITEBOARD_COLORS,
  type AnnotationPoint,
  type WhiteboardItem,
  type WhiteboardItemType,
} from '../shared/types';

interface WhiteboardPanelProps {
  items: WhiteboardItem[];
  selfId: string | null;
  selfName: string;
  canClear: boolean;
  canDraw?: boolean;
  onAddItem: (item: WhiteboardItem) => void;
  onUpdateItem: (itemId: string, patch: { x?: number; y?: number; text?: string; color?: string }) => void;
  onDeleteItem: (itemId: string) => void;
  onUndo: () => void;
  onClear: () => void;
  onClose: () => void;
}

function drawVectorItem(
  ctx: CanvasRenderingContext2D,
  item: WhiteboardItem,
  w: number,
  h: number
): void {
  const pts = item.points;
  if (!pts || pts.length < 2) return;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = item.color;
  ctx.lineWidth = item.type === 'highlighter' ? item.width * 3.2 : item.width;
  if (item.type === 'highlighter') ctx.globalAlpha = 0.35;

  if (item.type === 'pen' || item.type === 'highlighter') {
    ctx.beginPath();
    ctx.moveTo(pts[0].x * w, pts[0].y * h);
    for (let i = 1; i < pts.length; i += 1) {
      ctx.lineTo(pts[i].x * w, pts[i].y * h);
    }
    ctx.stroke();
  } else if (item.type === 'rect') {
    const a = pts[0];
    const b = pts[pts.length - 1];
    ctx.strokeRect(a.x * w, a.y * h, (b.x - a.x) * w, (b.y - a.y) * h);
  } else if (item.type === 'arrow') {
    const a = pts[0];
    const b = pts[pts.length - 1];
    const x1 = a.x * w;
    const y1 = a.y * h;
    const x2 = b.x * w;
    const y2 = b.y * h;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const head = Math.max(10, item.width * 3.4);
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 6), y2 - head * Math.sin(angle - Math.PI / 6));
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 6), y2 - head * Math.sin(angle + Math.PI / 6));
    ctx.stroke();
  }
  ctx.restore();
}

export const WhiteboardPanel: React.FC<WhiteboardPanelProps> = ({
  items,
  selfId,
  selfName,
  canClear,
  canDraw = true,
  onAddItem,
  onUpdateItem,
  onDeleteItem,
  onUndo,
  onClear,
  onClose,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [tool, setTool] = useState<WhiteboardItemType>('pen');
  const [color, setColor] = useState<string>('#111827');
  const [strokeWidth, setStrokeWidth] = useState<number>(3);
  const [draftPoints, setDraftPoints] = useState<AnnotationPoint[] | null>(null);
  const drawingRef = useRef(false);
  const dragNoteRef = useRef<{ id: string; dx: number; dy: number } | null>(null);

  const renderCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const rect = container.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(1, Math.round(rect.width * dpr));
    const targetH = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, rect.width, rect.height);

    // Subtle dot grid background
    ctx.fillStyle = '#e5e7eb';
    const step = 28;
    for (let x = step; x < rect.width; x += step) {
      for (let y = step; y < rect.height; y += step) {
        ctx.fillRect(x, y, 1.5, 1.5);
      }
    }

    for (const item of items) {
      if (item.type !== 'text' && item.type !== 'sticky') {
        drawVectorItem(ctx, item, rect.width, rect.height);
      }
    }

    if (draftPoints && draftPoints.length >= 2) {
      drawVectorItem(
        ctx,
        {
          id: 'draft',
          senderId: selfId || 'self',
          senderName: selfName,
          type: tool,
          color,
          width: strokeWidth,
          points: draftPoints,
          timestamp: Date.now(),
        },
        rect.width,
        rect.height
      );
    }
    ctx.restore();
  }, [color, draftPoints, items, selfId, selfName, strokeWidth, tool]);

  useEffect(() => {
    renderCanvas();
  }, [renderCanvas]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver(() => renderCanvas());
    obs.observe(el);
    return () => obs.disconnect();
  }, [renderCanvas]);

  const toUnitPoint = (clientX: number, clientY: number): AnnotationPoint => {
    const rect = containerRef.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width))),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height))),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canDraw) return;
    const pt = toUnitPoint(e.clientX, e.clientY);
    if (tool === 'text') {
      onAddItem({
        id: crypto.randomUUID(),
        senderId: selfId || 'self',
        senderName: selfName,
        type: 'text',
        color,
        width: strokeWidth,
        x: pt.x,
        y: pt.y,
        text: 'Double-click or edit',
        timestamp: Date.now(),
      });
      setTool('pen');
      return;
    }
    if (tool === 'sticky') {
      const stickyColor = STICKY_COLORS[items.length % STICKY_COLORS.length];
      onAddItem({
        id: crypto.randomUUID(),
        senderId: selfId || 'self',
        senderName: selfName,
        type: 'sticky',
        color: stickyColor,
        width: 2,
        x: Math.min(0.8, pt.x),
        y: Math.min(0.75, pt.y),
        text: 'New note…',
        timestamp: Date.now(),
      });
      setTool('pen');
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    setDraftPoints([pt]);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canDraw || !drawingRef.current) return;
    const pt = toUnitPoint(e.clientX, e.clientY);
    setDraftPoints((prev) => {
      if (!prev) return [pt];
      if (tool === 'arrow' || tool === 'rect') return [prev[0], pt];
      if (prev.length >= 450) return prev;
      return [...prev, pt];
    });
  };

  const handlePointerUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    if (draftPoints && draftPoints.length >= 2) {
      onAddItem({
        id: crypto.randomUUID(),
        senderId: selfId || 'self',
        senderName: selfName,
        type: tool,
        color,
        width: strokeWidth,
        points: draftPoints,
        timestamp: Date.now(),
      });
    }
    setDraftPoints(null);
  };

  const handleExportPng = () => {
    const canvas = canvasRef.current;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!canvas || !rect) return;
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = canvas.width;
    exportCanvas.height = canvas.height;
    const ctx = exportCanvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);
    ctx.drawImage(canvas, 0, 0);

    const scaleX = exportCanvas.width / Math.max(1, rect.width);
    const scaleY = exportCanvas.height / Math.max(1, rect.height);
    ctx.save();
    ctx.scale(scaleX, scaleY);
    for (const item of items) {
      if (item.type === 'sticky') {
        const px = (item.x ?? 0.2) * rect.width;
        const py = (item.y ?? 0.2) * rect.height;
        ctx.fillStyle = item.color;
        ctx.fillRect(px, py, 160, 110);
        ctx.fillStyle = '#111827';
        ctx.font = '13px sans-serif';
        ctx.fillText((item.text || '').slice(0, 60), px + 10, py + 24);
      } else if (item.type === 'text') {
        const px = (item.x ?? 0.2) * rect.width;
        const py = (item.y ?? 0.2) * rect.height;
        ctx.fillStyle = item.color;
        ctx.font = '600 16px sans-serif';
        ctx.fillText(item.text || '', px, py + 16);
      }
    }
    ctx.restore();

    const anchor = document.createElement('a');
    anchor.href = exportCanvas.toDataURL('image/png');
    anchor.download = `relay-whiteboard-${Date.now()}.png`;
    anchor.click();
  };

  const overlays = items.filter((i) => i.type === 'text' || i.type === 'sticky');

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden rounded-lg border border-white/10 bg-white shadow-2xl">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 text-slate-800">
        <div className="flex flex-wrap items-center gap-1">
          {canDraw ? (
            <>
              {[
                { id: 'pen' as const, label: 'Pen', Icon: PenTool },
                { id: 'highlighter' as const, label: 'Highlight', Icon: Highlighter },
                { id: 'arrow' as const, label: 'Arrow', Icon: ArrowUpRight },
                { id: 'rect' as const, label: 'Shape', Icon: Square },
                { id: 'text' as const, label: 'Text', Icon: Type },
                { id: 'sticky' as const, label: 'Sticky', Icon: StickyNote },
              ].map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTool(id)}
                  title={label}
                  className={`inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium transition-colors ${
                    tool === id
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-700 hover:bg-slate-200/80'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">{label}</span>
                </button>
              ))}

              <span className="mx-1 h-5 w-px bg-slate-300" />

              {WHITEBOARD_COLORS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  onClick={() => setColor(c.hex)}
                  aria-label={`Color ${c.label}`}
                  className={`h-5 w-5 rounded-full border-2 transition-transform ${
                    color === c.hex ? 'scale-110 border-blue-600' : 'border-slate-300'
                  }`}
                  style={{ backgroundColor: c.hex }}
                />
              ))}

              <input
                type="range"
                min={2}
                max={12}
                value={strokeWidth}
                onChange={(e) => setStrokeWidth(Number(e.target.value))}
                aria-label="Brush thickness"
                className="ml-1 hidden w-16 accent-blue-600 md:block"
              />
            </>
          ) : (
            <span className="rounded-md bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-800">
              View only · Host disabled drawing
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          {canDraw && (
            <button
              type="button"
              onClick={onUndo}
              title="Undo"
              className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-slate-700 hover:bg-slate-200/80"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={handleExportPng}
            title="Download whiteboard PNG"
            className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-slate-700 hover:bg-slate-200/80"
          >
            <Download className="h-3.5 w-3.5" />
          </button>
          {canClear && (
            <button
              type="button"
              onClick={onClear}
              title="Clear board"
              className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-red-600 hover:bg-red-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close whiteboard"
            className="inline-flex h-8 items-center gap-1 rounded-md bg-slate-900 px-2.5 text-xs font-medium text-white hover:bg-slate-700"
          >
            <X className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Close</span>
          </button>
        </div>
      </div>

      {/* Interactive Canvas */}
      <div
        ref={containerRef}
        className="relative flex-1 touch-none overflow-hidden bg-white"
        onPointerMove={(e) => {
          const drag = dragNoteRef.current;
          if (!drag) return;
          const pt = toUnitPoint(e.clientX, e.clientY);
          onUpdateItem(drag.id, {
            x: Math.max(0, Math.min(0.88, pt.x - drag.dx)),
            y: Math.max(0, Math.min(0.85, pt.y - drag.dy)),
          });
        }}
        onPointerUp={() => {
          dragNoteRef.current = null;
        }}
      >
        <canvas
          ref={canvasRef}
          className={`h-full w-full ${
            !canDraw ? 'cursor-default' : tool === 'text' ? 'cursor-text' : 'cursor-crosshair'
          }`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        />

        {/* Synced Text & Sticky Notes */}
        {overlays.map((item) => {
          const isSticky = item.type === 'sticky';
          const canDelete = canClear || (canDraw && item.senderId === selfId);
          return (
            <div
              key={item.id}
              className={`absolute group ${
                isSticky
                  ? 'w-40 rounded-md p-2 shadow-md ring-1 ring-black/10'
                  : 'min-w-[120px]'
              }`}
              style={{
                left: `${(item.x ?? 0.2) * 100}%`,
                top: `${(item.y ?? 0.2) * 100}%`,
                backgroundColor: isSticky ? item.color : 'transparent',
              }}
            >
              <div
                className={`mb-1 flex items-center justify-between text-[10px] ${
                  isSticky
                    ? `${canDraw ? 'cursor-grab' : 'cursor-default'} text-slate-700`
                    : `${canDraw ? 'cursor-grab' : 'cursor-default'} text-slate-400 opacity-0 group-hover:opacity-100`
                }`}
                onPointerDown={(e) => {
                  if (!canDraw) return;
                  e.stopPropagation();
                  const pt = toUnitPoint(e.clientX, e.clientY);
                  dragNoteRef.current = {
                    id: item.id,
                    dx: pt.x - (item.x ?? 0.2),
                    dy: pt.y - (item.y ?? 0.2),
                  };
                }}
              >
                <span className="truncate">{item.senderName}</span>
                {canDelete && (
                  <button
                    type="button"
                    onClick={() => onDeleteItem(item.id)}
                    aria-label="Delete item"
                    className="rounded p-0.5 hover:bg-black/10"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>

              {isSticky ? (
                <textarea
                  value={item.text || ''}
                  readOnly={!canDraw}
                  onChange={(e) => {
                    if (!canDraw) return;
                    onUpdateItem(item.id, { text: e.target.value });
                  }}
                  rows={3}
                  className="w-full resize-none bg-transparent text-xs leading-snug text-slate-900 focus:outline-none"
                />
              ) : (
                <input
                  type="text"
                  value={item.text || ''}
                  readOnly={!canDraw}
                  onChange={(e) => {
                    if (!canDraw) return;
                    onUpdateItem(item.id, { text: e.target.value });
                  }}
                  className="w-full rounded bg-transparent px-1 text-sm font-semibold focus:bg-white/90 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  style={{ color: item.color }}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
