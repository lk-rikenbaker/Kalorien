"""Kursdaten: simulierte Intraday-Kurse oder (optional) echte Daten via yfinance."""
import numpy as np
import pandas as pd

BARS_PER_DAY = 78  # 5-Minuten-Kerzen von 9:30 bis 16:00


def synthetic_intraday(days=60, start_price=100.0, seed=42):
    """Erzeugt 5-Minuten-Kerzen. Zufallspfad mit wechselnden Trend-/Seitwärtsphasen
    und schwankender Volatilität. Es gibt KEINEN eingebauten Vorteil für irgendeine Strategie."""
    rng = np.random.default_rng(seed)
    rows, price = [], start_price
    dates = pd.bdate_range("2026-01-05", periods=days)
    for d in dates:
        drift = rng.normal(0, 0.0004)          # Tagestrend (zufällig, mal hoch, mal runter)
        vol = rng.uniform(0.0015, 0.004)        # Volatilität pro Kerze
        price *= np.exp(rng.normal(0, 0.006))   # Übernacht-Gap
        t0 = pd.Timestamp(d) + pd.Timedelta(hours=9, minutes=30)
        for i in range(BARS_PER_DAY):
            o = price
            r = drift + rng.normal(0, vol)
            c = o * np.exp(r)
            hi = max(o, c) * (1 + abs(rng.normal(0, vol / 2)))
            lo = min(o, c) * (1 - abs(rng.normal(0, vol / 2)))
            v = int(rng.lognormal(10, 0.5))
            rows.append((t0 + pd.Timedelta(minutes=5 * i), o, hi, lo, c, v))
            price = c
    df = pd.DataFrame(rows, columns=["time", "open", "high", "low", "close", "volume"])
    return df.set_index("time")


def load_yfinance(symbol="AAPL", period="60d", interval="5m"):
    """Echte Daten (braucht `pip install yfinance` und Internetzugang)."""
    import yfinance as yf
    df = yf.download(symbol, period=period, interval=interval, progress=False, auto_adjust=True)
    if isinstance(df.columns, pd.MultiIndex):
        df.columns = df.columns.get_level_values(0)
    df = df.rename(columns=str.lower)[["open", "high", "low", "close", "volume"]].dropna()
    df.index = df.index.tz_localize(None) if df.index.tz is not None else df.index
    return df
