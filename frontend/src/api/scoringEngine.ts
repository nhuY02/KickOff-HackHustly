import type { Competition } from '../types';

export function computeEntropy(probs: number[]): number {
  let h = 0;
  for (const p of probs) {
    if (p > 1e-12) {
      h -= p * Math.log2(p);
    }
  }
  return h;
}

/**
 * Exact Information Gain formula from AGENTS.md Section 7:
 * - H = -sum p * log2(p), where p is normalized scores summing to 1.
 * - P(yes | comp i is best) = 1 - epsilon if comp i requires skillCode, else epsilon.
 * - Bayesian posterior updates for both answers ("yes" and "no").
 */
export function computeInformationGain(
  candidates: { competition: Competition; score: number }[],
  skillCode: string,
  epsilon = 0.1
): number {
  if (candidates.length <= 1) return 0;

  const positiveWeights = candidates.map((c) => Math.max(c.score, 0.01));
  const totalWeight = positiveWeights.reduce((acc, w) => acc + w, 0);
  if (totalWeight <= 0) return 0;

  const prior = positiveWeights.map((w) => w / totalWeight);
  const priorEntropy = computeEntropy(prior);

  const likelihoodYes = candidates.map((c) =>
    c.competition.required_skills.includes(skillCode) ? 1 - epsilon : epsilon
  );
  const likelihoodNo = likelihoodYes.map((p) => 1 - p);

  let pYes = 0;
  for (let i = 0; i < prior.length; i++) {
    pYes += prior[i] * likelihoodYes[i];
  }
  const pNo = 1 - pYes;

  let hYes = 0;
  if (pYes > 1e-12) {
    const postYes = prior.map((p, i) => (p * likelihoodYes[i]) / pYes);
    hYes = computeEntropy(postYes);
  }

  let hNo = 0;
  if (pNo > 1e-12) {
    const postNo = prior.map((p, i) => (p * likelihoodNo[i]) / pNo);
    hNo = computeEntropy(postNo);
  }

  const expectedPosteriorEntropy = pYes * hYes + pNo * hNo;
  const gain = priorEntropy - expectedPosteriorEntropy;
  return Math.max(0, Number(gain.toFixed(4)));
}
