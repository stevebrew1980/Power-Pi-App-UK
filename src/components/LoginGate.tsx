import { Lock, Moon, Sun, Zap } from 'lucide-react';
import { useState } from 'react';

interface LoginGateProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onSignIn: () => Promise<void>;
}

const PLANS = [
  {
    name: 'Weekly Pass',
    audience: 'For short-term testing & holiday lets',
    price: '£2.50',
    cadence: '/ week',
    limit: '1 Raspberry Pi 400 · Up to 8 relay circuits',
  },
  {
    name: 'Monthly Home',
    audience: 'For year-round UK spot price savings',
    price: '£7.90',
    cadence: '/ month',
    limit: '1 Raspberry Pi 400 · Cloud backup + offline token',
    featured: true,
  },
  {
    name: 'Annual Pro',
    audience: 'For full-year energy automation',
    price: '£69.00',
    cadence: '/ year',
    limit: 'Up to 3 Pi nodes · 27% annual discount',
  },
];

export function LoginGate({ theme, onToggleTheme, onSignIn }: LoginGateProps) {
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const handleLogin = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await onSignIn();
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Sign-in was cancelled or blocked. Allow popups and try again.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="px-6 py-4 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-8">
        <div className="flex items-center gap-2 text-lg font-bold tracking-tight whitespace-nowrap shrink-0">
          <Zap className="w-5 h-5 text-sky-600 dark:text-sky-400" />
          <span>VirtaPi</span>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          {theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
        </button>
      </header>

      {/* Main Split Content */}
      <main className="flex-1 flex items-center justify-center p-6">
        <div className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Left: Product Overview & Subscription Tiers */}
          <div className="lg:col-span-7 flex flex-col justify-between space-y-6">
            <div className="space-y-3">
              <p className="text-xs font-medium text-sky-700 dark:text-sky-400">
                UK Day-Ahead Planner · Raspberry Pi 400
              </p>
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
                Sign in to manage day-ahead schedules and Pi relay circuits
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
                VirtaPi links your Raspberry Pi 400 controller, 40-pin relay HAT mapping, and UK
                electricity tariff settings in GBP to your account, with offline day-ahead execution
                built in.
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
              {PLANS.map((plan) => (
                <div
                  key={plan.name}
                  className="p-4 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {plan.name}
                      </span>
                      {plan.featured ? (
                        <span className="text-xs font-medium text-sky-600 dark:text-sky-400">
                          Recommended
                        </span>
                      ) : null}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {plan.audience} · {plan.limit}
                    </p>
                  </div>

                  <div className="text-right font-mono tabular-nums whitespace-nowrap shrink-0">
                    <span className="text-lg font-bold text-slate-900 dark:text-slate-100">
                      {plan.price}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 ml-1">
                      {plan.cadence}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Right: Google Sign-In Gate */}
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8 flex flex-col justify-between space-y-6">
            <div className="space-y-3">
              <div className="w-10 h-10 rounded-lg bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 flex items-center justify-center text-sky-600 dark:text-sky-400">
                <Lock className="w-5 h-5" />
              </div>
              <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
                Account Sign-In Required
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Authenticate with your Google account to access your Raspberry Pi 400 dashboard,
                relay channel controls, and subscription entitlement. New accounts start with a
                7-day trial.
              </p>
            </div>

            {authError ? (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                {authError}
              </div>
            ) : null}

            <div className="space-y-3">
              <button
                type="button"
                onClick={handleLogin}
                disabled={signingIn}
                className="w-full px-4 py-3 text-sm font-medium text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-500"
              >
                {signingIn ? 'Signing in…' : 'Sign in with Google'}
              </button>

              <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center">
                Prices include 20% UK VAT · Cancel auto-renewal anytime
              </p>

              <div className="pt-4 mt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Raspberry Pi 400 & ESP32 Direct Downloads
                </div>
                <div className="flex flex-wrap gap-2 text-xs">
                  <a
                    href="/downloads/virtapi.deb"
                    download="virtapi_1.0.0_all.deb"
                    className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg font-medium text-slate-700 dark:text-slate-200 transition-colors"
                  >
                    Pi .deb
                  </a>
                  <a
                    href="/downloads/virtapi-pi.tar.gz"
                    download="virtapi-pi-1.0.0.tar.gz"
                    className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg font-medium text-slate-700 dark:text-slate-200 transition-colors"
                  >
                    Pi .tar.gz
                  </a>
                  <a
                    href="/downloads/esp32-hybrid.tar.gz"
                    download="virtapi-esp32-hybrid-1.0.0.tar.gz"
                    className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg font-medium text-slate-700 dark:text-slate-200 transition-colors"
                  >
                    ESP32 Hybrid
                  </a>
                  <a
                    href="/downloads/esp32-standalone.tar.gz"
                    download="virtapi-esp32-standalone-1.0.0.tar.gz"
                    className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg font-medium text-slate-700 dark:text-slate-200 transition-colors"
                  >
                    ESP32 Standalone
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
