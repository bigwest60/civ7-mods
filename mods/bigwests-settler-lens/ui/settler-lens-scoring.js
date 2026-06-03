(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.BigWestsSettlerLensScoring = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const CATEGORY_WEIGHTS = Object.freeze({
    land: 20,
    food: 22,
    production: 14,
    resources: 18,
    water: 10,
    terrain: 8,
    overlap: 8
  });

  function clamp100(value) {
    return Math.max(0, Math.min(100, Math.round(value)));
  }

  function clamp01(value) {
    return Math.max(0, Math.min(1, value));
  }

  function amount(yields, yieldType) {
    return Number(yields?.[yieldType] || 0);
  }

  function resourceValue(resource) {
    const classType = String(resource?.classType || "").toUpperCase();
    if (classType.includes("LUXURY") || classType.includes("STRATEGIC") || classType.includes("TREASURE")) return 8;
    if (classType.includes("BONUS")) return 4;
    if (classType) return 5;
    return 3;
  }

  function visibleResourceCount(site) {
    return (site.firstRing?.resources?.length || 0) + (site.outerRing?.resources?.length || 0);
  }

  function weightedYield(site, yieldType) {
    return amount(site.firstRing?.yields, yieldType) + amount(site.outerRing?.yields, yieldType) * 0.5;
  }

  function rateValue(value, bands) {
    for (const band of bands) {
      if (value >= band.min) return band.score;
    }
    return 0;
  }

  function landCapacity(site) {
    const landTiles = Number(site.landTiles ?? Math.max(0, (site.visibleTiles || 0) - (site.waterTiles || 0)));
    const waterTiles = Number(site.waterTiles || 0);
    const blockedCenter = Boolean(site.center?.invalid || site.center?.water || site.center?.mountain || site.center?.impassable || site.center?.resource || site.center?.ownedByOther);
    let score = 100;
    let cap = 100;

    if (blockedCenter) {
      score = 0;
      cap = 0;
    } else if (landTiles < 8) {
      score = 15;
      cap = 45;
    } else if (landTiles < 12) {
      score = 32;
      cap = 60;
    } else if (landTiles < 16) {
      score = 52;
      cap = 74;
    } else if (landTiles < 20) {
      score = 68;
      cap = 90;
    } else if (landTiles < 22) {
      score = 80;
    } else if (landTiles < 26) {
      score = 90;
    }

    return {
      landTiles,
      waterTiles,
      score,
      cap,
      blockedCenter
    };
  }

  function foodScore(site) {
    const value = weightedYield(site, "YIELD_FOOD");
    const score = rateValue(value, [
      { min: 12, score: 100 },
      { min: 9, score: 84 },
      { min: 7, score: 64 },
      { min: 6, score: 52 },
      { min: 4, score: 34 },
      { min: 2, score: 16 }
    ]);
    const firstRing = amount(site.firstRing?.yields, "YIELD_FOOD");
    return {
      score: clamp100(score),
      value,
      firstRing,
      detail: `${firstRing} first-ring, ${value.toFixed(1)} weighted`
    };
  }

  function productionScore(site) {
    const value = weightedYield(site, "YIELD_PRODUCTION");
    const score = rateValue(value, [
      { min: 10, score: 100 },
      { min: 7, score: 82 },
      { min: 5, score: 58 },
      { min: 3, score: 36 },
      { min: 1.5, score: 16 }
    ]);
    const firstRing = amount(site.firstRing?.yields, "YIELD_PRODUCTION");
    return {
      score: clamp100(score),
      value,
      firstRing,
      detail: `${firstRing} first-ring, ${value.toFixed(1)} weighted`
    };
  }

  function resourceScore(site) {
    const firstRing = site.firstRing?.resources || [];
    const outerRing = site.outerRing?.resources || [];
    const visibleRaw = firstRing.reduce((total, resource) => total + resourceValue(resource), 0)
      + outerRing.reduce((total, resource) => total + resourceValue(resource) * 0.65, 0);
    const score = clamp100(Math.round(Math.min(24, visibleRaw) / 24 * 100));
    return {
      score,
      visibleRaw,
      count: visibleResourceCount(site),
      detail: `${visibleResourceCount(site)} visible resource${visibleResourceCount(site) === 1 ? "" : "s"}`
    };
  }

  function waterAccess(site) {
    if (site.center?.river || site.center?.freshWater || site.center?.oasis) {
      return {
        score: 100,
        cap: 100,
        detail: "Fresh water, river, or oasis evidence",
        strength: "Strong fresh water/river evidence"
      };
    }
    if (site.center?.coastal || site.center?.lake) {
      return {
        score: 90,
        cap: 100,
        detail: "Coastal or lake access",
        strength: "Coastal/lake settlement access"
      };
    }
    if ((site.firstRing?.waterTiles || 0) > 0) {
      return {
        score: 72,
        cap: 100,
        detail: "Water visible in the first ring",
        strength: "Nearby water evidence"
      };
    }
    if ((site.outerRing?.waterTiles || 0) > 0) {
      return {
        score: 45,
        cap: 100,
        detail: "Water visible in the outer radius"
      };
    }
    return {
      score: 12,
      cap: 79,
      detail: "No water evidence visible",
      warning: "No water/coast/river evidence visible"
    };
  }

  function terrainScore(site) {
    const weightedHills = (site.firstRing?.hillTiles || 0) + Math.round((site.outerRing?.hillTiles || 0) * 0.5) + Math.round((site.firstRing?.roughTiles || 0) * 0.25) + Math.round((site.outerRing?.roughTiles || 0) * 0.125);
    const score = clamp100(Math.round((Math.min(4, weightedHills) / 4) * 100));
    return {
      score,
      candidates: weightedHills,
      detail: `${weightedHills} weighted hill/rough candidates`
    };
  }

  function overlapPenalty(site) {
    const overlapTiles = Number(site.overlapTiles || 0);
    const visibleTiles = Number(site.visibleTiles || 0);
    const ratio = visibleTiles ? overlapTiles / visibleTiles : 0;

    if (site.center?.overlapped) {
      return {
        score: 0,
        cap: 0,
        ratio,
        overlapTiles,
        warning: "The center overlaps an existing settlement radius"
      };
    }

    if (ratio >= 0.5 || overlapTiles >= 18) {
      return {
        score: 20,
        cap: 55,
        ratio,
        overlapTiles,
        warning: `Overlap pressure: ${overlapTiles} overlapping visible tiles`
      };
    }

    if (ratio >= 0.3 || overlapTiles >= 10) {
      return {
        score: 40,
        cap: 75,
        ratio,
        overlapTiles,
        warning: `Overlap pressure: ${overlapTiles} overlapping visible tiles`
      };
    }

    if (ratio >= 0.2 || overlapTiles >= 6) {
      return {
        score: 60,
        cap: 85,
        ratio,
        overlapTiles,
        warning: `Overlap pressure: ${overlapTiles} overlapping visible tiles`
      };
    }

    if (ratio >= 0.1 || overlapTiles >= 3) {
      return {
        score: 80,
        cap: 100,
        ratio,
        overlapTiles
      };
    }

    return {
      score: 100,
      cap: 100,
      ratio,
      overlapTiles
    };
  }

  function confidence(site) {
    const hiddenRatio = site.totalTiles ? site.hiddenTiles / site.totalTiles : 0;
    const clampedHidden = clamp01(hiddenRatio);
    const visibleRatio = 1 - clampedHidden;
    const score = clamp100(Math.round(visibleRatio * 100));
    const factor = 0.65 + 0.35 * visibleRatio;

    if (clampedHidden > 0.5) {
      return {
        label: "Low",
        score,
        cap: 64,
        ratio: clampedHidden,
        hiddenTiles: site.hiddenTiles || 0,
        totalTiles: site.totalTiles || 0,
        factor: clamp100(factor * 100) / 100
      };
    }

    if (clampedHidden > 0.25) {
      return {
        label: "Medium",
        score,
        cap: 82,
        ratio: clampedHidden,
        hiddenTiles: site.hiddenTiles || 0,
        totalTiles: site.totalTiles || 0,
        factor: clamp100(factor * 100) / 100
      };
    }

    return {
      label: "High",
      score,
      cap: 100,
      ratio: clampedHidden,
      hiddenTiles: site.hiddenTiles || 0,
      totalTiles: site.totalTiles || 0,
      factor: clamp100(factor * 100) / 100
    };
  }

  function ratingFor(score) {
    if (score >= 80) return "Strong Site";
    if (score >= 60) return "Good Site";
    if (score >= 40) return "Mixed Site";
    return "Weak Site";
  }

  function scoreToneFor(score) {
    if (score >= 80) return "strong";
    if (score >= 60) return "good";
    if (score >= 40) return "mixed";
    return "weak";
  }

  function impactTone(score, penalty = false) {
    if (penalty) return score >= 100 ? "positive" : "negative";
    if (score >= 70) return "positive";
    if (score < 50) return "negative";
    return "neutral";
  }

  function addBreakdown(breakdown, label, score, detail, weight, tone) {
    breakdown.push({ label, points: clamp100(score), detail, weight, tone });
  }

  function addCapBreakdown(breakdown, label, cap, detail) {
    if (cap < 100) {
      breakdown.push({ label, points: 0, cap, detail });
    }
  }

  function scoreSite(site) {
    const strengths = [];
    const warnings = [];
    const breakdown = [];

    const capacity = landCapacity(site);
    const food = foodScore(site);
    const production = productionScore(site);
    const resources = resourceScore(site);
    const water = waterAccess(site);
    const terrain = terrainScore(site);
    const overlap = overlapPenalty(site);
    const conf = confidence(site);

    const weightedPotential =
      capacity.score * (CATEGORY_WEIGHTS.land / 100) +
      food.score * (CATEGORY_WEIGHTS.food / 100) +
      production.score * (CATEGORY_WEIGHTS.production / 100) +
      resources.score * (CATEGORY_WEIGHTS.resources / 100) +
      water.score * (CATEGORY_WEIGHTS.water / 100) +
      terrain.score * (CATEGORY_WEIGHTS.terrain / 100) +
      overlap.score * (CATEGORY_WEIGHTS.overlap / 100);

    const potentialScore = clamp100(weightedPotential);
    const hardCap = Math.min(capacity.cap, overlap.cap, water.cap, conf.cap);
    const visibleScore = clamp100(Math.min(potentialScore, hardCap));
    const score = clamp100(Math.round(visibleScore * conf.factor));

    if (site.center?.invalid || site.center?.water || site.center?.mountain || site.center?.impassable || site.center?.resource || site.center?.ownedByOther) warnings.push("Center tile appears invalid for founding");
    else if (capacity.landTiles < 8) warnings.push(`Only ${capacity.landTiles} land tiles; severe growth and placement constraint`);
    else if (capacity.landTiles < 12) warnings.push(`Only ${capacity.landTiles} land tiles; cramped settlement radius`);
    else if (capacity.landTiles < 16) warnings.push(`Limited land capacity: ${capacity.landTiles} land tiles`);
    else if (capacity.score >= 80) strengths.push(`Strong land capacity: ${capacity.landTiles} land tiles`);

    if (food.score >= 70) strengths.push(`Strong first ring food: ${food.firstRing}`);
    else if (food.score >= 35) strengths.push(`Usable early food: ${food.firstRing}`);
    else if (food.score <= 16) warnings.push(`Low early food: ${food.firstRing}`);

    if (production.score >= 65) strengths.push(`Strong first ring production: ${production.firstRing}`);
    else if (production.score >= 30) strengths.push(`Usable early production: ${production.firstRing}`);
    else if (production.score <= 16) warnings.push(`Low early production: ${production.firstRing}`);

    if (resources.score >= 67) strengths.push("High-value resources nearby");
    else if (resources.score > 0) strengths.push("Some visible resources nearby");

    if (water.strength) strengths.push(water.strength);
    if (water.warning) warnings.push(water.warning);

    if (terrain.score >= 75) strengths.push("Good hill/rough terrain potential");

    if (overlap.warning && overlap.score < 100) warnings.push(overlap.warning);
    if (overlap.score === 100 && overlap.overlapTiles === 0) strengths.push("Low overlap with known settlements");

    if (conf.label === "Low") warnings.push("Low confidence: much of the radius is hidden");
    else if (conf.label === "Medium") warnings.push("Medium confidence: some radius tiles are hidden");

    if (!strengths.length) strengths.push("No major strengths visible yet");
    if (!warnings.length) warnings.push("No major warnings from visible data");

    addBreakdown(breakdown, "Land capacity", capacity.score, `${capacity.landTiles} land, ${capacity.waterTiles} water`, CATEGORY_WEIGHTS.land, impactTone(capacity.score));
    addCapBreakdown(breakdown, "Land capacity cap", capacity.cap, `max ${capacity.cap} with ${capacity.landTiles} land tiles`);

    addBreakdown(breakdown, "Early food", food.score, food.detail, CATEGORY_WEIGHTS.food, impactTone(food.score));
    addBreakdown(breakdown, "Early production", production.score, production.detail, CATEGORY_WEIGHTS.production, impactTone(production.score));

    addBreakdown(breakdown, "Resources", resources.score, `${resources.count} visible resource${resources.count === 1 ? "" : "s"}`, CATEGORY_WEIGHTS.resources, impactTone(resources.score));

    addBreakdown(breakdown, "Water access", water.score, water.detail, CATEGORY_WEIGHTS.water, impactTone(water.score));
    addCapBreakdown(breakdown, "Water access cap", water.cap, `max ${water.cap}; ${water.detail}`);

    addBreakdown(breakdown, "Terrain potential", terrain.score, terrain.detail, CATEGORY_WEIGHTS.terrain, impactTone(terrain.score));

    addBreakdown(breakdown, "Overlap", overlap.score, `${overlap.overlapTiles} overlapping visible tiles`, CATEGORY_WEIGHTS.overlap, impactTone(overlap.score, true));
    addCapBreakdown(breakdown, "Overlap cap", overlap.cap, `max ${overlap.cap} with ${overlap.overlapTiles} overlaps`);

    addBreakdown(breakdown, "Confidence", conf.score, `${conf.hiddenTiles || 0} hidden tiles`, null, impactTone(conf.score, true));
    addCapBreakdown(breakdown, "Confidence cap", conf.cap, `max ${conf.cap}; ${conf.hiddenTiles || 0} hidden of ${conf.totalTiles || 0} radius tiles`);

    return {
      score,
      visibleScore,
      rating: ratingFor(score),
      scoreTone: scoreToneFor(score),
      confidence: conf.label,
      strengths,
      warnings,
      breakdown,
      summary: `${ratingFor(score)} (${score}); potential ${visibleScore}; ${conf.label} confidence; ${capacity.landTiles} land; ${capacity.waterTiles} water; ${amount(site.firstRing?.yields, "YIELD_FOOD")} first-ring food; ${amount(site.firstRing?.yields, "YIELD_PRODUCTION")} first-ring production; ${visibleResourceCount(site)} resources`
    };
  }

  return { scoreSite };
});
