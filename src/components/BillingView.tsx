import { CheckCircle2, CreditCard, KeyRound, LogOut, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import type { PaidPlanTier, UserBillingAccount } from '../types';

interface BillingViewProps {
  billing: UserBillingAccount | null;
  displayName: string;
  isAdmin: boolean;
  savingBilling: boolean;
  onSelectRequestedPlan: (tier: PaidPlanTier) => Promise<void>;
  onToggleAutoRenew: (enabled: boolean) => Promise<void>;
  onUpdatePiLabel: (label: string) => Promise<void>;
  onAdminActivatePlan: (tier: PaidPlanTier) => Promise<void>;
  onSignOut: () => Promise<void>;
}

const PLAN_CATALOG: Array<{
  id: PaidPlanTier;
  name: string;
  audience: string;
  priceGbp: string;
  cadence: string;
  vatNote: string;
  limits: string[];
}> = [
  {
    id: 'weekly',
    name: 'Weekly Pass',
    audience: 'For short-term testing & holiday lets',
    priceGbp: '£2.50',
    cadence: 'every 7 days',
    vatNote: 'Incl. 20% UK VAT',
    limits: [
      '1 Raspberry Pi 400 device',
      'Up to 8 Pi IO HAT relay channels',
      'Offline 48h day-ahead scheduler',
    ],
  },
  {
    id: 'monthly',
    name: 'Monthly Home',
    audience: 'For year-round UK households',
    priceGbp: '£7.90',
    cadence: 'per month',
    vatNote: 'Incl. 20% UK VAT',
    limits: [
      '1 Raspberry Pi 400 + cloud backup',
      'Up to 8 Pi IO HAT relay channels',
      '72h offline license grace token',
    ],
  },
  {
    id: 'annual',
    name: 'Annual Pro',
    audience: 'For multi-zone homes & workshops',
    priceGbp: '£69.00',
    cadence: 'per year (save 27%)',
    vatNote: 'Incl. 20% UK VAT',
    limits: [
      'Up to 3 Raspberry Pi 400 nodes',
      'Unlimited appliances & relay schedules',
      '7-day offline license grace token',
    ],
  },
];

export function BillingView({
  billing,
  displayName,
  isAdmin,
  savingBilling,
  onSelectRequestedPlan,
  onToggleAutoRenew,
  onUpdatePiLabel,
  onAdminActivatePlan,
  onSignOut,
}: BillingViewProps) {
  const [piLabelInput, setPiLabelInput] = useState(billing?.piDeviceLabel ?? 'pi400-home');
  const [checkoutNotice, setCheckoutNotice] = useState<string | null>(null);

  const periodEndLabel = billing?.currentPeriodEnd
    ? new Date(billing.currentPeriodEnd).toLocaleDateString('en-GB', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : '—';

  const handleCheckoutPreview = async (tier: PaidPlanTier) => {
    await onSelectRequestedPlan(tier);
    setCheckoutNotice(
      `Selected ${tier} plan preference in your account. Connect a Stripe/Paddle webhook endpoint in production to authorize recurring payments automatically.`
    );
  };

  return (
    <div className="space-y-6">
      {/* Account & Entitlement Summary Strip */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="p-5 flex flex-col justify-between gap-4">
          <div>
            <span className="text-xs text-slate-500 dark:text-slate-400">Signed-In Account</span>
            <div className="mt-1.5 text-base font-semibold text-slate-900 dark:text-slate-100">
              {displayName}
            </div>
            <div className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5 break-all">
              {billing?.email ?? 'Authenticated user'}
            </div>
          </div>

          <div>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>

        <div className="p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Current Entitlement</span>
            <span className="font-mono uppercase text-[11px]">
              {billing?.subscriptionStatus ?? 'trialing'}
            </span>
          </div>
          <div className="text-2xl font-bold capitalize text-slate-900 dark:text-slate-100">
            {billing?.planTier ?? 'trial'} Plan
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            Valid until {periodEndLabel} · Auto-renew {billing?.autoRenew ? 'ON' : 'OFF'}
          </p>

          <label className="pt-2 inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={billing?.autoRenew ?? true}
              disabled={savingBilling}
              onChange={(e) => onToggleAutoRenew(e.target.checked)}
              className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
            />
            Authorize automatic recurring renewal
          </label>
        </div>

        <div className="p-5 space-y-3">
          <label
            htmlFor="pi-device-label"
            className="block text-xs font-medium text-slate-500 dark:text-slate-400"
          >
            Registered Raspberry Pi 400 Device
          </label>
          <div className="flex items-center gap-2">
            <input
              id="pi-device-label"
              type="text"
              value={piLabelInput}
              onChange={(e) => setPiLabelInput(e.target.value)}
              maxLength={80}
              className="flex-1 min-w-0 px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
            />
            <button
              type="button"
              disabled={savingBilling || !piLabelInput.trim()}
              onClick={() => onUpdatePiLabel(piLabelInput.trim())}
              className="px-3 py-1.5 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Save
            </button>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Binds your relay configuration and offline license token to this Pi 400 unit.
          </p>
        </div>
      </section>

      {checkoutNotice ? (
        <div className="p-4 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 text-xs text-sky-800 dark:text-sky-200">
          {checkoutNotice}
        </div>
      ) : null}

      {/* Weekly / Monthly / Annual Plan Cards */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {PLAN_CATALOG.map((plan) => {
          const isCurrentPlan = billing?.planTier === plan.id;
          const isRequested = billing?.requestedPlanTier === plan.id;
          return (
            <div
              key={plan.id}
              className={`bg-white dark:bg-slate-900 border rounded-xl p-5 flex flex-col justify-between space-y-5 ${
                isRequested
                  ? 'border-sky-500 dark:border-sky-500'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {plan.name}
                  </h2>
                  {isCurrentPlan ? (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Active
                    </span>
                  ) : null}
                </div>

                <p className="text-xs text-slate-500 dark:text-slate-400">{plan.audience}</p>

                <div className="pt-1">
                  <span className="text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {plan.priceGbp}
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400 ml-1.5">
                    {plan.cadence}
                  </span>
                  <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                    {plan.vatNote}
                  </div>
                </div>

                <ul className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                  {plan.limits.map((lim) => (
                    <li key={lim}>· {lim}</li>
                  ))}
                </ul>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  disabled={savingBilling}
                  onClick={() => handleCheckoutPreview(plan.id)}
                  className={`w-full px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    isRequested
                      ? 'bg-sky-600 hover:bg-sky-700 text-white'
                      : 'border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {isRequested ? 'Selected Billing Plan' : `Select ${plan.name}`}
                </button>

                {isAdmin ? (
                  <button
                    type="button"
                    disabled={savingBilling}
                    onClick={() => onAdminActivatePlan(plan.id)}
                    className="w-full px-3 py-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 border border-emerald-200 dark:border-emerald-800 rounded-lg transition-colors"
                  >
                    Admin: Activate {plan.id} Entitlement
                  </button>
                ) : null}
              </div>
            </div>
          );
        })}
      </section>

      {/* Recommended Auto-Payment & Authorization System Architecture */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <CreditCard className="w-4 h-4 text-sky-600 dark:text-sky-400" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Recommended Automated Payment & Authorization Flow (Weekly / Monthly / Annual)
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          <div className="space-y-1.5">
            <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <CreditCard className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              1. Stripe Billing or Paddle (UK VAT)
            </div>
            <p>
              Create 3 recurring GBP prices (Weekly £2.50, Monthly £7.90, Annual £69.00) in Stripe
              Checkout (supports Cards, Apple Pay, Faster Payments / BACS Direct Debit) or
              Paddle/Lemon Squeezy as a Merchant of Record to collect and remit 20% UK VAT
              automatically.
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              2. Webhook-Verified Entitlements
            </div>
            <p>
              When a customer authorizes recurring billing (SCA/3DS), Stripe triggers{' '}
              <code className="font-mono">invoice.paid</code> and{' '}
              <code className="font-mono">customer.subscription.updated</code> webhooks. Your
              verified backend updates <code className="font-mono">users/&#123;uid&#125;/private/account</code>{' '}
              so client browsers cannot forge active status.
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              3. Offline Pi 400 Grace Token
            </div>
            <p>
              For Raspberry Pi 400 units running without constant internet, issue a short Ed25519
              signed license token (<code className="font-mono">exp = currentPeriodEnd + 72h</code>)
              during sign-in so relay scheduling continues uninterrupted during network drops.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
