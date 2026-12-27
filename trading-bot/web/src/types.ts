// Shapes of what the server sends (see ../backend). Kept here so every screen agrees.
export interface User { id: string; name: string; phone: string | null; subscribed: boolean; subscriptionUntil: string | null }
export interface Plan { id: string; name: string; price: number; usd: number; days: number }
export interface CryptoAsset { key: string; coin: string; network: string; networkLabel: string }
export interface Support { phone: string; whatsapp: string; email: string; hours: string }
export interface Config { brandName: string; paymentsEnabled: boolean; signupsOpen: boolean; cryptoAssets: CryptoAsset[]; support: Support; riskWarning?: { version: number; text: string } }
export interface Payment {
  id: string; status: 'pending' | 'confirming' | 'paid' | 'failed' | 'expired'; method: string; currency: string; planName: string; amount: number; days: number; createdAt: string;
  subscriptionUntil: string | null; message: string; asset?: string; coin?: string; network?: string; networkLabel?: string; address?: string; cryptoAmount?: string; expiresAt?: string;
  txid?: string | null; confirmations?: number; confirmationsNeeded?: number; gift?: boolean;
}
export interface Symbol { name: string; label: string; kind: string }
export type AuthMode = 'up' | 'in';

export interface MapEntry { status: 'mapped' | 'ambiguous' | 'missing'; broker: string | null; candidates?: string[]; reason?: string }
export interface BrokerAccount {
  hasAccount: boolean; status: 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'error'; login?: string; server?: string; platform?: string; accountType?: 'demo' | 'real' | 'contest' | null;
  account?: { balance: number; equity: number; freeMargin: number; currency: string; leverage: number; name?: string } | null;
  botRunning: boolean; botStoppedReason?: string;
  error?: { code: string; title: string; message: string; at?: string; fixBy?: string } | null;
  lastTradeError?: { code: string; title: string; message: string; symbol?: string | null; at?: string } | null;
  connectedAt?: string | null; nextRetryAt?: string | null; attempts?: number; mapping?: Record<string, MapEntry> | null;
}
export interface BrokerStatus { account: BrokerAccount; linkAvailable: boolean; subscribed: boolean }
