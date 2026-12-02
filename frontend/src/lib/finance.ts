export type TxType = 'INCOME' | 'FIXED' | 'VARIABLE' | 'SAVINGS' | 'TRANSFER' | 'LOAN_IN' | 'LOAN_OUT'

/** Movimientos de préstamos: mueven saldos pero no son ingreso ni gasto. Se crean desde "Deudas". */
export const isLoanType = (t: TxType) => t === 'LOAN_IN' || t === 'LOAN_OUT'

export type Transaction = {
  id: string
  amount: number
  description: string
  date: string
  type: TxType
  category: string
  /** En una transferencia: cuenta de origen */
  card_id?: string | null
  /** Solo en transferencias: cuenta de destino */
  to_card_id?: string | null
  /** Gasto mensual o suscripción que se está pagando con este movimiento */
  recurring_id?: string | null
  /** Deuda o préstamo al que pertenece (desembolso, cuota o abono) */
  debt_id?: string | null
  cards?: { name: string; bank: string; last_four: string } | null
  to_card?: { name: string; bank: string; last_four: string } | null
}

export type RecurringKind = 'EXPENSE' | 'SUBSCRIPTION'

/** Gasto mensual (arriendo, servicios…) o suscripción (Netflix, iCloud…) */
export type Recurring = {
  id: string
  name: string
  kind: RecurringKind
  amount: number
  category: string
  /** Día del mes en que se paga (1–31) */
  pay_day: number | null
  /** Cuenta con la que se paga normalmente */
  card_id: string | null
  /** Sitio de la app, para su icono */
  domain: string | null
  active: boolean
  /** Pagos registrados en el mes consultado */
  payments?: { id: string; amount: number; date: string; card_id: string | null }[]
}

export type FinanceCard = {
  id: string
  name: string
  bank: string
  last_four: string
  type: 'DEBIT' | 'CREDIT'
  credit_limit?: number | null
  balance: number
  color: string
  /** Crédito: pago mínimo del mes (lo dice el extracto) */
  min_payment?: number | null
  /** Crédito: día límite de pago */
  payment_day?: number | null
}

export type DebtDirection = 'OWE' | 'OWED'

/** Préstamo que debes (OWE) o que te deben (OWED) */
export type Debt = {
  id: string
  name: string
  counterparty: string | null
  direction: DebtDirection
  principal: number
  total_amount: number
  installments: number | null
  installment_amount: number | null
  pay_day: number | null
  start_date: string | null
  card_id: string | null
  initial_paid: number
  notes: string | null
  /** Movimientos enlazados: desembolso, cuotas y abonos */
  movements?: { id: string; amount: number; date: string; type: TxType; card_id: string | null }[]
}

/** Cuánto se ha pagado, cuánto falta y en qué cuota va una deuda */
export function debtProgress(d: Debt) {
  // Lo que cuenta como pago: las cuotas (OWE → gasto fijo) o los abonos que te hacen (OWED → LOAN_IN)
  const payType: TxType = d.direction === 'OWE' ? 'FIXED' : 'LOAN_IN'
  const payments = (d.movements || []).filter((m) => m.type === payType)
  const total = Number(d.total_amount) || Number(d.principal) || 0
  const paid = Number(d.initial_paid || 0) + payments.reduce((s, m) => s + Number(m.amount), 0)
  const remaining = Math.max(0, total - paid)
  const installment = Number(d.installment_amount) || (d.installments ? total / d.installments : 0)
  const installmentsPaid = installment ? Math.min(d.installments || Infinity, Math.round(paid / installment)) : null
  return {
    total, paid, remaining, installment, installmentsPaid, payments,
    pct: total ? Math.min(100, Math.round((paid / total) * 100)) : 0,
    done: total > 0 && remaining <= 0.5,
  }
}

/** El efectivo se guarda como cuenta de débito con este "banco" */
export const CASH_BANK = 'Efectivo'
export const isCash = (c: Pick<FinanceCard, 'type' | 'bank'>) => c.type === 'DEBIT' && c.bank === CASH_BANK
export type AccountKind = 'DEBIT' | 'CREDIT' | 'CASH'
export const accountKind = (c: Pick<FinanceCard, 'type' | 'bank'>): AccountKind => (isCash(c) ? 'CASH' : c.type)

export type Goal = { id: string; name: string; target: number; current: number; deadline?: string | null; color: string }
export type Budget = { id: string; category: string; amount: number }

export type Stats = {
  income: number
  fixed: number
  variable: number
  savings: number
  byCategory: Record<string, number>
  total_expenses: number
  /** Gastos/ahorro pagados con tarjeta de crédito (no salen del disponible) */
  credit_spent?: number
  /** Ingresos registrados en una tarjeta de crédito = pagos a la tarjeta */
  card_payments?: number
  net_balance: number
  savings_rate: number
  rule_50_30_20: { needs: number; wants: number; savings: number }
}

export type TrendPoint = { key: string; year: number; month: number; income: number; expenses: number; savings: number }

export const TX_TYPES: Record<TxType, { label: string; short: string; color: string; sign: '+' | '-' | '' }> = {
  INCOME: { label: 'Ingreso', short: 'Ingreso', color: '#98ffe8', sign: '+' },
  FIXED: { label: 'Gasto necesario (fijo)', short: 'Necesario', color: '#7fb2ff', sign: '-' },
  VARIABLE: { label: 'Gasto variable (gustos)', short: 'Gusto', color: '#f5c97a', sign: '-' },
  SAVINGS: { label: 'Ahorro / inversión', short: 'Ahorro', color: '#9aa5f0', sign: '-' },
  TRANSFER: { label: 'Transferencia entre cuentas', short: 'Transferencia', color: '#c4a8ff', sign: '' },
  LOAN_IN: { label: 'Préstamo (entra plata)', short: 'Préstamo +', color: '#6fd3ff', sign: '+' },
  LOAN_OUT: { label: 'Préstamo (sale plata)', short: 'Préstamo −', color: '#ffb38a', sign: '-' },
}

export const CATEGORY_SUGGESTIONS: Record<TxType, string[]> = {
  INCOME: ['Salario', 'Freelance', 'Ventas', 'Proyectos', 'Inversiones', 'Otros ingresos'],
  FIXED: ['Arriendo', 'Servicios', 'Internet y celular', 'Mercado', 'Transporte', 'Salud', 'Educación', 'Deudas', 'Suscripciones'],
  VARIABLE: ['Restaurantes', 'Domicilios', 'Entretenimiento', 'Ropa', 'Compras', 'Viajes', 'Regalos', 'Otros'],
  SAVINGS: ['Ahorro', 'Fondo de emergencia', 'Inversión', 'Pensión voluntaria'],
  TRANSFER: ['Transferencia', 'Pago de tarjeta', 'Mover a ahorros', 'Avance'],
  LOAN_IN: ['Préstamos'],
  LOAN_OUT: ['Préstamos'],
}

export const CHART_COLORS = ['#7fb2ff', '#9aa5f0', '#98ffe8', '#ff7aa8', '#f5c97a', '#bad7f5', '#c4a8ff', '#6fd3ff', '#ffb38a']

export const MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

/** Meses completos entre hoy y la fecha límite (mínimo 1) */
export function monthsUntil(deadline: string) {
  const [y, m] = deadline.split('-').map(Number)
  const now = new Date()
  return Math.max(1, (y - now.getFullYear()) * 12 + (m - 1 - now.getMonth()))
}
