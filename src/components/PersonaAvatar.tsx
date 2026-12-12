import { useState } from 'react';
import { HoverImageTrigger } from './ImageZoomPreview';

export type AvatarSize = 'sm' | 'md' | 'card' | 'lg' | 'xl';

interface PersonaAvatarProps {
  name: string;
  avatarUrl: string | null;
  size?: AvatarSize;
  enableHoverPreview?: boolean;
  enableLightbox?: boolean;
  previewCaption?: string;
}

export function PersonaAvatar({
  name,
  avatarUrl,
  size = 'md',
  enableHoverPreview = true,
  enableLightbox = false,
  previewCaption,
}: PersonaAvatarProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const initial = (name.trim() || '?').slice(0, 1).toUpperCase();
  const showImage = Boolean(avatarUrl && failedUrl !== avatarUrl);

  const avatarEl = (
    <div
      className={`persona-avatar persona-avatar-${size}`}
      aria-label={`${name} 頭像`}
    >
      {showImage && avatarUrl ? (
        <img
          src={avatarUrl}
          alt={name}
          className="persona-avatar-img"
          onError={() => setFailedUrl(avatarUrl)}
        />
      ) : (
        <span>{initial}</span>
      )}
    </div>
  );

  if (showImage && avatarUrl && enableHoverPreview) {
    return (
      <HoverImageTrigger
        src={avatarUrl}
        alt={name}
        caption={previewCaption ?? name}
        previewMaxSize={260}
        enableLightboxOnClick={enableLightbox}
      >
        {avatarEl}
      </HoverImageTrigger>
    );
  }

  return avatarEl;
}
