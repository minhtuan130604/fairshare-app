import './FairShareBrandMark.css';

interface FairShareBrandMarkProps {
  className?: string;
  size?: number;
  decorative?: boolean;
}

/** Approved Neo Blue V1 logo exported from Figma (Light/Dark). */
export function FairShareBrandMark({ className = '', size = 56, decorative = false }: FairShareBrandMarkProps) {
  return (
    <span className={`fs-brand-mark ${className}`} style={{ width: size, height: size }} aria-label={decorative ? undefined : 'FairShare'} role={decorative ? undefined : 'img'} aria-hidden={decorative || undefined}>
      <img className="fs-brand-mark-light" src="/brand/fairshare-neo-light.png" alt="" decoding="async" />
      <img className="fs-brand-mark-dark" src="/brand/fairshare-neo-dark.png" alt="" decoding="async" />
    </span>
  );
}
