const SINGLE_FULL_TILLAEG = 8729 * 12;
const COUPLE_FULL_TILLAEG_PER_PERSON = 4467 * 12;

const SINGLE_BUNDFRADRAG = 99200;
const COUPLE_BUNDFRADRAG = 198800;

const SINGLE_MODREGNING = 0.309;
const COUPLE_MODREGNING = 0.32;

const FOLKEPENSION_GRUND_BELOEB = {
  single: 7544 * 12,
  couple: 7544 * 12
};

const ATP_ANNUAL = 20000;

const TAX_FP_GRUND = 0.14;
const TAX_PENSION_37 = 0.37;

const MAX_RATE_CONTRIBUTION = 68700;

function calculatePensionTillaeg(civilStatus, pensionsIndkomst) {
  const isSingle = civilStatus === "single";

  const full = isSingle
    ? SINGLE_FULL_TILLAEG
    : COUPLE_FULL_TILLAEG_PER_PERSON * 2;

  const bund = isSingle ? SINGLE_BUNDFRADRAG : COUPLE_BUNDFRADRAG;
  const mod = isSingle ? SINGLE_MODREGNING : COUPLE_MODREGNING;

  if (pensionsIndkomst <= bund) return full;

  const overskud = pensionsIndkomst - bund;
  const reduktion = overskud * mod;
  return Math.max(0, full - reduktion);
}

function getBundfradrag(civilStatus) {
  return civilStatus === "single" ? SINGLE_BUNDFRADRAG : COUPLE_BUNDFRADRAG;
}

function getRatepensioner(profile) {
  const list = profile.pensions.ratepensioner || [];
  return Array.isArray(list) ? list : [];
}

function getUdbetalingForYear(profile, yearState, options = {}) {
  const { currentAge } = options;
  const civilStatus = profile.person.civilStatus || "single";
  const fpAge = profile.person.folkepensionsAlder;

  const allowContributions = profile.allowContributions ?? true;

  const desiredMonthlyNet = profile.person.desiredMonthlyNet;
  const desiredAnnualNet = desiredMonthlyNet * 12;

  let annualNet = 0;

  // Folkepension
  let fpBrutto = 0;
  let fpNetto = 0;

  if (currentAge >= fpAge) {
    fpBrutto = FOLKEPENSION_GRUND_BELOEB[civilStatus];
    fpNetto = fpBrutto * (1 - TAX_FP_GRUND);
    annualNet += fpNetto;
  }

  // Livrente
  let livrenteBrutto = 0;
  let livrenteNetto = 0;

  if (currentAge >= fpAge) {
    livrenteBrutto = profile.pensions.livrente.annualPayoutBeforeTax || 0;
    livrenteNetto = livrenteBrutto * (1 - TAX_PENSION_37);
    annualNet += livrenteNetto;
  }

  // ATP
  let atpBrutto = 0;
  let atpNetto = 0;

  if (currentAge >= fpAge) {
    atpBrutto = ATP_ANNUAL;
    atpNetto = atpBrutto * (1 - TAX_PENSION_37);
    annualNet += atpNetto;
  }

  // Ratepensioner (1 og 2)
  const ratepensioner = getRatepensioner(profile);

  let rate1Brutto = 0;
  let rate2Brutto = 0;
  let otherRateBrutto = 0;

  for (let i = 0; i < ratepensioner.length; i++) {
    const r = ratepensioner[i];
    const annual = r.annualPayoutBeforeTax || 0;
    const startAge = r.startAge;
    const years = r.years || 0;
    const endAge = startAge + years - 1;

    const active =
      annual > 0 &&
      currentAge >= startAge &&
      currentAge <= endAge;

    if (active) {
      if (i === 0) {
        rate1Brutto += annual;
      } else if (i === 1) {
        rate2Brutto += annual;
      } else {
        otherRateBrutto += annual;
      }
    }
  }

  const rateBrutto = rate1Brutto + rate2Brutto + otherRateBrutto;

  let rate1Netto = 0;
  let rate2Netto = 0;
  let rateNetto = 0;

  if (rateBrutto > 0) {
    const factor = 1 - TAX_PENSION_37;
    rate1Netto = rate1Brutto * factor;
    rate2Netto = rate2Brutto * factor;
    rateNetto = rateBrutto * factor;
    annualNet += rateNetto;
  }

  // Brutto pensionsindkomst før indskud
  const pensionsIndkomstBruttoBase = livrenteBrutto + atpBrutto + rateBrutto;

  const bund = getBundfradrag(civilStatus);

  const midlerFindes =
    (yearState.frieMidler || 0) + (yearState.aldersopsparing || 0) > 0;

  const modregningFindes = pensionsIndkomstBruttoBase > bund;

  let contributionNetto = 0;

  if (
    allowContributions &&
    currentAge >= fpAge &&
    midlerFindes &&
    modregningFindes
  ) {
    const maxFromBalances =
      (yearState.frieMidler || 0) + (yearState.aldersopsparing || 0);

    const maxDerGiverMening =
      pensionsIndkomstBruttoBase - bund > 0
        ? pensionsIndkomstBruttoBase - bund
        : 0;

    const potential = Math.min(
      MAX_RATE_CONTRIBUTION,
      maxFromBalances,
      maxDerGiverMening
    );

    if (potential > 0) {
      let remaining = potential;

      if (yearState.frieMidler > 0) {
        const fromFrie = Math.min(remaining, yearState.frieMidler);
        yearState.frieMidler -= fromFrie;
        remaining -= fromFrie;
      }

      if (remaining > 0 && yearState.aldersopsparing > 0) {
        const fromAlders = Math.min(remaining, yearState.aldersopsparing);
        yearState.aldersopsparing -= fromAlders;
        remaining -= fromAlders;
      }

      contributionNetto = potential;
    }
  }

  let pensionsIndkomstTilModregning =
    livrenteBrutto + atpBrutto + rateBrutto - contributionNetto;

  if (pensionsIndkomstTilModregning < 0) pensionsIndkomstTilModregning = 0;

  let pensionstillægBrutto = 0;
  let pensionstillægNetto = 0;

  if (currentAge >= fpAge) {
    pensionstillægBrutto = calculatePensionTillaeg(
      civilStatus,
      pensionsIndkomstTilModregning
    );
    pensionstillægNetto = pensionstillægBrutto * (1 - TAX_PENSION_37);
    annualNet += pensionstillægNetto;
  }

  let frieNetto = 0;
  let remainingAnnualNeed = Math.max(0, desiredAnnualNet - annualNet);

  if (yearState.frieMidler > 0 && remainingAnnualNeed > 0) {
    const payout = Math.min(remainingAnnualNeed, yearState.frieMidler);
    frieNetto = payout;
    annualNet += frieNetto;
    yearState.frieMidler -= payout;
    remainingAnnualNeed = Math.max(0, desiredAnnualNet - annualNet);
  }

  let aldersNetto = 0;

  if (yearState.aldersopsparing > 0 && remainingAnnualNeed > 0) {
    const payout = Math.min(remainingAnnualNeed, yearState.aldersopsparing);
    aldersNetto = payout;
    annualNet += aldersNetto;
    yearState.aldersopsparing -= payout;
  }

  return {
    age: currentAge,
    annualNet,
    desiredAnnualNet,
    diffAnnualNet: annualNet - desiredAnnualNet,
    monthlyNet: annualNet / 12,
    desiredMonthlyNet,
    diffMonthlyNet: annualNet / 12 - desiredMonthlyNet,
    components: {
      fpNetto,
      pensionstillægNetto,
      livrenteNetto,
      atpNetto,
      rateNetto,
      rate1Netto,
      rate2Netto,
      frieNetto,
      aldersNetto,
      contributionNetto
    },
    remainingAldersopsparing: yearState.aldersopsparing,
    remainingFrieMidler: yearState.frieMidler
  };
}

module.exports = getUdbetalingForYear;
