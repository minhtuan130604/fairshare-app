import './PipCoverageArt.css';

type PipScene = 'support' | 'feedback' | 'register' | 'recovery';

/** Approved Figma assets only. Both variants are switched by the app's .dark class. */
export function PipCoverageArt({ scene }: { scene: PipScene }) {
  const base = '/mascots/p260-pip-' + scene;
  return (
    <span className="fs-p260-art" aria-hidden="true">
      <img className="fs-p260-art-light" src={base + '-light.png'} alt="" loading="lazy" decoding="async" />
      <img className="fs-p260-art-dark" src={base + '-dark.png'} alt="" loading="lazy" decoding="async" />
    </span>
  );
}
