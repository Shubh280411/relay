import React, { useEffect, useState } from 'react';
import { getInitials } from '../lib/format';

interface AvatarCircleProps {
  name: string;
  color: string;
  avatarUrl?: string | null;
  className?: string;
}

export const AvatarCircle: React.FC<AvatarCircleProps> = ({
  name,
  color,
  avatarUrl,
  className = 'h-7 w-7 text-[11px]',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  const showImage = Boolean(avatarUrl && !imgFailed);

  if (showImage) {
    return (
      <img
        src={avatarUrl || undefined}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`shrink-0 rounded-full object-cover ${className}`}
        style={{ backgroundColor: color }}
      />
    );
  }

  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-full font-semibold text-white ${className}`}
      style={{ backgroundColor: color }}
      aria-label={name}
    >
      {getInitials(name)}
    </div>
  );
};
