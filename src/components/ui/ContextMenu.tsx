import React, { useEffect } from 'react';
import type { ContextMenuEntry } from '@/stores/playerStore';

export interface ContextMenuProps {
  x: number;
  y: number;
  items: ContextMenuEntry[];
  onClose: () => void;
}

export const ContextMenu: React.FC<ContextMenuProps> = ({ x, y, items, onClose }) => {
  useEffect(() => {
    const close = () => onClose();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const safeLeft = Math.min(x, Math.max(8, window.innerWidth - 230));
  const safeTop = Math.min(y, Math.max(8, window.innerHeight - items.length * 38 - 20));

  return (
    <div
      role="menu"
      className="sn-context-menu"
      style={{ left: safeLeft, top: safeTop }}
      onClick={(e) => e.stopPropagation()}
    >
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          role="menuitem"
          className={`sn-context-menu__item ${item.danger ? 'sn-context-menu__item--danger' : ''}`.trim()}
          onClick={() => {
            item.onSelect();
            onClose();
          }}
        >
          <span>{item.label}</span>
          {item.shortcut && (
            <span className="font-mono" style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
              {item.shortcut}
            </span>
          )}
        </button>
      ))}
    </div>
  );
};
