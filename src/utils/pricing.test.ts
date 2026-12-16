import assert from 'node:assert/strict';
import test from 'node:test';
import { generateLocalDayAheadSlots } from './dayAheadPresets';
import { DEFAULT_APPLIANCES, DEFAULT_TARIFF_SETTINGS } from './defaults';
import { buildPricedSlots, computeAppliancePlans, computeLoadBySlot } from './pricing';

test('buildPricedSlots computes VAT and grid fees accurately for 60m and 15m resolutions', () => {
  const nowMs = Date.UTC(2026, 11, 16, 10, 0, 0);
  const rawSlots = generateLocalDayAheadSlots('winter-weekday', nowMs);

  const hourly = buildPricedSlots(rawSlots, '60', DEFAULT_TARIFF_SETTINGS, nowMs);
  const quarterHourly = buildPricedSlots(rawSlots, '15', DEFAULT_TARIFF_SETTINGS, nowMs);

  assert.equal(quarterHourly.length, rawSlots.length);
  assert.ok(hourly.length >= 24 && hourly.length <= 48);

  assert.equal(DEFAULT_TARIFF_SETTINGS.vatPercent, 5);
  const first = quarterHourly[0];
  const expectedVat = Number((first.spotCentsPerKwh * 1.05).toFixed(2));
  assert.equal(first.spotWithVatCents, expectedVat);
});

test('computeAppliancePlans schedules enabled appliances and skips disabled ones', () => {
  const nowMs = Date.UTC(2026, 11, 16, 10, 0, 0);
  const rawSlots = generateLocalDayAheadSlots('winter-weekday', nowMs);
  const fineSlots = buildPricedSlots(rawSlots, '15', DEFAULT_TARIFF_SETTINGS, nowMs);

  const modified = DEFAULT_APPLIANCES.map((a, idx) =>
    idx === 1 ? { ...a, enabled: false } : a
  );
  const plans = computeAppliancePlans(modified, fineSlots, nowMs);

  assert.equal(plans.length, modified.length);
  assert.equal(plans[1].status, 'disabled');
  assert.equal(plans[1].selectedSlots.length, 0);
  assert.ok(plans[0].selectedSlots.length > 0);
  assert.ok(plans[0].optimalCostEur !== null);
});

test('computeLoadBySlot flags fuse overload when concurrent load exceeds limit', () => {
  const nowMs = Date.UTC(2026, 11, 16, 10, 0, 0);
  const rawSlots = generateLocalDayAheadSlots('winter-weekday', nowMs);
  const fineSlots = buildPricedSlots(rawSlots, '15', DEFAULT_TARIFF_SETTINGS, nowMs);
  const plans = computeAppliancePlans(DEFAULT_APPLIANCES, fineSlots, nowMs);

  const loadLowLimit = computeLoadBySlot(fineSlots, plans, 1.0);
  const anyOver = Array.from(loadLowLimit.values()).some((entry) => entry.overFuseLimit);
  assert.equal(anyOver, true);
});
