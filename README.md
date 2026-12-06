# Klero — Crypto Paper-Trading, DCA Backtest Lab & Behavioral Risk Platform

[![CI](https://github.com/binhphanbp/klero/actions/workflows/ci.yml/badge.svg)](https://github.com/binhphanbp/klero/actions/workflows/ci.yml)
![Next.js](https://img.shields.io/badge/Next.js-16.4-black?logo=next.js)
![React](https://img.shields.io/badge/React-19-149eca?logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-06b6d4?logo=tailwindcss)

**Live Production**: [https://klero-trade.vercel.app](https://klero-trade.vercel.app)

> **Flagship FinTech Engineering Case Study**: Built with **Next.js 16 App Router, React 19, TypeScript 5 (strict), and Tailwind CSS v4**, **Klero** is a risk-free cryptocurrency investing & strategy platform designed for Vietnam / SEA and global investors. It combines real-time WebSocket market feeds, a deterministic **Limit & Stop-Loss Order Matching Engine**, **Trade Journal & Behavioral Risk Analytics** (Win Rate, Profit Factor, HHI Concentration, Max Drawdown, FX-Adjusted VND PnL), a **Real-Data VND/USD DCA Backtest Lab** powered by Binance Historical Klines, **Shareable Verified Performance Cards**, and an optional **AI-Enhanced Risk Coach**.

---

## 60-Second Recruiter & Product Walkthrough

Test every real engineering flow immediately (zero signup required):

1. **Order Engine (`/portfolio` & `/tokens/bitcoin`)**: Place **Market**, **Limit**, or **Stop-Loss** orders with automatic cash/unit margin reservation, live WebSocket auto-fill matching, and 1-click order cancellation.
2. **Trade Journal, Behavioral Risk & FX-Adjusted VND PnL (`/portfolio` → *Journal & Risk*)**: Tag every trade (`DCA`, `Breakout`, `Dip Buy`, `Rebalance`, `Momentum`, `FOMO`) to track **Win Rate**, **Profit Factor**, **Stop-Loss Coverage %**, **Concentration (HHI)**, **VND Asset vs FX Exchange Impact**, and run the **Klero Risk Coach**.
3. **Real-Data DCA Strategy Lab (`/lab`)**: Backtest Daily/Weekly/Bi-Weekly/Monthly Dollar-Cost Averaging in **USD or VND (`500K₫ – 5M₫`)** over `90D / 180D / 1Y` using real Binance Klines, comparing ROI & Max Drawdown directly against All-In Lump-Sum investing.
4. **Shareable Performance Card & CSV Tax Export (`/portfolio`)**: Download a dynamic `1200×630` PNG **Klero Performance Card** (`/api/portfolio/card`) or RFC-4180 formula-safe CSV ledger in one click.
5. **Global `Ctrl + K` Command Palette & Live `USD ⇄ VND` FX**: Search 18 live assets (official CoinGecko logos), jump to Security/Legal docs, or toggle live USD/VND exchange rates everywhere.

---

## System Architecture

```mermaid
flowchart LR
    UI["Klero Client PWA (Next.js 16 + React 19)"]
    WS["Binance Public WebSocket (1.6s Throttled Batch)"]
    Core["Pure FinTech Domain Core (trading-engine, risk-analytics, dca-engine)"]
    API["Next.js Route Handlers (/api/market, /history, /risk-coach, /portfolio/card, /health)"]
    Upstream["CoinGecko ISR + Binance Klines + Open Exchange Rates USD/VND"]
    Store["Storage Boundary (Phase 1: klero_* localStorage | Phase 2: Neon Postgres + Drizzle + Better Auth)"]

    UI <-->|"Live price ticks + auto-match Limit/SL/Alerts"| WS
    UI <-->|"Deterministic atomic transitions"| Core
    Core <--> Store
    UI <--> API
    API <--> Upstream
```

### Key Engineering Decisions

- **Pure, Zero-Side-Effect FinTech Domain Cores**:
  - [src/lib/trading-engine.ts](src/lib/trading-engine.ts): Order lifecycle (`OPEN → FILLED | CANCELLED`), reserved cash / locked coin quantity tracking (eliminates double-spending across concurrent open orders), realized PnL calculation on sells.
  - [src/lib/risk-analytics.ts](src/lib/risk-analytics.ts): Win Rate, Profit Factor, Herfindahl-Hirschman concentration index (HHI), Stop-Loss protection coverage, behavioral strategy tag matrix, and **FX-Adjusted VND PnL Decomposition** (`Asset PnL` vs `USD/VND FX Drift`).
  - [src/lib/dca-engine.ts](src/lib/dca-engine.ts): Recurring DCA backtesting against real historical daily candles with peak-to-trough drawdown benchmarked against Day-1 Lump-Sum investing.
- **3-Tier Resilient Market & Chart Pipeline ([src/lib/market-service.ts](src/lib/market-service.ts))**: Cascades cleanly (`CoinGecko ISR → Binance REST / Klines → Deterministic Fallback`) with strict `AbortSignal.timeout` guards and real-time `USD → VND` FX synchronization.
- **Production Security & Observability**: Shared client/server **Zod v4** schemas, IP sliding-window rate limiting, RFC-4180 CSV formula-injection neutralization, XSS-escaped JSON-LD (`WebApplication`, `Article`, `FAQPage`), defensive HTTP security headers ([next.config.ts](next.config.ts)), `/api/health`, `/security`, `/legal/privacy`, `/legal/terms`, and optional Resend/Webhook/Gemini integrations via `.env.example`.

---

## Tech Stack

- **Core**: Next.js 16.4 (Turbopack), React 19, TypeScript 5 (strict)
- **Styling & Animation**: Tailwind CSS v4 (`@theme inline`), `DM Sans`, Motion (`motion/react`), Embla Carousel, Lucide React
- **Data Visualization**: Recharts 3 (Interactive Price Curves, Dual DCA Equity Curves & Portfolio Allocation Donut)
- **Validation & Security**: React Hook Form, Zod v4, sliding-window IP rate limiter, `next/og` dynamic image cards
- **Testing & CI**: **Vitest 5 (50 Unit & API Route Integration Tests)** + GitHub Actions CI
- **Phase 2 Roadmap**: Neon Postgres + Drizzle ORM + Better Auth (cloud persistence, server-verified Weekly Trading Arena leaderboard & Telegram Bot price alerts)

---

## Local Development

```bash
npm install
cp .env.example .env.local   # Optional: add GEMINI_API_KEY / Resend / Webhook credentials
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Verification Scripts

```bash
npm run typecheck  # Strict TypeScript check
npm run lint       # ESLint (Next.js core-web-vitals + TypeScript)
npm test           # Run full Vitest unit & API integration test suite
npm run build      # Production build & static/SSG route generation
```
