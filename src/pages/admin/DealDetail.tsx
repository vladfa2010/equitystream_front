import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft, TrendingUp, TrendingDown, Users, Loader2,
  Pencil, Trash2, X, Plus, CheckCircle2, Crown, ShieldCheck, ShieldOff, ChevronRight, Upload, Image as ImageIcon } from 'lucide-react';
import Layout from '@/components/Layout';
import InstrumentSearchInput from '@/components/admin/InstrumentSearchInput';
import { formatCurrency, formatPercent } from '@/data/mockData';
import { dealsApi, clientsApi, authApi } from '@/api';
import { bannerImageUrl } from '@/api/services/deals';
import type { DealResponse, ClientResponse, PriceHistoryItem, DealMarketResponse, DealExitItem, ExitAllocationDetail } from '@/api';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, ReferenceLine, Cell,
  LineChart, Line,
} from 'recharts';

function getClientName(c: ClientResponse | any): string {
  return c?.name || 'Unknown';
}

/* ─── input style helpers ─── */
const inpBase: React.CSSProperties = {
  background: '#14141C',
  border: '1px solid rgba(255,255,255,0.08)',
  borderRadius: 12,
  padding: '12px 16px',
  color: '#F5F5F0',
  fontSize: 14,
  width: '100%',
  outline: 'none',
  fontFamily: 'Inter, system-ui, sans-serif',
};
const inpFocus = {
  onFocus: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    e.currentTarget.style.borderColor = '#B8A14E';
    e.currentTarget.style.boxShadow = '0 0 0 3px rgba(184,161,78,0.15)';
  },
  onBlur: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    e.currentTarget.style.borderColor = 'rgba(255,255,255,0.08)';
    e.currentTarget.style.boxShadow = 'none';
  },
};

// ТЗ-15: живой расчёт даты раскрытия для админского редактора
// (подсказка; клиентские компоненты даты локально не считают — берут серверные)
function computeLockupPreview(ipoDate: string | null | undefined, months: number | null | undefined): string | null {
  if (!ipoDate || months == null) return null;
  const d = new Date(`${ipoDate.split('T')[0]}T00:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + months);
  if (d.getUTCDate() < day) d.setUTCDate(0); // кламп: 31 янв + 1 мес = последний день февраля
  const end = d.toISOString().split('T')[0];
  const days = Math.max(0, Math.ceil((d.getTime() - Date.now()) / 86400000));
  return `Position unlocks: ${end} (in ${days} days)`;
}

export default function DealDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [deal, setDeal] = useState<DealResponse | null>(null);
  // ТЗ-14: рыночные данные (404 → блок скрыт); админу — без персональных полей
  const [market, setMarket] = useState<DealMarketResponse | null>(null);
  const [marketPeriod, setMarketPeriod] = useState<'1M' | '6M' | '1Y'>('6M');
  const [marketCandles, setMarketCandles] = useState<Array<{ t: number; c: number }> | null>(null);
  // ТЗ-16: частичный выход
  const [exits, setExits] = useState<DealExitItem[]>([]);
  const [totalExitPercent, setTotalExitPercent] = useState(0);
  const [showExitModal, setShowExitModal] = useState(false);
  const [exitMode, setExitMode] = useState<'percent' | 'amount'>('percent');
  const [exitPercent, setExitPercent] = useState<string>('10');
  const [exitAmount, setExitAmount] = useState<string>('');
  const [exitPrice, setExitPrice] = useState<string>('');
  const [exitNote, setExitNote] = useState('');
  const [exitRequestId, setExitRequestId] = useState('');
  const [exitSaving, setExitSaving] = useState(false);
  const [exitWarning, setExitWarning] = useState<string | null>(null);
  // раскрытие выхода: кому сколько улетело
  const [expandedExitId, setExpandedExitId] = useState<string | null>(null);
  const [exitAllocations, setExitAllocations] = useState<ExitAllocationDetail[]>([]);
  const [exitAllocLoading, setExitAllocLoading] = useState(false);
  const [allClients, setAllClients] = useState<ClientResponse[]>([]);
  const [loading, setLoading] = useState(true);

  /* edit modal state */
  const [showEdit, setShowEdit] = useState(false);
  const [editForm, setEditForm] = useState<Partial<DealResponse>>({});
  // Обложка (карточка) сделки: файл грузится сразу, ключ кладётся в editForm.coverUrl
  const coverInputRef = useRef<HTMLInputElement>(null);
  const [coverUploading, setCoverUploading] = useState(false);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);
  const [coverError, setCoverError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  /* delete deal modal */
  const [showDeleteDeal, setShowDeleteDeal] = useState(false);
  const [confirmDealName, setConfirmDealName] = useState('');
  const [deletingDeal, setDeletingDeal] = useState(false);

  /* delete investment */
  const [invToDelete, setInvToDelete] = useState<string | null>(null);

  /* add client modal */
  const [showAddClient, setShowAddClient] = useState(false);
  const [selectedClientId, setSelectedClientId] = useState('');
  const [addAmount, setAddAmount] = useState('');
  const [addIsLead, setAddIsLead] = useState(false);
  const [adding, setAdding] = useState(false);

  /* inline price edit */
  const [editingPrice, setEditingPrice] = useState(false);
  const [newPrice, setNewPrice] = useState('');

  /* price history */
  const [priceHistory, setPriceHistory] = useState<PriceHistoryItem[]>([]);
  const [showAddPrice, setShowAddPrice] = useState(false);
  const [addPriceValue, setAddPriceValue] = useState('');
  const [addPriceNote, setAddPriceNote] = useState('');
  const [addPriceConfirmed, setAddPriceConfirmed] = useState(true);
  const [addingPrice, setAddingPrice] = useState(false);
  const [togglingConfirmId, setTogglingConfirmId] = useState<string | null>(null);

  /* edit price history record */
  const [editingHistoryId, setEditingHistoryId] = useState<string | null>(null);
  const [editHistoryValue, setEditHistoryValue] = useState('');
  const [savingHistoryId, setSavingHistoryId] = useState<string | null>(null);

  /* edit price history note */
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editNoteValue, setEditNoteValue] = useState('');
  const [savingNoteId, setSavingNoteId] = useState<string | null>(null);

  /* participants editing inside the edit modal */
  const [editParticipants, setEditParticipants] = useState<Array<{
    investmentId: string;
    userId: string;
    name: string;
    amount: string;
    customEntryPrice: string;
    isLead: boolean;
    removed: boolean;
  }>>([]);
  const [newParticipants, setNewParticipants] = useState<Array<{
    clientId: string;
    amount: string;
    isLead: boolean;
  }>>([]);
  const [npClientId, setNpClientId] = useState('');
  const [npAmount, setNpAmount] = useState('');
  const [npIsLead, setNpIsLead] = useState(false);

  const load = useCallback(() => {
    if (!id) { setLoading(false); return; }
    setLoading(true);
    Promise.all([dealsApi.getById(id), clientsApi.getAll(), authApi.me()])
      .then(([d, c]) => {
        setDeal(d);
        setAllClients(c.data || []);
        // priceHistory already comes inside deal detail; backend has no separate GET endpoint
        setPriceHistory(d.priceHistory || []);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [id]);

  useEffect(() => { load(); }, [load]);

  // ТЗ-16: события выхода сделки
  useEffect(() => {
    if (!id) return;
    dealsApi.getExits(id).then((r) => {
      setExits(r.data || []);
      setTotalExitPercent(r.totalPercent || 0);
    }).catch(() => setExits([]));
  }, [id]);

  // ТЗ-14: рыночные данные для админки (цена + график, без персональных полей)
  useEffect(() => {
    if (!id) return;
    dealsApi.getMarket(id).then(setMarket).catch(() => setMarket(null));
  }, [id]);

  useEffect(() => {
    if (!id || !market) return;
    setMarketCandles(null);
    dealsApi.getMarketChart(id, marketPeriod)
      .then((r) => setMarketCandles(r.candles))
      .catch(() => setMarketCandles(null));
  }, [id, market, marketPeriod]);

  /* ────────── edit a price history record ────────── */
  const handleSaveHistoryEdit = async () => {
    if (!editingHistoryId) return;
    const price = parseFloat(editHistoryValue);
    if (!price || price <= 0) { alert('Enter a valid price.'); return; }
    setSavingHistoryId(editingHistoryId);
    try {
      await dealsApi.updatePriceHistory(editingHistoryId, { price });
      setEditingHistoryId(null);
      load();
    } catch (err: any) {
      alert(err?.message || 'Failed to update price record.');
    } finally {
      setSavingHistoryId(null);
    }
  };

  /* ────────── edit a price history note ────────── */
  const handleSaveNoteEdit = async () => {
    if (!editingNoteId) return;
    setSavingNoteId(editingNoteId);
    try {
      await dealsApi.updatePriceHistory(editingNoteId, { note: editNoteValue.trim() });
      setEditingNoteId(null);
      load();
    } catch (err: any) {
      alert(err?.message || 'Failed to update note.');
    } finally {
      setSavingNoteId(null);
    }
  };

  /* ────────── delete a price history record ────────── */
  const handleDeleteHistory = async (item: PriceHistoryItem) => {
    const dateStr = new Date(item.createdAt).toLocaleDateString();
    if (!window.confirm(`Delete price record $${item.price} from ${dateStr}?`)) return;
    try {
      await dealsApi.deletePriceHistory(item.id);
      load();
    } catch (err: any) {
      alert(err?.message || 'Failed to delete price record.');
    }
  };

  /* ────────── ТЗ-11: confirm / unconfirm a price history record ────────── */
  const handleConfirmHistory = async (item: PriceHistoryItem) => {
    setTogglingConfirmId(item.id);
    try {
      await dealsApi.updatePriceHistory(item.id, { confirmed: true });
      load();
    } catch (err: any) {
      alert(err?.message || 'Failed to confirm price.');
    } finally {
      setTogglingConfirmId(null);
    }
  };

  const handleUnconfirmHistory = async (item: PriceHistoryItem) => {
    if (!window.confirm(
      `Remove confirmation from $${item.price}?\n\nThe deal price and client P&L will roll back to the latest confirmed price (or entry price).`,
    )) return;
    setTogglingConfirmId(item.id);
    try {
      await dealsApi.updatePriceHistory(item.id, { confirmed: false });
      load();
    } catch (err: any) {
      alert(err?.message || 'Failed to unconfirm price.');
    } finally {
      setTogglingConfirmId(null);
    }
  };

  /* ────────── cover image (edit modal) ────────── */
  const handleCoverChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCoverUploading(true);
    try {
      const { url } = await dealsApi.uploadCover(file);
      setEditForm(prev => ({ ...prev, coverUrl: url }));
      setCoverPreviewUrl(prev => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(file);
      });
      setCoverError(null);
    } catch (err: any) {
      // Inline-ошибка под блоком — как в DealEditor (единый голос UI, без alert)
      setCoverError(err?.message || 'Cover upload failed.');
    } finally {
      setCoverUploading(false);
    }
  };

  const clearCover = () => {
    // Подтверждение + честная семантика: применится только после Save Changes
    if (!window.confirm('Remove the card image? The change is applied when you save the deal.')) return;
    setCoverError(null);
    setEditForm(prev => ({ ...prev, coverUrl: null }));
    setCoverPreviewUrl(prev => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  };

  // Инфо-баннеры (внешние ссылки) — операции сразу на сервере.
  // Локальное состояние: БЕЗ load() после каждой правки — иначе страница
  // перерисовывалась и модалка моргала при переходе между полями.
  const [linksMsg, setLinksMsg] = useState<string | null>(null);
  const [editLinks, setEditLinks] = useState<{ id: string; title: string; url: string; imageUrl: string | null }[]>([]);

  const handleAddLink = async () => {
    if (!deal) return;
    try {
      const created = await dealsApi.addLink(deal.id, { title: 'Досье компании', url: 'https://инвестиционно.рф' });
      setEditLinks(prev => [...prev, created]);
      setLinksMsg(null);
    } catch (e: any) {
      setLinksMsg(e?.message || 'Failed to add banner.');
    }
  };

  const handleLinkBlur = async (link: { id: string; title: string; url: string }) => {
    const row = document.querySelector(`[data-link-row="${link.id}"]`);
    const title = (row?.querySelector('.link-title') as HTMLInputElement | null)?.value ?? link.title;
    const url = (row?.querySelector('.link-url') as HTMLInputElement | null)?.value ?? link.url;
    if (title.trim() === link.title && url.trim() === link.url) return;
    try {
      const updated = await dealsApi.updateLink(link.id, { title: title.trim(), url: url.trim() });
      setEditLinks(prev => prev.map(l => (l.id === link.id ? updated : l)));
      setLinksMsg(null);
    } catch (e: any) {
      setLinksMsg(e?.message || 'Failed to update banner.');
    }
  };

  // Загрузка/снятие картинки баннера (тот же image-upload, что и обложка)
  const bannerImageInputRef = useRef<HTMLInputElement>(null);
  const pendingBannerLinkRef = useRef<string | null>(null);

  const openBannerImagePicker = (linkId: string) => {
    pendingBannerLinkRef.current = linkId;
    bannerImageInputRef.current?.click();
  };

  const handleBannerImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const linkId = pendingBannerLinkRef.current;
    if (!file || !linkId) return;
    try {
      const { url: key } = await dealsApi.uploadCover(file);
      const updated = await dealsApi.updateLink(linkId, { imageUrl: key });
      setEditLinks(prev => prev.map(l => (l.id === linkId ? { ...l, imageUrl: updated.imageUrl } : l)));
      setLinksMsg(null);
    } catch (err: any) {
      setLinksMsg(err?.message || 'Image upload failed.');
    }
  };

  const clearBannerImage = async (linkId: string) => {
    try {
      await dealsApi.updateLink(linkId, { imageUrl: null });
      setEditLinks(prev => prev.map(l => (l.id === linkId ? { ...l, imageUrl: null } : l)));
      setLinksMsg(null);
    } catch (err: any) {
      setLinksMsg(err?.message || 'Failed to remove image.');
    }
  };

  const handleRemoveLink = async (linkId: string) => {
    try {
      await dealsApi.removeLink(linkId);
      setEditLinks(prev => prev.filter(l => l.id !== linkId));
      setLinksMsg(null);
    } catch (e: any) {
      setLinksMsg(e?.message || 'Failed to remove banner.');
    }
  };

  /* ────────── open edit modal ────────── */
  const openEdit = () => {
    if (!deal) return;
    setEditForm({
      companyName: deal.companyName,
      ticker: deal.ticker,
      exchange: deal.exchange,
      sector: deal.sector,
      description: deal.description,
      totalPackageAmount: deal.totalPackageAmount,
      rawAmount: deal.rawAmount,
      entryPrice: deal.entryPrice,
      marketCap: deal.marketCap,
      website: deal.website,
      founder: deal.founder,
      managementFeePercent: deal.managementFeePercent,
      targetPrice: deal.targetPrice,
      timeHorizon: deal.timeHorizon,
      dealDate: deal.dealDate,
      pipelineStatus: deal.pipelineStatus,
      adminNotes: deal.adminNotes,
      // ТЗ-199: привязка к инструменту Finam
      finamSymbol: deal.finamSymbol,
      isin: deal.isin,
      // Обложка (карточка) сделки
      coverUrl: deal.coverUrl,
    });
    setCoverPreviewUrl(prev => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setCoverError(null);
    setEditLinks((deal.links || []).map((l: any) => ({ id: l.id, title: l.title, url: l.url, imageUrl: l.imageUrl ?? null })));
    setEditParticipants((deal.investments || []).map((inv: any) => ({
      investmentId: inv.id,
      userId: inv.userId,
      name: inv.userName || 'Unknown',
      amount: String(inv.amount),
      customEntryPrice: inv.customEntryPrice ? String(inv.customEntryPrice) : '',
      isLead: !!inv.isLead,
      removed: false,
    })));
    setNewParticipants([]);
    setNpClientId(''); setNpAmount(''); setNpIsLead(false);
    setShowEdit(true);
  };

  /* ────────── save edit ────────── */
  const handleSaveEdit = async () => {
    if (!deal || !id) return;
    setSaving(true);
    await new Promise(r => setTimeout(r, 400));
    const payload: any = { ...editForm };
    // NOTE: shareQuantity is computed on the backend; do not send it.
    delete payload.shareQuantity;
    // ТЗ-15: парность полей локапа дублирует серверную валидацию
    if ((payload.ipoDate == null) !== (payload.lockupMonths == null)) {
      alert('Provide both IPO date and lock-up period — or leave both empty.');
      setSaving(false);
      return;
    }
    try {
      /* API update */
      await dealsApi.update(id, payload);

      /* apply participant changes: edits, removals, additions */
      for (const p of editParticipants) {
        if (p.removed) {
          await dealsApi.removeInvestment(id, p.investmentId);
        } else {
          const amount = parseFloat(p.amount);
          if (!Number.isFinite(amount) || amount <= 0) {
            throw new Error(`Invalid amount for ${p.name}.`);
          }
          const cep = p.customEntryPrice ? parseFloat(p.customEntryPrice) : undefined;
          const orig = (deal.investments || []).find((i: any) => i.id === p.investmentId);
          const origCep = orig?.customEntryPrice != null ? Number(orig.customEntryPrice) : undefined;
          if (orig && (amount !== Number(orig.amount) || p.isLead !== !!orig.isLead || cep !== origCep)) {
            await dealsApi.updateInvestment(id, p.investmentId, {
              amount,
              isLead: p.isLead,
              customEntryPrice: cep,
            });
          }
        }
      }
      for (const np of newParticipants) {
        const amount = parseFloat(np.amount);
        if (!Number.isFinite(amount) || amount <= 0) {
          throw new Error('Invalid amount for a new participant.');
        }
        await dealsApi.addInvestment(id, { clientId: np.clientId, amount, isLead: np.isLead });
      }

      setShowEdit(false);
      load();
    } catch (err: any) {
      alert(err?.message || 'Failed to save deal. Please check the form and try again.');
    } finally {
      setSaving(false);
    }
  };

  /* ────────── ТЗ-16: частичный выход ────────── */
  const canExit = deal ? ['Deal done', 'Lock-up', 'Exit'].includes(deal.pipelineStatus) : false;
  const openExitModal = () => {
    if (!deal) return;
    // requestId генерируется ОДИН раз на открытие формы — повторная отправка
    // с тем же ключом идемпотентна (ТЗ-16)
    setExitRequestId(crypto.randomUUID());
    setExitMode('percent');
    setExitPercent('10');
    setExitAmount('');
    setExitPrice(String(Number(deal.currentPrice) || ''));
    setExitNote('');
    setExitWarning(null);
    setShowExitModal(true);
  };

  const exitPctNum = parseFloat(exitPercent) || 0;
  const exitAmtNum = parseFloat(exitAmount) || 0;
  const exitPriceNum = parseFloat(exitPrice) || 0;
  // v3: общая стоимость позиций и эффективный процент (для обоих режимов)
  const exitTotalShares = (deal?.investments || []).reduce(
    (sum, inv: any) => sum + (Number(inv.entryPrice) ? Number(inv.amount) / Number(inv.entryPrice) : 0), 0);
  const exitTotalValue = exitTotalShares * exitPriceNum;
  const exitEffPct = exitMode === 'percent'
    ? exitPctNum
    : exitTotalValue > 0 ? (exitAmtNum / exitTotalValue) * 100 : 0;
  // предпросмотр: суммарно по всем инвестициям по введённой цене
  const exitPreview = (() => {
    if (!deal || exitPriceNum <= 0) return null;
    if (exitMode === 'percent' && exitPctNum <= 0) return null;
    if (exitMode === 'amount' && exitAmtNum <= 0) return null;
    let clients = 0;
    for (const inv of deal.investments || []) {
      if (Number(inv.entryPrice)) clients += 1;
    }
    // v3: в $-режиме Y = введённая сумма; в %-режиме — расчёт
    const cash = exitMode === 'amount'
      ? exitAmtNum
      : exitTotalValue * (exitPctNum / 100);
    return { cash, clients };
  })();
  const confirmedPrice = deal ? Number(deal.currentPrice) || 0 : 0;
  const frontDeviationWarning =
    confirmedPrice > 0 && exitPriceNum > 0
      ? Math.abs(exitPriceNum - confirmedPrice) / confirmedPrice > 0.2
      : false;

  const handleCreateExit = async () => {
    if (!id) return;
    setExitSaving(true);
    setExitWarning(null);
    try {
      const r = await dealsApi.createExit(id, {
        mode: exitMode,
        percent: exitMode === 'percent' ? exitPctNum : undefined,
        amount: exitMode === 'amount' ? exitAmtNum : undefined,
        pricePerShare: exitPriceNum,
        note: exitNote.trim() || undefined,
        requestId: exitRequestId,
      });
      setShowExitModal(false);
      const r2 = await dealsApi.getExits(id);
      setExits(r2.data || []);
      setTotalExitPercent(r2.totalPercent || 0);
      load(); // инвестиции/метрики изменились
      if (r.priceDeviationWarning) {
        setExitWarning(
          `Exit created. Warning: price ${exitPriceNum} deviates from confirmed (${confirmedPrice}) by more than 20%.`,
        );
      }
    } catch (err: any) {
      alert(err?.message || 'Failed to create exit.');
    } finally {
      setExitSaving(false);
    }
  };

  /* ────────── ТЗ-16: раскрыть allocations выхода ────────── */
  const toggleExitAllocations = async (exitId: string) => {
    if (expandedExitId === exitId) {
      setExpandedExitId(null);
      return;
    }
    setExpandedExitId(exitId);
    setExitAllocLoading(true);
    setExitAllocations([]);
    try {
      if (id) setExitAllocations(await dealsApi.getExitAllocations(id, exitId));
    } catch {
      setExitAllocations([]);
    } finally {
      setExitAllocLoading(false);
    }
  };

  /* ────────── delete deal ────────── */
  const handleDeleteDeal = async () => {
    if (!deal || confirmDealName !== deal.companyName) return;
    setDeletingDeal(true);
    await dealsApi.delete(deal.id);
    setDeletingDeal(false); setShowDeleteDeal(false); setConfirmDealName('');
    navigate('/admin/deals');
  };

  /* ────────── remove investment ────────── */
  const handleRemoveInvestment = async (invId: string) => {
    if (!deal || !id) return;
    await dealsApi.removeInvestment(id, invId);
    setInvToDelete(null);
    load();
  };

  /* ────────── add client ────────── */
  const handleAddClient = async () => {
    if (!deal || !id || !selectedClientId || !addAmount) return;
    setAdding(true);
    const amt = parseFloat(addAmount);
    try {
      await dealsApi.addInvestment(id, { clientId: selectedClientId, amount: amt, isLead: addIsLead });
      setShowAddClient(false); setSelectedClientId(''); setAddAmount(''); setAddIsLead(false); load();
    } catch (err: any) {
      // ТЗ-18: серверная 409 (недостаток средств) — показываем текст как есть
      alert(err?.message || 'Failed to add client.');
    } finally {
      setAdding(false);
    }
  };

  /* ────────── inline price update (current price) ────────── */
  // PATCH /deals/:id/price — backend updates the current price, records a
  // price history entry, recalculates client P&L and broadcasts the change.
  const handlePriceUpdate = async () => {
    if (!deal || !id || !newPrice) return;
    const price = parseFloat(newPrice);
    if (!Number.isFinite(price) || price <= 0) {
      alert('Please enter a valid price greater than 0.');
      return;
    }
    try {
      await dealsApi.updatePrice(id, price);
      setEditingPrice(false); setNewPrice(''); load();
    } catch (err: any) {
      alert(err?.message || 'Failed to update price.');
    }
  };

  /* ────────── add last price ────────── */
  // ТЗ-11: addPriceConfirmed === false → слух: записывается в историю с пометкой,
  // но не меняет current price, P&L и не уходит в WS. У слуха обязателен note-источник.
  const handleAddPrice = async () => {
    if (!deal || !id || !addPriceValue) return;
    const price = parseFloat(addPriceValue);
    if (!Number.isFinite(price) || price <= 0) {
      alert('Please enter a valid price greater than 0.');
      return;
    }
    if (!addPriceConfirmed && !addPriceNote.trim()) {
      alert('A rumor price requires a source note (e.g. "broker X, channel Y").');
      return;
    }
    setAddingPrice(true);
    try {
      await dealsApi.updatePrice(id, price, addPriceNote.trim() || undefined, addPriceConfirmed);
      setShowAddPrice(false);
      setAddPriceValue('');
      setAddPriceNote('');
      setAddPriceConfirmed(true);
      load();
    } catch (err: any) {
      alert(err?.message || 'Failed to update price.');
    } finally {
      setAddingPrice(false);
    }
  };

  if (loading) return <Layout role="admin"><div className="flex justify-center py-32"><Loader2 size={32} className="animate-spin" style={{ color: '#B8A14E' }} /></div></Layout>;
  if (!deal) return <Layout role="admin"><div className="text-center py-20"><h1 className="text-2xl font-semibold mb-4" style={{ color: '#F5F5F0' }}>Deal Not Found</h1><button className="px-4 py-2 rounded-lg text-sm font-medium" style={{ background: 'linear-gradient(135deg, #B8A14E, #C9B25F)', color: '#0A0A0F' }} onClick={() => navigate('/admin')}>Back to Dashboard</button></div></Layout>;

  const priceChange = ((deal.currentPrice - deal.entryPrice) / deal.entryPrice) * 100;
  const totalAllocated = (deal.investments || []).reduce((s: number, i: any) => s + i.amount, 0);
  const allocationPercent = deal.totalPackageAmount > 0 ? (totalAllocated / deal.totalPackageAmount) * 100 : 0;
  const isProfit = priceChange >= 0;

  /* clients not yet in deal */
  const existingClientIds = new Set((deal.investments || []).map((i: any) => i.userId));
  const availableClients = allClients.filter(c => !existingClientIds.has(c.id) && c.status === 'active');

  return (
    <Layout role="admin">
      <div className="max-w-7xl mx-auto px-6 py-8">
        {/* ═══════ COVER BANNER ═══════ */}
        {deal.coverUrl && (
          <div className="relative w-full h-44 rounded-2xl overflow-hidden mb-8" style={{ border: '1px solid rgba(255,255,255,0.08)' }}>
            <img
              src={dealsApi.coverUrl(deal.id, String(deal.updatedAt))}
              alt=""
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div className="absolute inset-0" style={{ background: 'linear-gradient(180deg, rgba(10,10,15,0.05) 0%, rgba(10,10,15,0.55) 100%)' }} />
            <span className="absolute bottom-3 left-4 px-2.5 py-1 rounded-lg text-[12px] font-bold" style={{ background: 'rgba(10,10,15,0.55)', color: '#F5F5F0', fontFamily: 'JetBrains Mono, monospace' }}>
              {deal.ticker}
            </span>
          </div>
        )}

        {/* ═══════ HEADER ═══════ */}
        <div className="flex items-center gap-4 mb-8">
          <button onClick={() => navigate('/admin/deals')} className="p-2 rounded-lg" style={{ background: 'rgba(255,255,255,0.05)' }}>
            <ArrowLeft size={20} style={{ color: '#8A8A93' }} />
          </button>
          <div className="flex-1">
            <div className="flex items-center gap-3 mb-1">
              <span className="px-2 py-1 rounded text-xs font-semibold" style={{ background: 'rgba(184,161,78,0.15)', color: '#B8A14E' }}>{deal.ticker}</span>
              <span
                className="px-2 py-1 rounded text-xs"
                style={(() => {
                  const c: Record<string, React.CSSProperties> = {
                    draft:       { background: 'rgba(107,114,128,0.15)', color: '#6B7280' },
                    Pipeline:    { background: 'rgba(79,110,247,0.15)',  color: '#4F6EF7' },
                    Skip:        { background: 'rgba(100,116,139,0.15)', color: '#64748B' },
                    Reserve:     { background: 'rgba(139,92,246,0.15)',  color: '#8B5CF6' },
                    Founding:    { background: 'rgba(245,158,11,0.15)',  color: '#F59E0B' },
                    'Deal done': { background: 'rgba(16,185,129,0.15)',  color: '#10B981' },
                    'Wait IPO':  { background: 'rgba(6,182,212,0.15)',   color: '#06B6D4' },
                    'Lock-up':   { background: 'rgba(234,179,8,0.15)',   color: '#EAB308' },
                    Exit:        { background: 'rgba(239,68,68,0.15)',    color: '#EF4444' },
                  };
                  return c[deal.pipelineStatus] || c['draft'];
                })()}
              >{deal.pipelineStatus}</span>
            </div>
            <h1 className="text-3xl font-bold" style={{ color: '#F5F5F0', fontFamily: 'Clash Display, sans-serif' }}>{deal.companyName}</h1>
          </div>
          <div className="flex gap-2">
            {/* ТЗ-16: частичный выход — только для рыночных статусов */}
            <button
              onClick={openExitModal}
              disabled={!canExit}
              title={canExit ? 'Partial Exit' : 'Exit allowed from Deal done / Lock-up / Exit'}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-colors disabled:opacity-40"
              style={{ background: 'rgba(16,185,129,0.08)', color: '#10B981', border: '1px solid rgba(16,185,129,0.2)' }}
            >
              <TrendingUp size={14} /> Partial Exit
            </button>
            <button onClick={openEdit} className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-colors" style={{ background: 'rgba(255,255,255,0.05)', color: '#F5F5F0', border: '1px solid rgba(255,255,255,0.08)' }}>
              <Pencil size={14} /> Edit
            </button>
            <button onClick={() => { setShowDeleteDeal(true); setConfirmDealName(''); }} className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-colors" style={{ background: 'rgba(239,68,68,0.08)', color: '#EF4444', border: '1px solid rgba(239,68,68,0.15)' }}>
              <Trash2 size={14} /> Delete
            </button>
          </div>
        </div>

        {/* ═══════ METRICS ═══════ */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 mb-8">
          {[
            { label: 'Total Package', value: formatCurrency(deal.totalPackageAmount) },
            { label: 'Raw Amount', value: deal.rawAmount ? formatCurrency(deal.rawAmount) : '—', color: '#B8A14E' },
            { label: 'Allocated', value: `${formatCurrency(totalAllocated)} (${allocationPercent.toFixed(0)}%)` },
            { label: 'Clients', value: String(deal.investments?.length || 0), icon: <Users size={16} /> },
            { label: 'Total Return', value: formatPercent(priceChange), color: isProfit ? '#10B981' : '#EF4444', icon: isProfit ? <TrendingUp size={16} /> : <TrendingDown size={16} /> },
          ].map((m, i) => (
            <motion.div key={i} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.1 }} className="p-5 rounded-2xl" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', backdropFilter: 'blur(24px)' }}>
              <p className="text-xs uppercase tracking-wider mb-2" style={{ color: '#8A8A93' }}>{m.label}</p>
              <div className="flex items-center gap-2">{m.icon}<p className="text-xl font-bold" style={{ color: m.color || '#F5F5F0', fontFamily: 'JetBrains Mono' }}>{m.value}</p></div>
            </motion.div>
          ))}
        </div>

        {/* ═══════ PRICE + DETAILS ═══════ */}
        <div className="p-6 rounded-2xl mb-8" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', backdropFilter: 'blur(24px)' }}>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-6 text-center">
            <div><p className="text-xs uppercase tracking-wider mb-1" style={{ color: '#8A8A93' }}>Entry Price</p><p className="text-xl font-bold" style={{ color: '#F5F5F0', fontFamily: 'JetBrains Mono' }}>${deal.entryPrice.toFixed(2)}</p></div>
            <div>
              <p className="text-xs uppercase tracking-wider mb-1" style={{ color: '#8A8A93' }}>Current Price</p>
              {editingPrice ? (
                <div className="flex items-center gap-2 justify-center">
                  <input type="number" value={newPrice} onChange={e => setNewPrice(e.target.value)} className="w-24 px-2 py-1 rounded text-sm text-center" style={{ ...inpBase, padding: '6px' }} autoFocus />
                  <button onClick={handlePriceUpdate} className="p-1 rounded" style={{ background: 'rgba(16,185,129,0.2)' }}><CheckCircle2 size={14} style={{ color: '#10B981' }} /></button>
                  <button onClick={() => setEditingPrice(false)} className="p-1 rounded" style={{ background: 'rgba(255,255,255,0.05)' }}><X size={14} style={{ color: '#8A8A93' }} /></button>
                </div>
              ) : (
                <div className="flex items-center gap-2 justify-center">
                  <p className="text-xl font-bold" style={{ color: '#F5F5F0', fontFamily: 'JetBrains Mono' }}>${deal.currentPrice.toFixed(2)}</p>
                  <button onClick={() => { setNewPrice(String(deal.currentPrice)); setEditingPrice(true); }} className="p-1 rounded hover:bg-white/5"><Pencil size={12} style={{ color: '#8A8A93' }} /></button>
                </div>
              )}
            </div>
            <div><p className="text-xs uppercase tracking-wider mb-1" style={{ color: '#8A8A93' }}>Shares</p><p className="text-xl font-bold" style={{ color: '#F5F5F0', fontFamily: 'JetBrains Mono' }}>{deal.shareQuantity.toFixed(2)}</p></div>
            <div><p className="text-xs uppercase tracking-wider mb-1" style={{ color: '#8A8A93' }}>Fee</p><p className="text-xl font-bold" style={{ color: '#F5F5F0', fontFamily: 'JetBrains Mono' }}>{deal.managementFeePercent}%</p></div>
            <div><p className="text-xs uppercase tracking-wider mb-1" style={{ color: '#8A8A93' }}>Target</p><p className="text-xl font-bold" style={{ color: deal.targetPrice ? '#B8A14E' : '#55555E', fontFamily: 'JetBrains Mono' }}>{deal.targetPrice ? `$${deal.targetPrice.toFixed(2)}` : '—'}</p></div>
            <div><p className="text-xs uppercase tracking-wider mb-1" style={{ color: '#8A8A93' }}>Deal Date</p><p className="text-xl font-bold" style={{ color: deal.dealDate ? '#F5F5F0' : '#55555E', fontFamily: 'JetBrains Mono' }}>{deal.dealDate ? new Date(deal.dealDate).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : '—'}</p></div>
          </div>
          {deal.website && <p className="text-center text-xs mt-4" style={{ color: '#8A8A93' }}><a href={deal.website} target="_blank" rel="noopener noreferrer" style={{ color: '#B8A14E' }}>{deal.website}</a></p>}
          {deal.founder && <p className="text-center text-xs mt-1" style={{ color: '#8A8A93' }}>Founder: {deal.founder}</p>}
          {deal.description && <p className="text-center text-xs mt-1" style={{ color: '#8A8A93' }}>{deal.description}</p>}
        </div>

        {/* ═══════ ТЗ-15: LOCK-UP BLOCK ═══════ */}
        {deal.ipoDate && deal.lockupMonths != null && deal.lockupEndDate && (
          <div className="p-6 rounded-2xl mb-8" style={{ background: 'rgba(234,179,8,0.04)', border: '1px solid rgba(234,179,8,0.15)', backdropFilter: 'blur(24px)' }}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold uppercase tracking-wider" style={{ color: '#EAB308' }}>Lock-up</h3>
              {deal.lockupExpired && (
                <span className="px-2 py-1 rounded text-xs font-medium" style={{ background: 'rgba(16,185,129,0.15)', color: '#10B981' }}>
                  Lock-up expired — consider Exit
                </span>
              )}
            </div>
            <div className="grid grid-cols-3 gap-6 text-center mb-4">
              <div><p className="text-xs uppercase tracking-wider mb-1" style={{ color: '#8A8A93' }}>IPO</p><p className="text-lg font-bold" style={{ color: '#F5F5F0', fontFamily: 'JetBrains Mono' }}>{new Date(deal.ipoDate).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })}</p></div>
              <div><p className="text-xs uppercase tracking-wider mb-1" style={{ color: '#8A8A93' }}>Lock-up End</p><p className="text-lg font-bold" style={{ color: '#F5F5F0', fontFamily: 'JetBrains Mono' }}>{new Date(deal.lockupEndDate).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })}</p></div>
              <div><p className="text-xs uppercase tracking-wider mb-1" style={{ color: '#8A8A93' }}>Days Left</p><p className="text-lg font-bold" style={{ color: deal.lockupExpired ? '#10B981' : '#EAB308', fontFamily: 'JetBrains Mono' }}>{deal.lockupExpired ? '0' : deal.lockupDaysRemaining}</p></div>
            </div>
            {(() => {
              const start = new Date(`${deal.ipoDate!.split('T')[0]}T00:00:00Z`).getTime();
              const end = new Date(`${deal.lockupEndDate!.split('T')[0]}T00:00:00Z`).getTime();
              const total = end - start;
              const passed = total > 0 ? Math.min(1, Math.max(0, (Date.now() - start) / total)) : (deal.lockupExpired ? 1 : 0);
              return (
                <div>
                  <div className="h-2 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.06)' }}>
                    <div className="h-full rounded-full" style={{ width: `${(passed * 100).toFixed(1)}%`, background: deal.lockupExpired ? '#10B981' : '#EAB308' }} />
                  </div>
                  <p className="text-xs mt-2 text-center" style={{ color: '#8A8A93' }}>
                    {deal.lockupMonths} mo · {(passed * 100).toFixed(0)}% elapsed
                  </p>
                </div>
              );
            })()}
          </div>
        )}

        {/* ═══════ ТЗ-14: MARKET DATA (админ: цена + график, без персональных полей) ═══════ */}
        {market && (
          <div className="p-6 rounded-2xl mb-8" style={{ background: 'rgba(79,110,247,0.04)', border: '1px solid rgba(79,110,247,0.15)', backdropFilter: 'blur(24px)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h3 className="text-sm font-semibold uppercase tracking-wider" style={{ color: '#4F6EF7' }}>Market Data</h3>
              <span className="text-xs" style={{ color: market.stale ? '#EAB308' : '#8A8A93' }}>
                {market.price.toFixed(2)} {market.currency} · {market.stale ? 'data may be outdated' : 'data delayed ~15 min'}
              </span>
            </div>
            <div className="flex items-center gap-2 mb-3">
              {(['1M', '6M', '1Y'] as const).map((p) => (
                <button
                  key={p}
                  onClick={() => setMarketPeriod(p)}
                  className="px-3 py-1 rounded-lg text-xs font-semibold transition-colors"
                  style={marketPeriod === p
                    ? { background: 'rgba(79,110,247,0.2)', color: '#4F6EF7' }
                    : { background: 'rgba(255,255,255,0.04)', color: '#8A8A93' }}
                >
                  {p}
                </button>
              ))}
            </div>
            {marketCandles && marketCandles.length > 0 ? (
              <ResponsiveContainer width="100%" height={200}>
                <LineChart data={marketCandles.map((cd) => ({
                  date: new Date(cd.t * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
                  price: cd.c,
                }))}>
                  <CartesianGrid stroke="rgba(255,255,255,0.04)" vertical={false} />
                  <XAxis dataKey="date" tick={{ fill: '#8A8A93', fontSize: 10 }} axisLine={false} tickLine={false} minTickGap={40} />
                  <YAxis domain={['auto', 'auto']} tick={{ fill: '#8A8A93', fontSize: 10 }} axisLine={false} tickLine={false} width={56} />
                  <Tooltip
                    contentStyle={{ background: 'rgba(26,26,36,0.95)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8 }}
                    labelStyle={{ color: '#8A8A93', fontSize: 11 }}
                    formatter={(value: any) => [`$${Number(value).toFixed(2)}`, 'Close']}
                  />
                  {/* Горизонталь цены входа сделки — только когда живой рыночный блок */}
                  <ReferenceLine
                    y={Number(deal.entryPrice)}
                    stroke="#B8A14E"
                    strokeDasharray="5 4"
                    strokeOpacity={0.7}
                    label={{ value: `Entry $${Number(deal.entryPrice).toFixed(2)}`, position: 'insideTopLeft', fill: '#B8A14E', fontSize: 10 }}
                  />
                  <Line type="monotone" dataKey="price" stroke="#4F6EF7" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <p className="text-xs" style={{ color: '#55555E' }}>Chart unavailable for the selected period</p>
            )}
            <p className="text-xs mt-3" style={{ color: '#55555E' }}>
              Market estimate does not affect the official current_price or client performance.
            </p>
          </div>
        )}

        {/* ═══════ ТЗ-16: EXITS (выходы) ═══════ */}
        {exits.length > 0 && (
          <div className="p-6 rounded-2xl mb-8" style={{ background: 'rgba(16,185,129,0.03)', border: '1px solid rgba(16,185,129,0.12)', backdropFilter: 'blur(24px)' }}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold uppercase tracking-wider" style={{ color: '#10B981' }}>Exits</h3>
              <span className="text-xs" style={{ color: '#8A8A93' }}>{totalExitPercent}% total</span>
            </div>
            <div className="space-y-2">
              {exits.map((e) => (
                <div key={e.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                  <button
                    onClick={() => toggleExitAllocations(e.id)}
                    className="w-full flex items-center justify-between text-sm py-2 text-left transition-colors hover:bg-white/[0.02]"
                    title="Click to see per-client allocations"
                  >
                    <span style={{ color: '#F5F5F0' }}>
                      <ChevronRight
                        size={13}
                        style={{
                          display: 'inline', marginRight: 6, color: '#8A8A93',
                          transform: expandedExitId === e.id ? 'rotate(90deg)' : 'none',
                          transition: 'transform 0.15s',
                        }}
                      />
                      {new Date(e.createdAt).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })}
                      {' · '}{e.percent}% at ${e.pricePerShare.toFixed(2)}
                      {e.note ? ` · ${e.note}` : ''}
                    </span>
                    <span className="font-semibold" style={{ color: '#10B981', fontFamily: "'JetBrains Mono', monospace" }}>
                      {e.totalCash != null ? `+$${e.totalCash.toLocaleString('en-US', { minimumFractionDigits: 2 })}` : ''}
                      {e.mode === 'amount' && e.targetAmount != null ? ` (target $${e.targetAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })})` : ''}
                      {e.clientsCount != null ? ` · ${e.clientsCount} client(s)` : ''}
                    </span>
                  </button>
                  {expandedExitId === e.id && (
                    <div className="pb-3 pl-6">
                      {exitAllocLoading ? (
                        <p className="text-xs py-1" style={{ color: '#8A8A93' }}>Loading…</p>
                      ) : (
                        <table className="w-full text-xs">
                          <thead>
                            <tr style={{ color: '#55555E', textAlign: 'left' }}>
                              <th className="py-1 font-medium">Client</th>
                              <th className="py-1 font-medium text-right">Shares sold</th>
                              <th className="py-1 font-medium text-right">Cash</th>
                              <th className="py-1 font-medium text-right">Realized P&L</th>
                            </tr>
                          </thead>
                          <tbody>
                            {exitAllocations.map((a) => (
                              <tr key={a.investmentId} style={{ borderTop: '1px solid rgba(255,255,255,0.04)' }}>
                                <td className="py-1.5" style={{ color: '#F5F5F0' }}>{a.name}</td>
                                <td className="py-1.5 text-right" style={{ color: '#8A8A93', fontFamily: "'JetBrains Mono', monospace" }}>{a.sharesSold.toLocaleString('en-US')}</td>
                                <td className="py-1.5 text-right" style={{ color: '#10B981', fontFamily: "'JetBrains Mono', monospace" }}>+${a.cashAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                                <td className="py-1.5 text-right" style={{ color: a.realizedPnl >= 0 ? '#10B981' : '#EF4444', fontFamily: "'JetBrains Mono', monospace" }}>
                                  {a.realizedPnl >= 0 ? '+' : ''}${a.realizedPnl.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
        {exitWarning && (
          <div className="p-4 rounded-2xl mb-8 text-sm" style={{ background: 'rgba(234,179,8,0.08)', border: '1px solid rgba(234,179,8,0.25)', color: '#EAB308' }}>
            {exitWarning}
          </div>
        )}

        {/* ═══════ CLIENT POSITIONS ═══════ */}
        <div className="p-6 rounded-2xl" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', backdropFilter: 'blur(24px)' }}>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold" style={{ color: '#F5F5F0' }}>Client Positions</h2>
            <button onClick={() => setShowAddClient(true)} className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold" style={{ background: 'linear-gradient(135deg, #B8A14E, #C9B25F)', color: '#0A0A0F' }}><Plus size={14} /> Add Client</button>
          </div>
          {(deal.investments || []).length === 0 ? (
            <p style={{ color: '#8A8A93' }}>No client investments yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
                    <th className="text-left py-3 px-4 text-xs uppercase tracking-wider" style={{ color: '#8A8A93' }}>Client</th>
                    <th className="text-right py-3 px-4 text-xs uppercase tracking-wider" style={{ color: '#8A8A93' }}>Investment</th>
                    <th className="text-right py-3 px-4 text-xs uppercase tracking-wider" style={{ color: '#8A8A93' }}>Shares</th>
                    <th className="text-right py-3 px-4 text-xs uppercase tracking-wider" style={{ color: '#8A8A93' }}>Entry</th>
                    <th className="text-right py-3 px-4 text-xs uppercase tracking-wider" style={{ color: '#8A8A93' }}>P&L</th>
                    <th className="text-right py-3 px-4" style={{ color: '#8A8A93' }}></th>
                  </tr>
                </thead>
                <tbody>
                  {(deal.investments || []).map((inv: any, idx: number) => {
                    const client = allClients.find((c: any) => c.id === inv.userId);
                    const shares = inv.amount / inv.entryPrice;
                    const pnl = (shares * deal.currentPrice) - inv.amount;
                    const pnlPercent = inv.amount > 0 ? (pnl / inv.amount) * 100 : 0;
                    return (
                      <motion.tr key={inv.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: idx * 0.05 }} style={{ borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-medium" style={{ background: 'linear-gradient(135deg, #B8A14E, #C9B25F)', color: '#0A0A0F' }}>
                              {getClientName(client || { name: inv.userName }).split(' ').map((n: string) => n[0]).join('')}
                            </div>
                            <div>
                              <p className="text-sm font-medium" style={{ color: '#F5F5F0' }}>{getClientName(client || { name: inv.userName })}</p>
                              {inv.isLead && <span className="text-xs px-1.5 py-0.5 rounded flex items-center gap-1 inline-flex" style={{ background: 'rgba(184,161,78,0.15)', color: '#B8A14E' }}><Crown size={10} /> Lead</span>}
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right text-sm" style={{ color: '#F5F5F0', fontFamily: 'JetBrains Mono' }}>{formatCurrency(inv.amount)}</td>
                        <td className="py-3 px-4 text-right text-sm" style={{ color: '#F5F5F0', fontFamily: 'JetBrains Mono' }}>{shares.toFixed(2)}</td>
                        <td className="py-3 px-4 text-right text-sm" style={{ color: '#8A8A93', fontFamily: 'JetBrains Mono' }}>${inv.entryPrice.toFixed(2)}</td>
                        <td className="py-3 px-4 text-right"><span className="text-sm font-medium" style={{ color: pnl >= 0 ? '#10B981' : '#EF4444', fontFamily: 'JetBrains Mono' }}>{formatPercent(pnlPercent)}</span></td>
                        <td className="py-3 px-4 text-right">
                          {invToDelete === inv.id ? (
                            <div className="flex items-center gap-1">
                              <button onClick={() => handleRemoveInvestment(inv.id)} className="p-1 rounded" style={{ background: 'rgba(239,68,68,0.2)' }}><CheckCircle2 size={14} style={{ color: '#EF4444' }} /></button>
                              <button onClick={() => setInvToDelete(null)} className="p-1 rounded" style={{ background: 'rgba(255,255,255,0.05)' }}><X size={14} style={{ color: '#8A8A93' }} /></button>
                            </div>
                          ) : (
                            <button onClick={() => setInvToDelete(inv.id)} className="p-1.5 rounded-lg opacity-0 group-hover:opacity-100 hover:opacity-100 transition-opacity" style={{ color: '#EF4444' }}><Trash2 size={14} /></button>
                          )}
                        </td>
                      </motion.tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* ═══════ ADMIN NOTES ═══════ */}
        {deal.adminNotes && (
          <div className="rounded-2xl p-6 mb-6" style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(184,161,78,0.25)' }}>
            <div className="flex items-center gap-2 mb-3">
              <Pencil size={14} style={{ color: '#B8A14E' }} />
              <h2 className="text-sm font-semibold uppercase tracking-wider" style={{ color: '#B8A14E' }}>Admin Notes</h2>
              <span className="text-xs" style={{ color: '#55555E' }}>— visible to admins only</span>
            </div>
            <p className="text-sm whitespace-pre-wrap" style={{ color: '#F5F5F0' }}>{deal.adminNotes}</p>
          </div>
        )}

        {/* ═══════ PRICE HISTORY CHART ═══════ */}
        {priceHistory.length > 0 && (
          <div className="p-6 rounded-2xl mt-8" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', backdropFilter: 'blur(24px)' }}>
            <h2 className="text-lg font-semibold mb-4" style={{ color: '#F5F5F0' }}>Price History</h2>
            <PriceHistoryChart priceHistory={priceHistory} entryPrice={deal?.entryPrice || 0} />
          </div>
        )}

        {/* ═══════ PRICE HISTORY TABLE ═══════ */}
        <div className="p-6 rounded-2xl mt-8" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', backdropFilter: 'blur(24px)' }}>
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-lg font-semibold" style={{ color: '#F5F5F0' }}>Price History</h2>
              <p className="text-xs mt-0.5" style={{ color: '#8A8A93' }}>{priceHistory.length} record{priceHistory.length !== 1 ? 's' : ''}</p>
            </div>
            <button onClick={() => { setShowAddPrice(true); setAddPriceValue(''); setAddPriceNote(''); setAddPriceConfirmed(true); }} className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold" style={{ background: 'linear-gradient(135deg, #B8A14E, #C9B25F)', color: '#0A0A0F' }}><Plus size={14} /> Add Last Price</button>
          </div>

          {priceHistory.length === 0 ? (
            <p style={{ color: '#8A8A93' }}>No price history yet. Click "Add Last Price" to add the first entry.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
                    <th className="text-left py-3 px-3 text-xs uppercase tracking-wider" style={{ color: '#8A8A93' }}>Date</th>
                    <th className="text-left py-3 px-3 text-xs uppercase tracking-wider" style={{ color: '#8A8A93' }}>Note</th>
                    <th className="text-right py-3 px-3 text-xs uppercase tracking-wider" style={{ color: '#8A8A93' }}>Price</th>
                    <th className="text-right py-3 px-3 text-xs uppercase tracking-wider" style={{ color: '#8A8A93' }}>Change</th>
                  </tr>
                </thead>
                <tbody>
                  {priceHistory.map((item, idx) => {
                    const prevPrice = idx < priceHistory.length - 1 ? priceHistory[idx + 1].price : deal?.entryPrice || item.price;
                    // Sub-percent rounding: avoid -0.00% red artifacts from
                    // decimal(18,4) precision differences (e.g. 78.2113 vs 78.21).
                    const rawChange = ((item.price - prevPrice) / prevPrice) * 100;
                    const change = Math.abs(rawChange) < 0.01 ? 0 : rawChange;
                    const isPositive = change >= 0;

                    return (
                      <motion.tr key={item.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: idx * 0.03 }} style={{ borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                        <td className="py-3 px-3 text-sm" style={{ color: '#F5F5F0', fontFamily: 'JetBrains Mono', fontSize: 12 }}>
                          {new Date(item.createdAt).toLocaleDateString()} {new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </td>
                        <td className="py-3 px-3 text-xs" style={{ color: item.note ? '#B8A14E' : '#55555E' }}>
                          {editingNoteId === item.id ? (
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                maxLength={255}
                                autoFocus
                                value={editNoteValue}
                                onChange={e => setEditNoteValue(e.target.value)}
                                onKeyDown={e => { if (e.key === 'Enter') handleSaveNoteEdit(); if (e.key === 'Escape') setEditingNoteId(null); }}
                                className="w-40 px-2 py-1 rounded-lg text-xs"
                                style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.15)', color: '#F5F5F0' }}
                              />
                              <button onClick={handleSaveNoteEdit} disabled={savingNoteId === item.id} style={{ color: '#10B981' }} title="Save">
                                {savingNoteId === item.id ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                              </button>
                              <button onClick={() => setEditingNoteId(null)} style={{ color: '#8A8A93' }} title="Cancel">
                                <X size={14} />
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2 group">
                              <span>{item.note || '—'}</span>
                              <button
                                onClick={() => { setEditingNoteId(item.id); setEditNoteValue(item.note || ''); }}
                                className="opacity-0 group-hover:opacity-100 transition-opacity"
                                style={{ color: '#8A8A93' }}
                                title="Edit note"
                              >
                                <Pencil size={12} />
                              </button>
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right" style={{ fontFamily: 'JetBrains Mono' }}>
                          {editingHistoryId === item.id ? (
                            <div className="flex items-center justify-end gap-2">
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                autoFocus
                                value={editHistoryValue}
                                onChange={e => setEditHistoryValue(e.target.value)}
                                onKeyDown={e => { if (e.key === 'Enter') handleSaveHistoryEdit(); if (e.key === 'Escape') setEditingHistoryId(null); }}
                                className="w-24 px-2 py-1 rounded-lg text-right text-sm"
                                style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.15)', color: '#F5F5F0' }}
                              />
                              <button onClick={handleSaveHistoryEdit} disabled={savingHistoryId === item.id} style={{ color: '#10B981' }} title="Save">
                                {savingHistoryId === item.id ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
                              </button>
                              <button onClick={() => setEditingHistoryId(null)} style={{ color: '#8A8A93' }} title="Cancel">
                                <X size={16} />
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center justify-end gap-2 group">
                              {item.confirmed === false && (
                                <span
                                  className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded"
                                  style={{ background: 'rgba(245,158,11,0.15)', color: '#F59E0B', border: '1px solid rgba(245,158,11,0.3)' }}
                                  title="Rumor: not applied to the deal price or P&L"
                                >
                                  Rumor
                                </span>
                              )}
                              <span className="text-sm font-medium" style={{ color: item.confirmed === false ? '#8A8A93' : '#F5F5F0' }}>${item.price.toFixed(2)}</span>
                              <button
                                onClick={() => { setEditingHistoryId(item.id); setEditHistoryValue(String(item.price)); }}
                                className="opacity-0 group-hover:opacity-100 transition-opacity"
                                style={{ color: '#8A8A93' }}
                                title="Edit record"
                              >
                                <Pencil size={14} />
                              </button>
                              {item.confirmed === false ? (
                                <button
                                  onClick={() => handleConfirmHistory(item)}
                                  disabled={togglingConfirmId === item.id}
                                  style={{ color: '#10B981' }}
                                  title="Confirm: apply this price to the deal and P&L"
                                >
                                  {togglingConfirmId === item.id ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
                                </button>
                              ) : (
                                <button
                                  onClick={() => handleUnconfirmHistory(item)}
                                  disabled={togglingConfirmId === item.id}
                                  style={{ color: '#F59E0B' }}
                                  title="Unconfirm: roll price and P&L back to the latest confirmed price"
                                >
                                  {togglingConfirmId === item.id ? <Loader2 size={14} className="animate-spin" /> : <ShieldOff size={14} />}
                                </button>
                              )}
                              <button
                                onClick={() => handleDeleteHistory(item)}
                                style={{ color: '#EF4444' }}
                                title="Delete record"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right">
                          <span className="text-xs font-medium" style={{ color: isPositive ? '#10B981' : '#EF4444' }}>
                            {isPositive ? '+' : ''}{change.toFixed(2)}%
                          </span>
                        </td>
                      </motion.tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* ════════════════════════════════════════════════
          ТЗ-16: PARTIAL EXIT MODAL
          ════════════════════════════════════════════════ */}
      <AnimatePresence>
        {showExitModal && deal && (
          <motion.div className="fixed inset-0 z-[60] flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0" style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(8px)' }} onClick={() => setShowExitModal(false)} />
            <motion.div className="relative w-full max-w-[480px] rounded-2xl p-6" style={{ background: 'rgba(255,255,255,0.03)', backdropFilter: 'blur(24px) saturate(140%)', border: '1px solid rgba(255,255,255,0.08)' }} initial={{ scale: 0.96, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.96, opacity: 0 }}>
              <button onClick={() => setShowExitModal(false)} className="absolute top-4 right-4 p-2" style={{ color: '#8A8A93' }}><X size={18} /></button>
              <h2 className="text-2xl font-bold mb-1" style={{ color: '#F5F5F0', fontFamily: 'Clash Display, sans-serif' }}>Partial Exit</h2>
              <p className="text-sm mb-5" style={{ color: '#8A8A93' }}>
                {deal.companyName} · {totalExitPercent}% already exited
              </p>

              <div className="flex flex-col gap-4">
                {/* ТЗ-16 v3: переключатель режима «% / $» */}
                <div className="flex gap-2">
                  {(['percent', 'amount'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setExitMode(m)}
                      className="flex-1 py-2 rounded-xl text-sm font-semibold transition-colors"
                      style={{
                        background: exitMode === m ? 'rgba(184,161,78,0.15)' : 'rgba(255,255,255,0.04)',
                        color: exitMode === m ? '#B8A14E' : '#8A8A93',
                        border: `1px solid ${exitMode === m ? 'rgba(184,161,78,0.4)' : 'rgba(255,255,255,0.08)'}`,
                      }}
                    >
                      {m === 'percent' ? 'Percent (%)' : 'Amount ($)'}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {exitMode === 'percent' ? (
                    <div>
                      <label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>Exit percent, %</label>
                      <input type="number" min={0.01} max={100} step={0.01} value={exitPercent} onChange={(e) => setExitPercent(e.target.value)} style={inpBase} {...inpFocus} />
                    </div>
                  ) : (
                    <div>
                      <label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>Exit amount, $</label>
                      <input type="number" min={0.01} step={0.01} value={exitAmount} onChange={(e) => setExitAmount(e.target.value)} style={inpBase} {...inpFocus} />
                      {exitAmtNum > 0 && exitTotalValue > 0 && (
                        <p className="text-[10px] mt-1" style={{ color: '#8A8A93' }}>
                          ≈ {exitEffPct.toFixed(2)}% of positions at exit price
                        </p>
                      )}
                    </div>
                  )}
                  <div>
                    <label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>Exit price (per share)</label>
                    <input type="number" min={0.0001} step={0.0001} value={exitPrice} onChange={(e) => setExitPrice(e.target.value)} style={inpBase} {...inpFocus} />
                    {confirmedPrice > 0 && (
                      <p className="text-[10px] mt-1" style={{ color: '#55555E' }}>confirmed: ${confirmedPrice.toFixed(2)}</p>
                    )}
                  </div>
                </div>
                <div>
                  <label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>Note</label>
                  <input type="text" value={exitNote} onChange={(e) => setExitNote(e.target.value)} maxLength={255} placeholder="Optional" style={inpBase} {...inpFocus} />
                </div>

                {frontDeviationWarning && (
                  <p className="text-xs rounded-lg px-3 py-2" style={{ background: 'rgba(234,179,8,0.1)', color: '#EAB308', border: '1px solid rgba(234,179,8,0.25)' }}>
                    Price differs from confirmed ({confirmedPrice.toFixed(2)}) by more than 20% — please verify.
                  </p>
                )}

                {exitPreview && (
                  <div className="rounded-xl px-4 py-3 text-sm" style={{ background: 'rgba(16,185,129,0.06)', border: '1px solid rgba(16,185,129,0.15)' }}>
                    <p style={{ color: '#F5F5F0' }}>
                      Exiting: {exitPctNum}% of position ≈ <span style={{ color: '#10B981', fontWeight: 600 }}>${exitPreview.cash.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span> total across {exitPreview.clients} client(s)
                    </p>
                    {exitMode === 'amount' && exitAmtNum > exitTotalValue && exitTotalValue > 0 && (
                      <p className="text-xs mt-1" style={{ color: '#EF4444' }}>
                        Amount exceeds positions value: maximum ${exitTotalValue.toFixed(2)}
                      </p>
                    )}
                    {exitEffPct + totalExitPercent > 100 && (
                      <p className="text-xs mt-1" style={{ color: '#EF4444' }}>
                        Total exit exceeds 100% (already {totalExitPercent}%)
                      </p>
                    )}
                  </div>
                )}

                <button
                  onClick={handleCreateExit}
                  disabled={exitSaving || exitPriceNum <= 0 || exitEffPct <= 0 || exitEffPct > 100
                    || exitEffPct + totalExitPercent > 100
                    || (exitMode === 'amount' && exitTotalValue > 0 && exitAmtNum > exitTotalValue)}
                  className="py-2.5 rounded-xl text-sm font-semibold transition-opacity disabled:opacity-40"
                  style={{ background: 'linear-gradient(135deg, #10B981, #34D399)', color: '#0A0A0F' }}
                >
                  {exitSaving ? 'Creating…' : 'Confirm Exit'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ════════════════════════════════════════════════
          EDIT DEAL MODAL
          ════════════════════════════════════════════════ */}
      <AnimatePresence>
        {showEdit && (
          <motion.div className="fixed inset-0 z-[60] flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0" style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(8px)' }} onClick={() => setShowEdit(false)} />
            <motion.div className="relative w-full max-w-[640px] max-h-[90vh] overflow-y-auto rounded-2xl p-6" style={{ background: 'rgba(255,255,255,0.03)', backdropFilter: 'blur(24px) saturate(140%)', border: '1px solid rgba(255,255,255,0.08)' }} initial={{ scale: 0.96, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.96, opacity: 0 }}>
              <button onClick={() => setShowEdit(false)} className="absolute top-4 right-4 p-2" style={{ color: '#8A8A93' }}><X size={18} /></button>
              <h2 className="text-2xl font-bold mb-1" style={{ color: '#F5F5F0', fontFamily: 'Clash Display, sans-serif' }}>Edit Deal</h2>
              <p className="text-sm mb-6" style={{ color: '#8A8A93' }}>{deal.companyName}</p>

              <div className="flex flex-col gap-4">
                {/* Company Info */}
                <div className="pb-4" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                  <h3 className="text-xs uppercase tracking-wider mb-3 font-semibold" style={{ color: '#B8A14E' }}>Company Information</h3>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="col-span-2"><label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>Company Name *</label><input type="text" value={editForm.companyName || ''} onChange={e => setEditForm({ ...editForm, companyName: e.target.value })} style={inpBase} {...inpFocus} /></div>
                    {/* ТЗ-199: дроплист поиска инструментов Finam (тикер/название/ISIN) */}
                    <InstrumentSearchInput
                      value={editForm.ticker || ''}
                      selection={{ finamSymbol: editForm.finamSymbol, isin: editForm.isin }}
                      onChange={(sel) =>
                        setEditForm((f) => ({
                          ...f,
                          ticker: sel.ticker,
                          finamSymbol: sel.finamSymbol,
                          isin: sel.isin,
                          ...(sel.exchange ? { exchange: sel.exchange } : {}),
                        }))
                      }
                      inputStyle={inpBase}
                      inputFocusHandlers={inpFocus}
                    />
                    <div><label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>Exchange</label><select value={editForm.exchange || ''} onChange={e => setEditForm({ ...editForm, exchange: e.target.value })} style={inpBase} {...inpFocus}><option>NASDAQ</option><option>NYSE</option><option>AMEX</option><option>OTC</option><option>OTHER</option></select></div>
                    <div><label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>Sector</label><select value={editForm.sector || ''} onChange={e => setEditForm({ ...editForm, sector: e.target.value })} style={inpBase} {...inpFocus}><option>Technology</option><option>Healthcare</option><option>Finance</option><option>Energy</option><option>Consumer</option><option>Industrial</option><option>Materials</option><option>Utilities</option><option>Real Estate</option><option>Telecom</option></select></div>
                    <div><label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>Status</label><select value={editForm.pipelineStatus || ''} onChange={e => setEditForm({ ...editForm, pipelineStatus: e.target.value as any })} style={inpBase} {...inpFocus}><option value="draft">Draft</option><option value="Pipeline">Pipeline</option><option value="Skip">Skip</option><option value="Reserve">Reserve</option><option value="Founding">Founding</option><option value="Deal done">Deal done</option><option value="Wait IPO">Wait IPO</option><option value="Lock-up">Lock-up</option><option value="Exit">Exit</option></select></div>
                    <div className="col-span-2"><label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>Description</label><textarea value={editForm.description || ''} onChange={e => setEditForm({ ...editForm, description: e.target.value })} rows={2} style={inpBase} {...inpFocus} /></div>
                  </div>
                </div>

                {/* Financial */}
                <div className="pb-4" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                  <h3 className="text-xs uppercase tracking-wider mb-3 font-semibold" style={{ color: '#B8A14E' }}>Financial Details</h3>
                  <div className="grid grid-cols-2 gap-3">
                    <div><label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>Total Volume ($)</label><input type="number" value={editForm.totalPackageAmount || ''} onChange={e => setEditForm({ ...editForm, totalPackageAmount: parseFloat(e.target.value) })} style={inpBase} {...inpFocus} /></div>
                    <div><label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>Raw Amount ($)</label><input type="number" value={editForm.rawAmount || ''} onChange={e => setEditForm({ ...editForm, rawAmount: parseFloat(e.target.value) || null })} style={inpBase} {...inpFocus} /></div>
                    <div><label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>Share Price ($)</label><input type="number" value={editForm.entryPrice || ''} onChange={e => setEditForm({ ...editForm, entryPrice: parseFloat(e.target.value) })} style={inpBase} {...inpFocus} /></div>
                    <div><label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>Market Cap</label><input type="number" value={editForm.marketCap || ''} onChange={e => setEditForm({ ...editForm, marketCap: parseFloat(e.target.value) || null })} style={inpBase} {...inpFocus} /></div>
                    <div><label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>Management Fee (%)</label><input type="number" step="0.01" value={editForm.managementFeePercent || ''} onChange={e => setEditForm({ ...editForm, managementFeePercent: parseFloat(e.target.value) })} style={inpBase} {...inpFocus} /></div>
                    <div><label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>Target Price ($)</label><input type="number" value={editForm.targetPrice || ''} onChange={e => setEditForm({ ...editForm, targetPrice: parseFloat(e.target.value) || null })} style={inpBase} {...inpFocus} /></div>
                    <div><label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>Time Horizon</label><input type="date" value={editForm.timeHorizon ? editForm.timeHorizon.split('T')[0] : ''} onChange={e => setEditForm({ ...editForm, timeHorizon: e.target.value || null })} style={inpBase} {...inpFocus} /></div>
                    <div><label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>Deal Date</label><input type="date" value={editForm.dealDate ? editForm.dealDate.split('T')[0] : ''} onChange={e => setEditForm({ ...editForm, dealDate: e.target.value || null })} style={inpBase} {...inpFocus} /></div>
                  </div>
                </div>

                {/* ТЗ-15: IPO & Lock-up — только для статусов Wait IPO / Lock-up */}
                {['Wait IPO', 'Lock-up'].includes(editForm.pipelineStatus || '') && (
                  <div className="pb-4" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                    <h3 className="text-xs uppercase tracking-wider mb-3 font-semibold" style={{ color: '#B8A14E' }}>IPO &amp; Lock-up</h3>
                    <div className="grid grid-cols-2 gap-3">
                      <div><label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>IPO Date</label><input type="date" value={editForm.ipoDate ? editForm.ipoDate.split('T')[0] : ''} onChange={e => setEditForm({ ...editForm, ipoDate: e.target.value || null })} style={inpBase} {...inpFocus} /></div>
                      <div><label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>Lock-up Period (months)</label><input type="number" min={1} max={120} value={editForm.lockupMonths || ''} onChange={e => setEditForm({ ...editForm, lockupMonths: e.target.value ? parseInt(e.target.value, 10) : null })} style={inpBase} {...inpFocus} /></div>
                    </div>
                    {(!!editForm.ipoDate) !== (editForm.lockupMonths != null) && (
                      <p className="text-xs mt-2" style={{ color: '#EAB308' }}>Provide both — IPO date and lock-up period — or leave both empty.</p>
                    )}
                    {editForm.pipelineStatus === 'Lock-up' && !editForm.ipoDate && editForm.lockupMonths == null && (
                      <p className="text-xs mt-2" style={{ color: '#8A8A93' }}>Without IPO date and lock-up period clients will not see the day countdown.</p>
                    )}
                    {computeLockupPreview(editForm.ipoDate, editForm.lockupMonths) && (
                      <p className="text-xs mt-2" style={{ color: '#10B981' }}>{computeLockupPreview(editForm.ipoDate, editForm.lockupMonths)}</p>
                    )}
                  </div>
                )}

                {/* Extra */}
                <div className="pb-4" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                  <h3 className="text-xs uppercase tracking-wider mb-3 font-semibold" style={{ color: '#B8A14E' }}>Additional</h3>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="col-span-2"><label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>Website</label><input type="url" value={editForm.website || ''} onChange={e => setEditForm({ ...editForm, website: e.target.value || null })} style={inpBase} {...inpFocus} /></div>
                    <div className="col-span-2"><label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>Founder(s)</label><input type="text" value={editForm.founder || ''} onChange={e => setEditForm({ ...editForm, founder: e.target.value || null })} style={inpBase} {...inpFocus} /></div>
                    {/* Обложка (карточка) сделки: загружается сразу, ключ в coverUrl; клиенты увидят новую картинку после сохранения */}
                    <div className="col-span-2">
                      <label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>Card Image <span style={{ color: '#55555E' }}>(background of the deal card, visible to clients; replacing updates it for clients when you save)</span></label>
                      <div className="flex items-center gap-3">
                        {(coverPreviewUrl || editForm.coverUrl) && (
                          <div className="w-24 h-14 rounded-lg overflow-hidden flex-shrink-0" style={{ border: '1px solid rgba(255,255,255,0.08)' }}>
                            <img
                              src={coverPreviewUrl || dealsApi.coverUrl(deal.id, String(deal.updatedAt))}
                              alt=""
                              className="w-full h-full object-cover"
                            />
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => coverInputRef.current?.click()}
                          disabled={coverUploading}
                          className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold disabled:opacity-50"
                          style={{ background: 'rgba(255,255,255,0.05)', color: '#8A8A93', border: '1px dashed rgba(255,255,255,0.15)' }}
                        >
                          {coverUploading ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
                          {coverUploading ? 'Uploading…' : editForm.coverUrl ? 'Change' : 'Upload'}
                        </button>
                        {(editForm.coverUrl || coverPreviewUrl) && (
                          <button type="button" onClick={clearCover} className="px-3 py-2 rounded-lg text-xs font-semibold" style={{ color: '#EF4444', border: '1px dashed rgba(239,68,68,0.3)' }}>
                            Remove
                          </button>
                        )}
                        <input ref={coverInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={handleCoverChange} className="hidden" />
                      </div>
                      {coverError && (
                        <p className="text-xs mt-2" style={{ color: '#EF4444' }}>{coverError}</p>
                      )}
                      {editForm.coverUrl && !coverUploading && !coverError && (
                        <p className="text-xs mt-2 flex items-center gap-1.5" style={{ color: '#10B981' }}>
                          <CheckCircle2 size={12} />
                          {coverPreviewUrl ? 'New image uploaded — clients will see it after you save.' : 'Image uploaded.'}
                        </p>
                      )}
                    </div>
                    {/* Инфо-баннеры: кликабельные ссылки на страницы с инфой по компании */}
                    <div className="col-span-2">
                      <label className="text-xs mb-2 block" style={{ color: '#8A8A93' }}>
                        Info Banners <span style={{ color: '#55555E' }}>(clickable cards on the client deal page, max 4)</span>
                      </label>
                      {editLinks.map((link) => (
                        <div
                          key={link.id}
                          data-link-row={link.id}
                          className="flex gap-3 p-3 mb-3 rounded-xl"
                          style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)' }}
                        >
                          {/* Картинка баннера */}
                          <div className="flex flex-col items-center gap-1.5 flex-shrink-0">
                            {link.imageUrl ? (
                              <div className="w-28 h-16 rounded-lg overflow-hidden" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
                                <img src={bannerImageUrl(link.imageUrl)} alt="" className="w-full h-full object-cover" />
                              </div>
                            ) : (
                              <div className="w-28 h-16 rounded-lg flex items-center justify-center" style={{ border: '1px dashed rgba(255,255,255,0.15)' }}>
                                <ImageIcon size={16} style={{ color: '#55555E' }} />
                              </div>
                            )}
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openBannerImagePicker(link.id)}
                                className="px-2 py-1 rounded-md text-[10px] font-semibold"
                                style={{ background: 'rgba(255,255,255,0.05)', color: '#8A8A93', border: '1px dashed rgba(255,255,255,0.15)' }}
                              >
                                {link.imageUrl ? 'Change' : 'Upload'}
                              </button>
                              {link.imageUrl && (
                                <button
                                  type="button"
                                  onClick={() => clearBannerImage(link.id)}
                                  className="px-2 py-1 rounded-md text-[10px] font-semibold"
                                  style={{ color: '#EF4444', border: '1px dashed rgba(239,68,68,0.3)' }}
                                >
                                  Clear
                                </button>
                              )}
                            </div>
                          </div>
                          {/* Поля: название + ПОЛНАЯ видимая ссылка */}
                          <div className="flex-1 min-w-0">
                            <label className="text-[10px] uppercase tracking-wide block mb-1" style={{ color: '#55555E' }}>Название</label>
                            <input
                              className="link-title w-full mb-2"
                              defaultValue={link.title}
                              style={inpBase}
                              {...inpFocus}
                              onBlur={() => handleLinkBlur(link)}
                            />
                            <label className="text-[10px] uppercase tracking-wide block mb-1" style={{ color: '#55555E' }}>Ссылка</label>
                            <input
                              className="link-url w-full"
                              defaultValue={link.url}
                              dir="ltr"
                              style={{ ...inpBase, fontFamily: "'JetBrains Mono', monospace", fontSize: 13 }}
                              {...inpFocus}
                              onBlur={() => handleLinkBlur(link)}
                            />
                          </div>
                          <div className="flex-shrink-0">
                            <button
                              type="button"
                              onClick={() => handleRemoveLink(link.id)}
                              className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold"
                              style={{ color: '#EF4444', border: '1px dashed rgba(239,68,68,0.3)' }}
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      ))}
                      <input
                        ref={bannerImageInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/gif"
                        onChange={handleBannerImageChange}
                        className="hidden"
                      />
                      {editLinks.length < 4 && (
                        <button
                          type="button"
                          onClick={handleAddLink}
                          className="px-3 py-2 rounded-lg text-xs font-semibold"
                          style={{ background: 'rgba(255,255,255,0.05)', color: '#8A8A93', border: '1px dashed rgba(255,255,255,0.15)' }}
                        >
                          + Add banner
                        </button>
                      )}
                      {linksMsg && (
                        <p className="text-xs mt-2" style={{ color: '#EF4444' }}>{linksMsg}</p>
                      )}
                    </div>
                    <div className="col-span-2"><label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>Admin Notes <span style={{ color: '#55555E' }}>(visible to admins only)</span></label><textarea value={editForm.adminNotes || ''} onChange={e => setEditForm({ ...editForm, adminNotes: e.target.value || null })} rows={4} placeholder="Important notes about this deal..." style={inpBase} {...inpFocus} /></div>
                  </div>
                </div>

                {/* Participants */}
                <div className="pb-4" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                  <h3 className="text-xs uppercase tracking-wider mb-3 font-semibold" style={{ color: '#B8A14E' }}>Client Positions</h3>
                  {editParticipants.filter(p => !p.removed).length === 0 && newParticipants.length === 0 && (
                    <p className="text-xs mb-3" style={{ color: '#8A8A93' }}>No participants yet. Add clients below.</p>
                  )}

                  {editParticipants.filter(p => !p.removed).map((p) => (
                    <div key={p.investmentId} className="grid grid-cols-12 gap-2 items-end mb-2">
                      <div className="col-span-4">
                        <label className="text-xs mb-1 block truncate" style={{ color: '#8A8A93' }}>Client</label>
                        <div className="flex items-center gap-2 h-9 px-3 rounded-lg text-sm" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', color: '#F5F5F0' }}>
                          <button type="button" onClick={() => setEditParticipants(editParticipants.map(x => x.investmentId === p.investmentId ? { ...x, isLead: !x.isLead } : x))} title="Toggle lead investor">
                            <Crown size={14} style={{ color: p.isLead ? '#B8A14E' : '#55555E' }} />
                          </button>
                          <span className="truncate">{p.name}</span>
                        </div>
                      </div>
                      <div className="col-span-3">
                        <label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>Amount ($)</label>
                        <input type="number" step="0.01" min="0" value={p.amount} onChange={e => setEditParticipants(editParticipants.map(x => x.investmentId === p.investmentId ? { ...x, amount: e.target.value } : x))} style={inpBase} {...inpFocus} />
                      </div>
                      <div className="col-span-3">
                        <label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>Entry Price ($)</label>
                        <input type="number" step="0.01" min="0" placeholder={String(deal.entryPrice)} value={p.customEntryPrice} onChange={e => setEditParticipants(editParticipants.map(x => x.investmentId === p.investmentId ? { ...x, customEntryPrice: e.target.value } : x))} style={inpBase} {...inpFocus} />
                      </div>
                      <div className="col-span-2 flex justify-end pb-1">
                        <button type="button" onClick={() => setEditParticipants(editParticipants.map(x => x.investmentId === p.investmentId ? { ...x, removed: true } : x))} style={{ color: '#EF4444' }} title="Remove participant">
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>
                  ))}

                  {newParticipants.map((np, idx) => (
                    <div key={`np-${idx}`} className="grid grid-cols-12 gap-2 items-end mb-2">
                      <div className="col-span-4">
                        <label className="text-xs mb-1 block truncate" style={{ color: '#10B981' }}>New client</label>
                        <div className="flex items-center gap-2 h-9 px-3 rounded-lg text-sm" style={{ background: 'rgba(16,185,129,0.05)', border: '1px solid rgba(16,185,129,0.2)', color: '#F5F5F0' }}>
                          <button type="button" onClick={() => setNewParticipants(newParticipants.map((x, i) => i === idx ? { ...x, isLead: !x.isLead } : x))} title="Toggle lead investor">
                            <Crown size={14} style={{ color: np.isLead ? '#B8A14E' : '#55555E' }} />
                          </button>
                          <span className="truncate">{getClientName(allClients.find(c => c.id === np.clientId) || ({ name: '—' } as any))}</span>
                        </div>
                      </div>
                      <div className="col-span-3">
                        <label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>Amount ($)</label>
                        <input type="number" step="0.01" min="0" value={np.amount} onChange={e => setNewParticipants(newParticipants.map((x, i) => i === idx ? { ...x, amount: e.target.value } : x))} style={inpBase} {...inpFocus} />
                      </div>
                      <div className="col-span-3">
                        <label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>Entry Price ($)</label>
                        <input type="number" step="0.01" min="0" placeholder={String(deal.entryPrice)} disabled style={{ ...inpBase, opacity: 0.5 }} />
                      </div>
                      <div className="col-span-2 flex justify-end pb-1">
                        <button type="button" onClick={() => setNewParticipants(newParticipants.filter((_, i) => i !== idx))} style={{ color: '#EF4444' }} title="Discard">
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>
                  ))}

                  <div className="grid grid-cols-12 gap-2 items-end mt-3">
                    <div className="col-span-5">
                      <select value={npClientId} onChange={e => setNpClientId(e.target.value)} style={inpBase} {...inpFocus}>
                        <option value="">Select client...</option>
                        {(() => {
                          const taken = new Set([
                            ...editParticipants.filter(x => !x.removed).map(x => x.userId),
                            ...newParticipants.map(x => x.clientId),
                          ]);
                          return allClients
                            .filter(c => !taken.has(c.id) && c.status === 'active')
                            .map(c => <option key={c.id} value={c.id}>{getClientName(c)} ({c.email})</option>);
                        })()}
                      </select>
                    </div>
                    <div className="col-span-3">
                      <input type="number" step="0.01" min="0" placeholder="Amount ($)" value={npAmount} onChange={e => setNpAmount(e.target.value)} style={inpBase} {...inpFocus} />
                    </div>
                    <div className="col-span-2 flex items-center gap-2 h-9">
                      <button type="button" onClick={() => setNpIsLead(!npIsLead)} title="Toggle lead investor">
                        <Crown size={14} style={{ color: npIsLead ? '#B8A14E' : '#55555E' }} />
                      </button>
                      <span className="text-xs" style={{ color: '#8A8A93' }}>Lead</span>
                    </div>
                    <div className="col-span-2 flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          if (!npClientId || !npAmount) return;
                          setNewParticipants([...newParticipants, { clientId: npClientId, amount: npAmount, isLead: npIsLead }]);
                          setNpClientId(''); setNpAmount(''); setNpIsLead(false);
                        }}
                        disabled={!npClientId || !npAmount}
                        className="flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-semibold"
                        style={{ background: 'linear-gradient(135deg, #B8A14E, #C9B25F)', color: '#0A0A0F', opacity: npClientId && npAmount ? 1 : 0.5 }}
                      >
                        <Plus size={14} /> Add
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex gap-3 pt-2">
                  <button onClick={() => setShowEdit(false)} className="flex-1 py-2.5 rounded-xl text-sm font-medium" style={{ background: 'rgba(255,255,255,0.05)', color: '#F5F5F0', border: '1px solid rgba(255,255,255,0.08)' }}>Cancel</button>
                  <button onClick={handleSaveEdit} disabled={saving || coverUploading || !editForm.companyName || !editForm.ticker} title={coverUploading ? 'Wait for the card image upload to finish' : undefined} className="flex-[2] py-2.5 rounded-xl text-sm font-semibold flex items-center justify-center gap-2" style={{ background: 'linear-gradient(135deg, #B8A14E, #C9B25F)', color: '#0A0A0F', opacity: saving || coverUploading ? 0.5 : 1 }}>{saving && <Loader2 size={14} className="animate-spin" />}{saving ? 'Saving...' : coverUploading ? 'Uploading image...' : 'Save Changes'}</button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ════════════════════════════════════════════════
          DELETE DEAL MODAL
          ════════════════════════════════════════════════ */}
      <AnimatePresence>
        {showDeleteDeal && (
          <motion.div className="fixed inset-0 z-[60] flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0" style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)' }} onClick={() => setShowDeleteDeal(false)} />
            <motion.div className="relative w-full max-w-md p-6 rounded-2xl" style={{ background: '#14141C', border: '1px solid rgba(255,255,255,0.08)' }} initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }}>
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-full flex items-center justify-center" style={{ background: 'rgba(239,68,68,0.15)' }}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#EF4444" strokeWidth="2"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg></div>
                <div><h3 className="text-lg font-semibold" style={{ color: '#F5F5F0' }}>Delete Deal</h3><p className="text-sm" style={{ color: '#8A8A93' }}>This action cannot be undone.</p></div>
              </div>
              <div className="p-4 rounded-xl mb-4" style={{ background: 'rgba(239,68,68,0.05)', border: '1px solid rgba(239,68,68,0.15)' }}>
                <p className="text-sm mb-2" style={{ color: '#F5F5F0' }}>Type the deal name to confirm:</p>
                <p className="text-sm font-semibold" style={{ color: '#B8A14E' }}>{deal.companyName}</p>
              </div>
              <input type="text" value={confirmDealName} onChange={e => setConfirmDealName(e.target.value)} placeholder={`Type "${deal.companyName}"`} className="w-full px-4 py-3 rounded-xl text-sm mb-4 outline-none" style={{ background: '#0A0A0F', border: `1px solid ${confirmDealName === deal.companyName ? 'rgba(16,185,129,0.4)' : 'rgba(255,255,255,0.08)'}`, color: '#F5F5F0' }} autoFocus />
              <div className="flex gap-3">
                <button onClick={() => setShowDeleteDeal(false)} className="flex-1 py-2.5 rounded-xl text-sm font-medium" style={{ background: 'rgba(255,255,255,0.05)', color: '#F5F5F0', border: '1px solid rgba(255,255,255,0.08)' }}>Cancel</button>
                <button onClick={handleDeleteDeal} disabled={confirmDealName !== deal.companyName || deletingDeal} className="flex-1 py-2.5 rounded-xl text-sm font-semibold transition-all" style={{ background: confirmDealName === deal.companyName && !deletingDeal ? '#EF4444' : 'rgba(239,68,68,0.2)', color: '#F5F5F0', opacity: confirmDealName === deal.companyName && !deletingDeal ? 1 : 0.4 }}>{deletingDeal ? 'Deleting...' : 'Delete Deal'}</button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ════════════════════════════════════════════════
          ADD LAST PRICE MODAL
          ════════════════════════════════════════════════ */}
      <AnimatePresence>
        {showAddPrice && (
          <motion.div className="fixed inset-0 z-[60] flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0" style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)' }} onClick={() => setShowAddPrice(false)} />
            <motion.div className="relative w-full max-w-md p-6 rounded-2xl" style={{ background: '#14141C', border: '1px solid rgba(255,255,255,0.08)' }} initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }}>
              <button onClick={() => setShowAddPrice(false)} className="absolute top-4 right-4 p-2" style={{ color: '#8A8A93' }}><X size={18} /></button>
              <h3 className="text-xl font-bold mb-1" style={{ color: '#F5F5F0', fontFamily: 'Clash Display, sans-serif' }}>Add Last Price</h3>
              <p className="text-sm mb-6" style={{ color: '#8A8A93' }}>{deal?.companyName} ({deal?.ticker})</p>

              <div className="flex flex-col gap-4">
                <div>
                  <label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>Current Price ($) *</label>
                  <input type="number" step="0.01" value={addPriceValue} onChange={e => setAddPriceValue(e.target.value)} placeholder="e.g. 198.45" style={inpBase} {...inpFocus} autoFocus />
                </div>
                <div>
                  <label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>
                    Label / Source {addPriceConfirmed ? '(optional)' : '*'}
                  </label>
                  <input type="text" value={addPriceNote} onChange={e => setAddPriceNote(e.target.value)} placeholder="e.g. Quote source" maxLength={255} style={inpBase} {...inpFocus} />
                </div>
                {/* ТЗ-11: переключатель «подтверждённая / слух» */}
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={addPriceConfirmed}
                    onChange={e => setAddPriceConfirmed(e.target.checked)}
                    className="w-4 h-4 rounded"
                    style={{ accentColor: '#B8A14E' }}
                  />
                  <span className="text-sm" style={{ color: '#F5F5F0' }}>Confirmed price</span>
                </label>
                {addPriceConfirmed ? (
                  <p className="text-xs" style={{ color: '#8A8A93' }}>The price is recorded in the history and applied to the deal: current price and client P&amp;L are recalculated automatically.</p>
                ) : (
                  <p className="text-xs" style={{ color: '#F59E0B' }}>Will be saved as a rumor: it appears in the history with a «Rumor» badge, but does NOT change the deal price, client P&amp;L and is not broadcast. A source note is required.</p>
                )}
                <div className="flex gap-3 pt-2">
                  <button onClick={() => setShowAddPrice(false)} className="flex-1 py-2.5 rounded-xl text-sm font-medium" style={{ background: 'rgba(255,255,255,0.05)', color: '#F5F5F0', border: '1px solid rgba(255,255,255,0.08)' }}>Cancel</button>
                  <button onClick={handleAddPrice} disabled={!addPriceValue || addingPrice} className="flex-1 py-2.5 rounded-xl text-sm font-semibold flex items-center justify-center gap-2" style={{ background: 'linear-gradient(135deg, #B8A14E, #C9B25F)', color: '#0A0A0F', opacity: addPriceValue && !addingPrice ? 1 : 0.5 }}>{addingPrice && <Loader2 size={14} className="animate-spin" />}{addingPrice ? 'Adding...' : 'Add Price'}</button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ════════════════════════════════════════════════
          ADD CLIENT MODAL
          ════════════════════════════════════════════════ */}
      <AnimatePresence>
        {showAddClient && (
          <motion.div className="fixed inset-0 z-[60] flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0" style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)' }} onClick={() => setShowAddClient(false)} />
            <motion.div className="relative w-full max-w-md p-6 rounded-2xl" style={{ background: '#14141C', border: '1px solid rgba(255,255,255,0.08)' }} initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }}>
              <button onClick={() => setShowAddClient(false)} className="absolute top-4 right-4 p-2" style={{ color: '#8A8A93' }}><X size={18} /></button>
              <h3 className="text-xl font-bold mb-1" style={{ color: '#F5F5F0', fontFamily: 'Clash Display, sans-serif' }}>Add Client</h3>
              <p className="text-sm mb-6" style={{ color: '#8A8A93' }}>{deal.companyName}</p>

              {availableClients.length === 0 ? (
                <p style={{ color: '#8A8A93' }}>No available clients. Create a client first.</p>
              ) : (
                <div className="flex flex-col gap-4">
                  <div>
                    <label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>Client *</label>
                    <select value={selectedClientId} onChange={e => setSelectedClientId(e.target.value)} style={inpBase} {...inpFocus}>
                      <option value="">Select client...</option>
                      {availableClients.map(c => <option key={c.id} value={c.id}>{getClientName(c)} ({c.email})</option>)}
                    </select>
                    {/* ТЗ-18: свободные средства выбранного клиента */}
                    {selectedClientId && (() => {
                      const c: any = availableClients.find(x => x.id === selectedClientId);
                      const bal = Number(c?.availableBalance) || 0;
                      return (
                        <p className="text-[11px] mt-1" style={{ color: bal > 0 ? '#8A8A93' : '#EAB308' }}>
                          Available balance: <span style={{ color: '#B8A14E' }}>${bal.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>
                          {bal <= 0 && (
                            <> — please <a href={`/admin/clients/${selectedClientId}`} style={{ color: '#4F6EF7', textDecoration: 'underline' }}>top up the client account</a></>
                          )}
                        </p>
                      );
                    })()}
                  </div>
                  <div>
                    <label className="text-xs mb-1 block" style={{ color: '#8A8A93' }}>Investment Amount ($) *</label>
                    <input type="number" value={addAmount} onChange={e => setAddAmount(e.target.value)} placeholder="e.g. 50000" style={inpBase} {...inpFocus} />
                    {/* ТЗ-18: клиентская блокировка при превышении баланса */}
                    {selectedClientId && parseFloat(addAmount) > (Number((availableClients.find(x => x.id === selectedClientId) as any)?.availableBalance) || 0) && (
                      <p className="text-[11px] mt-1" style={{ color: '#EF4444' }}>
                        Amount exceeds the client available balance — please top up.
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <button type="button" onClick={() => setAddIsLead(!addIsLead)} className="w-5 h-5 rounded flex items-center justify-center transition-colors" style={{ border: '1px solid rgba(255,255,255,0.2)', background: addIsLead ? '#B8A14E' : 'transparent' }}>{addIsLead && <CheckCircle2 size={14} style={{ color: '#0A0A0F' }} />}</button>
                    <span className="text-sm" style={{ color: '#F5F5F0' }}>Lead Investor</span>
                  </div>
                  <div className="flex gap-3 pt-2">
                    <button onClick={() => setShowAddClient(false)} className="flex-1 py-2.5 rounded-xl text-sm font-medium" style={{ background: 'rgba(255,255,255,0.05)', color: '#F5F5F0', border: '1px solid rgba(255,255,255,0.08)' }}>Cancel</button>
                    <button
                      onClick={handleAddClient}
                      disabled={!selectedClientId || !addAmount || adding
                        || parseFloat(addAmount) > (Number((availableClients.find(x => x.id === selectedClientId) as any)?.availableBalance) || 0)}
                      className="flex-1 py-2.5 rounded-xl text-sm font-semibold"
                      style={{ background: 'linear-gradient(135deg, #B8A14E, #C9B25F)', color: '#0A0A0F', opacity: selectedClientId && addAmount && !adding
                        && parseFloat(addAmount) <= (Number((availableClients.find(x => x.id === selectedClientId) as any)?.availableBalance) || 0) ? 1 : 0.5 }}
                    >
                      {adding ? 'Adding...' : 'Add Client'}
                    </button>
                  </div>
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </Layout>
  );
}

/* ═══════════════════════════════════════════
   PRICE HISTORY BAR CHART (shared component)
   ═══════════════════════════════════════════ */
function PriceHistoryChart({ priceHistory, entryPrice }: { priceHistory: PriceHistoryItem[]; entryPrice: number }) {
  const chartData = useMemo(() => {
    const sorted = [...priceHistory].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    return sorted.map((p, i, arr) => {
      const prevPrice = i > 0 ? arr[i - 1].price : entryPrice;
      // Treat sub-cent differences as no change: decimal(18,4) values like
      // 78.2113 vs 78.21 must not flip the candle color when both render
      // as $78.21.
      const rawChange = p.price - prevPrice;
      const change = Math.abs(rawChange) < 0.005 ? 0 : rawChange;
      return {
        date: p.createdAt ? p.createdAt.split('T')[0] : '',
        price: p.price,
        change,
        isUp: change >= 0,
        admin: p.changedByAdmin || '—',
      };
    });
  }, [priceHistory, entryPrice]);

  const minPrice = Math.min(...chartData.map(d => d.price), entryPrice) * 0.98;
  const maxPrice = Math.max(...chartData.map(d => d.price), entryPrice) * 1.02;

  return (
    <ResponsiveContainer width="100%" height={320}>
      <BarChart data={chartData} margin={{ top: 5, right: 5, left: 5, bottom: 5 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
        <XAxis
          dataKey="date"
          stroke="#55555E"
          tick={{ fill: '#55555E', fontSize: 11 }}
          axisLine={{ stroke: 'rgba(255,255,255,0.06)' }}
          tickFormatter={(v: string) => {
            const d = new Date(v);
            return `${d.getMonth() + 1}/${d.getDate()}`;
          }}
        />
        <YAxis
          stroke="#55555E"
          tick={{ fill: '#55555E', fontSize: 11 }}
          axisLine={{ stroke: 'rgba(255,255,255,0.06)' }}
          domain={[minPrice, maxPrice]}
          tickFormatter={(v: number) => `$${v.toFixed(0)}`}
          width={55}
        />
        <Tooltip
          cursor={{ fill: 'transparent' }}
          contentStyle={{
            background: '#1A1A24',
            border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: 12,
            padding: '12px 16px',
          }}
          labelStyle={{ color: '#8A8A93', fontSize: 12, marginBottom: 4 }}
          itemStyle={{ color: '#F5F5F0', fontSize: 14, fontWeight: 500 }}
          formatter={(value: number, _name: string, props: any) => {
            const change = props?.payload?.change;
            const sign = change >= 0 ? '+' : '';
            return [`$${value.toFixed(2)} (${sign}${change?.toFixed(2)})`, 'Price'];
          }}
          labelFormatter={(label: string) => {
            const d = new Date(label);
            return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
          }}
        />
        <ReferenceLine
          y={entryPrice}
          stroke="#8A8A93"
          strokeDasharray="4 4"
          strokeWidth={1}
          label={{
            value: `Entry: $${entryPrice.toFixed(2)}`,
            fill: '#8A8A93',
            fontSize: 11,
            position: 'insideBottomRight',
          }}
        />
        <Bar dataKey="price" radius={[4, 4, 0, 0]} animationDuration={1500} activeBar={false} isAnimationActive={true}>
          {chartData.map((entry, index) => (
            <Cell
              key={`cell-${index}`}
              fill={entry.isUp ? 'rgba(16,185,129,0.6)' : 'rgba(239,68,68,0.6)'}
              stroke={entry.isUp ? '#10B981' : '#EF4444'}
              strokeWidth={1}
            />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
