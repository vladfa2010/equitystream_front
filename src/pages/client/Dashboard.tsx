import { useState, useMemo, useEffect } from 'react';
import { motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Clock, FileText, Download, Plus, Minus, Briefcase, Undo2, Percent, DollarSign, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import Layout from '@/components/Layout';
import AnalyticsChart from '@/components/blocks/AnalyticsChart';
import AnimatedList, { type AnimatedListItem } from '@/components/react-bits/animated-list';
import FooterWordmark from '@/components/blocks/FooterWordmark';
import { DashboardHero, type DashboardHeroMetric } from '@/components/blocks/DashboardHero';
import PositionCard from '@/components/client/PositionCard';
import MaterialMiniCard from '@/components/client/MaterialMiniCard';
import {
  formatCurrency, formatPercent, timeAgo,
} from '@/data/mockData';
import type { ActivityItem, Reservation } from '@/api';
import type { MaterialResponse, BalanceOperationItem } from '@/api';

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

function buildAnalyticsSeries(pts: { date: string; value: number }[]) {
  if (pts.length === 0) return {};
  const dayLabel = (d: string) =>
    new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const last = (n: number) => {
    const slice = pts.slice(-n);
    return { values: slice.map(p => p.value), labels: slice.map(p => dayLabel(p.date)) };
  };
  // 12M — месячная агрегация: последняя точка каждого месяца
  const byMonth = new Map<string, { date: string; value: number }>();
  for (const p of pts) {
    const m = p.date.slice(0, 7);
    if (!byMonth.has(m) || p.date > byMonth.get(m)!.date) byMonth.set(m, p);
  }
  const months = Array.from(byMonth.values());
  return {
    '7D': last(7),
    '30D': last(30),
    '12M': {
      values: months.map(p => p.value),
      labels: months.map(p => new Date(p.date + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })),
    },
  };
}

export default function ClientDashboard() {
  const { user } = useAuth();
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
  /** Реальная история портфеля от сервера (price_history), без моков */
  const [portfolioHistoryServer, setPortfolioHistoryServer] = useState<{ date: string; value: number }[]>([]);
  // Режим приватности: суммы на главной по умолчанию заблюрены,
  // разблюриваются глазиком в хиро. Выбор запоминается в localStorage.
  const [privacyOn, setPrivacyOn] = useState(() => localStorage.getItem('privacy-blur') !== '0');
  const togglePrivacy = () => {
    setPrivacyOn((prev) => {
      localStorage.setItem('privacy-blur', prev ? '0' : '1');
      return !prev;
    });
  };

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
        setPortfolioHistoryServer(d.portfolioHistory || []);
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
            // история цен по сделкам не нужна — график портфеля строится
            // серверными точками portfolioHistory (price_history)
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

  // Серия для графика Portfolio Performance (ReactBits analytics-2):
  // 7D/30D — дневные точки, 12M — месячная агрегация. Реальные данные.
  const analyticsSeries = useMemo(
    () => buildAnalyticsSeries(portfolioHistoryServer),
    [portfolioHistoryServer],
  );

  // Hero-34: приветствие + табы метрик (ReactBits Pro, WebGL-фон).
  // Заголовок баннера статичен — Portfolio Value; табы внизу — остальные три.
  const heroMetrics = useMemo<DashboardHeroMetric[]>(() => {
    const balance = serverTotals?.availableBalance ?? 0;
    const pnlPercent = totalInvested > 0 ? (totalPnl / totalInvested) * 100 : 0;
    return [
      {
        name: 'Total Invested',
        value: formatCurrency(totalInvested),
        status: formatCurrency(totalInvested),
        detail: `${formatCurrency(totalInvested)} invested across ${clientDeals.length} deals.`,
        sea: { height: 0.62, chop: 1.2, speed: 1.15, foam: 1.25 },
      },
      {
        name: 'Total Return',
        value: formatPercent(pnlPercent),
        status: formatPercent(pnlPercent),
        detail: `${formatPercent(pnlPercent)} (${isProfit ? '+' : ''}${formatCurrency(totalPnl)}) unrealized ${isProfit ? 'gain' : 'loss'} across all positions.`,
        sea: { height: 1.3, chop: 0.8, speed: 0.88, foam: 1.1 },
      },
      {
        name: 'Available Balance',
        value: formatCurrency(balance),
        status: formatCurrency(balance),
        detail: `${formatCurrency(balance)} available for reinvestment.`,
        sea: { height: 2.0, chop: 1.05, speed: 0.72, foam: 2.2 },
      },
    ];
  }, [totalInvested, totalPnl, isProfit, clientDeals.length, serverTotals]);

  // AnimatedList (ReactBits) — лента операций по свободным средствам
  const activityItems = useMemo<AnimatedListItem[]>(() => {
    const labels: Record<string, string> = {
      deposit: 'Deposit', withdrawal: 'Withdrawal', investment: 'Deal Entry',
      investment_refund: 'Refund from Deal', exit_credit: 'Partial Exit',
    };
    const icons: Record<string, React.ReactNode> = {
      deposit: <Plus size={20} />, withdrawal: <Minus size={20} />,
      investment: <Briefcase size={20} />, investment_refund: <Undo2 size={20} />,
      exit_credit: <Percent size={20} />,
    };
    return recentOps.slice(0, 10).map((op) => {
      const positive = op.type === 'deposit' || op.type === 'investment_refund' || op.type === 'exit_credit';
      const color = positive ? '#10B981' : '#EF4444';
      return {
        id: op.id,
        title: labels[op.type] || op.type,
        description: (
          <>
            {op.note ? <>{op.note} · </> : null}
            <span className="privacy-amount" style={{ color, fontFamily: "'JetBrains Mono', monospace" }}>
              {positive ? '+' : '−'}{formatCurrency(op.amount)}
            </span>
          </>
        ),
        time: new Date(op.createdAt).toLocaleDateString('en-US', { day: 'numeric', month: 'short' }),
        icon: <span style={{ color }}>{icons[op.type] || <DollarSign size={20} />}</span>,
      };
    });
  }, [recentOps]);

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
        className={"mx-auto" + (privacyOn ? " privacy-on" : "")}
        style={{ maxWidth: 1200 }}
      >
        {/* Hero — ReactBits Pro hero-34: приветствие + табы метрик (WebGL) */}
        <motion.section
          variants={itemVariants}
          className="relative mb-10"
          style={{ borderRadius: 16, overflow: 'hidden', border: '1px solid rgba(255,255,255,0.08)' }}
        >
          <DashboardHero
            greeting={`${getGreeting()}, ${(user?.name || activeClient?.name || 'User').split(' ')[0]}`}
            headline={{ name: 'Portfolio Value', status: formatCurrency(portfolioValue) }}
            metrics={heroMetrics}
          />
          <button
            type="button"
            onClick={togglePrivacy}
            aria-label={privacyOn ? 'Show amounts' : 'Hide amounts'}
            title={privacyOn ? 'Show amounts' : 'Hide amounts'}
            className="absolute top-3 right-3 z-30 flex h-9 w-9 items-center justify-center rounded-full transition-colors"
            style={{
              background: 'rgba(255,255,255,0.06)',
              border: '1px solid rgba(255,255,255,0.14)',
              color: privacyOn ? '#8A8A93' : '#B8A14E',
              backdropFilter: 'blur(8px)',
              cursor: 'pointer',
            }}
          >
            {privacyOn ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
        </motion.section>

        {/* Portfolio Performance — ReactBits Pro analytics-2 на реальных данных */}
        <motion.section variants={itemVariants} className="mb-10">
          <div className="mb-4">
            <h3 className="text-h3" style={{ color: '#F5F5F0', marginBottom: 4 }}>Portfolio Performance</h3>
            <p className="text-body" style={{ color: '#8A8A93' }}>Daily portfolio value based on deal prices</p>
          </div>
          <div style={{ borderRadius: 16, overflow: 'hidden' }}>
            <AnalyticsChart title="Portfolio value" series={analyticsSeries} />
          </div>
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
            <AnimatedList
              items={activityItems}
              theme="dark"
              position="top"
              entrance="blur"
              interval={3200}
              duration={1}
              initialCount={Math.max(0, activityItems.length - 2)}
              maxItems={Math.max(activityItems.length, 1)}
              gap={12}
              radius={24}
              padding={14}
              iconSize={44}
              fade={160}
              dim={0.6}
              height={Math.max(activityItems.length, 1) * 72 + Math.max(activityItems.length - 1, 0) * 12}
            />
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

      {/* Футер — гигантский вордмарк EquityStream со spotlight-эффектом */}
      <FooterWordmark wordmark="EquityStream" />
    </Layout>
  );
}
