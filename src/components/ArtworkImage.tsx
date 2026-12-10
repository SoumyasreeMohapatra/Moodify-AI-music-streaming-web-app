import React, {useState} from 'react';
import {Disc3} from 'lucide-react';

interface ArtworkImageProps {
  src?: string;
  alt: string;
  className?: string;
  accent?: 'emerald' | 'amber' | 'slate' | 'rose' | 'indigo';
}

const ACCENT_BG: Record<NonNullable<ArtworkImageProps['accent']>, string> = {
  emerald: 'from-emerald-950 via-zinc-900 to-zinc-950',
  amber: 'from-amber-950 via-zinc-900 to-zinc-950',
  slate: 'from-slate-800 via-zinc-900 to-zinc-950',
  rose: 'from-rose-950 via-zinc-900 to-zinc-950',
  indigo: 'from-indigo-950 via-zinc-900 to-zinc-950',
};

export const ArtworkImage: React.FC<ArtworkImageProps> = ({
  src,
  alt,
  className = 'w-full h-full object-cover',
  accent = 'emerald',
}) => {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex items-center justify-center bg-gradient-to-br ${ACCENT_BG[accent]} text-zinc-500 ${className}`}
        aria-label={alt}
      >
        <Disc3 className="w-1/3 h-1/3 min-w-[20px] min-h-[20px] opacity-55" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};
