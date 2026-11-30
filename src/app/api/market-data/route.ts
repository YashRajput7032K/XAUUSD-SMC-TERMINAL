import { NextRequest, NextResponse } from 'next/server';
import { fetchFromTwelveData, fetchFromFinnhub } from '@/lib/market-data';
import { generateDemoData } from '@/lib/demo-data';
import { Timeframe } from '@/lib/types';

interface YfCandle {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

async function fetchFromYahoo(timeframe: Timeframe): Promise<{ candles: YfCandle[]; provider: string } | null> {
  const map: Record<Timeframe, { range: string; interval: string; resample: number }> = {
    '5m': { range: '60d', interval: '5m', resample: 1 },
    '15m': { range: '60d', interval: '15m', resample: 1 },
    '30m': { range: '60d', interval: '30m', resample: 1 },
    '1h': { range: '1y', interval: '1h', resample: 1 },
    '4h': { range: '1y', interval: '1h', resample: 4 },
    '1D': { range: '1y', interval: '1d', resample: 1 },
    '1W': { range: '2y', interval: '1wk', resample: 1 },
    '1M': { range: '5y', interval: '1mo', resample: 1 },
  };
  const cfg = map[timeframe] || map['1D'];

  for (const ticker of ['GC=F', 'XAUUSD=X']) {
    try {
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=${cfg.range}&interval=${cfg.interval}&includePrePost=false`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 XAUUSD-SMC-Terminal/2.0' },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) continue;
      const json = await res.json();
      const res0 = json?.chart?.result?.[0];
      const ts: number[] = res0?.timestamp || [];
      const q = res0?.indicators?.quote?.[0] || {};
      const opens: (number | null)[] = q.open || [];
      const highs: (number | null)[] = q.high || [];
      const lows: (number | null)[] = q.low || [];
      const closes: (number | null)[] = q.close || [];
      const vols: (number | null)[] = q.volume || [];

      let candles: YfCandle[] = [];
      for (let i = 0; i < ts.length; i++) {
        const o = opens[i], h = highs[i], l = lows[i], c = closes[i];
        if (o == null || h == null || l == null || c == null) continue;
        candles.push({
          t: ts[i],
          o: +Number(o).toFixed(2),
          h: +Number(h).toFixed(2),
          l: +Number(l).toFixed(2),
          c: +Number(c).toFixed(2),
          v: Number(vols[i] || 0),
        });
      }

      if (cfg.resample > 1 && candles.length > 0) {
        const out: YfCandle[] = [];
        for (let i = 0; i < candles.length; i += cfg.resample) {
          const chunk = candles.slice(i, i + cfg.resample);
          if (!chunk.length) continue;
          out.push({
            t: chunk[0].t,
            o: chunk[0].o,
            h: Math.max(...chunk.map((x) => x.h)),
            l: Math.min(...chunk.map((x) => x.l)),
            c: chunk[chunk.length - 1].c,
            v: chunk.reduce((s, x) => s + x.v, 0),
          });
        }
        candles = out;
      }

      if (candles.length >= 10) {
        return { candles, provider: `Yahoo ${ticker} (1Y)` };
      }
    } catch {
      continue;
    }
  }
  return null;
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const timeframe = (searchParams.get('timeframe') || '1D') as Timeframe;
  const limit = parseInt(searchParams.get('limit') || '365');

  const twelveDataKey = process.env.TWELVE_DATA_API_KEY;
  const finnhubKey = process.env.FINNHUB_API_KEY;

  if (twelveDataKey) {
    const result = await fetchFromTwelveData(twelveDataKey, timeframe, limit);
    if (result.candles.length > 0) {
      return NextResponse.json(result);
    }
  }

  if (finnhubKey) {
    const result = await fetchFromFinnhub(finnhubKey, timeframe, limit);
    if (result.candles.length > 0) {
      return NextResponse.json(result);
    }
  }

  const yahoo = await fetchFromYahoo(timeframe);
  if (yahoo) {
    return NextResponse.json({
      candles: yahoo.candles,
      status: 'delayed',
      provider: yahoo.provider,
    });
  }

  const demo = generateDemoData(timeframe, limit);
  return NextResponse.json(demo);
}
