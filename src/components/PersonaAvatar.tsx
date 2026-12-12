import { useState } from 'react';

export type AvatarSize = 'sm' | 'md' | 'lg' | 'xl';

interface PersonaAvatarProps {
  name: string;
  avatarUrl: string | null;
  size?: AvatarSize;
}

export function PersonaAvatar({
  name,
  avatarUrl,
  size = 'md',
}: PersonaAvatarProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const initial = (name.trim() || '?').slice(0, 1).toUpperCase();
  const showImage = Boolean(avatarUrl && failedUrl !== avatarUrl);

  return (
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
}
