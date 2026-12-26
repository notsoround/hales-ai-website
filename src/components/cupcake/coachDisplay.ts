import { guides, picture, type Guide } from './onboarding/model';

// Public art and labels only. The account voice service independently resolves
// the verified intake at call start. No client-supplied voice ID is sent.
export const coachDisplay = {
  roxy: { art: 'portrait', voice: 'Clara' },
  knox: { art: 'matthieu', voice: 'Elliot' },
  jade: { art: 'jade', voice: 'Layla' },
  miles: { art: 'miles', voice: 'Kai' },
  belle: { art: 'belle', voice: 'Savannah' },
  sam: { art: 'sam', voice: 'Godfrey' },
  sunny: { art: 'sunny', voice: 'Emma' },
} as const satisfies Record<Guide[0], { art: string; voice: string }>;

export type CoachPicker = { guide?: Guide; busy: boolean; open: () => void };
export type PublicArt = typeof coachDisplay[Guide[0]]['art'] | 'mascot';

export function coachArt(guide: Guide, portrait: boolean): PublicArt {
  return guide[0] === 'roxy' && !portrait ? 'mascot' : coachDisplay[guide[0]].art;
}

// Device launches carry a public, allowlisted artwork hint. Never load a prior
// user's name, preference cache or account to draw an unauthenticated screen.
export function launchGuide(search: string) {
  const query = new URLSearchParams(search);
  const brand = query.get('assistant');
  const art = query.get('art');
  if (brand === 'matthieu') return guides.find(([id]) => id === 'knox');
  if (brand !== 'cupcake' || art === 'mascot') return;
  // Play 0.1.2 predates the art hint. Its default launcher is the portrait.
  return guides.find(([id]) => id !== 'knox' && coachDisplay[id].art === (art ?? 'portrait'));
}

export function coachImage(guide: Guide, portrait: boolean) {
  return coachArt(guide, portrait) === 'mascot' ? undefined : picture(guide[0]);
}
