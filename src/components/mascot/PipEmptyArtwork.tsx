import { useState, type ReactNode } from 'react';
import './PipEmptyArtwork.css';

type PipScene = 'home' | 'history' | 'groups' | 'notifications';
type Props = { scene: PipScene; fallback: ReactNode; className?: string };

// Only source-of-truth Figma exports belong at these paths.
// A missing export preserves the original icon instead of an empty/broken image.
export function PipEmptyArtwork({ scene, fallback, className = '' }: Props) {
  const [failed, setFailed] = useState(false);
  const [darkFailed, setDarkFailed] = useState(false);
  if (failed) return <span className={className} aria-hidden="true">{fallback}</span>;
  return (
    <span className={`fs-pip-artwork fs-pip-artwork--${scene} ${className}`} aria-hidden="true">
      <img className="fs-pip-artwork__light" src={`/mascots/pip-${scene}-light.png`} alt="" decoding="async" onError={() => setFailed(true)} />
      {!darkFailed && <img className="fs-pip-artwork__dark" src={`/mascots/pip-${scene}-dark.png`} alt="" decoding="async" onError={() => setDarkFailed(true)} />}
    </span>
  );
}
