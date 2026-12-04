"""Papier-Broker: führt Orders nur fiktiv aus, inkl. Gebühren und Slippage."""
from dataclasses import dataclass, field


@dataclass
class PaperBroker:
    cash: float
    fee_per_order: float = 1.0      # z.B. 1 € pro Order
    slippage_bps: float = 2.0       # 0,02 % schlechterer Kurs (Spread)
    position: int = 0
    entry_price: float = 0.0
    trades: list = field(default_factory=list)

    def buy(self, qty, price, time):
        fill = price * (1 + self.slippage_bps / 10_000)
        self.cash -= qty * fill + self.fee_per_order
        self.position, self.entry_price, self.entry_time = qty, fill, time

    def sell(self, price, time, reason):
        fill = price * (1 - self.slippage_bps / 10_000)
        self.cash += self.position * fill - self.fee_per_order
        pnl = (fill - self.entry_price) * self.position - 2 * self.fee_per_order
        self.trades.append(dict(entry_time=self.entry_time, exit_time=time, qty=self.position,
                                entry=round(self.entry_price, 4), exit=round(fill, 4),
                                pnl=round(pnl, 2), reason=reason))
        self.position = 0

    def equity(self, price):
        return self.cash + self.position * price
