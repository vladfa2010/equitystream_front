import { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import Avatar from '@/components/Avatar';
import { useParams, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  Pencil,
  UserX,
  UserCheck,
  TrendingUp,
  TrendingDown,
  Briefcase,
  Mail,
  Phone,
  Image,
  Link2,
  Calendar,
  Clock,
  User,
  ExternalLink,
  StickyNote,
  KeyRound,
  Lock,
  Copy,
  CheckCircle,
  FileText,
  Download,
  DollarSign,
  Trash2,
  Upload,
  Loader2,
} from 'lucide-react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import Layout from '@/components/Layout';
import { formatCurrency, formatPercent } from '@/data/mockData';
import type { PricePoint } from '@/data/mockData';
import { clientsApi, dealsApi, materialsApi } from '@/api';
import type { ClientResponse, MaterialResponse, BalanceOperationItem, BalanceSummary } from '@/api';
import EditClientModal from '@/components/clients/EditClientModal';

const easeExpo = [0.16, 1, 0.3, 1] as [number, number, number, number];

function getClientName(c: ClientResponse): string {
  return c.name || 'Unknown';
}

/* ═══════════════════════════════════════════
   Profile Info Field
   ═══════════════════════════════════════════ */
function ProfileField({
  label,
  value,
  icon,
  href,
}: {
  label: string;
  value: string;
  icon?: React.ReactNode;
  href?: string;
}) {
  const content = (
    <div className="flex items-center gap-2">
      {icon}
      <span className="text-[13px] truncate" style={{ color: href ? '#B8A14E' : '#F5F5F0' }}>
        {value}
      </span>
    </div>
  );

  return (
    <div className="flex items-start gap-2">
      <span className="text-[11px] uppercase mt-0.5" style={{ color: '#55555E', fontWeight: 500, minWidth: 90 }}>{label}</span>
      {href ? (
        <a href={href} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 group">
          {content}
          <ExternalLink size={10} className="opacity-0 group-hover:opacity-100 transition-opacity" style={{ color: '#B8A14E' }} />
        </a>
      ) : (
        content
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════
   Document Link
   ═══════════════════════════════════════════ */
function DocLink({ label, url, icon }: { label: string; url: string | null; icon: React.ReactNode }) {
  if (!url) {
    return (
      <div className="flex items-center gap-2">
        <span style={{ color: '#55555E' }}>{icon}</span>
        <span className="text-[12px] font-medium" style={{ color: '#55555E' }}>{label}</span>
        <span className="text-[11px] ml-auto" style={{ color: '#55555E' }}>Not uploaded</span>
      </div>
    );
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="flex items-center gap-2 p-2 rounded-lg transition-colors group"
      style={{ background: 'rgba(16,185,129,0.06)' }}
      onMouseEnter={e => { e.currentTarget.style.background = 'rgba(16,185,129,0.12)'; }}
      onMouseLeave={e => { e.currentTarget.style.background = 'rgba(16,185,129,0.06)'; }}
    >
      <span style={{ color: '#10B981' }}>{icon}</span>
      <span className="text-[12px] font-medium" style={{ color: '#10B981' }}>{label}</span>
      <Link2 size={12} className="opacity-0 group-hover:opacity-100 transition-opacity ml-auto" style={{ color: '#10B981' }} />
    </a>
  );
}

interface ClientPosition {
  deal: any;
  investment: any;
  shares: number;
  currentValue: number;
  pnl: number;
  pnlPercent: number;
}

interface ChartDataPoint {
  date: string;
  value: number;
}

export default function ClientDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [client, setClient] = useState<ClientResponse | null>(null);
  const [clientDeals, setClientDeals] = useState<any[]>([]);
  const [, setLoading] = useState(true);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isSetPasswordModalOpen, setIsSetPasswordModalOpen] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [passwordCopied, setPasswordCopied] = useState(false);
  const [setPasswordMessage, setSetPasswordMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [chartRange, setChartRange] = useState<'1M' | '3M' | '6M' | '1Y' | 'ALL'>('ALL');
  const [resetMessage, setResetMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [documents, setDocuments] = useState<MaterialResponse[]>([]);
  // ТЗ-17: свободные средства клиента (ledger)
  const [balanceOps, setBalanceOps] = useState<BalanceOperationItem[]>([]);
  const [balanceSummary, setBalanceSummary] = useState<BalanceSummary | null>(null);
  // ТЗ-17: удаление записи ledger (причина обязательна, след в audit_log)
  const [deletingOpId, setDeletingOpId] = useState<string | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [showBalanceModal, setShowBalanceModal] = useState(false);
  const [balanceOpType, setBalanceOpType] = useState<'deposit' | 'withdrawal'>('deposit');
  const [balanceAmount, setBalanceAmount] = useState('');
  const [balanceNote, setBalanceNote] = useState('');
  const [balanceRequestId, setBalanceRequestId] = useState('');
  const [balanceSaving, setBalanceSaving] = useState(false);
  const [balanceMsg, setBalanceMsg] = useState<string | null>(null);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const docFileInputRef = useRef<HTMLInputElement>(null);

  // Load client + their documents
  useEffect(() => {
    if (!id) return;
    setLoading(true);
    Promise.all([
      clientsApi.getById(id),
      dealsApi.getAll(),
      materialsApi.getAll({ clientId: id }).catch(() => [] as MaterialResponse[]),
      clientsApi.getBalanceOperations(id, { limit: 100 }).catch(() => null),
      clientsApi.getBalanceSummary(id).catch(() => null),
    ]).then(([clientData, allDeals, docs, ops, summary]) => {
      setClient(clientData);
      // Filter deals where this client has investments
      const dealsWithClient = (allDeals || []).filter((d: any) =>
        d.investments?.some((i: any) => i.userId === id)
      );
      setClientDeals(dealsWithClient);
      setDocuments(docs || []);
      setBalanceOps(ops?.data || []);
      setBalanceSummary(summary || null);
      setLoading(false);
    }).catch(() => setLoading(false));
  }, [id]);

  // ТЗ-17: ручные операции со свободными средствами
  const openBalanceModal = (type: 'deposit' | 'withdrawal') => {
    setBalanceOpType(type);
    setBalanceAmount('');
    setBalanceNote('');
    setBalanceMsg(null);
    setBalanceRequestId(crypto.randomUUID());
    setShowBalanceModal(true);
  };

  const handleBalanceOp = async () => {
    if (!id) return;
    setBalanceSaving(true);
    try {
      await clientsApi.createBalanceOperation(id, {
        type: balanceOpType,
        amount: parseFloat(balanceAmount),
        note: balanceNote.trim(),
        requestId: balanceRequestId,
      });
      setShowBalanceModal(false);
      const [c, ops, summary] = await Promise.all([
        clientsApi.getById(id),
        clientsApi.getBalanceOperations(id, { limit: 100 }),
        clientsApi.getBalanceSummary(id),
      ]);
      setClient(c);
      setBalanceOps(ops.data || []);
      setBalanceSummary(summary || null);
    } catch (err: any) {
      setBalanceMsg(err?.message || 'Operation failed.');
    } finally {
      setBalanceSaving(false);
    }
  };

  const refreshBalanceData = async () => {
    if (!id) return;
    const [c, ops, summary] = await Promise.all([
      clientsApi.getById(id),
      clientsApi.getBalanceOperations(id, { limit: 100 }),
      clientsApi.getBalanceSummary(id),
    ]);
    setClient(c);
    setBalanceOps(ops.data || []);
    setBalanceSummary(summary || null);
  };

  const handleDeleteOperation = async () => {
    if (!id || !deletingOpId || !deleteReason.trim()) return;
    setDeleteBusy(true);
    try {
      await clientsApi.deleteBalanceOperation(id, deletingOpId, deleteReason.trim());
      setDeletingOpId(null);
      setDeleteReason('');
      await refreshBalanceData();
    } catch (err: any) {
      alert(err?.message || 'Delete failed.');
    } finally {
      setDeleteBusy(false);
    }
  };

  // Compute client's positions across all deals
  const positions: ClientPosition[] = useMemo(() => {
    if (!client || !clientDeals.length) return [];
    const result: ClientPosition[] = [];
    for (const deal of clientDeals) {
      const investment = deal.investments?.find((ci: any) => ci.userId === client.id);
      if (investment) {
        const shares = investment.amount / investment.entryPrice;
        const currentValue = shares * deal.currentPrice;
        const pnl = currentValue - investment.amount;
        const pnlPercent = (pnl / investment.amount) * 100;
        result.push({ deal, investment, shares, currentValue, pnl, pnlPercent });
      }
    }
    return result;
  }, [client, clientDeals]);

  // Compute portfolio history for this client
  const portfolioHistory: ChartDataPoint[] = useMemo(() => {
    if (!client || positions.length === 0) return [];

    const now = new Date();
    const rangeMap: Record<string, number> = {
      '1M': 30,
      '3M': 90,
      '6M': 180,
      '1Y': 365,
      ALL: 730,
    };
    const days = rangeMap[chartRange] || 730;

    const history: ChartDataPoint[] = [];

    for (let i = days; i >= 0; i--) {
      const date = new Date(now);
      date.setDate(date.getDate() - i);
      const dateStr = date.toISOString().split('T')[0];

      let totalValue = 0;
      for (const pos of positions) {
        const priceHistory = pos.deal.priceHistory || [];
        const ph = priceHistory.find((p: PricePoint) => p.date === dateStr);
        if (ph) {
          const val = pos.shares * ph.price;
          totalValue += val;
        } else if (priceHistory.length > 0) {
          // interpolate from nearest point
          const nearest = priceHistory.reduce(
            (closest: PricePoint, p: PricePoint) => {
              const pd = new Date(p.date).getTime();
              const cd = new Date(closest.date).getTime();
              const td = date.getTime();
              return Math.abs(pd - td) < Math.abs(cd - td) ? p : closest;
            },
            priceHistory[0]
          );
          if (nearest) {
            totalValue += pos.shares * nearest.price;
          }
        }
      }

      if (totalValue > 0) {
        history.push({ date: dateStr, value: Math.round(totalValue) });
      }
    }

    return history;
  }, [client, positions, chartRange]);

  // Summary metrics
  const metrics = useMemo(() => {
    if (!client || positions.length === 0) {
      return {
        totalInvested: 0,
        currentValue: 0,
        totalPnl: 0,
        totalPnlPercent: 0,
        dealCount: 0,
        avgReturn: 0,
      };
    }
    const totalInvested = positions.reduce((s, p) => s + p.investment.amount, 0);
    const currentValue = positions.reduce((s, p) => s + p.currentValue, 0);
    const totalPnl = currentValue - totalInvested;
    const totalPnlPercent = totalInvested > 0 ? (totalPnl / totalInvested) * 100 : 0;
    const avgReturn = positions.reduce((s, p) => s + p.pnlPercent, 0) / positions.length;
    return {
      totalInvested,
      currentValue,
      totalPnl,
      totalPnlPercent,
      dealCount: positions.length,
      avgReturn,
    };
  }, [client, positions]);

  // Client-specific activities (placeholder)
  interface ActivityItem {
    id: string;
    type: string;
    title: string;
    detail: string;
    timestamp: string;
  }
  const clientActivities = useMemo<ActivityItem[]>(() => {
    if (!client || positions.length === 0) return [];
    // Build activity from real client positions
    return positions.map((pos, i) => ({
      id: `act_${i}`,
      type: 'deal_created' as const,
      title: `Joined "${pos.deal?.companyName || 'Deal'}"`,
      detail: `${formatCurrency(pos.investment?.amount || 0)} at $${(pos.investment?.entryPrice || 0).toFixed(2)}`,
      timestamp: pos.investment?.createdAt || new Date().toISOString(),
    })).slice(0, 8);
  }, [client, positions]);

  // ---- Client documents ----
  const refreshDocuments = useCallback(async () => {
    if (!id) return;
    try {
      const docs = await materialsApi.getAll({ clientId: id });
      setDocuments(docs || []);
    } catch (err) {
      console.error('Failed to load documents:', err);
    }
  }, [id]);

  const handleUploadDocument = useCallback(async (file: File) => {
    if (!id || !file) return;
    setUploadingDoc(true);
    setDocError(null);
    try {
      await materialsApi.upload(file, { clientId: id, title: file.name.replace(/\.[^.]+$/, '') });
      await refreshDocuments();
    } catch (err: any) {
      setDocError(err?.message || 'Failed to upload document.');
    } finally {
      setUploadingDoc(false);
      if (docFileInputRef.current) docFileInputRef.current.value = '';
    }
  }, [id, refreshDocuments]);

  const handleDeleteDocument = useCallback(async (docId: string, title: string) => {
    if (!window.confirm(`Delete document "${title}"? It can be restored within 30 days.`)) return;
    try {
      await materialsApi.delete(docId);
      setDocuments((prev) => prev.filter((d) => d.id !== docId));
    } catch (err: any) {
      setDocError(err?.message || 'Failed to delete document.');
    }
  }, []);

  const formatFileSize = (bytes: number | null) => {
    if (!bytes) return '—';
    if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${bytes} B`;
  };

  const handleToggleStatus = useCallback(async () => {
    if (!client) return;
    const newStatus = client.status === 'active' ? 'inactive' : 'active';
    try {
      const updated = await clientsApi.update(client.id, { status: newStatus });
      setClient(updated);
    } catch (err) {
      console.error('Failed to update status:', err);
    }
  }, [client]);

  const handleApprove = useCallback(async () => {
    if (!client) return;
    try {
      const updated = await clientsApi.update(client.id, { status: 'active' });
      setClient(updated);
    } catch (err) {
      console.error('Failed to approve client:', err);
    }
  }, [client]);

  const handleSaveClient = useCallback(
    async (updated: Partial<ClientResponse>) => {
      if (!client) return;
      try {
        await clientsApi.update(client.id, {
          name: updated.name,
          role: updated.role,
          email: updated.email,
          phone: updated.phone || undefined,
          notes: updated.notes || undefined,
          status: updated.status,
        });
        // Refresh client data from backend
        const refreshed = await clientsApi.getById(client.id);
        if (refreshed) setClient(refreshed);
      } catch (err) {
        console.error('Failed to update client:', err);
      }
    },
    [client]
  );

  const handleDeleteClient = useCallback(
    async (clientId: string) => {
      try {
        // Remove client's investments from all deals first
        const allDeals = await dealsApi.getAll();
        for (const deal of (allDeals || [])) {
          const clientInvs = (deal.investments || []).filter((i: any) => i.userId === clientId);
          for (const inv of clientInvs) {
            await dealsApi.removeInvestment(deal.id, inv.id);
          }
        }
        // Then delete the client
        await clientsApi.delete(clientId);
        navigate('/admin/clients');
      } catch (err) {
        console.error('Failed to delete client:', err);
      }
    },
    [navigate]
  );

  const handleResetPassword = useCallback(async () => {
    if (!client) return;
    if (!window.confirm(`Reset password for ${client.name || client.email}? A new password will be emailed to ${client.email}.`)) {
      return;
    }
    try {
      const result = await clientsApi.resetPassword(client.id);
      if (result.emailSent) {
        setResetMessage({ type: 'success', text: `Password reset. New password emailed to ${client.email}.` });
      } else {
        setResetMessage({
          type: 'error',
          text: `Password was changed, but email was not sent: ${result.emailError || 'unknown error'}. Check RESEND_API_KEY.`,
        });
      }
    } catch (err: any) {
      setResetMessage({ type: 'error', text: err.message || 'Failed to reset password.' });
    }
  }, [client]);

  const handleSetPassword = useCallback(async () => {
    if (!client || !newPassword) return;
    try {
      const result = await clientsApi.setPassword(client.id, newPassword);
      setSetPasswordMessage({ type: 'success', text: `Password set for ${client.name || client.email}. Copy and send it manually.` });
      setNewPassword(result.newPassword);
    } catch (err: any) {
      setSetPasswordMessage({ type: 'error', text: err.message || 'Failed to set password.' });
    }
  }, [client, newPassword]);

  const handleCopyPassword = useCallback(async () => {
    if (!newPassword) return;
    try {
      await navigator.clipboard.writeText(newPassword);
      setPasswordCopied(true);
      setTimeout(() => setPasswordCopied(false), 2000);
    } catch {
      setSetPasswordMessage({ type: 'error', text: 'Failed to copy to clipboard.' });
    }
  }, [newPassword]);

  const formatDate = (dateStr: string) => {
    const d = new Date(dateStr);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };

  const getInitials = (name: string) =>
    name
      .split(' ')
      .map((n) => n[0])
      .join('');

  if (!client) {
    return (
      <Layout role="admin">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: easeExpo }}
          className="flex flex-col items-center justify-center py-20"
        >
          <h2 className="text-h2 mb-4" style={{ color: '#F5F5F0' }}>
            Client Not Found
          </h2>
          <p className="text-body mb-6" style={{ color: '#8A8A93' }}>
            The client you are looking for does not exist.
          </p>
          <button onClick={() => navigate('/admin/clients')} className="btn-primary">
            Back to Clients
          </button>
        </motion.div>
      </Layout>
    );
  }

  const isProfit = metrics.totalPnl >= 0;

  const metricItems = [
    { label: 'Total Invested', value: formatCurrency(metrics.totalInvested), color: '#F5F5F0' },
    { label: 'Current Value', value: formatCurrency(metrics.currentValue), color: '#F5F5F0' },
    {
      label: 'Total P&L',
      value: `${isProfit ? '+' : ''}${formatCurrency(metrics.totalPnl)} (${formatPercent(metrics.totalPnlPercent)})`,
      color: isProfit ? '#10B981' : '#EF4444',
    },
    { label: 'Active Deals', value: metrics.dealCount.toString(), color: '#B8A14E' },
    { label: 'Avg Return', value: formatPercent(metrics.avgReturn), color: '#4F6EF7' },
  ];

  return (
    <Layout role="admin">
      <div className="max-w-[1440px] mx-auto">
        {/* Back button */}
        <motion.button
          initial={{ opacity: 0, x: -10 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.4, ease: easeExpo }}
          onClick={() => navigate('/admin/clients')}
          className="flex items-center gap-2 text-[14px] mb-6 transition-colors hover:text-[#B8A14E]"
          style={{ color: '#8A8A93' }}
        >
          <ArrowLeft size={16} />
          Back to Clients
        </motion.button>

        {/* Client Header */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: easeExpo }}
          className="flex flex-col sm:flex-row items-start gap-5 mb-8"
        >
          {/* Avatar */}
          <motion.div
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{
              duration: 0.4,
              ease: [0.34, 1.56, 0.64, 1] as [number, number, number, number],
            }}
          >
            {client.avatarUrl ? (
              <div className="rounded-full" style={{ border: '3px solid rgba(184,161,78,0.2)' }}>
                <Avatar name={getClientName(client)} src={client.avatarUrl} size={64} />
              </div>
            ) : (
              <div
                className="w-16 h-16 rounded-full flex items-center justify-center"
                style={{
                  background: 'rgba(184, 161, 78, 0.1)',
                  border: '3px solid rgba(184,161,78,0.2)',
                }}
              >
                <span
                  className="text-[24px] font-semibold"
                  style={{
                    fontFamily: "'Clash Display', system-ui, sans-serif",
                    color: 'var(--accent-gold)',
                  }}
                >
                  {getInitials(getClientName(client))}
                </span>
              </div>
            )}
          </motion.div>

          {/* Info */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-3 mb-1">
              <motion.h1
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, delay: 0.1, ease: easeExpo }}
                className="text-h1"
                style={{ color: '#F5F5F0' }}
              >
                {getClientName(client)}
              </motion.h1>
              <span
                className="text-[11px] font-bold px-2.5 py-0.5 rounded-full uppercase"
                style={{
                  background: client.role === 'admin' ? 'rgba(139,92,246,0.15)' : 'rgba(79,110,247,0.15)',
                  color: client.role === 'admin' ? '#8B5CF6' : '#4F6EF7',
                }}
              >
                {client.role === 'admin' ? 'ADMIN' : 'CLIENT'}
              </span>
            </div>
            <motion.p
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.15, ease: easeExpo }}
              className="text-body mb-1"
              style={{ color: '#8A8A93' }}
            >
              {client.email}
            </motion.p>
            <motion.p
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.2, ease: easeExpo }}
              className="text-caption"
              style={{ color: '#55555E' }}
            >
              Joined {formatDate(client.createdAt.split('T')[0])}
            </motion.p>
          </div>

          {/* Actions */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.2, ease: easeExpo }}
            className="flex flex-wrap gap-3 shrink-0"
          >
            <button
              onClick={handleResetPassword}
              className="flex items-center gap-2"
              style={{
                background: 'rgba(184,161,78,0.12)',
                border: '1px solid rgba(184,161,78,0.25)',
                color: '#B8A14E',
                borderRadius: 10,
                padding: '10px 20px',
                fontWeight: 600,
                fontSize: 14,
                transition: 'all 0.25s cubic-bezier(0.16, 1, 0.3, 1)',
                cursor: 'pointer',
              }}
            >
              <KeyRound size={14} />
              Reset Password
            </button>
            {/* ТЗ-17: ручные операции со свободными средствами */}
            <button
              onClick={() => openBalanceModal('deposit')}
              className="flex items-center gap-2"
              style={{
                background: 'rgba(16,185,129,0.12)',
                border: '1px solid rgba(16,185,129,0.25)',
                color: '#10B981',
                borderRadius: 10,
                padding: '10px 20px',
                fontWeight: 600,
                fontSize: 14,
                cursor: 'pointer',
              }}
            >
              <DollarSign size={14} />
              Add Funds
            </button>
            <button
              onClick={() => openBalanceModal('withdrawal')}
              className="flex items-center gap-2"
              style={{
                background: 'rgba(234,179,8,0.1)',
                border: '1px solid rgba(234,179,8,0.25)',
                color: '#EAB308',
                borderRadius: 10,
                padding: '10px 20px',
                fontWeight: 600,
                fontSize: 14,
                cursor: 'pointer',
              }}
            >
              <DollarSign size={14} />
              Withdraw Funds
            </button>
            <button
              onClick={() => setIsSetPasswordModalOpen(true)}
              className="flex items-center gap-2"
              style={{
                background: 'rgba(79,110,247,0.12)',
                border: '1px solid rgba(79,110,247,0.25)',
                color: '#4F6EF7',
                borderRadius: 10,
                padding: '10px 20px',
                fontWeight: 600,
                fontSize: 14,
                transition: 'all 0.25s cubic-bezier(0.16, 1, 0.3, 1)',
                cursor: 'pointer',
              }}
            >
              <Lock size={14} />
              Set Password
            </button>
            {client.status === 'pending' && (
              <button
                onClick={handleApprove}
                className="flex items-center gap-2"
                style={{
                  background: 'rgba(16,185,129,0.15)',
                  border: '1px solid rgba(16,185,129,0.3)',
                  color: '#10B981',
                  borderRadius: 10,
                  padding: '10px 20px',
                  fontWeight: 600,
                  fontSize: 14,
                  transition: 'all 0.25s cubic-bezier(0.16, 1, 0.3, 1)',
                  cursor: 'pointer',
                }}
              >
                <CheckCircle size={14} />
                Approve
              </button>
            )}
            <button onClick={() => setIsEditModalOpen(true)} className="btn-secondary flex items-center gap-2">
              <Pencil size={14} />
              Edit Profile
            </button>
            {client.status !== 'pending' && (
              <button
                onClick={handleToggleStatus}
                className="flex items-center gap-2"
                style={{
                  background: client.status === 'active' ? 'rgba(239,68,68,0.15)' : 'rgba(16,185,129,0.15)',
                  border: `1px solid ${client.status === 'active' ? 'rgba(239,68,68,0.3)' : 'rgba(16,185,129,0.3)'}`,
                  color: client.status === 'active' ? '#EF4444' : '#10B981',
                  borderRadius: 10,
                  padding: '10px 20px',
                  fontWeight: 600,
                  fontSize: 14,
                  transition: 'all 0.25s cubic-bezier(0.16, 1, 0.3, 1)',
                  cursor: 'pointer',
                }}
              >
                {client.status === 'active' ? <UserX size={14} /> : <UserCheck size={14} />}
                {client.status === 'active' ? 'Deactivate' : 'Activate'}
              </button>
            )}
          </motion.div>
        </motion.div>

        {resetMessage && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-6 p-4 rounded-xl text-[14px]"
            style={{
              background: resetMessage.type === 'success' ? 'rgba(16,185,129,0.1)' : 'rgba(239,68,68,0.1)',
              border: `1px solid ${resetMessage.type === 'success' ? 'rgba(16,185,129,0.25)' : 'rgba(239,68,68,0.25)'}`,
              color: resetMessage.type === 'success' ? '#10B981' : '#EF4444',
            }}
          >
            {resetMessage.text}
          </motion.div>
        )}

        {/* ТЗ-17: свободные средства + история операций */}
        <section style={{ marginTop: 24 }}>
          <div className="flex items-center justify-between mb-3">
            <h3 style={{ fontSize: 13, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#B8A14E' }}>
              Available Balance
            </h3>
            <span style={{ fontSize: 16, fontWeight: 700, fontFamily: "'JetBrains Mono', monospace", color: '#10B981' }}>
              ${((client as any)?.availableBalance ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
            </span>
          </div>
          {/* Сводка: сколько заведено / выведено / вложено / возвращено / с выходов */}
          {balanceSummary && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginBottom: 12 }}>
              {[
                { label: 'Deposited', v: balanceSummary.totals.deposited, color: '#10B981' },
                { label: 'Withdrawn', v: -balanceSummary.totals.withdrawn, color: '#EF4444' },
                { label: 'Invested in deals', v: -balanceSummary.totals.invested, color: '#EF4444' },
                { label: 'Refunds from deals', v: balanceSummary.totals.refunded, color: '#10B981' },
                { label: 'From exits', v: balanceSummary.totals.exits, color: '#10B981' },
                { label: 'Available balance', v: balanceSummary.totals.availableBalance, color: '#B8A14E' },
              ].map((m) => (
                <div key={m.label} style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: 10, padding: '10px 12px' }}>
                  <p style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#55555E', margin: 0 }}>{m.label}</p>
                  <p style={{ fontSize: 14, fontWeight: 700, fontFamily: "'JetBrains Mono', monospace", color: m.color, margin: '2px 0 0' }}>
                    {m.v < 0 ? '−' : '+'}${Math.abs(m.v).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </p>
                </div>
              ))}
            </div>
          )}
          {/* Разбивка по сделкам */}
          {balanceSummary && balanceSummary.byDeal.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <p style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#55555E', margin: '0 0 6px' }}>By deal</p>
              <div style={{ borderRadius: 10, border: '1px solid rgba(255,255,255,0.06)', overflow: 'hidden' }}>
                {balanceSummary.byDeal.map((d) => (
                  <div key={d.dealId} className="flex items-center justify-between" style={{ padding: '8px 12px', borderBottom: '1px solid rgba(255,255,255,0.04)', fontSize: 12 }}>
                    <span style={{ color: '#F5F5F0' }}>{d.ticker} <span style={{ color: '#55555E' }}>· {d.companyName}</span></span>
                    <span style={{ fontFamily: "'JetBrains Mono', monospace" }}>
                      {d.invested > 0 && <span style={{ color: '#EF4444' }}>−${d.invested.toLocaleString('en-US', { minimumFractionDigits: 2 })} in</span>}
                      {d.exits > 0 && <span style={{ color: '#10B981', marginLeft: 10 }}>+${d.exits.toLocaleString('en-US', { minimumFractionDigits: 2 })} exit</span>}
                      {d.refunded > 0 && <span style={{ color: '#10B981', marginLeft: 10 }}>+$ refunded</span>}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {deletingOpId && (
            <div style={{ marginTop: 8, padding: '10px 12px', borderRadius: 10, background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.25)' }}>
              <p style={{ fontSize: 11, color: '#EF4444', margin: '0 0 6px' }}>
                Delete this record? The balance will be reverted; the deletion is written to the audit log.
              </p>
              <input
                type="text"
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                maxLength={255}
                placeholder="Reason (required)"
                style={{ width: '100%', marginBottom: 6, padding: '8px 10px', borderRadius: 8, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', color: '#F5F5F0', fontSize: 13 }}
              />
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  onClick={handleDeleteOperation}
                  disabled={deleteBusy || !deleteReason.trim()}
                  style={{ padding: '6px 14px', borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: 'pointer', background: '#EF4444', color: '#fff', opacity: deleteBusy || !deleteReason.trim() ? 0.5 : 1, border: 'none' }}
                >
                  {deleteBusy ? 'Deleting…' : 'Delete record'}
                </button>
                <button
                  onClick={() => { setDeletingOpId(null); setDeleteReason(''); }}
                  style={{ padding: '6px 14px', borderRadius: 8, fontSize: 12, cursor: 'pointer', background: 'rgba(255,255,255,0.05)', color: '#8A8A93', border: '1px solid rgba(255,255,255,0.08)' }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
          {balanceOps.length === 0 ? (
            <p style={{ fontSize: 12, color: '#8A8A93' }}>No operations yet.</p>
          ) : (
            <div style={{ borderRadius: 12, border: '1px solid rgba(255,255,255,0.06)', overflow: 'hidden' }}>
              {balanceOps.map((op) => {
                const positive = op.type === 'deposit' || op.type === 'investment_refund' || op.type === 'exit_credit';
                const labels: Record<string, string> = {
                  deposit: 'Deposit', withdrawal: 'Withdrawal', investment: 'Deal Entry',
                  investment_refund: 'Refund from Deal', exit_credit: 'Partial Exit',
                };
                return (
                  <div key={op.id} className="flex items-center justify-between" style={{ padding: '10px 16px', borderBottom: '1px solid rgba(255,255,255,0.04)', fontSize: 13 }}>
                    <span style={{ color: '#8A8A93' }}>
                      {labels[op.type] || op.type} · {new Date(op.createdAt).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })}
                      <span style={{ color: '#55555E' }}> · {op.note}</span>
                    </span>
                    <span style={{ fontFamily: "'JetBrains Mono', monospace", fontWeight: 600, color: positive ? '#10B981' : '#EF4444' }}>
                      {positive ? '+' : '−'}${op.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      <span style={{ color: '#55555E', fontWeight: 400, fontSize: 11 }}> → ${op.balanceAfter.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>
                    </span>
                    {(op.type === 'deposit' || op.type === 'withdrawal') && (
                      <button
                        onClick={() => { setDeletingOpId(deletingOpId === op.id ? null : op.id); setDeleteReason(''); }}
                        title="Delete record (reason → audit log)"
                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#55555E', padding: '2px 4px', marginLeft: 6 }}
                        onMouseEnter={(e) => { e.currentTarget.style.color = '#EF4444'; }}
                        onMouseLeave={(e) => { e.currentTarget.style.color = '#55555E'; }}
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* ТЗ-17: модалка операции со свободными средствами */}
        {showBalanceModal && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(8px)' }} onClick={() => setShowBalanceModal(false)}>
            <div onClick={(e) => e.stopPropagation()} style={{ width: 420, background: '#14141C', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 16, padding: 24 }}>
              <h3 style={{ fontSize: 18, fontWeight: 700, color: '#F5F5F0', marginBottom: 4 }}>
                {balanceOpType === 'deposit' ? 'Add Funds' : 'Withdraw Funds'}
              </h3>
              <p style={{ fontSize: 12, color: '#8A8A93', marginBottom: 16 }}>
                Client: {client?.name}
                {balanceOpType === 'withdrawal' && (
                  <> · available: <span style={{ color: '#EAB308' }}>${((client as any)?.availableBalance ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</span></>
                )}
              </p>
              <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                {(['deposit', 'withdrawal'] as const).map((t) => (
                  <button key={t} onClick={() => setBalanceOpType(t)} style={{
                    flex: 1, padding: '8px 0', borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer',
                    background: balanceOpType === t ? 'rgba(184,161,78,0.15)' : 'rgba(255,255,255,0.04)',
                    color: balanceOpType === t ? '#B8A14E' : '#8A8A93',
                    border: `1px solid ${balanceOpType === t ? 'rgba(184,161,78,0.4)' : 'rgba(255,255,255,0.08)'}`,
                  }}>
                    {t === 'deposit' ? 'Deposit' : 'Withdrawal'}
                  </button>
                ))}
              </div>
              <input type="number" min={0.0001} step={0.01} value={balanceAmount} onChange={(e) => setBalanceAmount(e.target.value)}
                placeholder="Amount" style={{ width: '100%', marginBottom: 8, padding: '10px 12px', borderRadius: 8, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', color: '#F5F5F0', fontSize: 14 }} />
              <input type="text" value={balanceNote} onChange={(e) => setBalanceNote(e.target.value)} maxLength={255}
                placeholder="Reason (required)" style={{ width: '100%', marginBottom: 8, padding: '10px 12px', borderRadius: 8, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', color: '#F5F5F0', fontSize: 14 }} />
              {balanceMsg && <p style={{ fontSize: 12, color: '#EF4444', marginBottom: 8 }}>{balanceMsg}</p>}
              <button onClick={handleBalanceOp} disabled={balanceSaving || !(parseFloat(balanceAmount) > 0) || !balanceNote.trim()
                  || (balanceOpType === 'withdrawal' && parseFloat(balanceAmount) > ((client as any)?.availableBalance ?? 0))}
                style={{ width: '100%', padding: '10px 0', borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: 'pointer',
                  background: balanceOpType === 'deposit' ? '#10B981' : '#EAB308', color: '#0A0A0F', opacity: balanceSaving ? 0.5 : 1 }}>
                {balanceSaving ? 'Processing…' : 'Confirm'}
              </button>
            </div>
          </div>
        )}

        {isSetPasswordModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
            style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(8px)' }}
            onClick={() => {
              setIsSetPasswordModalOpen(false);
              setNewPassword('');
              setSetPasswordMessage(null);
              setPasswordCopied(false);
            }}
          >
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.25, ease: easeExpo }}
            className="w-full max-w-md p-5 rounded-xl"
            style={{
              background: '#14141C',
              border: '1px solid rgba(79,110,247,0.35)',
              boxShadow: '0 16px 48px rgba(0,0,0,0.5)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-[14px] font-semibold" style={{ color: '#4F6EF7' }}>
                Set Password Manually
              </h3>
              <button
                onClick={() => {
                  setIsSetPasswordModalOpen(false);
                  setNewPassword('');
                  setSetPasswordMessage(null);
                  setPasswordCopied(false);
                }}
                className="text-[12px]"
                style={{ color: '#8A8A93' }}
              >
                Close
              </button>
            </div>
            <div className="flex flex-col sm:flex-row gap-3 mb-4">
              <input
                type="text"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Enter new password"
                className="flex-1 px-4 py-2.5 rounded-lg text-[14px]"
                style={{
                  background: 'rgba(255,255,255,0.05)',
                  border: '1px solid rgba(255,255,255,0.08)',
                  color: '#F5F5F0',
                  outline: 'none',
                }}
              />
              <button
                onClick={handleSetPassword}
                disabled={!newPassword}
                className="px-5 py-2.5 rounded-lg text-[14px] font-semibold disabled:opacity-50"
                style={{
                  background: '#4F6EF7',
                  color: '#fff',
                }}
              >
                Set Password
              </button>
            </div>
            {newPassword && (
              <div className="flex items-center gap-3 p-3 rounded-lg mb-3" style={{ background: 'rgba(255,255,255,0.05)' }}>
                <code className="flex-1 text-[14px] break-all" style={{ color: '#F5F5F0' }}>{newPassword}</code>
                <button
                  onClick={handleCopyPassword}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[12px] font-semibold"
                  style={{
                    background: passwordCopied ? 'rgba(16,185,129,0.15)' : 'rgba(255,255,255,0.08)',
                    color: passwordCopied ? '#10B981' : '#B8A14E',
                    border: `1px solid ${passwordCopied ? 'rgba(16,185,129,0.25)' : 'rgba(255,255,255,0.1)'}`,
                  }}
                >
                  {passwordCopied ? <UserCheck size={12} /> : <Copy size={12} />}
                  {passwordCopied ? 'Copied' : 'Copy'}
                </button>
              </div>
            )}
            {setPasswordMessage && (
              <div
                className="text-[13px]"
                style={{
                  color: setPasswordMessage.type === 'success' ? '#10B981' : '#EF4444',
                }}
              >
                {setPasswordMessage.text}
              </div>
            )}
          </motion.div>
          </motion.div>
        )}

        {/* Metrics Row */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.2, ease: easeExpo }}
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 mb-8"
        >
          {metricItems.map((m, i) => (
            <motion.div
              key={m.label}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.25 + i * 0.08, ease: easeExpo }}
              className="glass-panel p-4"
            >
              <p className="text-caption mb-2" style={{ color: '#55555E', textTransform: 'uppercase' }}>
                {m.label}
              </p>
              <p className="text-mono-m tabular-nums" style={{ color: m.color, fontSize: 'clamp(14px, 1.6vw, 22px)' }}>
                {m.value}
              </p>
            </motion.div>
          ))}
        </motion.div>

        {/* Client Full Profile Details */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.3, ease: easeExpo }}
          className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 mb-8"
        >
          {/* Personal Information */}
          <motion.div
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.32, ease: easeExpo }}
            className="glass-panel p-5"
          >
            <div className="flex items-center gap-2 mb-4">
              <User size={16} style={{ color: '#B8A14E' }} />
              <h3 className="text-[13px] font-bold uppercase tracking-wider" style={{ color: '#B8A14E' }}>Personal Info</h3>
            </div>
            <div className="flex flex-col gap-3">
              <ProfileField label="Name" value={client.name || '—'} />
              <div className="flex items-center gap-2">
                <span className="text-[11px] uppercase" style={{ color: '#55555E', fontWeight: 500, minWidth: 90 }}>Role</span>
                <span
                  className="text-[11px] font-bold px-2 py-0.5 rounded-full uppercase"
                  style={{
                    background: client.role === 'admin' ? 'rgba(139,92,246,0.15)' : 'rgba(79,110,247,0.15)',
                    color: client.role === 'admin' ? '#8B5CF6' : '#4F6EF7',
                  }}
                >
                  {client.role}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] uppercase" style={{ color: '#55555E', fontWeight: 500, minWidth: 90 }}>Status</span>
                <span
                  className="text-[11px] font-bold px-2 py-0.5 rounded-full uppercase"
                  style={{
                    background:
                      client.status === 'active'
                        ? 'rgba(16,185,129,0.15)'
                        : client.status === 'pending'
                        ? 'rgba(245,158,11,0.15)'
                        : 'rgba(107,114,128,0.15)',
                    color:
                      client.status === 'active'
                        ? '#10B981'
                        : client.status === 'pending'
                        ? '#F59E0B'
                        : '#6B7280',
                  }}
                >
                  {client.status}
                </span>
              </div>
            </div>
          </motion.div>

          {/* Contact Information */}
          <motion.div
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.36, ease: easeExpo }}
            className="glass-panel p-5"
          >
            <div className="flex items-center gap-2 mb-4">
              <Mail size={16} style={{ color: '#4F6EF7' }} />
              <h3 className="text-[13px] font-bold uppercase tracking-wider" style={{ color: '#4F6EF7' }}>Contact</h3>
            </div>
            <div className="flex flex-col gap-3">
              <ProfileField
                label="Email"
                value={client.email || '—'}
                icon={<Mail size={12} style={{ color: '#55555E' }} />}
                href={client.email ? `mailto:${client.email}` : undefined}
              />
              <ProfileField
                label="Phone"
                value={client.phone || '—'}
                icon={<Phone size={12} style={{ color: '#55555E' }} />}
                href={client.phone ? `tel:${client.phone}` : undefined}
              />
            </div>
          </motion.div>

          {/* Avatar */}
          <motion.div
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.4, ease: easeExpo }}
            className="glass-panel p-5"
          >
            <div className="flex items-center gap-2 mb-4">
              <Image size={16} style={{ color: '#10B981' }} />
              <h3 className="text-[13px] font-bold uppercase tracking-wider" style={{ color: '#10B981' }}>Avatar</h3>
            </div>
            <div className="flex flex-col gap-3">
              <DocLink label="Avatar URL" url={client.avatarUrl} icon={<Image size={12} />} />
            </div>
          </motion.div>

          {/* Notes & System Info */}
          <motion.div
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.44, ease: easeExpo }}
            className="glass-panel p-5"
          >
            <div className="flex items-center gap-2 mb-4">
              <StickyNote size={16} style={{ color: '#8B5CF6' }} />
              <h3 className="text-[13px] font-bold uppercase tracking-wider" style={{ color: '#8B5CF6' }}>Notes & System</h3>
            </div>
            <div className="flex flex-col gap-3">
              <div className="p-3 rounded-lg" style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.04)' }}>
                <span className="text-[10px] uppercase font-semibold block mb-1" style={{ color: '#55555E' }}>Notes</span>
                <p className="text-[13px] whitespace-pre-wrap" style={{ color: client.notes ? '#F5F5F0' : '#55555E' }}>
                  {client.notes || 'No notes'}
                </p>
              </div>
              <ProfileField
                label="Created"
                value={formatDate(client.createdAt.split('T')[0])}
                icon={<Calendar size={12} style={{ color: '#55555E' }} />}
              />
              <ProfileField
                label="Updated"
                value={client.updatedAt ? formatDate(client.updatedAt.split('T')[0]) : '—'}
                icon={<Clock size={12} style={{ color: '#55555E' }} />}
              />
            </div>
          </motion.div>
        </motion.div>

        {/* Client Documents */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.34, ease: easeExpo }}
          className="glass-panel p-5 sm:p-6 mb-8"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-3">
              <FileText size={16} style={{ color: '#B8A14E' }} />
              <h3 className="text-h3" style={{ color: '#F5F5F0' }}>Documents</h3>
              <span
                className="text-[12px] font-semibold px-2.5 py-1 rounded-md"
                style={{ background: 'rgba(184,161,78,0.12)', color: '#B8A14E' }}
              >
                {documents.length}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <input
                ref={docFileInputRef}
                type="file"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleUploadDocument(f);
                }}
              />
              <button
                onClick={() => docFileInputRef.current?.click()}
                disabled={uploadingDoc}
                className="flex items-center gap-2 px-4 py-2 rounded-lg text-[13px] font-semibold disabled:opacity-50"
                style={{
                  background: 'rgba(184,161,78,0.12)',
                  border: '1px solid rgba(184,161,78,0.25)',
                  color: '#B8A14E',
                  cursor: 'pointer',
                }}
              >
                {uploadingDoc ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                {uploadingDoc ? 'Uploading…' : 'Upload Document'}
              </button>
            </div>
          </div>

          {docError && (
            <div
              className="mb-4 p-3 rounded-lg text-[13px]"
              style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.25)', color: '#EF4444' }}
            >
              {docError}
            </div>
          )}

          {documents.length === 0 ? (
            <p className="text-body py-6 text-center" style={{ color: '#55555E' }}>
              No documents uploaded yet
            </p>
          ) : (
            <div className="flex flex-col divide-y" style={{ borderColor: 'rgba(255,255,255,0.04)' }}>
              {documents.map((doc) => (
                <div key={doc.id} className="flex items-center gap-3 py-3">
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                    style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.06)' }}
                  >
                    {doc.mimeType?.startsWith('image/') ? (
                      <Image size={15} style={{ color: '#8A8A93' }} />
                    ) : (
                      <FileText size={15} style={{ color: '#8A8A93' }} />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] font-medium truncate" style={{ color: '#F5F5F0' }}>
                      {doc.title}
                    </p>
                    <p className="text-[11px]" style={{ color: '#55555E' }}>
                      {formatFileSize(doc.fileSize)} · {formatDate(doc.createdAt.split('T')[0])}
                    </p>
                  </div>
                  <a
                    href={`/api/v1/materials/${doc.id}/download`}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[12px] font-semibold"
                    style={{
                      background: 'rgba(255,255,255,0.05)',
                      border: '1px solid rgba(255,255,255,0.08)',
                      color: '#8A8A93',
                    }}
                    title="Download"
                  >
                    <Download size={12} />
                    Download
                  </a>
                  <button
                    onClick={() => handleDeleteDocument(doc.id, doc.title)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[12px] font-semibold"
                    style={{
                      background: 'rgba(239,68,68,0.08)',
                      border: '1px solid rgba(239,68,68,0.2)',
                      color: '#EF4444',
                      cursor: 'pointer',
                    }}
                    title="Delete"
                  >
                    <Trash2 size={12} />
                    Delete
                  </button>
                </div>
              ))}
            </div>
          )}
        </motion.div>

        {/* Portfolio Performance Chart + Summary */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.35, ease: easeExpo }}
          className="glass-panel p-5 sm:p-6 mb-8"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <h3 className="text-h3" style={{ color: '#F5F5F0' }}>
              Portfolio Performance
            </h3>
            <div className="flex items-center gap-1">
              {(['1M', '3M', '6M', '1Y', 'ALL'] as const).map((range) => (
                <button
                  key={range}
                  onClick={() => setChartRange(range)}
                  className="px-3 py-1.5 text-[12px] font-semibold rounded-lg transition-all"
                  style={{
                    background: chartRange === range ? 'rgba(184,161,78,0.12)' : 'transparent',
                    color: chartRange === range ? '#B8A14E' : '#8A8A93',
                  }}
                >
                  {range}
                </button>
              ))}
            </div>
          </div>

          {portfolioHistory.length > 0 ? (
            <ResponsiveContainer width="100%" height={280}>
              <AreaChart data={portfolioHistory} margin={{ top: 5, right: 5, left: 5, bottom: 5 }}>
                <defs>
                  <linearGradient id="clientPortfolioGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#B8A14E" stopOpacity={0.25} />
                    <stop offset="100%" stopColor="#B8A14E" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
                <XAxis
                  dataKey="date"
                  tickFormatter={(v: string) => {
                    const d = new Date(v);
                    return `${d.getMonth() + 1}/${d.getDate()}`;
                  }}
                  stroke="#55555E"
                  tick={{ fill: '#55555E', fontSize: 11 }}
                  axisLine={{ stroke: 'rgba(255,255,255,0.06)' }}
                />
                <YAxis
                  stroke="#55555E"
                  tick={{ fill: '#55555E', fontSize: 11 }}
                  axisLine={{ stroke: 'rgba(255,255,255,0.06)' }}
                  tickFormatter={(v: number) =>
                    v >= 1000000 ? `$${(v / 1000000).toFixed(1)}M` : `$${(v / 1000).toFixed(0)}k`
                  }
                  width={55}
                />
                <Tooltip
                  contentStyle={{
                    background: '#1A1A24',
                    border: '1px solid rgba(255,255,255,0.08)',
                    borderRadius: 12,
                    padding: '12px 16px',
                    boxShadow: '0 4px 16px rgba(0,0,0,0.4)',
                  }}
                  labelStyle={{ color: '#8A8A93', fontSize: 12, marginBottom: 4 }}
                  itemStyle={{ color: '#F5F5F0', fontSize: 14, fontWeight: 500 }}
                  formatter={(value: number) => [formatCurrency(value), 'Portfolio Value']}
                  labelFormatter={(label: string) => {
                    const d = new Date(label);
                    return d.toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    });
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="value"
                  stroke="#B8A14E"
                  strokeWidth={2}
                  fill="url(#clientPortfolioGrad)"
                  animationDuration={1500}
                  animationEasing="ease-out"
                />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex items-center justify-center h-[280px]">
              <p className="text-body" style={{ color: '#55555E' }}>
                No portfolio data available
              </p>
            </div>
          )}
        </motion.div>

        {/* Deal Positions Table */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.45, ease: easeExpo }}
          className="mb-8"
        >
          <div className="flex items-center gap-3 mb-4">
            <h2 className="text-h2" style={{ color: '#F5F5F0' }}>
              Active Positions
            </h2>
            <span
              className="text-[12px] font-semibold px-2.5 py-1 rounded-md"
              style={{
                background: 'rgba(184, 161, 78, 0.12)',
                color: '#B8A14E',
              }}
            >
              {positions.length}
            </span>
          </div>

          {positions.length === 0 ? (
            <div className="glass-panel p-12 text-center">
              <Briefcase size={40} style={{ color: '#55555E' }} className="mx-auto mb-4" />
              <h3 className="text-h4 mb-2" style={{ color: '#F5F5F0' }}>
                No Active Positions
              </h3>
              <p className="text-body" style={{ color: '#8A8A93' }}>
                This client is not currently invested in any deals.
              </p>
            </div>
          ) : (
            <div className="glass-panel overflow-x-auto">
              <table className="w-full min-w-[800px]">
                <thead>
                  <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                    {['Deal', 'Entry Price', 'Current Price', 'Shares', 'Position Value', 'P&L', 'Investment'].map(
                      (h) => (
                        <th
                          key={h}
                          className="text-left py-3 px-4 text-caption"
                          style={{
                            color: '#55555E',
                            textTransform: 'uppercase',
                            fontWeight: 500,
                          }}
                        >
                          {h}
                        </th>
                      )
                    )}
                  </tr>
                </thead>
                <tbody>
                  {positions.map((pos, i) => {
                    const posProfit = pos.pnl >= 0;
                    const priceChange = pos.deal.currentPrice - pos.investment.entryPrice;
                    const priceChangePercent = (priceChange / pos.investment.entryPrice) * 100;

                    return (
                      <motion.tr
                        key={pos.deal.id}
                        initial={{ opacity: 0, y: 15 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.4, delay: 0.05 * i, ease: easeExpo }}
                        onClick={() => navigate(`/admin/deals/${pos.deal.id}`)}
                        className="cursor-pointer transition-colors"
                        style={{ borderBottom: '1px solid rgba(255,255,255,0.04)' }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.background = 'rgba(255,255,255,0.02)';
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.background = 'transparent';
                        }}
                      >
                        {/* Deal */}
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <div
                              className="w-8 h-8 rounded-lg flex items-center justify-center"
                              style={{ background: 'rgba(79,110,247,0.12)' }}
                            >
                              <span
                                className="text-[11px] font-bold"
                                style={{ color: '#4F6EF7', fontFamily: "'JetBrains Mono', monospace" }}
                              >
                                {pos.deal.ticker.slice(0, 2)}
                              </span>
                            </div>
                            <div>
                              <p className="text-[14px] font-medium" style={{ color: '#F5F5F0' }}>
                                {pos.deal.companyName}
                              </p>
                              <p className="text-caption" style={{ color: '#55555E' }}>
                                {pos.deal.ticker}
                              </p>
                            </div>
                          </div>
                        </td>

                        {/* Entry Price */}
                        <td className="py-3.5 px-4">
                          <span className="text-mono-s tabular-nums" style={{ color: '#F5F5F0' }}>
                            ${pos.investment.entryPrice.toFixed(2)}
                          </span>
                        </td>

                        {/* Current Price */}
                        <td className="py-3.5 px-4">
                          <div className="flex flex-col">
                            <span className="text-mono-s tabular-nums" style={{ color: '#F5F5F0' }}>
                              ${pos.deal.currentPrice.toFixed(2)}
                            </span>
                            <span
                              className="text-caption tabular-nums"
                              style={{ color: priceChange >= 0 ? '#10B981' : '#EF4444' }}
                            >
                              {priceChange >= 0 ? '+' : ''}
                              {priceChangePercent.toFixed(1)}%
                            </span>
                          </div>
                        </td>

                        {/* Shares */}
                        <td className="py-3.5 px-4">
                          <span className="text-mono-s tabular-nums" style={{ color: '#F5F5F0' }}>
                            {pos.shares.toFixed(2)}
                          </span>
                        </td>

                        {/* Position Value */}
                        <td className="py-3.5 px-4">
                          <span className="text-mono-s tabular-nums font-medium" style={{ color: '#F5F5F0' }}>
                            {formatCurrency(pos.currentValue)}
                          </span>
                        </td>

                        {/* P&L */}
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-1.5">
                            {posProfit ? (
                              <TrendingUp size={14} style={{ color: '#10B981' }} />
                            ) : (
                              <TrendingDown size={14} style={{ color: '#EF4444' }} />
                            )}
                            <span
                              className="text-mono-s tabular-nums font-medium"
                              style={{
                                color: posProfit ? '#10B981' : '#EF4444',
                              }}
                            >
                              {formatPercent(pos.pnlPercent)}
                            </span>
                          </div>
                        </td>

                        {/* Investment */}
                        <td className="py-3.5 px-4">
                          <span className="text-mono-s tabular-nums" style={{ color: '#8A8A93' }}>
                            {formatCurrency(pos.investment.amount)}
                          </span>
                        </td>
                      </motion.tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </motion.div>

        {/* Recent Activity */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.55, ease: easeExpo }}
        >
          <h2 className="text-h2 mb-4" style={{ color: '#F5F5F0' }}>
            Recent Activity
          </h2>

          <div className="flex flex-col gap-3">
            {clientActivities.map((activity, i) => (
              <motion.div
                key={activity.id}
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, delay: 0.6 + i * 0.06, ease: easeExpo }}
                className="glass-panel p-4 flex items-start gap-4"
              >
                <div
                  className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0"
                  style={{
                    background:
                      activity.type === 'deal_created'
                        ? 'rgba(79,110,247,0.12)'
                        : activity.type === 'price_updated'
                          ? 'rgba(16,185,129,0.12)'
                          : activity.type === 'client_added'
                            ? 'rgba(184,161,78,0.12)'
                            : activity.type === 'deal_closed'
                              ? 'rgba(239,68,68,0.12)'
                              : 'rgba(139,92,246,0.12)',
                  }}
                >
                  {activity.type === 'deal_created' && <Briefcase size={18} style={{ color: '#4F6EF7' }} />}
                  {activity.type === 'price_updated' && (
                    <TrendingUp size={18} style={{ color: '#10B981' }} />
                  )}
                  {activity.type === 'client_added' && (
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#B8A14E" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" y1="8" x2="19" y2="14"/><line x1="22" y1="11" x2="16" y2="11"/></svg>
                  )}
                  {activity.type === 'material_uploaded' && (
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8B5CF6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                  )}
                  {activity.type === 'deal_closed' && <TrendingDown size={18} style={{ color: '#EF4444' }} />}
                  {activity.type === 'client_joined' && (
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#10B981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" y1="8" x2="19" y2="14"/><line x1="22" y1="11" x2="16" y2="11"/></svg>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[14px] font-medium" style={{ color: '#F5F5F0' }}>
                    {activity.title}
                  </p>
                  <p className="text-caption" style={{ color: '#8A8A93' }}>
                    {activity.detail}
                  </p>
                </div>
                <span className="text-caption shrink-0" style={{ color: '#55555E' }}>
                  {(() => {
                    const d = new Date(activity.timestamp);
                    const now = new Date('2025-06-01T10:00:00Z');
                    const diff = Math.floor((now.getTime() - d.getTime()) / 1000);
                    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
                    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
                    return `${Math.floor(diff / 86400)}d ago`;
                  })()}
                </span>
              </motion.div>
            ))}
          </div>
        </motion.div>
      </div>

      {/* Edit Client Modal */}
      <EditClientModal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        onSave={handleSaveClient}
        onDelete={handleDeleteClient}
        client={client || null}
      />
    </Layout>
  );
}
