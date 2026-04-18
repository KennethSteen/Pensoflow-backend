const getUdbetalingForYear = require("./udbetalingsflow");

const MIN_YEARS = 10;
const MAX_YEARS = 30;
const MIN_ANNUAL_PAYOUT = 10000;
const END_AGE = 95;

const ATP_ANNUAL = 20000;
const SINGLE_BUNDFRADRAG = 99200;
const COUPLE_BUNDFRADRAG = 198800;

function getRatepensioner(profile) {
  const list = profile.pensions.ratepensioner || [];
  return Array.isArray(list) ? list : [];
}

function cloneProfile(profile) {
  return JSON.parse(JSON.stringify(profile));
}

function computeRateCapitals(ratepensioner) {
  return ratepensioner.map(r => {
    const annual = r.annualPayoutBeforeTax || 0;
    const years = r.years || 0;
    return annual * years;
  });
}

function applySchedulesToRatepensioner(cloned, schedules) {
  const ratepensioner = getRatepensioner(cloned);

  if (!ratepensioner.length) return;

  for (let i = 0; i < ratepensioner.length; i++) {
    const r = ratepensioner[i];
    const sched = schedules[i];

    if (!sched || sched.capital <= 0 || sched.years <= 0) {
      r.annualPayoutBeforeTax = 0;
      r.years = 0;
      r.startAge = 999;
      continue;
    }

    const annual = sched.capital / sched.years;

    if (annual < MIN_ANNUAL_PAYOUT) {
      r.annualPayoutBeforeTax = 0;
      r.years = 0;
      r.startAge = 999;
    } else {
      r.annualPayoutBeforeTax = annual;
      r.years = sched.years;
      r.startAge = sched.startAge;
    }
  }
}

function simulateProfile(profile, schedules, options = {}) {
  const allowContributions = options.allowContributions ?? true;

  const cloned = cloneProfile(profile);
  cloned.allowContributions = allowContributions;

  const fpAge = Math.round(cloned.person.folkepensionsAlder);

  const ratepensioner = getRatepensioner(cloned);
  const capitals = computeRateCapitals(ratepensioner);
  const totalCapital = capitals.reduce((s, c) => s + c, 0);

  if (totalCapital <= 0 || ratepensioner.length === 0) {
    cloned.pensions.ratepensioner = [];
  } else {
    const pua = fpAge - 3;
    const latestEndAge = pua + 30;

    const validSchedules = schedules.map((sched, i) => {
      const cap = capitals[i] || 0;

      if (!sched || cap <= 0) {
        return { capital: 0, years: 0, startAge: 999 };
      }

      const years = sched.years;
      const startAge = sched.startAge;
      const endAge = startAge + years - 1;

      const invalid =
        years < MIN_YEARS ||
        years > MAX_YEARS ||
        endAge > latestEndAge;

      if (invalid) {
        return { capital: 0, years: 0, startAge: 999 };
      }

      return {
        capital: cap,
        years,
        startAge
      };
    });

    applySchedulesToRatepensioner(cloned, validSchedules);
  }

  let yearState = {
    aldersopsparing: cloned.pensions.aldersopsparing.balance || 0,
    frieMidler: cloned.pensions.frieMidler.balance || 0
  };

  const years = [];
  let totalAbsDiff = 0;
  let totalPensionstillægNetto = 0;

  for (let age = fpAge; age <= END_AGE; age++) {
    const result = getUdbetalingForYear(cloned, yearState, {
      currentAge: age
    });

    years.push(result);
    totalAbsDiff += Math.abs(result.diffAnnualNet);
    totalPensionstillægNetto += result.components.pensionstillægNetto || 0;

    yearState = {
      aldersopsparing: result.remainingAldersopsparing,
      frieMidler: result.remainingFrieMidler
    };
  }

  const rate1Sched = schedules[0] || { startAge: 999, years: 0 };
  const rate2Sched = schedules[1] || { startAge: 999, years: 0 };

  return {
    years,
    totalAbsDiff,
    totalPensionstillægNetto,
    rate1StartAge: rate1Sched.startAge,
    rate1Years: rate1Sched.years,
    rate2StartAge: rate2Sched.startAge,
    rate2Years: rate2Sched.years
  };
}

function optimize(profile) {
  const fpAge = Math.round(profile.person.folkepensionsAlder);
  const ratepensioner = getRatepensioner(profile);

  if (!ratepensioner.length) {
    const baseline = simulateProfile(profile, [], {
      allowContributions: false
    });

    return {
      profile,
      best: baseline,
      baseline,
      pensionstillægGain: 0
    };
  }

  const capitals = computeRateCapitals(ratepensioner);
  const cap1 = capitals[0] || 0;
  const cap2 = capitals[1] || 0;

  if (cap1 <= 0 && cap2 <= 0) {
    const baseline = simulateProfile(profile, [], {
      allowContributions: false
    });

    return {
      profile,
      best: baseline,
      baseline,
      pensionstillægGain: 0
    };
  }

  const baselineSchedules = [];

  if (cap1 > 0) {
    const years1 = ratepensioner[0].years || 20;
    baselineSchedules[0] = {
      capital: cap1,
      years: years1,
      startAge: fpAge
    };
  }

  if (cap2 > 0) {
    const years2 = ratepensioner[1] ? (ratepensioner[1].years || 20) : 20;
    baselineSchedules[1] = {
      capital: cap2,
      years: years2,
      startAge: fpAge
    };
  }

  const baseline = simulateProfile(profile, baselineSchedules, {
    allowContributions: false
  });

  let best = null;

  const startAgeMin = fpAge;
  const startAgeMax = fpAge + 20;

  const yearsMin = MIN_YEARS;
  const yearsMax = MAX_YEARS;

  for (let s1 = startAgeMin; s1 <= startAgeMax; s1++) {
    for (let y1 = yearsMin; y1 <= yearsMax; y1++) {
      for (let s2 = startAgeMin; s2 <= startAgeMax; s2++) {
        for (let y2 = yearsMin; y2 <= yearsMax; y2++) {
          const schedules = [];

          if (cap1 > 0) {
            schedules[0] = {
              capital: cap1,
              startAge: s1,
              years: y1
            };
          }

          if (cap2 > 0) {
            schedules[1] = {
              capital: cap2,
              startAge: s2,
              years: y2
            };
          }

          const sim = simulateProfile(profile, schedules, {
            allowContributions: true
          });

          if (!best) {
            best = sim;
            continue;
          }

          if (sim.totalAbsDiff < best.totalAbsDiff - 1) {
            best = sim;
            continue;
          }

          if (Math.abs(sim.totalAbsDiff - best.totalAbsDiff) <= 1) {
            const simContribution = sim.years.reduce(
              (s, y) => s + (y.components.contributionNetto || 0),
              0
            );
            const bestContribution = best.years.reduce(
              (s, y) => s + (y.components.contributionNetto || 0),
              0
            );

            if (simContribution < bestContribution) {
              best = sim;
              continue;
            }

            if (simContribution === bestContribution) {
              const simStartSum =
                (sim.rate1StartAge || 0) + (sim.rate2StartAge || 0);
              const bestStartSum =
                (best.rate1StartAge || 0) + (best.rate2StartAge || 0);

              if (simStartSum > bestStartSum) {
                best = sim;
                continue;
              }

              if (simStartSum === bestStartSum) {
                const simYearsSum =
                  (sim.rate1Years || 0) + (sim.rate2Years || 0);
                const bestYearsSum =
                  (best.rate1Years || 0) + (best.rate2Years || 0);

                if (simYearsSum < bestYearsSum) {
                  best = sim;
                  continue;
                }
              }
            }
          }
        }
      }
    }
  }

  const pensionstillægGain =
    best.totalPensionstillægNetto - baseline.totalPensionstillægNetto;

  return {
    profile,
    best,
    baseline,
    pensionstillægGain
  };
}

module.exports = optimize;
