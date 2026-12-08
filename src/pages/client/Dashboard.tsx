import { useState, useMemo, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, ReferenceLine,
} from 'recharts';
import { ChevronLeft, ChevronRight, Clock, FileText, Download } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import Layout from '@/components/Layout';
import PortfolioMetricCard from '@/components/client/PortfolioMetricCard';
import PositionCard from '@/components/client/PositionCard';
import MaterialMiniCard from '@/components/client/MaterialMiniCard';
import {
  formatCurrency, formatPercent, getPortfolioHistory, timeAgo,
} from '@/data/mockData';
import type { PricePoint } from '@/data/mockData';
import type { ActivityItem, Reservation } from '@/api';
import type { MaterialResponse, BalanceOperationItem } from '@/api';

const TIME_RANGES = [
  { label: '1M', days: 30 },
  { label: '3M', days: 90 },
  { label: '6M', days: 180 },
  { label: '1Y', days: 365 },
  { label: 'ALL', days: 730 },
];

const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.08 },
  },
};

const itemVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: {
    opacity: 1, y: 0,
    transition: { duration: 0.5, ease: [0.16, 1, 0.3, 1] as [number, number, number, number] },
  },
};

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function formatDate(): string {
  return new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

// Build portfolio chart data from price history
function buildPortfolioChartData(history: PricePoint[]) {
  return history.map((h, i, arr) => {
    const prev = i > 0 ? arr[i - 1].price : h.price;
    return {
      date: h.date,
      value: h.price,
      change: h.price - prev,
    };
  });
}

// Custom chart tooltip
interface TooltipPayloadItem {
  value: number;
}
interface CustomTooltipProps {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  label?: string;
}
function CustomTooltip({ active, payload, label }: CustomTooltipProps) {
  if (!active || !payload?.length) return null;
  const val = payload[0].value;
  return (
    <div
      className="glass-panel"
      style={{
        padding: '12px 16px',
        borderRadius: 12,
        background: 'rgba(26, 26, 36, 0.95)',
        border: '1px solid rgba(255, 255, 255, 0.1)',
      }}
    >
      <p className="text-caption" style={{ color: '#55555E', marginBottom: 4 }}>
        {label}
      </p>
      <p className="text-mono-s" style={{ color: '#F5F5F0', fontWeight: 600 }}>
        {formatCurrency(val)}
      </p>
    </div>
  );
}

export default function ClientDashboard() {
  const { user } = useAuth();
  const [timeRange, setTimeRange] = useState('6M');
  const [apiDeals, setApiDeals] = useState<any[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [recentOps, setRecentOps] = useState<BalanceOperationItem[]>([]);
  const [serverTotals, setServerTotals] = useState<{
    totalInvested: number;
    portfolioValue: number;
    totalPnl: number;
    availableBalance?: number;
  } | null>(null);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [myDocuments, setMyDocuments] = useState<MaterialResponse[]>([]);

  // Load real data from API on mount
  useEffect(() => {
    if (!user?.id) return;
    setLoadError(false);
    // ТЗ-13 Задача 4: один round-trip — агрегатный эндпоинт кабинета
    import('@/api').then(m => m.clientsApi.getMyDashboard())
      .then((d) => {
        setServerTotals(d.totals);
        setRecentOps(d.recentBalanceOperations || []);
        setMyDocuments((d.documents || []) as unknown as MaterialResponse[]);
        // Маппим в форму, которую потребляют PositionCard/метрики ниже
        setApiDeals(d.deals.map((x) => ({
          deal: {
            id: x.dealId,
            companyName: x.companyName,
            ticker: x.ticker,
            status: x.status,
            pipelineStatus: x.pipelineStatus,
            currentPrice: x.currentPrice,
            dealDate: x.dealDate,
            coverUrl: x.coverUrl,
            // ТЗ-15: поля локапа для PositionCard (серверные значения)
            ipoDate: x.ipoDate,
            lockupMonths: x.lockupMonths,
            lockupEndDate: x.lockupEndDate,
            lockupDaysRemaining: x.lockupDaysRemaining,
            lockupExpired: x.lockupExpired,
            // история цен в агрегат не входит — график портфеля
            // использует существующий фолбэк (как и раньше со списком сделок)
            priceHistory: [],
          },
          investment: {
            userId: user.id,
            ...x.myInvestment,
          },
        })));
        // Load all client reservations (pending + approved + rejected)
        import('@/api').then(mm => mm.dealsApi.getClientReservations(user.id))
          .then(setReservations)
          .catch(() => setReservations([]));
      })
      .catch(() => setLoadError(true));
  }, [user?.id]);

  // Use API data only — no mock fallback
  const activeClient = user;
  const clientDeals = apiDeals;

  // ТЗ-13 Задача 4: метрики берём серверные (getMyDashboard.totals) —
  // фронт формулы P&L не дублирует.
  const { totalInvested, portfolioValue, totalPnl, isProfit } = useMemo(() => {
    const t = serverTotals;
    return {
      totalInvested: t?.totalInvested ?? 0,
      portfolioValue: t?.portfolioValue ?? 0,
      totalPnl: t?.totalPnl ?? 0,
      isProfit: (t?.totalPnl ?? 0) >= 0,
    };
  }, [serverTotals]);

  // Portfolio history for chart
  const days = TIME_RANGES.find(t => t.label === timeRange)?.days || 180;

  // Build portfolio history from REAL apiDeals with their priceHistory
  const portfolioHistory = useMemo(() => {
    if (apiDeals.length === 0) return getPortfolioHistory(days); // fallback to mock
    const now = new Date();
    const history: PricePoint[] = [];
    for (let i = days; i >= 0; i--) {
      const date = new Date(now);
      date.setDate(date.getDate() - i);
      const dateStr = date.toISOString().split('T')[0];

      let totalValue = 0;
      let hasData = false;
      for (const { deal, investment } of apiDeals) {
        const d = deal as any;
        const ph = (d.priceHistory || []) as any[];
        // Find closest price for this date
        const entry = ph.find((p: any) => p.createdAt?.startsWith(dateStr));
        if (entry) {
          const shares = investment.amount / investment.entryPrice;
          totalValue += shares * entry.price;
          hasData = true;
        } else if (ph.length > 0) {
          // Use nearest price
          const nearest = ph.reduce((closest: any, p: any) => {
            const pd = new Date(p.createdAt).getTime();
            const cd = new Date(closest.createdAt).getTime();
            const td = new Date(dateStr).getTime();
            return Math.abs(pd - td) < Math.abs(cd - td) ? p : closest;
          });
          const shares = investment.amount / investment.entryPrice;
          totalValue += shares * nearest.price;
          hasData = true;
        }
      }
      if (hasData) {
        history.push({ date: dateStr, price: Math.round(totalValue) });
      }
    }
    return history.length > 0 ? history : getPortfolioHistory(days);
  }, [apiDeals, days]);

  const chartData = useMemo(() => buildPortfolioChartData(portfolioHistory), [portfolioHistory]);

  // Sparkline data for Total Return card (last 30 points)
  const sparklineData = useMemo(() => {
    return portfolioHistory.slice(-30).map(p => ({ value: p.price }));
  }, [portfolioHistory]);

  // Mini bar distribution for Total Invested card
  const miniBars = useMemo(() => {
    const amounts = clientDeals.map(cd => cd.investment.amount);
    const max = Math.max(...amounts, 1);
    return amounts.map(a => a / max);
  }, [clientDeals]);

  // Materials — приходят агрегатным эндпоинтом (документы сделок-участий)
  const clientMaterials = useMemo(() => {
    return (myDocuments || [])
      .map((material: any) => ({ material, dealName: material.companyName || '' }))
      // Sort by uploadedAt/createdAt desc, take latest 8
      .sort((a, b) => new Date(b.material.uploadedAt || b.material.createdAt).getTime() - new Date(a.material.uploadedAt || a.material.createdAt).getTime())
      .slice(0, 8);
  }, [myDocuments]);

  const scrollMaterials = (dir: 'left' | 'right') => {
    const el = document.getElementById('materials-scroll');
    if (el) {
      const amount = dir === 'left' ? -300 : 300;
      el.scrollBy({ left: amount, behavior: 'smooth' });
    }
  };

  // Build client activity feed from deals, materials, and price history
  const clientActivities = useMemo<ActivityItem[]>(() => {
    const items: ActivityItem[] = [];
    // Deal creation events
    for (const { deal } of clientDeals) {
      items.push({
        id: `act_deal_${deal.id}`,
        type: 'deal_created',
        title: `Joined "${deal.companyName}"`,
        detail: `${deal.ticker} — ${deal.pipelineStatus}`,
        timestamp: deal.createdAt,
      });
    }
    // Material uploads
    for (const { material, dealName } of clientMaterials.slice(0, 6)) {
      items.push({
        id: `act_mat_${material.id}`,
        type: 'material_uploaded',
        title: `New material: ${material.title}`,
        detail: dealName,
        timestamp: material.uploadedAt,
      });
    }
    // Sort by timestamp desc, take latest 8
    return items
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
      .slice(0, 8);
  }, [clientDeals, clientMaterials]);

// ===== ACTIVITY ITEM =====
function ActivityRow({ activity, index }: { activity: ActivityItem; index: number }) {
  return (
    <motion.div
      variants={itemVariants}
      transition={{ delay: index * 0.05 }}
      className="flex gap-4 py-3"
    >
      <div className="flex flex-col items-center pt-1">
        <div className="w-2 h-2 rounded-full bg-[#B8A14E]" />
        <div className="w-px flex-1 mt-1" style={{ background: 'rgba(255,255,255,0.06)' }} />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-[14px] font-medium truncate" style={{ color: '#F5F5F0' }}>{activity.title}</p>
        <p className="text-caption mt-0.5" style={{ color: '#55555E' }}>{activity.detail}</p>
      </div>
      <span className="text-caption whitespace-nowrap mt-0.5" style={{ color: '#55555E' }}>
        {timeAgo(activity.timestamp)}
      </span>
    </motion.div>
  );
}

  return (
    <Layout role="user" showFooter>
      <motion.div
        variants={containerVariants}
        initial="hidden"
        animate="visible"
        className="mx-auto"
        style={{ maxWidth: 1200 }}
      >
        {/* Hero: Animated greeting */}
        <motion.section variants={itemVariants} className="mb-10">
          <motion.h2
            className="text-h2"
            style={{ color: '#F5F5F0', marginBottom: 8 }}
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] as [number, number, number, number] }}
          >
            {getGreeting()}, {(user?.name || activeClient?.name || 'User').split(' ')[0]}
          </motion.h2>
          <motion.p
            className="text-body-l"
            style={{ color: '#8A8A93' }}
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.1, ease: [0.16, 1, 0.3, 1] as [number, number, number, number] }}
          >
            Here&apos;s how your investments are performing &mdash; {formatDate()}
          </motion.p>
        </motion.section>

        {/* Key Metrics Row — ТЗ-16: добавлена карточка свободных средств */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-4 mb-10">
          <PortfolioMetricCard
            label="Portfolio Value"
            value={formatCurrency(portfolioValue)}
            subValue={isProfit ? `+${formatCurrency(totalPnl)} total gain` : `${formatCurrency(totalPnl)} total loss`}
            isPositive={isProfit}
            sparklineData={sparklineData}
            accentColor="green"
            index={0}
          />
          <PortfolioMetricCard
            label="Total Invested"
            value={formatCurrency(totalInvested)}
            accentColor="gold"
            index={1}
            miniBars={miniBars}
          />
          <PortfolioMetricCard
            label="Total Return"
            value={formatPercent((totalPnl / totalInvested) * 100)}
            subValue={`${isProfit ? '+' : ''}${formatCurrency(totalPnl)}`}
            isPositive={isProfit}
            accentColor={isProfit ? 'green' : 'red'}
            index={2}
          />
          {/* ТЗ-16: свободные средства (выходы из сделок) */}
          <PortfolioMetricCard
            label="Available Balance"
            value={formatCurrency(serverTotals?.availableBalance ?? 0)}
            subValue="available for reinvestment"
            isPositive={(serverTotals?.availableBalance ?? 0) > 0}
            accentColor="gold"
            index={3}
          />
        </section>

        {/* Portfolio Performance Chart */}
        <motion.section
          variants={itemVariants}
          className="mb-10"
          style={{
            background: 'var(--glass-bg)',
            backdropFilter: 'var(--glass-blur)',
            WebkitBackdropFilter: 'var(--glass-blur)',
            border: '1px solid var(--glass-border)',
            borderRadius: 16,
            padding: 24,
            boxShadow: 'var(--glass-shadow)',
          }}
        >
          {/* Chart Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-6 gap-4">
            <h3 className="text-h3" style={{ color: '#F5F5F0' }}>Portfolio Performance</h3>
            <div className="flex items-center gap-1">
              {TIME_RANGES.map(tr => (
                <button
                  key={tr.label}
                  onClick={() => setTimeRange(tr.label)}
                  className="px-3 py-1.5 text-[12px] font-semibold rounded-md transition-all duration-200"
                  style={{
                    background: timeRange === tr.label ? 'rgba(184, 161, 78, 0.15)' : 'transparent',
                    color: timeRange === tr.label ? '#B8A14E' : '#55555E',
                    border: timeRange === tr.label ? '1px solid rgba(184, 161, 78, 0.3)' : '1px solid transparent',
                  }}
                >
                  {tr.label}
                </button>
              ))}
            </div>
          </div>

          {/* Chart */}
          <ResponsiveContainer width="100%" height={340}>
            <AreaChart data={chartData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="portfolioGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={isProfit ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)'} />
                  <stop offset="100%" stopColor="transparent" />
                </linearGradient>
              </defs>
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="rgba(255, 255, 255, 0.03)"
                vertical={false}
              />
              <XAxis
                dataKey="date"
                tick={{ fill: '#55555E', fontSize: 11, fontFamily: 'Inter, system-ui' }}
                tickFormatter={(val: string) => {
                  const d = new Date(val);
                  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
                }}
                axisLine={{ stroke: 'rgba(255, 255, 255, 0.06)' }}
                tickLine={false}
              />
              <YAxis
                tick={{ fill: '#55555E', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                tickFormatter={(val: number) => formatCurrency(val)}
                axisLine={false}
                tickLine={false}
                width={70}
              />
              <Tooltip content={<CustomTooltip />} />
              <ReferenceLine
                y={totalInvested}
                stroke="rgba(255, 255, 255, 0.15)"
                strokeDasharray="6 4"
                label={{
                  value: 'Your Investment',
                  position: 'insideTopRight',
                  fill: '#55555E',
                  fontSize: 11,
                  fontFamily: 'Inter, system-ui',
                }}
              />
              <Area
                type="monotone"
                dataKey="value"
                stroke={isProfit ? '#10B981' : '#EF4444'}
                strokeWidth={2.5}
                fill="url(#portfolioGradient)"
                animationDuration={1800}
                animationEasing="ease-out"
                dot={false}
                activeDot={{ r: 6, fill: '#fff', stroke: isProfit ? '#10B981' : '#EF4444', strokeWidth: 2 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </motion.section>

        {/* My Positions */}
        <motion.section variants={itemVariants} className="mb-10">
          <div className="mb-6">
            <h3 className="text-h3" style={{ color: '#F5F5F0', marginBottom: 4 }}>Your Investments</h3>
            <p className="text-body" style={{ color: '#8A8A93' }}>Approved positions across all your deals</p>
          </div>

          {loadError ? (
            <div
              className="glass-panel text-center py-16"
              style={{ borderRadius: 16 }}
            >
              <h4 className="text-h4" style={{ color: '#F5F5F0', marginBottom: 8 }}>Failed to load data</h4>
              <p className="text-body" style={{ color: '#8A8A93', maxWidth: 400, margin: '0 auto' }}>
                Unable to load your investments. Please refresh the page.
              </p>
            </div>
          ) : clientDeals.length === 0 ? (
            <div
              className="glass-panel text-center py-16"
              style={{ borderRadius: 16 }}
            >
              <img src="/empty-deals.svg" alt="No positions" className="w-32 h-32 mx-auto mb-4 opacity-40" />
              <h4 className="text-h4" style={{ color: '#F5F5F0', marginBottom: 8 }}>No active investments</h4>
              <p className="text-body" style={{ color: '#8A8A93', maxWidth: 400, margin: '0 auto' }}>
                Your deals will appear here once the admin assigns you to a package.
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {clientDeals.map(({ deal, investment }, i) => (
                  <PositionCard
                    key={deal.id}
                    deal={deal}
                    investment={investment}
                    index={i}
                  />
                ))}
              </div>
            </>
          )}
        </motion.section>

        {/* ТЗ-17/18: история операций со свободными средствами */}
        {recentOps.length > 0 && (
          <section className="mb-10">
            <div className="mb-3">
              <h3 className="text-h3" style={{ color: '#F5F5F0', marginBottom: 4 }}>Available Balance — Activity</h3>
              <p className="text-body" style={{ color: '#8A8A93' }}>Deposits, withdrawals, deal entries and exits</p>
            </div>
            <div className="glass-panel" style={{ padding: '8px 20px' }}>
              {recentOps.map((op) => {
                const positive = op.type === 'deposit' || op.type === 'investment_refund' || op.type === 'exit_credit';
                const labels: Record<string, string> = {
                  deposit: 'Deposit', withdrawal: 'Withdrawal', investment: 'Deal Entry',
                  investment_refund: 'Refund from Deal', exit_credit: 'Partial Exit',
                };
                return (
                  <div key={op.id} className="flex items-center justify-between py-3" style={{ borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                    <div>
                      <p className="text-[14px]" style={{ color: '#F5F5F0' }}>{labels[op.type] || op.type}</p>
                      <p className="text-caption" style={{ color: '#55555E' }}>
                        {new Date(op.createdAt).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })} · {op.note}
                      </p>
                    </div>
                    <span className="text-mono-s" style={{ color: positive ? '#10B981' : '#EF4444', fontFamily: "'JetBrains Mono', monospace" }}>
                      {positive ? '+' : '−'}{formatCurrency(op.amount)}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        )}


        {/* Reserved Deals */}
        {reservations.length > 0 && (
          <motion.section variants={itemVariants} className="mb-10">
            <div className="mb-6">
              <h3 className="text-h3" style={{ color: '#F5F5F0', marginBottom: 4 }}>Reserved Deals</h3>
              <p className="text-body" style={{ color: '#8A8A93' }}>Your reservations and their status</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {reservations.map((res, i) => {
                const statusStyles: Record<string, { border: string; bg: string; text: string }> = {
                  pending:  { border: '#F59E0B', bg: 'rgba(245,158,11,0.15)', text: '#F59E0B' },
                  approved: { border: '#10B981', bg: 'rgba(16,185,129,0.15)', text: '#10B981' },
                  rejected: { border: '#EF4444', bg: 'rgba(239,68,68,0.15)', text: '#EF4444' },
                };
                const s = statusStyles[res.status] || statusStyles['pending'];
                return (
                  <motion.div
                    key={res.id}
                    initial={{ opacity: 0, y: 15 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: i * 0.08 }}
                    className="glass-panel p-5"
                    style={{ borderLeft: `3px solid ${s.border}` }}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[12px] font-bold px-2.5 py-0.5 rounded-md bg-white/5 text-[#F5F5F0]">
                        {res.dealTicker}
                      </span>
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full uppercase" style={{ background: s.bg, color: s.text }}>
                        {res.status}
                      </span>
                    </div>
                    <h4 className="text-h4 mb-1" style={{ color: '#F5F5F0' }}>{res.dealName}</h4>
                    <div className="flex items-center gap-1 mb-3">
                      <Clock size={12} style={{ color: '#55555E' }} />
                      <span className="text-caption" style={{ color: '#55555E' }}>
                        {new Date(res.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                        {res.updatedAt && res.status !== 'pending' && ` → ${new Date(res.updatedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-[10px] uppercase" style={{ color: '#55555E' }}>Reserved</p>
                        <p className="text-mono-s" style={{ color: '#F5F5F0' }}>{formatCurrency(res.amount)}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-[10px] uppercase" style={{ color: '#55555E' }}>Shares</p>
                        <p className="text-mono-s" style={{ color: '#F5F5F0' }}>
                          {(res.amount / res.entryPrice).toFixed(2)}
                        </p>
                      </div>
                    </div>
                    {res.isLead && (
                      <span className="text-[11px] font-bold mt-2 inline-block px-2 py-0.5 rounded" style={{ background: 'rgba(184,161,78,0.15)', color: '#B8A14E' }}>
                        Lead Investor
                      </span>
                    )}
                  </motion.div>
                );
              })}
            </div>
          </motion.section>
        )}


        {/* Recent Materials */}
        {clientMaterials.length > 0 && (
          <motion.section variants={itemVariants} className="mb-10">
            <div className="mb-6">
              <h3 className="text-h3" style={{ color: '#F5F5F0', marginBottom: 4 }}>Deal Materials</h3>
              <p className="text-body" style={{ color: '#8A8A93' }}>Documents and resources from your investments</p>
            </div>

            <div className="relative">
              {/* Scroll container */}
              <div
                id="materials-scroll"
                className="flex gap-4 overflow-x-auto pb-4"
                style={{
                  scrollSnapType: 'x mandatory',
                  scrollbarWidth: 'thin',
                  msOverflowStyle: 'none',
                }}
              >
                {clientMaterials.map(({ material, dealName }, i) => (
                  <MaterialMiniCard
                    key={material.id}
                    material={material}
                    dealName={dealName}
                    index={i}
                    compact
                  />
                ))}
              </div>

              {/* Scroll arrows (desktop) */}
              <button
                onClick={() => scrollMaterials('left')}
                className="hidden md:flex absolute left-0 top-1/2 -translate-y-1/2 -translate-x-4 w-10 h-10 items-center justify-center rounded-full glass-panel"
                style={{ zIndex: 10 }}
              >
                <ChevronLeft size={18} color="#8A8A93" />
              </button>
              <button
                onClick={() => scrollMaterials('right')}
                className="hidden md:flex absolute right-0 top-1/2 -translate-y-1/2 translate-x-4 w-10 h-10 items-center justify-center rounded-full glass-panel"
                style={{ zIndex: 10 }}
              >
                <ChevronRight size={18} color="#8A8A93" />
              </button>

              {/* Fade gradients */}
              <div
                className="hidden md:block absolute left-0 top-0 bottom-4 w-12 pointer-events-none"
                style={{ background: 'linear-gradient(to right, var(--bg-base), transparent)' }}
              />
              <div
                className="hidden md:block absolute right-0 top-0 bottom-4 w-12 pointer-events-none"
                style={{ background: 'linear-gradient(to left, var(--bg-base), transparent)' }}
              />
            </div>
          </motion.section>
        )}

        {/* My Documents — files attached to me by the admin */}
        {myDocuments.length > 0 && (
          <motion.section variants={itemVariants} className="mb-10">
            <div className="mb-6">
              <h3 className="text-h3" style={{ color: '#F5F5F0', marginBottom: 4 }}>My Documents</h3>
              <p className="text-body" style={{ color: '#8A8A93' }}>Documents provided by your manager</p>
            </div>
            <div className="glass-panel" style={{ padding: '8px 24px' }}>
              {myDocuments.map((doc) => (
                <div
                  key={doc.id}
                  className="flex items-center gap-3 py-3.5"
                  style={{ borderBottom: '1px solid rgba(255,255,255,0.04)' }}
                >
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                    style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.06)' }}
                  >
                    <FileText size={15} style={{ color: '#B8A14E' }} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[14px] font-medium truncate" style={{ color: '#F5F5F0' }}>
                      {doc.title}
                    </p>
                    <p className="text-caption" style={{ color: '#55555E' }}>
                      {doc.fileSize
                        ? doc.fileSize >= 1024 * 1024
                          ? `${(doc.fileSize / 1024 / 1024).toFixed(1)} MB`
                          : `${Math.max(1, Math.round(doc.fileSize / 1024))} KB`
                        : '—'}
                      {' · '}
                      {new Date(doc.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                    </p>
                  </div>
                  <a
                    href={`/api/v1/materials/${doc.id}/download`}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[12px] font-semibold shrink-0"
                    style={{
                      background: 'rgba(184,161,78,0.1)',
                      border: '1px solid rgba(184,161,78,0.25)',
                      color: '#B8A14E',
                    }}
                  >
                    <Download size={12} />
                    Download
                  </a>
                </div>
              ))}
            </div>
          </motion.section>
        )}

        {/* Recent Activity */}
        {clientActivities.length > 0 && (
          <motion.section variants={itemVariants} className="mb-10">
            <div className="mb-6">
              <h3 className="text-h3" style={{ color: '#F5F5F0', marginBottom: 4 }}>Recent Activity</h3>
              <p className="text-body" style={{ color: '#8A8A93' }}>Latest updates from your investments</p>
            </div>
            <div className="glass-panel" style={{ padding: '20px 24px' }}>
              {clientActivities.map((activity, i) => (
                <ActivityRow key={activity.id} activity={activity} index={i} />
              ))}
            </div>
          </motion.section>
        )}
      </motion.div>
    </Layout>
  );
}
