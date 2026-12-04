"""Day-Trading-Bot (nur Papierhandel / Spielgeld).

Regeln:
- Kaufen nach strategy.entry_signal, max. 1 Position gleichzeitig
- Risiko pro Trade: 1 % des Kapitals (Positionsgröße über ATR-Stop)
- Stop-Loss 1,5 x ATR, Gewinnziel 3 x ATR, Ausstieg bei Trendwende
- Keine neuen Käufe in der letzten halben Stunde, alles wird vor Börsenschluss verkauft
- Tagesverlust-Limit 2 %: danach ruht der Bot bis zum nächsten Tag
"""
import argparse
import pandas as pd

import data
import strategy
from broker import PaperBroker

RISK_PER_TRADE = 0.01
DAILY_LOSS_LIMIT = 0.02
MAX_TRADES_PER_DAY = 4
STOP_ATR, TARGET_ATR = 1.5, 3.0


def run(df, capital=10_000.0, verbose=False):
    df = strategy.add_indicators(df)
    b = PaperBroker(cash=capital)
    equity_curve = []
    stop = target = 0.0

    for day, d in df.groupby(df.index.date):
        day_start_eq = b.equity(d["close"].iloc[0])
        trades_today, halted = 0, False
        rows = list(d.iterrows())
        for i, (t, row) in enumerate(rows):
            last_bar = i == len(rows) - 1
            late = i >= len(rows) - 6  # letzte 30 Minuten

            if b.position:
                if row["low"] <= stop:
                    b.sell(stop, t, "Stop-Loss")
                elif row["high"] >= target:
                    b.sell(target, t, "Gewinnziel")
                elif last_bar:
                    b.sell(row["close"], t, "Börsenschluss")
                elif strategy.exit_signal(row):
                    b.sell(row["close"], t, "Trendwende")

            if b.equity(row["close"]) <= day_start_eq * (1 - DAILY_LOSS_LIMIT):
                halted = True

            if (not b.position and not halted and not late and i > 0
                    and trades_today < MAX_TRADES_PER_DAY
                    and strategy.entry_signal(row, rows[i - 1][1])):
                risk_per_share = STOP_ATR * row["atr"]
                qty = int(b.equity(row["close"]) * RISK_PER_TRADE / risk_per_share)
                qty = min(qty, int(b.cash * 0.95 / row["close"]))  # kein Kredit/Hebel
                if qty > 0:
                    b.buy(qty, row["close"], t)
                    stop, target = row["close"] - risk_per_share, row["close"] + TARGET_ATR * row["atr"]
                    trades_today += 1
                    if verbose:
                        print(f"{t}  KAUF {qty} @ {row['close']:.2f}  Stop {stop:.2f}  Ziel {target:.2f}")
            equity_curve.append((t, b.equity(row["close"])))

    eq = pd.Series(dict(equity_curve))
    return b, eq, df


def report(b, eq, df, capital):
    trades = pd.DataFrame(b.trades)
    final = eq.iloc[-1]
    dd = (eq / eq.cummax() - 1).min()
    bh = df["close"].iloc[-1] / df["close"].iloc[0] - 1
    print("=" * 52)
    print(f"Startkapital:        {capital:>12,.2f} €")
    print(f"Endkapital:          {final:>12,.2f} €")
    print(f"Rendite Bot:         {final / capital - 1:>12.2%}")
    print(f"Rendite Kaufen+Halten:{bh:>11.2%}")
    print(f"Max. Drawdown:       {dd:>12.2%}")
    if len(trades):
        wins = trades[trades.pnl > 0]
        losses = trades[trades.pnl <= 0]
        pf = wins.pnl.sum() / -losses.pnl.sum() if len(losses) and losses.pnl.sum() else float("inf")
        print(f"Trades:              {len(trades):>12}")
        print(f"Trefferquote:        {len(wins) / len(trades):>12.1%}")
        print(f"Ø Gewinn / Ø Verlust:{wins.pnl.mean() if len(wins) else 0:>8.2f} / {losses.pnl.mean() if len(losses) else 0:.2f} €")
        print(f"Profit-Faktor:       {pf:>12.2f}")
        print(f"Gezahlte Gebühren:   {len(trades) * 2 * b.fee_per_order:>12.2f} €")
        print("Ausstiegsgründe:     " + ", ".join(f"{k} {v}" for k, v in trades.reason.value_counts().items()))
    print("=" * 52)
    return trades


if __name__ == "__main__":
    p = argparse.ArgumentParser(description="Day-Trading-Bot im Papierhandel")
    p.add_argument("--capital", type=float, default=10_000)
    p.add_argument("--days", type=int, default=60)
    p.add_argument("--seed", type=int, default=42)
    p.add_argument("--symbol", help="echte Daten via yfinance, z.B. AAPL (statt Simulation)")
    p.add_argument("--montecarlo", type=int, default=0, help="Anzahl simulierter Märkte")
    p.add_argument("-v", "--verbose", action="store_true")
    a = p.parse_args()

    if a.montecarlo:
        res = []
        for s in range(a.montecarlo):
            df = data.synthetic_intraday(days=a.days, seed=s)
            b, eq, _ = run(df, a.capital)
            res.append(eq.iloc[-1] / a.capital - 1)
        r = pd.Series(res)
        print(f"{a.montecarlo} simulierte Märkte à {a.days} Tage:")
        print(f"  Ø Rendite {r.mean():.2%} | Median {r.median():.2%} | "
              f"Gewinn in {(r > 0).mean():.0%} der Fälle | schlechtester {r.min():.2%} | bester {r.max():.2%}")
    else:
        df = data.load_yfinance(a.symbol) if a.symbol else data.synthetic_intraday(days=a.days, seed=a.seed)
        b, eq, df = run(df, a.capital, a.verbose)
        trades = report(b, eq, df, a.capital)
        trades.to_csv("trades.csv", index=False)
        eq.to_csv("equity.csv", header=["equity"])
        print("Details: trades.csv, equity.csv")
