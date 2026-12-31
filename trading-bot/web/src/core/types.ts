// Shapes of what the server sends (see ../backend). Kept here so every screen agrees.
export interface User { id: string; name: string; phone: string | null; phoneDisplay?: string | null; country?: string | null; email?: string | null; createdAt?: string | null; subscribed: boolean; subscriptionUntil: string | null }
export interface Plan { id: string; name: string; price: number; usd: number; days: number }
export interface CryptoAsset { key: string; coin: string; network: string; networkLabel: string }
export interface Support { phone: string; telegram: string; community: string; email: string; hours: string }
export interface Config { brandName: string; paymentsEnabled: boolean; signupsOpen: boolean; cryptoAssets: CryptoAsset[]; support: Support; riskWarning?: { version: number; text: string }; legal?: { operator: string; country: string; about?: string }; i18n?: { enabled: boolean; defaultLang: string; languages: { code: string; name: string; native: string; rtl: boolean }[] } }
export interface Payment {
  id: string; status: 'pending' | 'confirming' | 'paid' | 'failed' | 'expired'; method: string; currency: string; planName: string; amount: number; days: number; createdAt: string;
  subscriptionUntil: string | null; message: string; asset?: string; coin?: string; network?: string; networkLabel?: string; address?: string; cryptoAmount?: string; expiresAt?: string;
  txid?: string | null; phone?: string; confirmations?: number; confirmationsNeeded?: number; gift?: boolean;
}
export interface Symbol { name: string; label: string; kind: string }
export type AuthMode = 'up' | 'in';

export interface MapEntry { status: 'mapped' | 'ambiguous' | 'missing'; broker: string | null; candidates?: string[]; reason?: string; label?: string; kind?: string; on?: boolean }
export interface PairRow { name: string; label: string; kind: string; status: MapEntry['status']; broker: string | null; candidates?: string[]; on: boolean; def: boolean }
export interface BrokerAccount {
  hasAccount: boolean; status: 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'error'; login?: string; server?: string; platform?: string; accountType?: 'demo' | 'real' | 'contest' | null;
  account?: { balance: number; equity: number; freeMargin: number; currency: string; leverage: number; name?: string } | null;
  botRunning: boolean; botStoppedReason?: string; botNote?: string; botSettings?: BotSettings | null;
  free?: boolean | null;   // demo without limits: on or off; null on a real account
  rapid?: boolean;         // Scalping on a demo without limits: rapid trades without stop-loss and take-profit
  rapidCan?: boolean;      // this MT5 account could scalp that way
  lossMax?: number;        // the furthest stop-loss (percent of the account) allowed with the person's own lots
  small?: { on: boolean; perTrade: number; daily: number } | null;   // under 1,000 dollars: may the bot take the smallest lot although it risks more than the setting?
  error?: { code: string; title: string; message: string; at?: string; fixBy?: string; suggestions?: string[] } | null;
  stage?: 'preparing' | 'starting' | 'signing_in' | null; startedAt?: string | null;
  lastTradeError?: { code: string; title: string; message: string; symbol?: string | null; at?: string } | null;
  connectedAt?: string | null; nextRetryAt?: string | null; attempts?: number; mapping?: Record<string, MapEntry> | null;
}
export interface BotSettings { riskPercent: number; mode: 'scalp' | 'day' | 'swing' | 'reversion' | 'follow'; symbols: string[] | null; lots?: number | null; buys?: number; sells?: number; maxLoss?: number | null; maxProfit?: number | null; keepProfit?: number; styles?: Partial<Record<'scalp' | 'day' | 'swing' | 'reversion' | 'follow', StyleSettings>> }
export interface StyleSettings { lots?: number | null; buys?: number; sells?: number; seconds?: number | null; wait?: boolean; from?: number; rapid?: boolean }
/** How strong the signal is right now, per style, the strongest pair first. */
export interface Signal { symbol: string; side: 'buy' | 'sell' | null; percent: number; why: string }
export interface Signals { at: number; styles: Partial<Record<BotSettings['mode'], Signal[]>> }
export interface BrokerLimits { modes?: string[]; riskMax: number; riskDefault: number; mode: string; engineOn: boolean; realAllowed: boolean; strategies?: string[] }
export interface BrokerStatus { account: BrokerAccount; linkAvailable: boolean; subscribed: boolean; limits?: BrokerLimits }
export interface ActivityItem { at: string; level: 'info' | 'warn' | 'trade' | 'error'; code: string; symbol: string | null; message: string }
export interface BotTrade { id: string; symbol: string; side: 'buy' | 'sell'; lots: number; entry: number; sl: number; tp: number; status: 'pending' | 'open' | 'closed' | 'failed'; openedAt: number | null; closedAt: number | null; closeNote: string; reasons: string[]; strategy: string; confluence: string }
export interface BotFeed { activity: ActivityItem[]; trades: BotTrade[]; decisions: Record<string, { at: number; decision: string; regime?: string; why: string; blockedBy: string[]; side?: 'buy' | 'sell' | null; passed?: number | null; needed?: number | null; percent?: number | null; lean?: 'buy' | 'sell' | null }>; lock: { day: string; locked: boolean } | null; session?: { at: number; change: number; percent: number; best?: number; floor?: number | null } | null; rapid?: Scalps | null }
export interface Scalps { open: number; slow?: boolean; minute: number; pairs: Record<string, { buys: number; sells: number; why: string; market?: string; agree?: [number, number]; signal?: { side: 'buy' | 'sell'; percent: number; by?: string | null } }> }
