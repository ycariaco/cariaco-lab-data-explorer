/**
 * Small synthetic example datasets, one per plot type. They are generated with a fixed seed so
 * the same numbers appear every time. All values are invented for demonstration.
 */

export type PlotExample = { name: string; description: string; text: string };

function rng(seed: number) {
  let state = seed >>> 0;
  const uniform = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = (mean = 0, sd = 1) =>
    mean + sd * Math.sqrt(-2 * Math.log(uniform() + 1e-12)) * Math.cos(2 * Math.PI * uniform());
  return { uniform, normal };
}

const round = (value: number, digits = 3) => String(Number(value.toFixed(digits)));
const table = (header: string[], rows: Array<Array<string | number>>) =>
  [header.join("\t"), ...rows.map((row) => row.join("\t"))].join("\n");
const hill = (dose: number, midpoint: number, slope: number) =>
  1 / (1 + (midpoint / dose) ** slope);

function columnsExample(): PlotExample {
  const { normal } = rng(11);
  const rows: Array<Array<string | number>> = [];
  [
    ["Control", 100, 6],
    ["Cd 5 µM", 84, 7],
    ["Cd 20 µM", 58, 8],
    ["Cd 80 µM", 27, 6],
  ].forEach(([group, mean, sd]) => {
    for (let index = 0; index < 8; index += 1) {
      rows.push([group, round(normal(mean as number, sd as number), 1)]);
    }
  });
  return {
    name: "Cell viability after cadmium",
    description: "Four exposure groups, 8 wells each (viability, % of control).",
    text: table(["group", "viability"], rows),
  };
}

function groupedExample(): PlotExample {
  const { normal } = rng(12);
  const rows: Array<Array<string | number>> = [];
  [
    ["WT", "Vehicle", 100],
    ["WT", "Cd", 62],
    ["KO", "Vehicle", 98],
    ["KO", "Cd", 38],
  ].forEach(([genotype, treatment, mean]) => {
    for (let index = 0; index < 6; index += 1) {
      rows.push([genotype, treatment, round(normal(mean as number, 7), 1)]);
    }
  });
  return {
    name: "Genotype × treatment",
    description: "Two factors (genotype and treatment), 6 replicates per cell.",
    text: table(["genotype", "treatment", "viability"], rows),
  };
}

function distributionExample(): PlotExample {
  const { normal, uniform } = rng(13);
  const rows: Array<Array<string | number>> = [];
  [
    ["Medium", 0, 1],
    ["Zn", 0.4, 1],
    ["Cu", 0.9, 1],
    ["Zn + Cu", 1.4, 1.2],
  ].forEach(([group, shift, spread]) => {
    for (let index = 0; index < 24; index += 1) {
      const skew = uniform() < 0.1 ? 2.5 : 0;
      rows.push([group, round(Math.exp(normal(shift as number, 0.35 * (spread as number)) + skew * 0.2) * 10, 2)]);
    }
  });
  return {
    name: "ROS signal per cell group",
    description: "Four right-skewed distributions, 24 cells each; good for box and violin plots.",
    text: table(["group", "ros_signal"], rows),
  };
}

function pairedExample(): PlotExample {
  const { normal } = rng(14);
  const rows: Array<Array<string | number>> = [];
  for (let subject = 1; subject <= 10; subject += 1) {
    const baseline = normal(50, 8);
    rows.push([`S${String(subject).padStart(2, "0")}`, "Before", round(baseline, 1)]);
    rows.push([`S${String(subject).padStart(2, "0")}`, "After", round(baseline - 9 + normal(0, 4), 1)]);
  }
  return {
    name: "Before and after exposure",
    description: "10 subjects measured twice; repeated-measures (paired) design.",
    text: table(["subject", "condition", "value"], rows),
  };
}

function xyExample(): PlotExample {
  const { normal, uniform } = rng(15);
  const rows: Array<Array<string | number>> = [];
  ["HepG2", "HEK293"].forEach((line, lineIndex) => {
    for (let index = 0; index < 18; index += 1) {
      const cadmium = uniform() * 40;
      rows.push([line, round(cadmium, 2), round(2 + (0.12 + lineIndex * 0.06) * cadmium + normal(0, 0.9), 2)]);
    }
  });
  return {
    name: "Metallothionein vs cadmium",
    description: "Two cell lines; a roughly linear relationship for correlation and regression.",
    text: table(["cell_line", "cadmium_uM", "metallothionein"], rows),
  };
}

function doseExample(): PlotExample {
  const { normal } = rng(16);
  const rows: Array<Array<string | number>> = [];
  const doses = [0.1, 0.3, 1, 3, 10, 30, 100, 300];
  [
    ["Compound A", 6, 1.4],
    ["Compound B", 40, 1.1],
  ].forEach(([compound, midpoint, slope]) => {
    doses.forEach((dose) => {
      for (let index = 0; index < 3; index += 1) {
        const response = 100 * (1 - 0.95 * hill(dose, midpoint as number, slope as number)) + normal(0, 3);
        rows.push([compound, dose, round(response, 1)]);
      }
    });
  });
  return {
    name: "Two-compound dose–response",
    description: "8 doses in triplicate for two compounds; four-parameter logistic fits.",
    text: table(["compound", "dose_uM", "viability"], rows),
  };
}

function synergyMixedExample(): PlotExample {
  const { normal } = rng(20);
  const rows: Array<Array<string | number>> = [];
  const doses = [1, 2, 5, 10, 20, 40, 80, 160, 320];
  [
    ["Cd", 25, 1.5],
    ["Pb", 40, 1.3],
    ["Cd+Pb", 22, 0.8],
  ].forEach(([arm, midpoint, slope]) => {
    doses.forEach((dose) => {
      for (let index = 0; index < 3; index += 1) {
        const affected = Math.min(0.99, Math.max(0.01, hill(dose, midpoint as number, slope as number) + normal(0, 0.03)));
        rows.push([arm, dose, round((1 - affected) * 100, 2)]);
      }
    });
  });
  return {
    name: "Cd + Pb: synergy and antagonism",
    description:
      "Same design, but the mixture curve is shallower: synergistic at low effect levels (CI below 1), antagonistic at high ones (CI above 1).",
    text: table(["arm", "dose_uM", "viability"], rows),
  };
}

function synergyThreeMetalExample(): PlotExample {
  const { normal } = rng(31);
  const rows: Array<Array<string | number>> = [];
  const doses = [1, 2, 5, 10, 20, 40, 80, 160, 320];
  [
    ["Cd", 25, 1.5],
    ["Pb", 40, 1.3],
    ["As", 15, 1.2],
    ["Cd+Pb", 18, 1.4],
    ["Cd+As", 45, 1.2],
    ["Pb+As", 55, 1.1],
    ["Cd+Pb+As", 60, 1.1],
  ].forEach(([arm, midpoint, slope]) => {
    doses.forEach((dose) => {
      for (let index = 0; index < 3; index += 1) {
        const affected = Math.min(0.99, Math.max(0.01, hill(dose, midpoint as number, slope as number) + normal(0, 0.03)));
        rows.push([arm, dose, round((1 - affected) * 100, 2)]);
      }
    });
  });
  return {
    name: "Cd, Pb and As: which metal drives antagonism",
    description:
      "Three metals alone plus every equal-ratio mixture (mixture dose = total dose). Cd+Pb is synergistic; every mixture containing As is antagonistic, so the panel points to As.",
    text: table(["arm", "dose_uM", "viability"], rows),
  };
}

function multivariateExample(): PlotExample {
  const { normal } = rng(18);
  const rows: Array<Array<string | number>> = [];
  const profiles: Array<[string, number[]]> = [
    ["Control", [1, 0.8, 0.9, 0.2, 1]],
    ["Cd", [3.2, 0.9, 1, 0.3, 3.5]],
    ["Cd + Zn", [2.1, 2.3, 1.1, 0.3, 2.2]],
  ];
  profiles.forEach(([group, means]) => {
    for (let index = 1; index <= 10; index += 1) {
      const profile = means.map((mean) => round(normal(mean, 0.25 * Math.max(mean, 0.6)), 3));
      rows.push([`${String(group).replace(/\s|\+/g, "")}_${String(index).padStart(2, "0")}`, group, ...profile]);
    }
  });
  return {
    name: "Metal-response profile",
    description: "30 samples in 3 exposure groups with 5 measured variables.",
    text: table(["sample_id", "group", "Cd_uptake", "Zn_uptake", "Cu_uptake", "MT_expression", "ROS"], rows),
  };
}

function setsExample(): PlotExample {
  const memberships: Record<string, string[]> = {
    "Cd response": ["MT1A", "MT2A", "HMOX1", "HSPA1A", "SLC30A1", "GCLM", "NQO1", "FTH1", "SQSTM1", "DDIT3"],
    "Zn response": ["MT1A", "MT2A", "SLC30A1", "SLC39A10", "KLF4", "ZNF1", "GCLM"],
    "Oxidative stress": ["HMOX1", "NQO1", "GCLM", "SQSTM1", "FTH1", "TXNRD1", "SOD2", "DDIT3"],
  };
  const rows: Array<Array<string | number>> = [];
  Object.entries(memberships).forEach(([set, genes]) => {
    genes.forEach((gene, index) => rows.push([gene, set, round(1.5 + ((index * 7) % 10) / 3, 2)]));
  });
  return {
    name: "Gene overlap between responses",
    description: "One row per gene and set it belongs to; gives Venn and UpSet intersections.",
    text: table(["gene", "gene_set", "fold_change"], rows),
  };
}

function volcanoExample(): PlotExample {
  const { normal, uniform } = rng(19);
  const rows: Array<Array<string | number>> = [];
  for (let index = 1; index <= 250; index += 1) {
    const regulated = uniform() < 0.18;
    const effect = regulated ? normal(uniform() < 0.5 ? 1.6 : -1.6, 0.6) : normal(0, 0.35);
    const se = 0.15 + uniform() * 0.25;
    const z = Math.abs(effect) / se;
    const p = Math.min(1, Math.max(1e-12, Math.exp(-0.717 * z - 0.416 * z * z)));
    rows.push([`Gene${String(index).padStart(3, "0")}`, round(effect, 3), p.toExponential(3)]);
  }
  return {
    name: "Differential expression",
    description: "250 genes with log2 fold change and p-value from an upstream test.",
    text: table(["gene", "log2_fold_change", "p_value"], rows),
  };
}

let cache: Record<string, PlotExample[]> | null = null;

export function plotExamples(plotType: string): PlotExample[] {
  if (!cache) {
    const multivariate = multivariateExample();
    cache = {
      columns: [columnsExample()],
      grouped: [groupedExample()],
      distribution: [distributionExample()],
      paired: [pairedExample()],
      xy: [xyExample()],
      dose: [doseExample()],
      synergy: [synergyMixedExample(), synergyThreeMetalExample()],
      pca: [multivariate],
      heatmap: [multivariate],
      sets: [setsExample()],
      volcano: [volcanoExample()],
    };
  }
  return cache[plotType] ?? [];
}
