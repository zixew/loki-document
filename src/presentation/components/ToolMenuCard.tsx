import React, { useEffect, useRef } from 'react';
import { getToolCopy, type ToolCatalogItem } from '../data/toolCatalog';
import { useI18n } from '../i18n/I18nContext';
import type { RoutePath } from '../routing/routes';
import { ToolIcon } from './ToolIcons';

interface ToolMenuCardProps {
  tool: ToolCatalogItem;
  motionPaused: boolean;
  onNavigate: (path: RoutePath) => void;
}

export const ToolMenuCard: React.FC<ToolMenuCardProps> = ({
  tool,
  motionPaused,
  onNavigate,
}) => {
  const { t } = useI18n();
  const copy = getToolCopy(tool.id, t);
  const cardRef = useRef<HTMLAnchorElement>(null);
  const rafIdRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (motionPaused && cardRef.current) {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      cardRef.current.style.setProperty('--card-rx', '0deg');
      cardRef.current.style.setProperty('--card-ry', '0deg');
    }
  }, [motionPaused]);

  const handlePointerMove = (event: React.PointerEvent<HTMLAnchorElement>) => {
    if (motionPaused) {
      return;
    }
    const el = cardRef.current;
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
      if (rect.width === 0 || rect.height === 0) {
        return;
      }
      const nx = (clientX - rect.left) / rect.width - 0.5;
      const ny = (clientY - rect.top) / rect.height - 0.5;
      const rx = (-ny * 6).toFixed(2);
      const ry = (nx * 7).toFixed(2);
      el.style.setProperty('--card-rx', `${rx}deg`);
      el.style.setProperty('--card-ry', `${ry}deg`);
    });
  };

  const handlePointerLeave = () => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    const el = cardRef.current;
    if (el) {
      el.style.setProperty('--card-rx', '0deg');
      el.style.setProperty('--card-ry', '0deg');
    }
  };

  const handleClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    ) {
      return;
    }
    event.preventDefault();
    onNavigate(tool.path);
  };

  return (
    <a
      ref={cardRef}
      href={tool.path}
      className="tool-menu-card"
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onClick={handleClick}
    >
      <div className={`tool-icon-frame tool-icon-frame--${tool.tintKey}`}>
        <ToolIcon id={tool.iconId} />
      </div>
      <span className="tool-menu-title">{copy.title}</span>
      <span className="tool-menu-desc">{copy.description}</span>
    </a>
  );
};
