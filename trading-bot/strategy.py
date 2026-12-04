"""Strategie: EMA-Crossover mit VWAP- und RSI-Filter, nur Long, ATR-basierte Stops."""
import numpy as np
import pandas as pd


def add_indicators(df, fast=9, slow=21, rsi_len=14, atr_len=14):
    df = df.copy()
    df["ema_fast"] = df["close"].ewm(span=fast, adjust=False).mean()
    df["ema_slow"] = df["close"].ewm(span=slow, adjust=False).mean()
    # RSI
    delta = df["close"].diff()
    gain = delta.clip(lower=0).ewm(alpha=1 / rsi_len, adjust=False).mean()
    loss = (-delta.clip(upper=0)).ewm(alpha=1 / rsi_len, adjust=False).mean()
    df["rsi"] = 100 - 100 / (1 + gain / loss.replace(0, np.nan))
    # ATR
    prev = df["close"].shift()
    tr = pd.concat([df["high"] - df["low"], (df["high"] - prev).abs(), (df["low"] - prev).abs()], axis=1).max(axis=1)
    df["atr"] = tr.ewm(alpha=1 / atr_len, adjust=False).mean()
    # VWAP (setzt sich jeden Tag zurück)
    day = df.index.date
    tp = (df["high"] + df["low"] + df["close"]) / 3
    df["vwap"] = (tp * df["volume"]).groupby(day).cumsum() / df["volume"].groupby(day).cumsum()
    return df


def entry_signal(row, prev):
    """Kaufsignal: schneller EMA kreuzt langsamen nach oben, Kurs über VWAP, RSI nicht überkauft."""
    crossed_up = prev["ema_fast"] <= prev["ema_slow"] and row["ema_fast"] > row["ema_slow"]
    return crossed_up and row["close"] > row["vwap"] and 50 < row["rsi"] < 70


def exit_signal(row):
    """Verkaufssignal: Trend dreht (schneller EMA wieder unter langsamem)."""
    return row["ema_fast"] < row["ema_slow"]
