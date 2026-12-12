import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface ImageLightboxProps {
  open: boolean;
  src: string;
  alt: string;
  caption?: string;
  onClose: () => void;
}

export function ImageLightbox({
  open,
  src,
  alt,
  caption,
  onClose,
}: ImageLightboxProps) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open || !src || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div
      id="image-lightbox-modal"
      className="lightbox-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={caption || alt}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="lightbox-dialog">
        <div className="lightbox-bar">
          <span className="lightbox-caption">{caption || alt}</span>
          <button
            type="button"
            id="btn-close-lightbox"
            className="icon-btn"
            aria-label="關閉圖片預覽"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>
        <div className="lightbox-body">
          <img src={src} alt={alt} className="lightbox-img" />
        </div>
      </div>
    </div>,
    document.body,
  );
}

interface HoverImageTriggerProps {
  src: string;
  alt: string;
  caption?: string;
  previewMaxSize?: number;
  enableLightboxOnClick?: boolean;
  className?: string;
  children: ReactNode;
}

function computePopoverCoords(
  rect: DOMRect,
  previewMaxSize: number,
  hasCaption: boolean,
): { top: number; left: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 12;
  const boxW = Math.min(previewMaxSize + 20, vw - margin * 2);
  const boxH = Math.min(previewMaxSize + (hasCaption ? 48 : 20), vh - margin * 2);

  let left = rect.right + 12;
  if (left + boxW > vw - margin) {
    const tryLeft = rect.left - 12 - boxW;
    if (tryLeft >= margin) {
      left = tryLeft;
    } else {
      left = Math.max(margin, Math.min(vw - boxW - margin, rect.left));
    }
  }

  let top = rect.top;
  if (top + boxH > vh - margin) {
    top = Math.max(margin, vh - boxH - margin);
  }
  return { top, left };
}

export function HoverImageTrigger({
  src,
  alt,
  caption,
  previewMaxSize = 280,
  enableLightboxOnClick = false,
  className,
  children,
}: HoverImageTriggerProps) {
  const triggerRef = useRef<HTMLDivElement>(null);
  const [hoverPos, setHoverPos] = useState<{ top: number; left: number } | null>(
    null,
  );
  const [lightboxOpen, setLightboxOpen] = useState(false);

  useEffect(() => {
    if (!hoverPos) return;
    const hide = () => setHoverPos(null);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('blur', hide);
    return () => {
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('blur', hide);
    };
  }, [hoverPos]);

  function handleMouseEnter() {
    if (typeof window === 'undefined') return;
    if (!window.matchMedia('(hover: hover)').matches) return;
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setHoverPos(computePopoverCoords(rect, previewMaxSize, Boolean(caption)));
  }

  function handleMouseLeave() {
    setHoverPos(null);
  }

  function handleOpenLightbox(e?: { stopPropagation: () => void }) {
    if (!enableLightboxOnClick) return;
    e?.stopPropagation();
    setHoverPos(null);
    setLightboxOpen(true);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (!enableLightboxOnClick) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleOpenLightbox(e);
    }
  }

  return (
    <>
      <div
        ref={triggerRef}
        className={className}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: enableLightboxOnClick ? 'zoom-in' : undefined,
        }}
        role={enableLightboxOnClick ? 'button' : undefined}
        tabIndex={enableLightboxOnClick ? 0 : undefined}
        aria-label={enableLightboxOnClick ? `放大檢視 ${caption || alt}` : undefined}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onClick={enableLightboxOnClick ? (e) => handleOpenLightbox(e) : undefined}
        onKeyDown={enableLightboxOnClick ? handleKeyDown : undefined}
      >
        {children}
      </div>

      {hoverPos && typeof document !== 'undefined' &&
        createPortal(
          <div
            className="image-hover-popover"
            role="tooltip"
            style={{
              top: hoverPos.top,
              left: hoverPos.left,
              maxWidth: previewMaxSize + 18,
            }}
          >
            <img
              src={src}
              alt={alt}
              style={{
                maxWidth: previewMaxSize,
                maxHeight: previewMaxSize,
              }}
            />
            {caption && <div className="image-hover-caption">{caption}</div>}
          </div>,
          document.body,
        )}

      {enableLightboxOnClick && (
        <ImageLightbox
          open={lightboxOpen}
          src={src}
          alt={alt}
          caption={caption}
          onClose={() => setLightboxOpen(false)}
        />
      )}
    </>
  );
}
