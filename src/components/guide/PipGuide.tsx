import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useLocale } from '../../hooks/useLocale';
import { supabase } from '../../lib/supabase';
import { captureIdentitySession } from '../../lib/accountIdentity';
import { bounded } from '../../store/saveQueue';
import { PipCoverageArt } from '../ui/PipCoverageArt';
import { guideCopy, type GuideKind } from './pipGuideCopy';
import './PipGuide.css';

export type GuideRect = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom' | 'width' | 'height'>;
export type GuidePlacement = { left: number; top: number; width: number; height: number; fallback: boolean };
const GUIDE_GAP = 12;
const VIEWPORT_PADDING = 12;
const intersects = (a: GuideRect, b: GuideRect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
export function calculateGuidePlacement(target: GuideRect, dialog: Pick<GuideRect, 'width' | 'height'>, viewport: Pick<GuideRect, 'width' | 'height'>, mobile = false): GuidePlacement {
  const width = Math.min(dialog.width, viewport.width - VIEWPORT_PADDING * 2);
  const height = Math.min(dialog.height, viewport.height - VIEWPORT_PADDING * 2);
  const maxLeft = Math.max(VIEWPORT_PADDING, viewport.width - width - VIEWPORT_PADDING);
  const maxTop = Math.max(VIEWPORT_PADDING, viewport.height - height - VIEWPORT_PADDING);
  const candidates = mobile ? [[target.left, target.bottom + GUIDE_GAP], [target.left, target.top - height - GUIDE_GAP], [target.right + GUIDE_GAP, target.top], [target.left - width - GUIDE_GAP, target.top]] : [[target.right + GUIDE_GAP, target.top], [target.left - width - GUIDE_GAP, target.top], [target.left, target.bottom + GUIDE_GAP], [target.left, target.top - height - GUIDE_GAP]];
  for (const [candidateLeft, candidateTop] of candidates) {
    const left = Math.min(maxLeft, Math.max(VIEWPORT_PADDING, candidateLeft));
    const top = Math.min(maxTop, Math.max(VIEWPORT_PADDING, candidateTop));
    const card = { left, top, right: left + width, bottom: top + height, width, height };
    if (!intersects(card, target)) return { left, top, width, height, fallback: false };
  }
  return { left: Math.min(maxLeft, Math.max(VIEWPORT_PADDING, target.left)), top: target.top > viewport.height / 2 ? VIEWPORT_PADDING : maxTop, width, height, fallback: true };
}

// App intentionally remounts this component when the workspace changes. Keep
// server claim results outside that lifecycle, but never across identity epochs.
type GuideClaim = { request: Promise<boolean>; delivered: boolean };
const guideClaims = new Map<GuideKind, GuideClaim>();
let guideScope = '';

export function FirstSignInGuide({ kind }: { kind: GuideKind }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const session = captureIdentitySession();
    const client = supabase;
    if (!session.owner || !client || typeof HTMLDialogElement.prototype.show !== 'function') return;
    const scope = `${session.owner}:${session.epoch}`;
    if (guideScope !== scope) {
      guideClaims.clear();
      guideScope = scope;
    }
    let entry = guideClaims.get(kind);
    if (!entry) {
      const request = Promise.resolve().then(async () => {
        if (!session.current()) return false;
        const { data, error } = await bounded(client.rpc('fairshare_claim_first_sign_in_bill_guide', { p_kind: kind }));
        if (error || typeof data !== 'boolean') throw error || new Error('Invalid guide claim');
        return data;
      });
      const created: GuideClaim = { request, delivered: false };
      guideClaims.set(kind, created);
      // A failure is not proof that the guide was already claimed. Permit a
      // later mount to retry without polling or repeating successful claims.
      void request.catch(() => {
        if (guideClaims.get(kind) === created) guideClaims.delete(kind);
      });
      entry = created;
    }
    const claim = entry;
    let active = true;
    void claim.request.then(claimed => {
      if (!claimed || !active || !session.current() || claim.delivered) return;
      claim.delivered = true;
      setOpen(true);
    }, () => {});
    return () => { active = false; };
  }, [kind]);

  return open ? <PipGuide kind={kind} onClose={() => setOpen(false)} /> : null;
}

function PipGuide({ kind, onClose }: { kind: GuideKind; onClose: () => void }) {
  const { locale } = useLocale();
  const copy = guideCopy[locale];
  const [index, setIndex] = useState(0);
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [title, description] = copy[kind][index];
  const isLast = index === copy[kind].length - 1;
  const targetSelectors: Record<GuideKind, string[]> = {
    single: ['[data-pip-guide=single-scan]', '[data-pip-guide=single-add]', '[data-pip-guide=single-members]', '[data-pip-guide=single-settlement]'],
    group: ['[data-pip-guide=group-members]', '[data-pip-guide=group-add-expense]', '[data-pip-guide=group-settlement]'],
    reports: ['[data-pip-guide=reports-period]', '[data-pip-guide=reports-total]', '[data-pip-guide=reports-category]'],
  };
  const targetRef = useRef<HTMLElement | null>(null);
  const findTarget = () => Array.from(document.querySelectorAll<HTMLElement>(targetSelectors[kind][index]))
    .find(element => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden' && getComputedStyle(element).display !== 'none');

  const positionGuide = () => {
    const dialog = dialogRef.current;
    const target = findTarget() ?? null;
    if (!dialog) return;
    targetRef.current?.classList.remove('pip-guide__target');
    targetRef.current = target;
    if (!target) {
      dialog.style.visibility = 'hidden';
      // A missing target can be caused by a breakpoint transition or a delayed
      // render. Keep the guide alive until the user explicitly closes it.
      return;
    }
    target.classList.add('pip-guide__target');
    const rect = target.getBoundingClientRect();
    const card = dialog.querySelector<HTMLElement>('.pip-guide__card');
    if (!card) return;
    const width = Math.min(360, window.innerWidth - 24);
    const height = card.offsetHeight || 190;
    const placement = calculateGuidePlacement(rect, { width, height }, { width: window.innerWidth, height: window.innerHeight }, window.innerWidth <= 600);
    dialog.style.left = placement.left + 'px';
    dialog.style.top = placement.top + 'px';
    dialog.style.width = placement.width + 'px';
    dialog.style.margin = '0';
    dialog.style.visibility = 'visible';
  };

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    // The guide is positioned over the current page and must not make the page inert.
    // showModal() disables document scrolling until the guide closes.
    dialog.show();
    const target = findTarget();
    target?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    let attempts = 0;
    let retryTimer: number | undefined;
    const positionWhenReady = () => {
      if (findTarget() || attempts >= 20) {
        positionGuide();
        return;
      }
      attempts += 1;
      retryTimer = window.setTimeout(positionWhenReady, 50);
    };
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(positionWhenReady); });
    window.addEventListener('resize', positionGuide);
    window.addEventListener('scroll', positionGuide, true);
    return () => {
      cancelAnimationFrame(frame); if (retryTimer !== undefined) window.clearTimeout(retryTimer); window.removeEventListener('resize', positionGuide); window.removeEventListener('scroll', positionGuide, true);
      targetRef.current?.classList.remove('pip-guide__target'); targetRef.current = null;
      if (dialog.open) dialog.close();
    };
  }, [kind, index]);

  return (
    <dialog ref={dialogRef} className="pip-guide__dialog" aria-labelledby={titleId} aria-describedby={descriptionId}
      onCancel={event => { event.preventDefault(); onClose(); }}>
      <section className="pip-guide__card">
        <div className="pip-guide__mascot"><PipCoverageArt scene="support" /></div>
        <p className="pip-guide__progress">{index + 1} / {copy[kind].length}</p>
        <h2 id={titleId}>{title}</h2>
        <p id={descriptionId}>{description}</p>
        <div className="pip-guide__actions">
          <button type="button" onClick={onClose}>{copy.skip}</button>
          {index > 0 && <button type="button" aria-label={copy.back} onClick={() => setIndex(index - 1)}><ArrowLeft size={18} aria-hidden="true" /></button>}
          <button className="pip-guide__next" type="button" onClick={isLast ? onClose : () => setIndex(index + 1)}>
            {isLast ? copy.done : copy.next}{!isLast && <ArrowRight size={17} aria-hidden="true" />}
          </button>
        </div>
      </section>
    </dialog>
  );
}
