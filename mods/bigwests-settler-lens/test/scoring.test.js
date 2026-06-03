const test = require("node:test");
const assert = require("node:assert/strict");

const { scoreSite } = require("../ui/settler-lens-scoring.js");

test("returns score tones for verdict color coding", () => {
  const strong = scoreSite({
    center: { water: false, coastal: true, river: true, invalid: false, overlapped: false },
    visibleTiles: 37,
    landTiles: 28,
    waterTiles: 9,
    hiddenTiles: 0,
    totalTiles: 37,
    overlapTiles: 0,
    firstRing: {
      yields: { YIELD_FOOD: 10, YIELD_PRODUCTION: 8 },
      resources: [{ classType: "RESOURCECLASS_LUXURY" }],
      waterTiles: 2,
      hillTiles: 4
    },
    outerRing: {
      yields: { YIELD_FOOD: 14, YIELD_PRODUCTION: 12 },
      resources: [{ classType: "RESOURCECLASS_STRATEGIC" }],
      waterTiles: 3,
      hillTiles: 4
    }
  });
  const good = scoreSite({
    center: { water: false, coastal: true, river: false, invalid: false, overlapped: false },
    visibleTiles: 35,
    landTiles: 14,
    waterTiles: 21,
    hiddenTiles: 2,
    totalTiles: 37,
    overlapTiles: 0,
    firstRing: { yields: { YIELD_FOOD: 12, YIELD_PRODUCTION: 5 }, resources: [{ classType: "RESOURCECLASS_LUXURY" }], waterTiles: 4, hillTiles: 2 },
    outerRing: { yields: { YIELD_FOOD: 31, YIELD_PRODUCTION: 6 }, resources: [{ classType: "RESOURCECLASS_BONUS" }], waterTiles: 17, hillTiles: 2 }
  });
  const mixed = scoreSite({
    center: { water: false, coastal: false, river: false, invalid: false, overlapped: false },
    visibleTiles: 28,
    landTiles: 18,
    waterTiles: 10,
    hiddenTiles: 9,
    totalTiles: 37,
    overlapTiles: 3,
    firstRing: { yields: { YIELD_FOOD: 4, YIELD_PRODUCTION: 3 }, resources: [], waterTiles: 0, hillTiles: 1 },
    outerRing: { yields: { YIELD_FOOD: 4, YIELD_PRODUCTION: 4 }, resources: [], waterTiles: 2, hillTiles: 1 }
  });
  const weak = scoreSite({
    center: { water: false, coastal: false, river: false, invalid: true, overlapped: false },
    visibleTiles: 37,
    landTiles: 30,
    waterTiles: 7,
    hiddenTiles: 0,
    totalTiles: 37,
    overlapTiles: 0,
    firstRing: { yields: { YIELD_FOOD: 10, YIELD_PRODUCTION: 10 }, resources: [{ classType: "RESOURCECLASS_LUXURY" }], waterTiles: 1, hillTiles: 4 },
    outerRing: { yields: { YIELD_FOOD: 14, YIELD_PRODUCTION: 14 }, resources: [{ classType: "RESOURCECLASS_STRATEGIC" }], waterTiles: 2, hillTiles: 4 }
  });

  assert.equal(strong.scoreTone, "strong");
  assert.equal(good.scoreTone, "good");
  assert.equal(mixed.scoreTone, "mixed");
  assert.equal(weak.scoreTone, "weak");
});

test("caps limited-land sites below strong even when early yields look excellent", () => {
  const result = scoreSite({
    center: { water: false, coastal: true, river: false, invalid: false, overlapped: false },
    visibleTiles: 35,
    landTiles: 14,
    waterTiles: 21,
    hiddenTiles: 2,
    totalTiles: 37,
    overlapTiles: 0,
    firstRing: {
      yields: { YIELD_FOOD: 12, YIELD_PRODUCTION: 5 },
      resources: [{ classType: "RESOURCECLASS_LUXURY" }],
      waterTiles: 4,
      hillTiles: 2,
      roughTiles: 0
    },
    outerRing: {
      yields: { YIELD_FOOD: 31, YIELD_PRODUCTION: 6 },
      resources: [
        { classType: "RESOURCECLASS_BONUS" },
        { classType: "RESOURCECLASS_BONUS" },
        { classType: "RESOURCECLASS_BONUS" },
        { classType: "RESOURCECLASS_BONUS" }
      ],
      waterTiles: 17,
      hillTiles: 2,
      roughTiles: 0
    }
  });

  assert.equal(result.rating, "Good Site");
  assert.ok(result.score <= 74, `limited land should cap score below strong, got ${result.score}`);
  assert.ok(result.breakdown.some((item) => item.label === "Land capacity cap" && item.detail.includes("max 74")));
  assert.ok(result.warnings.some((line) => line.includes("Limited land capacity")));
});

test("caps low-confidence sites below strong even when visible data is excellent", () => {
  const result = scoreSite({
    center: { water: false, coastal: false, river: true, invalid: false, overlapped: false },
    visibleTiles: 13,
    landTiles: 12,
    waterTiles: 1,
    hiddenTiles: 24,
    totalTiles: 37,
    overlapTiles: 0,
    firstRing: {
      yields: { YIELD_FOOD: 12, YIELD_PRODUCTION: 10 },
      resources: [
        { classType: "RESOURCECLASS_LUXURY" },
        { classType: "RESOURCECLASS_STRATEGIC" }
      ],
      waterTiles: 1,
      hillTiles: 4,
      roughTiles: 0
    },
    outerRing: {
      yields: { YIELD_FOOD: 20, YIELD_PRODUCTION: 18 },
      resources: [
        { classType: "RESOURCECLASS_BONUS" },
        { classType: "RESOURCECLASS_BONUS" }
      ],
      waterTiles: 0,
      hillTiles: 5,
      roughTiles: 0
    }
  });

  assert.equal(result.confidence, "Low");
  assert.notEqual(result.rating, "Strong Site");
  assert.ok(result.score <= 64, `low confidence should cap score, got ${result.score}`);
  assert.ok(result.breakdown.some((item) => item.label === "Confidence cap" && item.detail.includes("max 64")));
});

test("caps no-water sites below strong despite strong yields and resources", () => {
  const result = scoreSite({
    center: { water: false, coastal: false, river: false, invalid: false, overlapped: false },
    visibleTiles: 37,
    landTiles: 37,
    waterTiles: 0,
    hiddenTiles: 0,
    totalTiles: 37,
    overlapTiles: 0,
    firstRing: {
      yields: { YIELD_FOOD: 11, YIELD_PRODUCTION: 10 },
      resources: [
        { classType: "RESOURCECLASS_LUXURY" },
        { classType: "RESOURCECLASS_STRATEGIC" }
      ],
      waterTiles: 0,
      hillTiles: 4,
      roughTiles: 0
    },
    outerRing: {
      yields: { YIELD_FOOD: 18, YIELD_PRODUCTION: 18 },
      resources: [
        { classType: "RESOURCECLASS_BONUS" },
        { classType: "RESOURCECLASS_BONUS" }
      ],
      waterTiles: 0,
      hillTiles: 6,
      roughTiles: 0
    }
  });

  assert.equal(result.rating, "Good Site");
  assert.ok(result.score <= 79, `no-water sites should stay below strong, got ${result.score}`);
  assert.ok(result.breakdown.some((item) => item.label === "Water access cap" && item.detail.includes("max 79")));
  assert.ok(result.warnings.some((line) => line.includes("No water/coast/river evidence")));
});

test("scores early workable rings, resource value, overlap, and confidence with a breakdown", () => {
  const result = scoreSite({
    center: { water: false, coastal: true, river: true, invalid: false },
    visibleTiles: 30,
    landTiles: 24,
    waterTiles: 6,
    hiddenTiles: 6,
    totalTiles: 37,
    overlapTiles: 2,
    firstRing: {
      yields: { YIELD_FOOD: 8, YIELD_PRODUCTION: 7 },
      resources: [
        { classType: "RESOURCECLASS_LUXURY" },
        { classType: "RESOURCECLASS_BONUS" }
      ],
      waterTiles: 2,
      hillTiles: 3,
      roughTiles: 1
    },
    outerRing: {
      yields: { YIELD_FOOD: 8, YIELD_PRODUCTION: 5 },
      resources: [{ classType: "RESOURCECLASS_STRATEGIC" }],
      waterTiles: 1,
      hillTiles: 3,
      roughTiles: 2
    }
  });

  assert.equal(result.rating, "Strong Site");
  assert.equal(result.confidence, "High");
  assert.ok(result.score >= 80 && result.score <= 100);
  assert.ok(result.breakdown.some((item) => item.label === "Early food" && item.points > 0));
  assert.ok(result.breakdown.some((item) => item.label === "Early production" && item.points > 0));
  assert.ok(result.breakdown.some((item) => item.label === "Resources" && item.points >= 15));
  assert.ok(result.breakdown.some((item) => item.label === "Overlap" && item.points === 100 && item.tone === "positive"));
  assert.ok(result.strengths.some((line) => line.includes("first ring")));
});

test("penalizes weak centers, high overlap, and low confidence without hiding the reason", () => {
  const result = scoreSite({
    center: { water: false, coastal: false, river: false, invalid: false, overlapped: true },
    visibleTiles: 14,
    landTiles: 14,
    waterTiles: 0,
    hiddenTiles: 23,
    totalTiles: 37,
    overlapTiles: 9,
    firstRing: {
      yields: { YIELD_FOOD: 2, YIELD_PRODUCTION: 2 },
      resources: [],
      waterTiles: 0,
      hillTiles: 0,
      roughTiles: 0
    },
    outerRing: {
      yields: { YIELD_FOOD: 4, YIELD_PRODUCTION: 3 },
      resources: [],
      waterTiles: 0,
      hillTiles: 0,
      roughTiles: 0
    }
  });

  assert.equal(result.rating, "Weak Site");
  assert.equal(result.confidence, "Low");
  assert.ok(result.score < 40);
  assert.ok(result.breakdown.some((item) => item.label === "Overlap" && item.points === 0 && item.tone === "negative"));
  assert.ok(result.breakdown.some((item) => item.label === "Confidence" && item.points < 50 && item.tone === "negative"));
  assert.ok(result.warnings.some((line) => line.includes("center overlaps")));
  assert.ok(result.summary.includes("Low confidence"));
});

test("caps water-heavy sites with too few land tiles even when water yields are high", () => {
  const result = scoreSite({
    center: { water: false, coastal: true, river: false, invalid: false, overlapped: false },
    visibleTiles: 37,
    landTiles: 10,
    waterTiles: 27,
    hiddenTiles: 0,
    totalTiles: 37,
    overlapTiles: 0,
    firstRing: {
      yields: { YIELD_FOOD: 5, YIELD_PRODUCTION: 2 },
      resources: [{ classType: "RESOURCECLASS_BONUS" }],
      waterTiles: 4,
      hillTiles: 1,
      roughTiles: 0
    },
    outerRing: {
      yields: { YIELD_FOOD: 18, YIELD_PRODUCTION: 12 },
      resources: [{ classType: "RESOURCECLASS_BONUS" }],
      waterTiles: 23,
      hillTiles: 1,
      roughTiles: 0
    }
  });

  assert.ok(result.score <= 70, `expected water-heavy site to be capped, got ${result.score}`);
  assert.notEqual(result.rating, "Strong Site");
  assert.ok(result.breakdown.some((item) => item.label === "Land capacity" && item.points < 50 && item.tone === "negative"));
  assert.ok(result.warnings.some((line) => line.includes("Only 10 land tiles")));
  assert.ok(result.summary.includes("10 land"));
});

test("heavily caps blocked center tiles even when the radius looks productive", () => {
  const result = scoreSite({
    center: { mountain: true, water: false, invalid: false, overlapped: false },
    visibleTiles: 37,
    landTiles: 30,
    waterTiles: 7,
    hiddenTiles: 0,
    totalTiles: 37,
    overlapTiles: 0,
    firstRing: {
      yields: { YIELD_FOOD: 9, YIELD_PRODUCTION: 9 },
      resources: [{ classType: "RESOURCECLASS_LUXURY" }],
      waterTiles: 1,
      hillTiles: 4,
      roughTiles: 1
    },
    outerRing: {
      yields: { YIELD_FOOD: 12, YIELD_PRODUCTION: 12 },
      resources: [{ classType: "RESOURCECLASS_STRATEGIC" }],
      waterTiles: 2,
      hillTiles: 4,
      roughTiles: 2
    }
  });

  assert.equal(result.score, 0);
  assert.equal(result.rating, "Weak Site");
  assert.ok(result.warnings.some((line) => line.includes("invalid for founding")));
});

test("heavily caps resource center tiles because settlers cannot found on resources", () => {
  const result = scoreSite({
    center: { resource: true, water: false, invalid: false, overlapped: false },
    visibleTiles: 37,
    landTiles: 30,
    waterTiles: 5,
    hiddenTiles: 0,
    totalTiles: 37,
    overlapTiles: 0,
    firstRing: {
      yields: { YIELD_FOOD: 9, YIELD_PRODUCTION: 9 },
      resources: [{ classType: "RESOURCECLASS_LUXURY" }],
      waterTiles: 1,
      hillTiles: 4,
      roughTiles: 1
    },
    outerRing: {
      yields: { YIELD_FOOD: 12, YIELD_PRODUCTION: 12 },
      resources: [{ classType: "RESOURCECLASS_STRATEGIC" }],
      waterTiles: 2,
      hillTiles: 4,
      roughTiles: 2
    }
  });

  assert.equal(result.score, 0);
  assert.equal(result.rating, "Weak Site");
  assert.ok(result.warnings.some((line) => line.includes("invalid for founding")));
});

test("caps sites where many visible tiles are already used by another settlement", () => {
  const result = scoreSite({
    center: { water: false, coastal: false, river: true, invalid: false, overlapped: false },
    visibleTiles: 37,
    landTiles: 35,
    waterTiles: 2,
    hiddenTiles: 0,
    totalTiles: 37,
    overlapTiles: 12,
    firstRing: {
      yields: { YIELD_FOOD: 6, YIELD_PRODUCTION: 6 },
      resources: [
        { classType: "RESOURCECLASS_LUXURY" },
        { classType: "RESOURCECLASS_STRATEGIC" }
      ],
      waterTiles: 1,
      hillTiles: 4,
      roughTiles: 1
    },
    outerRing: {
      yields: { YIELD_FOOD: 22, YIELD_PRODUCTION: 29 },
      resources: [
        { classType: "RESOURCECLASS_BONUS" },
        { classType: "RESOURCECLASS_BONUS" },
        { classType: "RESOURCECLASS_BONUS" }
      ],
      waterTiles: 1,
      hillTiles: 8,
      roughTiles: 2
    }
  });

  assert.ok(result.score <= 75, `expected high-overlap site to be capped, got ${result.score}`);
  assert.notEqual(result.rating, "Strong Site");
  assert.ok(result.breakdown.some((item) => item.label === "Overlap" && item.points <= 40 && item.tone === "negative"));
  assert.ok(result.warnings.some((line) => line.includes("12 overlapping visible tiles")));
});

test("scores independent-power radius overlap the same as city overlap", () => {
  const result = scoreSite({
    center: { water: false, coastal: false, river: true, invalid: false, overlapped: false },
    visibleTiles: 34,
    landTiles: 29,
    waterTiles: 5,
    hiddenTiles: 3,
    totalTiles: 37,
    overlapTiles: 15,
    firstRing: {
      yields: { YIELD_FOOD: 7, YIELD_PRODUCTION: 13 },
      resources: [
        { classType: "RESOURCECLASS_LUXURY" },
        { classType: "RESOURCECLASS_STRATEGIC" }
      ],
      waterTiles: 1,
      hillTiles: 4,
      roughTiles: 1
    },
    outerRing: {
      yields: { YIELD_FOOD: 25, YIELD_PRODUCTION: 29 },
      resources: [
        { classType: "RESOURCECLASS_BONUS" },
        { classType: "RESOURCECLASS_BONUS" },
        { classType: "RESOURCECLASS_BONUS" }
      ],
      waterTiles: 4,
      hillTiles: 8,
      roughTiles: 2
    }
  });

  assert.ok(result.score <= 75, `expected independent-power overlap cap, got ${result.score}`);
  assert.notEqual(result.rating, "Strong Site");
  assert.ok(result.warnings.some((line) => line.includes("15 overlapping visible tiles")));
});
