import React, { useEffect, useState } from 'react';
import { CalendarCheck, Check, ChevronDown, ChevronUp, Clock, Gift, History } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import {
  COIN_VALUE_PKR,
  buildCheckInCycleSchedule,
  formatCountdownHms,
  getNextCheckInInfo,
} from '../lib/coins';
import { formatPkr } from '../lib/commerce';
import { KajufaCoinIcon } from './KajufaCoinIcon';

const CYCLE_SCHEDULE = buildCheckInCycleSchedule();

export const CoinsRewardBanner: React.FC = () => {
  const { coinWallet, coinTransactions, checkingIn, performDailyCheckIn } = useStore();
  const [showHistory, setShowHistory] = useState(false);
  const [nowTick, setNowTick] = useState(() => new Date());
  const [earnedBurst, setEarnedBurst] = useState<{ key: number; amount: number } | null>(null);
  const [balancePopKey, setBalancePopKey] = useState(0);
  const prevBalanceRef = React.useRef<number | null>(null);

  // Tick every second so check-in automatically unlocks right at 12:00 AM PKT (midnight)
  useEffect(() => {
    const id = window.setInterval(() => {
      setNowTick(new Date());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const balance = coinWallet?.balance ?? 0;

  // Trigger smooth reward burst whenever balance increases from check-in
  useEffect(() => {
    if (prevBalanceRef.current !== null && balance > prevBalanceRef.current) {
      const gained = balance - prevBalanceRef.current;
      const key = Date.now();
      setEarnedBurst({ key, amount: gained });
      setBalancePopKey(key);
      const t = window.setTimeout(() => {
        setEarnedBurst((curr) => (curr?.key === key ? null : curr));
      }, 1050);
      prevBalanceRef.current = balance;
      return () => window.clearTimeout(t);
    }
    if (coinWallet) {
      prevBalanceRef.current = balance;
    }
    return undefined;
  }, [balance, coinWallet]);
  const streakDay = coinWallet?.streakDay ?? 0;
  const lastCheckInDate = coinWallet?.lastCheckInDate ?? '';
  const info = getNextCheckInInfo(streakDay, lastCheckInDate, nowTick);

  const completedUpToDay = info.alreadyCheckedInToday ? info.effectiveStreakDay : info.nextDay - 1;
  const countdownText = formatCountdownHms(info.msUntilMidnightPkt);

  return (
    <section
      aria-label="Kajufa Coins Rewards and Daily Check-In"
      className="rounded-2xl bg-gradient-to-br from-[#0F172A] via-[#132238] to-[#0F172A] text-white border border-slate-700/70 p-4 sm:p-5 shadow-sm"
    >
      {/* Top Row: Balance & Check-In CTA */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="relative h-14 w-14 rounded-2xl bg-gradient-to-br from-amber-300/20 via-amber-500/10 to-transparent border border-amber-300/35 flex items-center justify-center shrink-0 shadow-[0_0_24px_rgba(245,196,67,0.18)]">
            <KajufaCoinIcon size="lg" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                Kajufa Coins
              </span>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-white/10 text-slate-200 inline-flex items-center gap-1">
                <KajufaCoinIcon size="xs" /> 1 = Rs. {COIN_VALUE_PKR}
              </span>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-200 inline-flex items-center gap-1">
                <Gift className="h-3 w-3" /> Login Bonus: +20
              </span>
            </div>
            <div className="mt-1 flex items-center gap-2 flex-wrap">
              <span
                key={balancePopKey}
                className={`text-2xl sm:text-3xl font-extrabold tabular-nums tracking-tight text-white inline-block ${
                  balancePopKey > 0 ? 'animate-kjf-pop' : ''
                }`}
              >
                {balance.toLocaleString('en-PK')}
              </span>
              <KajufaCoinIcon size="sm" className={balancePopKey > 0 ? 'animate-kjf-pop' : ''} />
              <span className="text-xs font-semibold text-amber-200 tabular-nums">
                = {formatPkr(balance * COIN_VALUE_PKR)} reward value
              </span>
            </div>
            <div className="mt-0.5 text-[11px] text-slate-300 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              {info.streakBroken ? (
                <span className="text-amber-300 font-semibold">
                  Streak missed — restarting from Day 1 today (+1 coin)
                </span>
              ) : info.effectiveStreakDay > 0 ? (
                <span>
                  Current Streak: <strong className="text-white">Day {info.effectiveStreakDay} of 15</strong> ·{' '}
                  {info.alreadyCheckedInToday
                    ? `Tomorrow (Day ${info.nextDay}): +${info.nextRewardCoins} ${info.nextRewardCoins === 1 ? 'coin' : 'coins'}`
                    : `Today (Day ${info.nextDay}): +${info.nextRewardCoins} ${info.nextRewardCoins === 1 ? 'coin' : 'coins'}`}
                </span>
              ) : (
                <span>
                  Start your 15-day check-in streak · Today (Day 1): +1 coin
                </span>
              )}
              {info.alreadyCheckedInToday && (
                <span className="inline-flex items-center gap-1 text-emerald-300 font-mono font-semibold tabular-nums">
                  <Clock className="h-3 w-3" />
                  Next check-in at 12:00 AM ({countdownText})
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="relative flex items-center gap-2 shrink-0">
          {/* Floating minted K coin burst when check-in completes */}
          {earnedBurst && (
            <div
              key={earnedBurst.key}
              className="pointer-events-none absolute -top-2 left-16 z-20 inline-flex items-center gap-1 rounded-full bg-amber-400/95 text-[#0F172A] px-2.5 py-1 text-xs font-black shadow-lg ring-2 ring-amber-200 animate-kjf-coin-float whitespace-nowrap"
            >
              <KajufaCoinIcon size="xs" />
              +{earnedBurst.amount}
            </div>
          )}

          <button
            type="button"
            disabled={checkingIn || info.alreadyCheckedInToday || !coinWallet}
            onClick={() => void performDailyCheckIn()}
            className={`h-10 px-4 sm:px-5 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 transition-all cursor-pointer disabled:cursor-not-allowed active:scale-[0.97] ${
              info.alreadyCheckedInToday
                ? 'bg-emerald-600/25 border border-emerald-400/40 text-emerald-200'
                : 'bg-[#F85606] hover:bg-[#EA580C] text-white shadow-sm disabled:opacity-60'
            }`}
          >
            {info.alreadyCheckedInToday ? (
              <>
                <Check className="h-4 w-4" />
                Checked In · {countdownText}
              </>
            ) : (
              <>
                <CalendarCheck className="h-4 w-4" />
                {checkingIn
                  ? 'Collecting...'
                  : `Check In (+${info.nextRewardCoins} ${info.nextRewardCoins === 1 ? 'Coin' : 'Coins'})`}
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className="h-10 px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white inline-flex items-center gap-1 cursor-pointer"
            aria-expanded={showHistory}
            title="View coin history"
          >
            <History className="h-4 w-4" />
            <span className="hidden sm:inline">History</span>
            {showHistory ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* 15-Day SHEIN-style Daily Check-In Grid */}
      <div className="mt-4 pt-4 border-t border-white/10">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {CYCLE_SCHEDULE.map((slot) => {
            const isCompleted = slot.day <= completedUpToDay;
            const isTodayTarget = !info.alreadyCheckedInToday && slot.day === info.nextDay;
            const isTodayDone = info.alreadyCheckedInToday && slot.day === info.effectiveStreakDay;
            return (
              <div
                key={slot.day}
                className={`min-w-[54px] flex-1 rounded-xl border px-1.5 py-2 text-center transition-all ${
                  isTodayDone
                    ? 'bg-emerald-500/20 border-emerald-400/70'
                    : isTodayTarget
                      ? 'bg-[#F85606]/25 border-[#F85606] ring-1 ring-[#F85606]/60'
                      : isCompleted
                        ? 'bg-amber-400/15 border-amber-300/40'
                        : 'bg-white/5 border-white/10'
                }`}
              >
                <div className="text-[10px] font-bold text-slate-300">D{slot.day}</div>
                <div className="mt-1 flex items-center justify-center gap-0.5">
                  {isCompleted ? (
                    <span className="h-5 w-5 rounded-full bg-emerald-500 text-white flex items-center justify-center">
                      <Check className="h-3 w-3" />
                    </span>
                  ) : (
                    <>
                      <KajufaCoinIcon size="xs" />
                      <span
                        className={`text-[11px] font-extrabold tabular-nums ${
                          isTodayTarget ? 'text-amber-300' : 'text-amber-200/85'
                        }`}
                      >
                        +{slot.coins}
                      </span>
                    </>
                  )}
                </div>
                <div className="mt-0.5 text-[9px] text-slate-400 tabular-nums">
                  {isTodayTarget ? 'Today' : `Rs.${slot.pkrValue}`}
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300">
          <span>
            Rewards: <strong className="text-white">Day 1–2: +1</strong> ·{' '}
            <strong className="text-white">Day 3–8: +3</strong> ·{' '}
            <strong className="text-white">Day 9–15: +5</strong> · Resets daily at{' '}
            <strong className="text-amber-300">12:00 AM PKT</strong>
          </span>
          <span className="text-amber-200/90">
            Miss a day and streak resets to Day 1
          </span>
        </div>
      </div>

      {/* Collapsible Coin Activity Ledger */}
      {showHistory && (
        <div className="mt-3 pt-3 border-t border-white/10 space-y-2 max-h-52 overflow-y-auto pr-1">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
            Recent Coin Activity
          </div>
          {coinTransactions.length === 0 ? (
            <p className="text-xs text-slate-400 py-2">No coin activity recorded yet.</p>
          ) : (
            coinTransactions.map((tx) => (
              <div
                key={tx.id}
                className="flex items-center justify-between gap-3 text-xs rounded-lg bg-white/5 px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-white truncate">{tx.description}</div>
                  <div className="text-[10px] text-slate-400 font-mono">
                    {(tx.createdAt || '').slice(0, 10)}
                  </div>
                </div>
                <div
                  className={`font-extrabold tabular-nums shrink-0 inline-flex items-center gap-1 ${
                    tx.coinsDelta >= 0 ? 'text-emerald-300' : 'text-amber-300'
                  }`}
                >
                  <KajufaCoinIcon size="xs" />
                  {tx.coinsDelta >= 0 ? `+${tx.coinsDelta}` : tx.coinsDelta}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </section>
  );
};
