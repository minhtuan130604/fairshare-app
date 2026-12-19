import { useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useLocale } from '../../hooks/useLocale';
import { supabase } from '../../lib/supabase';
import { captureIdentitySession } from '../../lib/accountIdentity';
import { bounded } from '../../store/saveQueue';
import { PipCoverageArt } from '../ui/PipCoverageArt';
import { guideCopy, type GuideKind } from './pipGuideCopy';
import { claimWithGuideEligibility, guideEligibilityIsCurrent, guideEligibilityScope } from './guideEligibility';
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
type GuideClaim = { request: Promise<boolean>; presentation: Promise<boolean>; delivered: boolean; denied: boolean };
const guideClaims = new Map<GuideKind, GuideClaim>();
let guideScope = '';

export function FirstSignInGuide({ kind, sessionId }: { kind: GuideKind; sessionId?: string }) {
  const [markDelivered, setMarkDelivered] = useState<(() => void) | null>(null);

  useLayoutEffect(() => {
    const session = captureIdentitySession();
    const client = supabase;
    if (!session.owner || !client || typeof HTMLDialogElement.prototype.show !== 'function') return;
    const scope = guideEligibilityScope(session.owner, session.epoch, sessionId);
    if (guideScope !== scope) {
      guideClaims.clear();
      guideScope = scope;
    }
    let entry = guideClaims.get(kind);
    if (!entry) {
      let show!: (eligible: boolean) => void;
      const presentation = new Promise<boolean>(resolve => { show = resolve; });
      const current = () => session.current() && guideScope === scope && guideEligibilityIsCurrent(scope, sessionId);
      const request = Promise.resolve().then(() => claimWithGuideEligibility(
        scope, sessionId, kind, current, () => show(true), async () => {
          if (!current()) return false;
          const { data, error } = await bounded(client.rpc('fairshare_claim_first_sign_in_bill_guide', { p_kind: kind }));
          if (error || typeof data !== 'boolean') throw error || new Error('Invalid guide claim');
          return data;
        },
      ));
      const created: GuideClaim = { request, presentation, delivered: false, denied: false };
      guideClaims.set(kind, created);
      void request.then(claimed => {
        created.denied = !claimed;
        show(claimed);
      }, () => {
        created.denied = true;
        show(false);
        if (guideClaims.get(kind) === created) guideClaims.delete(kind);
      });
      entry = created;
    }
    const claim = entry;
    let active = true;
    void claim.presentation.then(claimed => {
      if (!claimed || !active || !session.current() || claim.delivered || claim.denied || guideScope !== scope) return;
      setMarkDelivered(() => () => { claim.delivered = true; });
    }, () => {});
    const closeDenied = () => {
      if (active && session.current() && guideScope === scope) setMarkDelivered(null);
    };
    void claim.request.then(claimed => { if (!claimed) closeDenied(); }, closeDenied);
    return () => { active = false; };
  }, [kind, sessionId]);

  return markDelivered ? <PipGuide kind={kind} onPresented={markDelivered}
    onClose={() => { markDelivered(); setMarkDelivered(null); }} /> : null;
}

function PipGuide({ kind, onClose, onPresented }: { kind: GuideKind; onClose: () => void; onPresented: () => void }) {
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
    onPresented();
  };

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    // The guide is positioned over the current page and must not make the page inert.
    // showModal() disables document scrolling until the guide closes.
    dialog.style.visibility = 'hidden';
    dialog.show();
    // Position in this layout pass when the destination is already rendered.
    // Watch only while waiting for a visible marker (e.g. a lazy reports page).
    const present = () => {
      const target = findTarget();
      if (!target) return;
      observer.disconnect();
      target.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'nearest' });
      positionGuide();
    };
    const observer = new MutationObserver(present);
    const observe = () => observer.observe(document.body, { childList: true, subtree: true, attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'aria-hidden'] });
    const reposition = () => {
      if (findTarget()) observer.disconnect();
      else observe();
      positionGuide();
    };
    observe();
    present();
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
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
