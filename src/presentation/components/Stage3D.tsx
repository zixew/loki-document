import React, { useEffect, useRef, useState } from 'react';

export type StageMode = 'stack' | 'fan' | 'folio' | 'scanning' | 'empty';

interface Stage3DProps {
  mode: StageMode;
  formatTag: string;
  title: string;
  metaLeft: string;
  metaRight: string;
  captionLeft: string;
  captionRight: string;
  motionPaused: boolean;
  isDragOver?: boolean;
  onDragOver?: (event: React.DragEvent<HTMLDivElement>) => void;
  onDragLeave?: (event: React.DragEvent<HTMLDivElement>) => void;
  onDrop?: (event: React.DragEvent<HTMLDivElement>) => void;
}

export const Stage3D: React.FC<Stage3DProps> = ({
  mode,
  formatTag,
  title,
  metaLeft,
  metaRight,
  captionLeft,
  captionRight,
  motionPaused,
  isDragOver = false,
  onDragOver,
  onDragLeave,
  onDrop,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const rafIdRef = useRef<number | null>(null);
  const [tilt, setTilt] = useState({ x: 10, y: -14 });

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (motionPaused && rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
  }, [motionPaused]);

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (motionPaused) {
      return;
    }
    const el = viewportRef.current;
    if (!el) {
      return;
    }
    const clientX = event.clientX;
    const clientY = event.clientY;

    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
    }

    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = null;
      const rect = el.getBoundingClientRect();
      const normX = (clientX - rect.left) / Math.max(rect.width, 1) - 0.5;
      const normY = (clientY - rect.top) / Math.max(rect.height, 1) - 0.5;
      setTilt({
        x: Math.round((10 - normY * 18) * 10) / 10,
        y: Math.round((-14 + normX * 24) * 10) / 10,
      });
    });
  };

  const handlePointerLeave = () => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    setTilt({ x: 10, y: -14 });
  };

  const stackStyle = {
    '--tilt-x': `${motionPaused ? 10 : tilt.x}deg`,
    '--tilt-y': `${motionPaused ? -14 : tilt.y}deg`,
  } as React.CSSProperties;

  return (
    <div
      ref={viewportRef}
      className={`stage-viewport${isDragOver ? ' is-dragover' : ''}`}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <div className="stage-stack" data-mode={mode} style={stackStyle}>
        <div className="paper-sheet paper-sheet--back" aria-hidden="true" />
        <div className="paper-sheet paper-sheet--mid" aria-hidden="true" />
        <div className="paper-sheet paper-sheet--front">
          <span className="sheet-corner-cut" aria-hidden="true" />
          <span className="sheet-corner-fold" aria-hidden="true" />
          <div className="sheet-format-tag">{formatTag}</div>
          <div className="sheet-title-line" title={title}>
            {title}
          </div>
          <div className="sheet-rule-lines" aria-hidden="true">
            <span className="sheet-rule" />
            <span className="sheet-rule sheet-rule--mid" />
            <span className="sheet-rule" />
            <span className="sheet-rule sheet-rule--short" />
            <span className="sheet-rule sheet-rule--mid" />
          </div>
          <div className="sheet-footer-meta">
            <span>{metaLeft}</span>
            <span>{metaRight}</span>
          </div>
          <div className="ocr-scanline" aria-hidden="true" />
        </div>
      </div>

      <div className="stage-caption">
        <span>{captionLeft}</span>
        <span>{captionRight}</span>
      </div>
    </div>
  );
};
