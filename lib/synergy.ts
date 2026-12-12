/**
 * Mixture synergy / antagonism for fixed-ratio designs.
 *
 * Each single agent and the mixture are described by the median-effect equation
 * (Chou & Talalay 1984): fa / (1 - fa) = (D / Dm)^m, fitted by least squares on
 * log10(fa / (1 - fa)) versus log10(D). Two reference models are evaluated:
 *
 *  - Loewe additivity: combination index CI = sum_i (p_i * Dmix) / Dx_i at effect level fa,
 *    where Dmix is the total mixture dose giving fa and Dx_i is the dose of agent i alone
 *    giving the same fa. CI < 1 synergy, CI = 1 additivity, CI > 1 antagonism.
 *  - Bliss independence: expected effect 1 - prod_i (1 - fa_i(p_i * D)). The excess over Bliss
 *    is observed - expected; positive values mean more effect than independent action predicts.
 *
 * Uncertainty comes from a stratified (agent x dose) bootstrap of the replicate observations.
 */

export type SynergyPoint = { dose: number; fa: number };

export type MedianEffectFit = {
  /** Slope of the median-effect plot (Hill-type coefficient). */
  m: number;
  /** log10 of the median-effect dose (Dm, the dose giving fa = 0.5). */
  logDm: number;
  dm: number;
  /** Pearson correlation of the linearised median-effect plot. */
  r: number;
  /** Observations used in the fit. */
  n: number;
  minDose: number;
  maxDose: number;
};

export type SynergyAgent = { name: string; share: number; points: SynergyPoint[] };

export type SynergyInput = {
  agents: SynergyAgent[];
  mixture: { name: string; points: SynergyPoint[] };
};

export type SynergyOptions = {
  iterations?: number;
  seed?: number;
  faGrid?: number[];
};

export type CiRow = {
  fa: number;
  ci: number;
  lo: number;
  hi: number;
  /** Mixture dose giving fa, and the single-agent doses giving fa (same order as agents). */
  mixtureDose: number;
  agentDoses: number[];
  /** True when any of these doses lies outside the range actually tested for that arm. */
  extrapolated: boolean;
};

export type BlissRow = {
  dose: number;
  n: number;
  observed: number;
  expected: number;
  delta: number;
  lo: number;
  hi: number;
};

export type SynergyResult = {
  agents: Array<{ name: string; share: number; fit: MedianEffectFit | null; excluded: number }>;
  mixture: { name: string; fit: MedianEffectFit | null; excluded: number };
  ci: CiRow[];
  bliss: BlissRow[];
  iterations: number;
  usableIterations: number;
};

export const DEFAULT_FA_GRID = Array.from({ length: 19 }, (_, index) =>
  Number(((index + 1) * 0.05).toFixed(2)),
);

export function fitMedianEffect(points: SynergyPoint[]): MedianEffectFit | null {
  const usable = points.filter(
    (point) =>
      Number.isFinite(point.dose) &&
      Number.isFinite(point.fa) &&
      point.dose > 0 &&
      point.fa > 0 &&
      point.fa < 1,
  );
  if (usable.length < 3 || new Set(usable.map((point) => point.dose)).size < 2) return null;
  const xs = usable.map((point) => Math.log10(point.dose));
  const ys = usable.map((point) => Math.log10(point.fa / (1 - point.fa)));
  const n = usable.length;
  const meanX = xs.reduce((sum, value) => sum + value, 0) / n;
  const meanY = ys.reduce((sum, value) => sum + value, 0) / n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let index = 0; index < n; index += 1) {
    sxx += (xs[index] - meanX) ** 2;
    sxy += (xs[index] - meanX) * (ys[index] - meanY);
    syy += (ys[index] - meanY) ** 2;
  }
  if (sxx <= 0) return null;
  const m = sxy / sxx;
  if (!(m > 0)) return null;
  const intercept = meanY - m * meanX;
  const logDm = -intercept / m;
  const doses = usable.map((point) => point.dose);
  return {
    m,
    logDm,
    dm: 10 ** logDm,
    r: syy > 0 ? sxy / Math.sqrt(sxx * syy) : Number.NaN,
    n,
    minDose: Math.min(...doses),
    maxDose: Math.max(...doses),
  };
}

export function faAtDose(fit: MedianEffectFit, dose: number) {
  if (!(dose > 0)) return 0;
  return 1 / (1 + (fit.dm / dose) ** fit.m);
}

export function doseAtFa(fit: MedianEffectFit, fa: number) {
  return fit.dm * (fa / (1 - fa)) ** (1 / fit.m);
}

/** Normalises positive shares so that they sum to one; agents with a zero share are dropped. */
export function normalisedShares(shares: number[]) {
  const total = shares.reduce((sum, share) => sum + (share > 0 ? share : 0), 0);
  return shares.map((share) => (share > 0 && total > 0 ? share / total : 0));
}

export function combinationIndex(
  agentFits: MedianEffectFit[],
  shares: number[],
  mixtureFit: MedianEffectFit,
  fa: number,
) {
  const mixtureDose = doseAtFa(mixtureFit, fa);
  let ci = 0;
  agentFits.forEach((fit, index) => {
    if (shares[index] > 0) ci += (shares[index] * mixtureDose) / doseAtFa(fit, fa);
  });
  return ci;
}

export function blissExpected(agentFits: MedianEffectFit[], shares: number[], totalDose: number) {
  let unaffected = 1;
  agentFits.forEach((fit, index) => {
    if (shares[index] > 0) unaffected *= 1 - faAtDose(fit, shares[index] * totalDose);
  });
  return 1 - unaffected;
}

export function interpretCombinationIndex(ci: number) {
  if (!Number.isFinite(ci)) return "not estimable";
  if (ci < 0.1) return "very strong synergism";
  if (ci < 0.3) return "strong synergism";
  if (ci < 0.7) return "synergism";
  if (ci < 0.85) return "moderate synergism";
  if (ci < 0.9) return "slight synergism";
  if (ci <= 1.1) return "nearly additive";
  if (ci <= 1.2) return "slight antagonism";
  if (ci <= 1.45) return "moderate antagonism";
  if (ci <= 3.3) return "antagonism";
  if (ci <= 10) return "strong antagonism";
  return "very strong antagonism";
}

function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function percentile(sorted: number[], probability: number) {
  if (!sorted.length) return Number.NaN;
  const position = (sorted.length - 1) * probability;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

function groupByDose(points: SynergyPoint[]) {
  const groups = new Map<number, SynergyPoint[]>();
  points.forEach((point) => {
    if (!Number.isFinite(point.dose) || !Number.isFinite(point.fa) || !(point.dose > 0)) return;
    groups.set(point.dose, [...(groups.get(point.dose) ?? []), point]);
  });
  return groups;
}

function resample(groups: Map<number, SynergyPoint[]>, random: () => number) {
  const out: SynergyPoint[] = [];
  groups.forEach((members) => {
    for (let index = 0; index < members.length; index += 1) {
      out.push(members[Math.floor(random() * members.length)]);
    }
  });
  return out;
}

function meanFa(points: SynergyPoint[]) {
  return points.reduce((sum, point) => sum + point.fa, 0) / points.length;
}

function countExcluded(points: SynergyPoint[]) {
  return points.filter(
    (point) =>
      Number.isFinite(point.dose) &&
      point.dose > 0 &&
      Number.isFinite(point.fa) &&
      !(point.fa > 0 && point.fa < 1),
  ).length;
}

export function analyzeSynergy(
  input: SynergyInput,
  options: SynergyOptions = {},
): SynergyResult | { error: string } {
  const iterations = options.iterations ?? 1000;
  const faGrid = options.faGrid ?? DEFAULT_FA_GRID;
  const activeAgents = input.agents.filter((agent) => agent.share > 0);
  if (activeAgents.length < 2) return { error: "At least two single agents with a share above 0 are required." };
  const shares = normalisedShares(activeAgents.map((agent) => agent.share));
  const agentFits = activeAgents.map((agent) => fitMedianEffect(agent.points));
  const mixtureFit = fitMedianEffect(input.mixture.points);
  const describe = () => ({
    agents: activeAgents.map((agent, index) => ({
      name: agent.name,
      share: shares[index],
      fit: agentFits[index],
      excluded: countExcluded(agent.points),
    })),
    mixture: {
      name: input.mixture.name,
      fit: mixtureFit,
      excluded: countExcluded(input.mixture.points),
    },
  });
  const failed = [
    ...activeAgents.filter((_, index) => !agentFits[index]).map((agent) => agent.name),
    ...(mixtureFit ? [] : [input.mixture.name]),
  ];
  if (failed.length) {
    return {
      error: `A median-effect curve could not be fitted for: ${failed.join(", ")}. Each needs at least 3 observations at 2 or more doses with a partial effect (0 < effect < 1) that increases with dose.`,
    };
  }
  const fits = agentFits as MedianEffectFit[];
  const mixFit = mixtureFit as MedianEffectFit;

  const mixtureGroups = groupByDose(input.mixture.points);
  const mixtureDoses = [...mixtureGroups.keys()].sort((a, b) => a - b);

  const point = describe();
  const ciPoint = faGrid.map((fa) => {
    const agentDoses = fits.map((fit) => doseAtFa(fit, fa));
    const mixtureDose = doseAtFa(mixFit, fa);
    const extrapolated =
      mixtureDose < mixFit.minDose ||
      mixtureDose > mixFit.maxDose ||
      fits.some((fit, index) => agentDoses[index] < fit.minDose || agentDoses[index] > fit.maxDose);
    return {
      fa,
      ci: combinationIndex(fits, shares, mixFit, fa),
      mixtureDose,
      agentDoses,
      extrapolated,
    };
  });
  const blissPoint = mixtureDoses.map((dose) => {
    const members = mixtureGroups.get(dose) as SynergyPoint[];
    const observed = meanFa(members);
    const expected = blissExpected(fits, shares, dose);
    return { dose, n: members.length, observed, expected, delta: observed - expected };
  });

  const agentGroups = activeAgents.map((agent) => groupByDose(agent.points));
  const random = mulberry32(options.seed ?? 20260101);
  const ciDraws: number[][] = faGrid.map(() => []);
  const blissDraws: number[][] = mixtureDoses.map(() => []);
  let usable = 0;
  for (let iteration = 0; iteration < iterations; iteration += 1) {
    const bootAgentFits = agentGroups.map((groups) => fitMedianEffect(resample(groups, random)));
    const bootMixtureSample = new Map<number, SynergyPoint[]>();
    mixtureDoses.forEach((dose) => {
      bootMixtureSample.set(dose, resample(new Map([[dose, mixtureGroups.get(dose) as SynergyPoint[]]]), random));
    });
    const bootMixtureFit = fitMedianEffect([...bootMixtureSample.values()].flat());
    if (bootAgentFits.some((fit) => !fit) || !bootMixtureFit) continue;
    usable += 1;
    const bootFits = bootAgentFits as MedianEffectFit[];
    faGrid.forEach((fa, index) => {
      const ci = combinationIndex(bootFits, shares, bootMixtureFit, fa);
      if (Number.isFinite(ci)) ciDraws[index].push(ci);
    });
    mixtureDoses.forEach((dose, index) => {
      const observed = meanFa(bootMixtureSample.get(dose) as SynergyPoint[]);
      blissDraws[index].push(observed - blissExpected(bootFits, shares, dose));
    });
  }

  const ci: CiRow[] = ciPoint.map((row, index) => {
    const sorted = [...ciDraws[index]].sort((a, b) => a - b);
    return { ...row, lo: percentile(sorted, 0.025), hi: percentile(sorted, 0.975) };
  });
  const bliss: BlissRow[] = blissPoint.map((row, index) => {
    const sorted = [...blissDraws[index]].sort((a, b) => a - b);
    return { ...row, lo: percentile(sorted, 0.025), hi: percentile(sorted, 0.975) };
  });
  return { ...point, ci, bliss, iterations, usableIterations: usable };
}

export type InteractionStatus = "synergy" | "antagonism" | "additive" | "unknown";

/** Synergy or antagonism is called only when the bootstrap interval excludes CI = 1. */
export function interactionStatus(
  row: { ci: number; lo: number; hi: number } | undefined,
): InteractionStatus {
  if (!row || !Number.isFinite(row.ci)) return "unknown";
  if (Number.isFinite(row.hi) && row.hi < 1) return "synergy";
  if (Number.isFinite(row.lo) && row.lo > 1) return "antagonism";
  return "additive";
}

export function nearestCiRow(result: SynergyResult, fa: number): CiRow {
  return result.ci.reduce((best, candidate) =>
    Math.abs(candidate.fa - fa) < Math.abs(best.fa - fa) ? candidate : best,
  );
}

export type MixtureInteraction = {
  name: string;
  metals: string[];
  status: InteractionStatus;
  ci: number;
};

export type InteractionAttribution = {
  antagonistic: string[];
  synergistic: string[];
  additive: string[];
  /** Metals present in every antagonistic mixture. */
  common: string[];
  /** Common metals that appear in no mixture that is not antagonistic. */
  exclusive: string[];
  metals: Array<{
    metal: string;
    mixtures: number;
    antagonistic: number;
    synergistic: number;
    meanLogCi: number;
  }>;
};

/**
 * Looks across several mixtures for the metals that the antagonistic (or synergistic) ones have
 * in common. This is an inference from which combinations were tested, not a causal estimate.
 */
export function attributeInteraction(items: MixtureInteraction[]): InteractionAttribution {
  const known = items.filter((item) => item.status !== "unknown");
  const names = (status: InteractionStatus) =>
    known.filter((item) => item.status === status).map((item) => item.name);
  const antagonistic = known.filter((item) => item.status === "antagonism");
  const others = known.filter((item) => item.status !== "antagonism");
  const allMetals = [...new Set(known.flatMap((item) => item.metals))];
  const common = antagonistic.length
    ? allMetals.filter((metal) => antagonistic.every((item) => item.metals.includes(metal)))
    : [];
  const exclusive = common.filter((metal) => !others.some((item) => item.metals.includes(metal)));
  return {
    antagonistic: names("antagonism"),
    synergistic: names("synergy"),
    additive: names("additive"),
    common,
    exclusive,
    metals: allMetals.map((metal) => {
      const containing = known.filter((item) => item.metals.includes(metal));
      const logs = containing.map((item) => Math.log10(item.ci)).filter(Number.isFinite);
      return {
        metal,
        mixtures: containing.length,
        antagonistic: containing.filter((item) => item.status === "antagonism").length,
        synergistic: containing.filter((item) => item.status === "synergy").length,
        meanLogCi: logs.length ? logs.reduce((sum, value) => sum + value, 0) / logs.length : Number.NaN,
      };
    }),
  };
}
