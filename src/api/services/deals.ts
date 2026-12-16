import type {
  DealResponse,
  DealLink,
  CreateDealPayload,
  ClientAllocationRequest,
  Reservation,
  Order,
  CreateReservationRequest,
  CreateOrderRequest,
} from '../types';
import { apiFetch, extractErrorMessage, API_URL } from '../http';

// ТЗ-14: рыночные данные (провайдер за интерфейсом, ключ только на сервере)
export interface DealMarketResponse {
  price: number;
  currency: string;
  fetchedAt: string;
  stale: boolean;
  /** Персональные поля — только если у запрашивающего есть investment */
  myMarketValue: number | null;
  myMarketPnl: number | null;
  myMarketPnlPercent: number | null;
}

export interface DealMarketChartResponse {
  candles: Array<{ t: number; c: number }>;
  stale: boolean;
}

async function fetchWithAuth(endpoint: string, options: RequestInit = {}) {
  const res = await apiFetch(endpoint, options);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Request failed' }));
    throw new Error(extractErrorMessage(err, res.status));
  }
  return res.json();
}

function unwrap<T>(res: any): T {
  if (res && res.data !== undefined) return res.data as T;
  return res as T;
}

/** Отдача картинки баннера по ключу (same-origin, авторизованный). */
export const bannerImageUrl = (key: string): string =>
  `${API_URL}/deals/images/by-key?key=${encodeURIComponent(key)}`;

export const dealsApi = {
  getAll: async (params?: { status?: string; clientId?: string }): Promise<DealResponse[]> => {
    const query = new URLSearchParams();
    if (params?.status) query.set('status', params.status);
    if (params?.clientId) query.set('clientId', params.clientId);
    const res = await fetchWithAuth(`/deals?${query}`);
    const unwrapped = unwrap<any>(res);
    return Array.isArray(unwrapped) ? unwrapped : unwrapped?.data || [];
  },

  getById: async (id: string): Promise<DealResponse> => {
    const res = await fetchWithAuth(`/deals/${id}`);
    return unwrap<DealResponse>(res);
  },

  // ТЗ-14: рыночные данные. 404 MARKET_DATA_UNAVAILABLE → throw, фронт скрывает блок
  getMarket: async (id: string): Promise<DealMarketResponse> => {
    const res = await fetchWithAuth(`/deals/${id}/market`);
    return unwrap<DealMarketResponse>(res);
  },

  getMarketChart: async (id: string, period: '1M' | '6M' | '1Y'): Promise<DealMarketChartResponse> => {
    const res = await fetchWithAuth(`/deals/${id}/market-chart?period=${period}`);
    return unwrap<DealMarketChartResponse>(res);
  },

  create: async (data: CreateDealPayload): Promise<{ id: string }> => {
    const res = await fetchWithAuth('/deals', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    return unwrap<{ id: string }>(res);
  },

  update: async (id: string, data: Partial<DealResponse>): Promise<DealResponse> => {
    const res = await fetchWithAuth(`/deals/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    return unwrap<DealResponse>(res);
  },

  /**
   * Загрузка обложки (карточки) сделки — только админ. Файл грузится сразу,
   * сделка ещё не нужна (работает в черновике редактора). Вернувшийся ключ
   * кладётся в coverUrl при создании/сохранении сделки. signal — отмена.
   */
  uploadCover: async (file: File, signal?: AbortSignal): Promise<{ url: string }> => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await apiFetch('/deals/cover-image', {
      method: 'POST',
      // FormData: apiFetch НЕ ставит Content-Type — браузер сам добавит boundary
      body: formData,
      signal,
    });
    if (!res.ok) {
      // Бэкенд отдаёт JSON с текстом; НЕ-JSON (HTML) от 413 = отказал прокси
      // (nginx client_max_body_size), до API запрос не дошёл
      const text = await res.text().catch(() => '');
      let message: string;
      try {
        message = extractErrorMessage(JSON.parse(text), res.status);
      } catch {
        message = res.status === 413
          ? 'The file was rejected before reaching the server (HTTP 413). If it is under 50 MB, the proxy size limit is too low — contact the administrator.'
          : `Upload failed (HTTP ${res.status})`;
      }
      throw new Error(message);
    }
    // ВАЖНО: unwrap ждёт РАСПАРСЕННЫЙ JSON, а не Response — иначе data
    // не находится, unwrap возвращает сам Response и деструктуризация
    // { url } берёт Response.url (адрес запроса) вместо ключа из тела.
    const data = await res.json();
    return unwrap<{ url: string }>(data);
  },

  /** URL отдачи обложки сделки (авторизованный эндпоинт, 302/signed). */
  coverUrl: (dealId: string, cacheBust?: string): string =>
    `${API_URL}/deals/${dealId}/cover${cacheBust ? `?t=${encodeURIComponent(cacheBust)}` : ''}`,

// ─── Info banner links (admin) ───
  addLink: async (dealId: string, data: { title: string; url: string; imageUrl?: string }): Promise<DealLink> => {
    const res = await fetchWithAuth(`/deals/${dealId}/links`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
    return unwrap<DealLink>(res);
  },

  updateLink: async (linkId: string, data: { title?: string; url?: string; imageUrl?: string | null }): Promise<DealLink> => {
    const res = await fetchWithAuth(`/deals/links/${linkId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    return unwrap<DealLink>(res);
  },

  removeLink: async (linkId: string): Promise<{ id: string }> => {
    const res = await fetchWithAuth(`/deals/links/${linkId}`, {
      method: 'DELETE',
    });
    return unwrap<{ id: string }>(res);
  },

  delete: async (id: string): Promise<{ success: boolean }> => {
    const res = await fetchWithAuth(`/deals/${id}`, {
      method: 'DELETE',
    });
    return unwrap<{ success: boolean }>(res);
  },

  // ─── Investments ───
  addInvestment: async (dealId: string, data: ClientAllocationRequest): Promise<DealResponse> => {
    const res = await fetchWithAuth(`/deals/${dealId}/investments`, {
      method: 'POST',
      body: JSON.stringify({
        userId: data.clientId,
        amount: data.amount,
        isLead: data.isLead,
        customEntryPrice: data.customEntryPrice,
      }),
    });
    return unwrap<DealResponse>(res);
  },

  removeInvestment: async (dealId: string, investmentId: string): Promise<DealResponse> => {
    const res = await fetchWithAuth(`/deals/${dealId}/investments/${investmentId}`, {
      method: 'DELETE',
    });
    return unwrap<DealResponse>(res);
  },

  updateInvestment: async (
    dealId: string,
    investmentId: string,
    data: { amount?: number; isLead?: boolean; customEntryPrice?: number },
  ): Promise<DealResponse> => {
    const res = await fetchWithAuth(`/deals/${dealId}/investments/${investmentId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    return unwrap<DealResponse>(res);
  },

  // ─── Price update ───
  // Updates the deal's current price. The backend records a price history
  // entry, recalculates client P&L, and broadcasts the change via WebSocket.
  // ТЗ-11: confirmed === false записывает слух — только история, без current_price/P&L/WS.
  updatePrice: async (id: string, newPrice: number, note?: string, confirmed?: boolean): Promise<{
    dealId: string;
    newPrice: number;
    previousPrice: number;
    changePercent: number;
    affectedClients: number;
    confirmed: boolean;
    appliedToCurrentPrice: boolean;
    timestamp: string;
  }> => {
    const res = await fetchWithAuth(`/deals/${id}/price`, {
      method: 'PATCH',
      body: JSON.stringify({ newPrice, note, confirmed }),
    });
    return unwrap(res);
  },

  // Edits an existing price history record. `price` may be omitted when
  // editing only the note; `note` may be omitted when editing only the price.
  // `confirmed` toggles rumor/confirmed status (ТЗ-11): any change goes through
  // the backend recompute, current price always = latest confirmed record.
  updatePriceHistory: async (
    priceHistoryId: string,
    data: { price?: number; note?: string; confirmed?: boolean },
  ): Promise<{
    id: string;
    dealId: string;
    price: number;
    isLatest: boolean;
    confirmed: boolean;
    appliedToCurrentPrice: boolean;
  }> => {
    const res = await fetchWithAuth(`/deals/price-history/${priceHistoryId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    return unwrap(res);
  },

  // Deletes a price history record. The backend recomputes the current price
  // (latest confirmed record, or entry price) and recalculates client P&Ls.
  // ТЗ-11: deleting a rumor never changes the current price.
  deletePriceHistory: async (priceHistoryId: string): Promise<{
    id: string;
    dealId: string;
    isLatest: boolean;
    newCurrentPrice: number;
    appliedToCurrentPrice: boolean;
  }> => {
    const res = await fetchWithAuth(`/deals/price-history/${priceHistoryId}`, {
      method: 'DELETE',
    });
    return unwrap(res);
  },

  // ─── Reservations ───
  getClientReservations: async (_clientId: string): Promise<Reservation[]> => {
    // TODO: implement reservations endpoint
    return [];
  },

  // ТЗ-16: частичный выход
  createExit: async (dealId: string, payload: CreateExitPayload): Promise<DealExitCreateResponse> => {
    const res = await fetchWithAuth(`/deals/${dealId}/exits`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return unwrap<DealExitCreateResponse>(res);
  },

  getExits: async (dealId: string): Promise<DealExitListResponse> => {
    const res = await fetchWithAuth(`/deals/${dealId}/exits`);
    return unwrap<DealExitListResponse>(res);
  },

  /** ТЗ-16: per-client allocations выхода (только admin) */
  getExitAllocations: async (dealId: string, exitId: string): Promise<ExitAllocationDetail[]> => {
    const res = await fetchWithAuth(`/deals/${dealId}/exits/${exitId}/allocations`);
    return unwrap<ExitAllocationDetail[]>(res);
  },

  getPendingReservations: async (): Promise<Reservation[]> => {
    // TODO: implement reservations endpoint
    return [];
  },

  createReservation: async (data: CreateReservationRequest): Promise<Reservation> => {
    const res = await fetchWithAuth('/reservations', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    return unwrap<Reservation>(res);
  },

  approveReservation: async (_id: string): Promise<Reservation> => {
    // TODO: implement reservations endpoint
    throw new Error('Not implemented');
  },

  rejectReservation: async (_id: string): Promise<Reservation> => {
    // TODO: implement reservations endpoint
    throw new Error('Not implemented');
  },

  // ─── Orders (marketplace) ───
  getDealOrders: async (_dealId: string): Promise<Order[]> => {
    // TODO: implement orders endpoint
    return [];
  },

  getClientOrders: async (_clientId: string): Promise<Order[]> => {
    // TODO: implement orders endpoint
    return [];
  },

  createOrder: async (_data: CreateOrderRequest): Promise<Order> => {
    // TODO: implement orders endpoint
    throw new Error('Not implemented');
  },

  updateOrder: async (_id: string, _data: Partial<Order>): Promise<Order> => {
    // TODO: implement orders endpoint
    throw new Error('Not implemented');
  },

  cancelOrder: async (_id: string): Promise<{ success: boolean }> => {
    // TODO: implement orders endpoint
    throw new Error('Not implemented');
  },
};

// ТЗ-16: частичный выход из сделки
export interface ExitAllocation {
  userId: string;
  investmentId: string;
  sharesSold: number;
  cashAmount: number;
  costBasis: number;
  realizedPnl: number;
}

export interface DealExitItem {
  id: string;
  /** v3: 'percent' | 'amount' */
  mode: 'percent' | 'amount';
  percent: number;
  /** v3: заданная сумма вывода (только amount-режим) */
  targetAmount: number | null;
  pricePerShare: number;
  note: string | null;
  createdAt: string;
  /** Админу: общие суммы; клиенту: null */
  totalCash: number | null;
  totalRealizedPnl: number | null;
  clientsCount: number | null;
  /** Клиенту: только его распределение; админу: null */
  own: ExitAllocation | null;
}

export interface DealExitCreateResponse {
  exit: DealExitItem;
  priceDeviationWarning: boolean;
}

export interface DealExitListResponse {
  data: DealExitItem[];
  totalPercent: number;
}

export interface ExitAllocationDetail extends ExitAllocation {
  name: string;
}

export interface CreateExitPayload {
  mode: 'percent' | 'amount';
  percent?: number;
  amount?: number;
  pricePerShare: number;
  note?: string;
  requestId: string;
}
