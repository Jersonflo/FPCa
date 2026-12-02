import { useMemo, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  PieChart, Pie, Cell, Tooltip, ResponsiveContainer,
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Legend,
} from 'recharts'
import {
  CreditCard, TrendingUp, TrendingDown, Target, Plus, ChevronLeft, ChevronRight,
  PiggyBank, Wallet, AlertTriangle, Check, CalendarClock, Banknote, Landmark,
} from 'lucide-react'
import { api, formatCOP, formatDate, parseDateKey, toDateKey } from '../lib/api'
import {
  CHART_COLORS, MONTHS_SHORT, TX_TYPES, debtProgress, isCash, monthsUntil,
  type AccountKind, type Debt, type FinanceCard, type Goal, type Recurring, type RecurringKind, type Stats, type Transaction, type TrendPoint, type TxType,
} from '../lib/finance'
import { dueDateKey } from '../lib/subscriptions'
import { Card, ProgressBar } from '../components/ui'
import AnimatedNumber from '../components/AnimatedNumber'
import AppIcon from '../components/AppIcon'
import { CardModal, ContributeModal, GoalModal, PayCardModal, TransactionModal } from '../components/FinanceModals'
import { RecurringModal } from '../components/RecurringModal'
import { DebtModal, DebtPayModal } from '../components/DebtModals'

const compact = (v: number) =>
  new Intl.NumberFormat('es-CO', { notation: 'compact', maximumFractionDigits: 1 }).format(v)

const tooltipStyle = {
  contentStyle: { background: 'rgba(11,17,38,0.92)', border: '1px solid rgba(103,232,249,0.25)', borderRadius: 12, fontSize: 12 },
  labelStyle: { color: '#e5e7eb' },
}

type ModalState =
  | { kind: 'tx'; tx?: Transaction; preset?: Recurring; date?: string }
  | { kind: 'card'; card?: FinanceCard; cardKind?: AccountKind }
  | { kind: 'pay'; card: FinanceCard; amount?: number }
  | { kind: 'debt'; debt?: Debt }
  | { kind: 'debtPay'; debt: Debt; date?: string }
  | { kind: 'goal'; goal?: Goal }
  | { kind: 'contribute'; goal: Goal }
  | { kind: 'recurring'; item?: Recurring; recurringKind?: RecurringKind }
  | null

/** Estado de pago de un gasto mensual en el mes que se está viendo */
type DueInfo = {
  paid: boolean
  paidAmount: number
  dueKey: string | null
  /** Días hasta el pago (negativo = vencido). Solo en el mes actual. */
  days: number | null
}

/** Estado de un pago con día fijo en el mes visto (gasto mensual, cuota de deuda o pago mínimo) */
function makeDue(payDay: number | null | undefined, paid: boolean, paidAmount: number, year: number, month: number, todayKey: string, isCurrentMonth: boolean): DueInfo {
  const dueKey = payDay ? dueDateKey(year, month, payDay) : null
  const days = dueKey && isCurrentMonth
    ? Math.round((parseDateKey(dueKey).getTime() - parseDateKey(todayKey).getTime()) / 86_400_000)
    : null
  return { paid, paidAmount, dueKey, days }
}

function dueInfo(r: Recurring, year: number, month: number, todayKey: string, isCurrentMonth: boolean): DueInfo {
  const payments = r.payments || []
  return makeDue(r.pay_day, payments.length > 0, payments.reduce((s, p) => s + Number(p.amount), 0), year, month, todayKey, isCurrentMonth)
}

/** Algo que hay que pagar este mes, venga de donde venga */
type Obligation = { key: string; name: string; icon: ReactNode; amount: number; info: DueInfo; onPay: () => void }

const DebtIcon = ({ size = 34 }: { size?: number }) => (
  <span className="shrink-0 grid place-items-center text-[#ffb38a] bg-[#ffb38a]/12" style={{ width: size, height: size, borderRadius: Math.round(size * 0.28) }}>
    <Landmark size={Math.round(size * 0.5)} />
  </span>
)
const CardIcon = ({ color, size = 34 }: { color?: string; size?: number }) => (
  <span className="shrink-0 grid place-items-center bg-white/[0.06]" style={{ width: size, height: size, borderRadius: Math.round(size * 0.28), color: color || '#6366f1' }}>
    <CreditCard size={Math.round(size * 0.5)} />
  </span>
)

function DueBadge({ info, pastMonth }: { info: DueInfo; pastMonth: boolean }) {
  if (info.paid) {
    return <span className="inline-flex items-center gap-1 text-[11px] text-[#98ffe8]"><Check size={12} /> Pagado</span>
  }
  if (info.days !== null) {
    if (info.days < 0) return <span className="text-[11px] text-[#ff8fb1]">Vencido hace {-info.days} d</span>
    if (info.days === 0) return <span className="text-[11px] text-[#f5c97a]">Vence hoy</span>
    if (info.days <= 3) return <span className="text-[11px] text-[#f5c97a]">En {info.days} d</span>
    return <span className="text-[11px] text-gray-500">En {info.days} días</span>
  }
  if (pastMonth) return <span className="text-[11px] text-gray-500">Sin pagar</span>
  return <span className="text-[11px] text-gray-500">Pendiente</span>
}

export default function FinancePage() {
  const qc = useQueryClient()
  const now = new Date()
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth() + 1)
  const [modal, setModal] = useState<ModalState>(null)
  const [typeFilter, setTypeFilter] = useState<TxType | ''>('')

  const isCurrentMonth = year === now.getFullYear() && month === now.getMonth() + 1
  const shiftMonth = (delta: number) => {
    const d = new Date(year, month - 1 + delta, 1)
    setYear(d.getFullYear())
    setMonth(d.getMonth() + 1)
  }

  const { data: stats } = useQuery<Stats>({
    queryKey: ['finance', 'stats', year, month],
    queryFn: () => api.get(`/api/finance/stats/${year}/${month}`),
  })
  const { data: transactions = [] } = useQuery<Transaction[]>({
    queryKey: ['finance', 'transactions', year, month],
    queryFn: () => api.get(`/api/finance/transactions?month=${month}&year=${year}`),
  })
  const { data: trend = [] } = useQuery<TrendPoint[]>({
    queryKey: ['finance', 'trend', year, month],
    queryFn: () => api.get(`/api/finance/trend?months=6&year=${year}&month=${month}`),
  })
  const { data: cards = [] } = useQuery<FinanceCard[]>({ queryKey: ['finance', 'cards'], queryFn: () => api.get('/api/finance/cards') })
  const { data: goals = [] } = useQuery<Goal[]>({ queryKey: ['finance', 'goals'], queryFn: () => api.get('/api/finance/goals') })
  const { data: recurring = [], isError: recurringError } = useQuery<Recurring[]>({
    queryKey: ['finance', 'recurring', year, month],
    queryFn: () => api.get(`/api/finance/recurring?year=${year}&month=${month}`),
    retry: false,
  })
  const { data: debts = [], isError: debtsError } = useQuery<Debt[]>({
    queryKey: ['finance', 'debts'],
    queryFn: () => api.get('/api/finance/debts'),
    retry: false,
  })
  const [showInactive, setShowInactive] = useState(false)
  const [showPaidDebts, setShowPaidDebts] = useState(false)

  const refresh = () => qc.invalidateQueries({ queryKey: ['finance'] })

  const byCategory = stats?.byCategory || {}
  const pieData = Object.entries(byCategory)
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value)

  const trendData = trend.map((t) => ({
    name: MONTHS_SHORT[t.month - 1],
    Ingresos: t.income,
    Gastos: t.expenses,
    Ahorro: t.savings,
  }))

  // Gasto promedio mensual (meses con movimientos) → base del fondo de emergencia
  const avgExpenses = useMemo(() => {
    const withData = trend.filter((t) => t.expenses > 0)
    return withData.length ? withData.reduce((s, t) => s + t.expenses, 0) / withData.length : 0
  }, [trend])

  const visibleTx = typeFilter ? transactions.filter((t) => t.type === typeFilter) : transactions
  const totalDebt = cards.filter((c) => c.type === 'CREDIT').reduce((s, c) => s + Number(c.balance || 0), 0)
  const totalCash = cards.filter((c) => c.type === 'DEBIT').reduce((s, c) => s + Number(c.balance || 0), 0)
  const hasDebitAccounts = cards.some((c) => c.type === 'DEBIT')
  const hasCash = cards.some(isCash)
  // Cupo disponible en tarjetas de crédito = cupo total − deuda (solo las que tienen cupo registrado)
  const creditWithLimit = cards.filter((c) => c.type === 'CREDIT' && Number(c.credit_limit) > 0)
  const hasCreditLimits = creditWithLimit.length > 0
  const cardAvailable = (c: FinanceCard) => Math.max(0, Number(c.credit_limit || 0) - Number(c.balance || 0))
  const creditAvailable = creditWithLimit.reduce((s, c) => s + cardAvailable(c), 0)
  const totalLimit = creditWithLimit.reduce((s, c) => s + Number(c.credit_limit || 0), 0)
  /** Lo que queda del mes visto: ingresos − gastos − ahorro (sin contar compras a crédito) */
  const monthFlow = stats?.net_balance || 0
  // ─── Gastos mensuales y suscripciones del mes visto ───
  const todayKey = toDateKey(now)
  const viewedKey = `${year}-${String(month).padStart(2, '0')}`
  const pastMonth = viewedKey < todayKey.slice(0, 7)
  const activeRecurring = recurring.filter((r) => r.active).sort((a, b) => (a.pay_day ?? 99) - (b.pay_day ?? 99))
  const withDue = activeRecurring.map((r) => ({ r, info: dueInfo(r, year, month, todayKey, isCurrentMonth) }))
  const monthlyExpenses = withDue.filter((x) => x.r.kind === 'EXPENSE')
  const subscriptions = withDue.filter((x) => x.r.kind === 'SUBSCRIPTION')
  const inactiveSubs = recurring.filter((r) => !r.active && r.kind === 'SUBSCRIPTION')
  const subsMonthly = subscriptions.reduce((s, x) => s + Number(x.r.amount || 0), 0)
  const inViewedMonth = (date: string) => date.slice(0, 7) === viewedKey
  /** Fecha sugerida al pagar algo con día fijo en el mes visto */
  const payDateFor = (payDay: number | null | undefined) =>
    isCurrentMonth ? todayKey : payDay ? dueDateKey(year, month, payDay) : `${viewedKey}-01`

  /** Abre el formulario de movimiento listo para pagar este gasto mensual */
  const payRecurring = (r: Recurring) => setModal({ kind: 'tx', preset: r, date: payDateFor(r.pay_day) })

  // ─── Deudas y préstamos ───
  const debtRows = debts.map((d) => {
    const p = debtProgress(d)
    const monthPaid = p.payments.filter((m) => inViewedMonth(m.date))
    const info = makeDue(d.pay_day, monthPaid.length > 0, monthPaid.reduce((s, m) => s + Number(m.amount), 0), year, month, todayKey, isCurrentMonth)
    return { d, p, info }
  })
  const openDebts = debtRows.filter((x) => !x.p.done)
  const paidDebts = debtRows.filter((x) => x.p.done)
  const iOwe = openDebts.filter((x) => x.d.direction === 'OWE').reduce((s, x) => s + x.p.remaining, 0)
  const owedToMe = openDebts.filter((x) => x.d.direction === 'OWED').reduce((s, x) => s + x.p.remaining, 0)

  // ─── Pago mínimo de tarjetas de crédito en el mes visto ───
  // Cuenta como pago: un ingreso registrado en la tarjeta o una transferencia hacia ella
  const cardPaidInMonth = (card: FinanceCard) =>
    transactions
      .filter((t) => (t.type === 'INCOME' && t.card_id === card.id) || (t.type === 'TRANSFER' && t.to_card_id === card.id))
      .reduce((s, t) => s + Number(t.amount), 0)
  const minPayments = cards
    .filter((c) => c.type === 'CREDIT' && Number(c.min_payment) > 0)
    .map((c) => {
      const paidAmount = cardPaidInMonth(c)
      const min = Number(c.min_payment)
      // Sin deuda no hay nada que pagar; si ya pagó el mínimo o más, queda pagado
      const paid = paidAmount >= min || Number(c.balance) <= 0
      return { c, min, info: makeDue(c.payment_day, paid, paidAmount, year, month, todayKey, isCurrentMonth) }
    })

  // ─── Todo lo que hay que pagar este mes ───
  const obligations: Obligation[] = [
    ...withDue.map(({ r, info }) => ({
      key: `r-${r.id}`, name: r.name, icon: <AppIcon domain={r.domain} name={r.name} size={24} />,
      amount: Number(r.amount || 0), info, onPay: () => payRecurring(r),
    })),
    ...openDebts
      .filter((x) => x.d.direction === 'OWE' && x.p.installment > 0)
      .map(({ d, p, info }) => ({
        key: `d-${d.id}`, name: `Cuota ${d.name}`, icon: <DebtIcon size={24} />,
        amount: Math.min(p.installment, p.remaining), info,
        onPay: () => setModal({ kind: 'debtPay', debt: d, date: payDateFor(d.pay_day) }),
      })),
    ...minPayments.map(({ c, min, info }) => ({
      key: `c-${c.id}`, name: `Mínimo ${c.name}`, icon: <CardIcon color={c.color} size={24} />,
      amount: min, info, onPay: () => setModal({ kind: 'pay', card: c, amount: min }),
    })),
  ]
  const committed = obligations.reduce((s, o) => s + o.amount, 0)
  const paidTotal = obligations.reduce((s, o) => s + (o.info.paid ? Math.min(o.info.paidAmount, o.amount) || o.amount : 0), 0)
  const pendingRows = obligations
    .filter((o) => !o.info.paid)
    .sort((a, b) => (a.info.dueKey || '9999').localeCompare(b.info.dueKey || '9999'))
  const pendingTotal = pendingRows.reduce((s, o) => s + o.amount, 0)
  const overdue = pendingRows.filter((o) => o.info.days !== null && o.info.days < 0).length

  const recurringRow = ({ r, info }: { r: Recurring; info: DueInfo }) => {
    const card = cards.find((c) => c.id === r.card_id)
    return (
      <div key={r.id} className="flex items-center gap-3 py-2.5">
        <button onClick={() => setModal({ kind: 'recurring', item: r })} className="flex items-center gap-3 min-w-0 flex-1 text-left group">
          <AppIcon domain={r.domain} name={r.name} size={34} />
          <div className="min-w-0">
            <p className="text-sm text-white truncate group-hover:text-indigo-300">{r.name}</p>
            <p className="text-xs text-gray-500 truncate">
              {r.pay_day ? `Día ${r.pay_day}` : 'Sin fecha'}
              {card && ` · ${card.name}`}
            </p>
          </div>
        </button>
        <div className="text-right shrink-0">
          <p className="text-sm text-gray-100">{formatCOP(info.paid ? info.paidAmount : r.amount)}</p>
          <DueBadge info={info} pastMonth={pastMonth} />
        </div>
        {!info.paid && (
          <button
            onClick={() => payRecurring(r)}
            className="shrink-0 text-[11px] font-medium px-2.5 py-1 rounded-full border border-gray-700 text-gray-200 hover:bg-white/[0.06] hover:border-gray-600 transition-colors"
          >
            Pagar
          </button>
        )}
      </div>
    )
  }

  const rule = stats?.rule_50_30_20
  const ruleRows = [
    { label: 'Necesidades (fijos)', value: rule?.needs || 0, target: 50, amount: stats?.fixed || 0, color: TX_TYPES.FIXED.color, max: true },
    { label: 'Gustos (variables)', value: rule?.wants || 0, target: 30, amount: stats?.variable || 0, color: TX_TYPES.VARIABLE.color, max: true },
    { label: 'Ahorro', value: rule?.savings || 0, target: 20, amount: stats?.savings || 0, color: TX_TYPES.SAVINGS.color, max: false },
  ]

  const rawLabel = new Date(year, month - 1, 1).toLocaleDateString('es-CO', { month: 'long', year: 'numeric' })
  const monthLabel = rawLabel.charAt(0).toUpperCase() + rawLabel.slice(1)
  const defaultTxDate = isCurrentMonth ? undefined : `${year}-${String(month).padStart(2, '0')}-01`

  return (
    <div className="p-5 md:p-8 space-y-4">
      {/* Encabezado */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button onClick={() => shiftMonth(-1)} className="p-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300" aria-label="Mes anterior">
            <ChevronLeft size={16} />
          </button>
          <div className="min-w-[150px] text-center">
            <h2 className="text-gradient">Finanzas</h2>
            <p className="text-xs text-gray-500">{monthLabel}</p>
          </div>
          <button onClick={() => shiftMonth(1)} className="p-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300" aria-label="Mes siguiente">
            <ChevronRight size={16} />
          </button>
          {!isCurrentMonth && (
            <button
              onClick={() => { setYear(now.getFullYear()); setMonth(now.getMonth() + 1) }}
              className="text-xs text-indigo-400 hover:text-indigo-300 ml-1"
            >
              Hoy
            </button>
          )}
        </div>
        <button
          onClick={() => setModal({ kind: 'tx' })}
          className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-sm font-medium px-5 py-2.5 rounded-full"
        >
          <Plus size={16} /> Registrar movimiento
        </button>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 stagger">
        {[
          { label: 'Ingresos', value: stats?.income || 0, icon: TrendingUp, color: 'text-[#98ffe8]' },
          {
            label: 'Gastos', value: stats?.total_expenses || 0, icon: TrendingDown, color: 'text-[#ff8fb1]',
            note: stats?.credit_spent ? `${formatCOP(stats.credit_spent)} con tarjeta de crédito` : undefined,
          },
          { label: 'Ahorrado', value: stats?.savings || 0, icon: PiggyBank, color: 'text-[#9aa5f0]' },
          // Disponible = la plata que tienes hoy en tus cuentas de débito/ahorros.
          // Sin cuentas registradas, se usa lo que queda del mes (ingresos − gastos − ahorro).
          hasDebitAccounts
            ? {
                label: 'Disponible', value: totalCash, icon: Wallet,
                color: totalCash < 0 ? 'text-[#ff8fb1]' : 'text-[#bad7f5]',
                note: [
                  hasCash ? 'En cuentas y efectivo hoy' : 'En tus cuentas hoy',
                  totalDebt > 0 ? `debes ${formatCOP(totalDebt)} en tarjetas` : '',
                  hasCreditLimits ? `${formatCOP(creditAvailable)} de cupo en tarjetas` : '',
                  stats ? `este mes ${monthFlow >= 0 ? '+' : '−'}${formatCOP(Math.abs(monthFlow))}` : '',
                ].filter(Boolean).join(' · '),
              }
            : {
                label: 'Disponible', value: monthFlow, icon: Wallet,
                color: monthFlow < 0 ? 'text-[#ff8fb1]' : 'text-[#bad7f5]',
                note: 'Lo que te queda este mes. Agrega tus cuentas para ver tu plata real.',
              },
        ].map(({ label, value, icon: Icon, color, note }) => (
          <div key={label} className="bg-gray-900 border border-gray-800 rounded-2xl p-4 glow-hover">
            <div className={`flex items-center gap-2 mb-1 ${color}`}>
              <Icon size={16} />
              <span className="label-caps !text-[10px]">{label}</span>
            </div>
            <p className={`text-[1.6rem] font-light tracking-tight leading-none mt-1 ${value < 0 ? 'text-[#ff8fb1]' : 'text-gray-100'}`}>
              <AnimatedNumber value={value} format={formatCOP} />
            </p>
            {note && <p className="text-[11px] text-gray-500 mt-1.5 leading-snug">{note}</p>}
          </div>
        ))}
        <div className="bg-gray-900 border border-gray-800 rounded-2xl p-4 col-span-2 lg:col-span-1 glow-hover">
          <div className="flex items-center gap-2 mb-1 text-[#f5c97a]">
            <Target size={16} />
            <span className="label-caps !text-[10px]">Tasa de ahorro</span>
          </div>
          <p className="text-[1.6rem] font-light tracking-tight leading-none mt-1 text-gray-100">
            <AnimatedNumber value={stats?.savings_rate ?? 0} format={(n) => `${n.toFixed(1)}%`} />
            <span className="text-[11px] font-normal text-gray-500 ml-1">
              {(stats?.savings_rate ?? 0) >= 20 ? '· ¡Bien!' : '· meta: 20%'}
            </span>
          </p>
        </div>
      </div>

      <div className="grid lg:grid-cols-3 gap-4 stagger">
        {/* Regla 50/30/20 */}
        <Card title="Regla 50 / 30 / 20">
          {!stats?.income ? (
            <p className="text-xs text-gray-500 py-6 text-center">Registra tus ingresos del mes para ver cómo repartes tu plata.</p>
          ) : (
            <div className="space-y-4">
              {ruleRows.map((r) => {
                const off = r.max ? r.value > r.target : r.value < r.target
                return (
                  <div key={r.label}>
                    <div className="flex justify-between gap-2 text-xs mb-1">
                      <span className="text-gray-300">{r.label}</span>
                      <span className={`shrink-0 ${off ? 'text-[#f5c97a]' : 'text-[#98ffe8]'}`}>
                        {r.value}% <span className="text-gray-500">/ {r.max ? 'máx' : 'mín'} {r.target}%</span>
                      </span>
                    </div>
                    <div className="relative">
                      <ProgressBar value={r.value} color={r.color} />
                      <span className="absolute top-[-2px] h-3 w-px bg-white/60" style={{ left: `${r.target}%` }} />
                    </div>
                    <p className="text-[11px] text-gray-500 mt-1">{formatCOP(r.amount)}</p>
                  </div>
                )
              })}
              <p className="text-[11px] text-gray-500 leading-relaxed">
                Guía sencilla: máximo 50% de tus ingresos en necesidades, 30% en gustos y al menos 20% a ahorro o deudas.
              </p>
            </div>
          )}
        </Card>

        {/* Gastos por categoría */}
        <Card title="Gastos por categoría">
          {pieData.length > 0 ? (
            <ResponsiveContainer width="100%" height={230}>
              <PieChart>
                <Pie data={pieData} dataKey="value" nameKey="name" cx="50%" cy="45%" innerRadius={45} outerRadius={75} paddingAngle={2}>
                  {pieData.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} stroke="none" />)}
                </Pie>
                <Tooltip formatter={(v) => formatCOP(Number(v) || 0)} {...tooltipStyle} itemStyle={{ color: '#e5e7eb' }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
              </PieChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-[230px] flex items-center justify-center text-gray-500 text-sm">Sin gastos este mes</div>
          )}
        </Card>

        {/* Pagos del mes (gastos mensuales + suscripciones) */}
        <Card
          title={
            <span className="flex items-center gap-2">
              Pagos del mes
              {overdue > 0 && (
                <span className="inline-flex items-center gap-1 text-[10px] normal-case tracking-normal text-[#ff8fb1]"><AlertTriangle size={11} /> {overdue} vencido{overdue > 1 ? 's' : ''}</span>
              )}
            </span>
          }
        >
          {recurringError && obligations.length === 0 ? (
            <p className="text-xs text-gray-500 py-6 text-center">Ejecuta la migración de gastos mensuales en Supabase para activar esta sección.</p>
          ) : obligations.length === 0 ? (
            <div className="text-center py-6">
              <p className="text-xs text-gray-500 mb-2">Agrega lo que pagas cada mes (arriendo, servicios, Netflix, cuotas…) con su fecha de pago.</p>
              <button onClick={() => setModal({ kind: 'recurring', recurringKind: 'EXPENSE' })} className="text-xs text-indigo-400 hover:text-indigo-300">+ Agregar gasto mensual</button>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-gray-300">{obligations.length - pendingRows.length} de {obligations.length} pagados</span>
                  <span className="text-gray-400">{formatCOP(paidTotal)} / {formatCOP(committed)}</span>
                </div>
                <ProgressBar value={committed ? Math.round((paidTotal / committed) * 100) : 0} color="#98ffe8" />
                {pendingTotal > 0 && <p className="text-[11px] text-gray-500 mt-1">Faltan {formatCOP(pendingTotal)} por pagar</p>}
              </div>
              {pendingRows.length === 0 ? (
                <p className="text-xs text-[#98ffe8] inline-flex items-center gap-1"><Check size={13} /> Todo pagado este mes</p>
              ) : (
                <div className="space-y-2 max-h-[150px] overflow-y-auto pr-1">
                  <p className="label-caps !text-[10px] text-gray-500 inline-flex items-center gap-1"><CalendarClock size={11} /> Próximos pagos</p>
                  {pendingRows.slice(0, 6).map((o) => (
                    <button key={o.key} onClick={o.onPay} title="Pagar" className="w-full flex items-center gap-2.5 text-left rounded-lg hover:bg-white/[0.04] -mx-1 px-1 py-0.5">
                      {o.icon}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs text-gray-200 truncate">{o.name}</p>
                        <p className="text-[11px] text-gray-500">
                          {o.info.dueKey ? formatDate(o.info.dueKey, { day: 'numeric', month: 'short' }) : 'Sin fecha'} · {formatCOP(o.amount)}
                        </p>
                      </div>
                      <DueBadge info={o.info} pastMonth={pastMonth} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </Card>
      </div>

      {/* Gastos mensuales y suscripciones */}
      {!recurringError && (
        <div className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-2 gap-4 stagger">
          <Card
            title={`Gastos mensuales${monthlyExpenses.length ? ` (${monthlyExpenses.length})` : ''}`}
            action={<button onClick={() => setModal({ kind: 'recurring', recurringKind: 'EXPENSE' })} className="text-xs text-indigo-400 hover:text-indigo-300">+ Agregar</button>}
          >
            {monthlyExpenses.length === 0 ? (
              <p className="text-gray-500 text-sm text-center py-6">Arriendo, servicios, internet, administración…</p>
            ) : (
              <>
                <div className="divide-y divide-gray-800">{monthlyExpenses.map(recurringRow)}</div>
                <p className="text-[11px] text-gray-500 mt-2">
                  Total al mes: <span className="text-gray-300">{formatCOP(monthlyExpenses.reduce((s, x) => s + Number(x.r.amount || 0), 0))}</span>
                </p>
              </>
            )}
          </Card>

          <Card
            title={`Suscripciones activas${subscriptions.length ? ` (${subscriptions.length})` : ''}`}
            action={<button onClick={() => setModal({ kind: 'recurring', recurringKind: 'SUBSCRIPTION' })} className="text-xs text-indigo-400 hover:text-indigo-300">+ Agregar</button>}
          >
            {subscriptions.length === 0 ? (
              <p className="text-gray-500 text-sm text-center py-6">Netflix, Spotify, iCloud, Claude… agrégalas para no perderles la pista.</p>
            ) : (
              <>
                <div className="divide-y divide-gray-800">{subscriptions.map(recurringRow)}</div>
                <p className="text-[11px] text-gray-500 mt-2">
                  Total: <span className="text-gray-300">{formatCOP(subsMonthly)}</span> al mes · {formatCOP(subsMonthly * 12)} al año
                </p>
              </>
            )}
            {inactiveSubs.length > 0 && (
              <div className="mt-3 border-t border-gray-800 pt-2">
                <button onClick={() => setShowInactive((v) => !v)} className="text-xs text-gray-400 hover:text-gray-200">
                  {showInactive ? 'Ocultar' : 'Ver'} {inactiveSubs.length} cancelada{inactiveSubs.length > 1 ? 's' : ''}
                </button>
                {showInactive && (
                  <div className="mt-2 space-y-1.5">
                    {inactiveSubs.map((r) => (
                      <button key={r.id} onClick={() => setModal({ kind: 'recurring', item: r })} className="flex items-center gap-2.5 w-full text-left opacity-60 hover:opacity-100">
                        <AppIcon domain={r.domain} name={r.name} size={24} />
                        <span className="text-xs text-gray-300 flex-1 truncate">{r.name}</span>
                        <span className="text-[11px] text-gray-500">{formatCOP(r.amount)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Deudas y préstamos */}
      <Card
        title={`Deudas y préstamos${openDebts.length ? ` (${openDebts.length})` : ''}`}
        action={!debtsError && <button onClick={() => setModal({ kind: 'debt' })} className="text-xs text-indigo-400 hover:text-indigo-300">+ Agregar</button>}
      >
        {debtsError ? (
          <p className="text-xs text-gray-500 py-6 text-center">Ejecuta la migración de deudas (supabase-migration-2026-12-02.sql) en Supabase para activar esta sección.</p>
        ) : debts.length === 0 ? (
          <div className="text-center py-6">
            <p className="text-xs text-gray-500 mb-1">Préstamos que debes (banco, una persona…) o plata que prestaste.</p>
            <p className="text-[11px] text-gray-500">Un préstamo no es un ingreso: la plata entra a tu cuenta, pero queda como deuda.</p>
          </div>
        ) : (
          <>
            {(iOwe > 0 || owedToMe > 0) && (
              <div className="grid grid-cols-2 gap-2 mb-3 text-xs">
                <div className="bg-gray-800/60 rounded-lg p-2">
                  <span className="text-gray-400">Debes</span>
                  <p className={`font-medium ${iOwe > 0 ? 'text-[#ff8fb1]' : 'text-white'}`}>{formatCOP(iOwe)}</p>
                </div>
                <div className="bg-gray-800/60 rounded-lg p-2">
                  <span className="text-gray-400">Te deben</span>
                  <p className={`font-medium ${owedToMe > 0 ? 'text-[#98ffe8]' : 'text-white'}`}>{formatCOP(owedToMe)}</p>
                </div>
              </div>
            )}
            <div className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-2 gap-x-6 divide-y divide-gray-800 lg:divide-y-0">
              {openDebts.map(({ d, p, info }) => {
                const owe = d.direction === 'OWE'
                return (
                  <div key={d.id} className="py-3">
                    <div className="flex items-center gap-3">
                      <button onClick={() => setModal({ kind: 'debt', debt: d })} className="flex items-center gap-3 min-w-0 flex-1 text-left group">
                        <DebtIcon />
                        <div className="min-w-0">
                          <p className="text-sm text-white truncate group-hover:text-indigo-300">{d.name}</p>
                          <p className="text-xs text-gray-500 truncate">
                            {owe ? 'Debes' : 'Te debe'}{d.counterparty ? ` · ${d.counterparty}` : ''}
                            {d.pay_day ? ` · día ${d.pay_day}` : ''}
                          </p>
                        </div>
                      </button>
                      <div className="text-right shrink-0">
                        <p className={`text-sm ${owe ? 'text-[#ff8fb1]' : 'text-[#98ffe8]'}`}>{formatCOP(p.remaining)}</p>
                        <p className="text-[11px] text-gray-500">{owe ? 'por pagar' : 'por cobrar'}</p>
                      </div>
                    </div>
                    <div className="mt-2">
                      <ProgressBar value={p.pct} color={owe ? '#ffb38a' : '#98ffe8'} />
                      <div className="flex justify-between items-center gap-2 mt-1">
                        <p className="text-[11px] text-gray-500 truncate">
                          {formatCOP(p.paid)} de {formatCOP(p.total)}
                          {d.installments && p.installmentsPaid !== null && ` · ${p.installmentsPaid}/${d.installments} cuotas`}
                          {p.installment > 0 && ` · cuota ${formatCOP(p.installment)}`}
                        </p>
                        <span className="flex items-center gap-2 shrink-0">
                          {d.pay_day && <DueBadge info={info} pastMonth={pastMonth} />}
                          <button
                            onClick={() => setModal({ kind: 'debtPay', debt: d, date: payDateFor(d.pay_day) })}
                            className="text-[11px] font-medium px-2.5 py-1 rounded-full border border-gray-700 text-gray-200 hover:bg-white/[0.06] hover:border-gray-600 transition-colors"
                          >
                            {owe ? 'Pagar cuota' : 'Abono'}
                          </button>
                        </span>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
            {openDebts.length === 0 && <p className="text-xs text-[#98ffe8] inline-flex items-center gap-1"><Check size={13} /> Sin deudas pendientes</p>}
            {paidDebts.length > 0 && (
              <div className="mt-2 border-t border-gray-800 pt-2">
                <button onClick={() => setShowPaidDebts((v) => !v)} className="text-xs text-gray-400 hover:text-gray-200">
                  {showPaidDebts ? 'Ocultar' : 'Ver'} {paidDebts.length} saldada{paidDebts.length > 1 ? 's' : ''}
                </button>
                {showPaidDebts && (
                  <div className="mt-2 space-y-1.5">
                    {paidDebts.map(({ d, p }) => (
                      <button key={d.id} onClick={() => setModal({ kind: 'debt', debt: d })} className="flex items-center gap-2.5 w-full text-left opacity-60 hover:opacity-100">
                        <DebtIcon size={24} />
                        <span className="text-xs text-gray-300 flex-1 truncate">{d.name}</span>
                        <span className="text-[11px] text-[#98ffe8] inline-flex items-center gap-1"><Check size={11} /> {formatCOP(p.total)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </Card>

      {/* Tendencia */}
      <Card title="Últimos 6 meses">
        {trendData.some((t) => t.Ingresos || t.Gastos || t.Ahorro) ? (
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={trendData} margin={{ left: -10 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(120,150,255,0.1)" vertical={false} />
              <XAxis dataKey="name" stroke="#6b7280" fontSize={12} tickLine={false} axisLine={false} />
              <YAxis stroke="#6b7280" fontSize={11} tickFormatter={compact} tickLine={false} axisLine={false} />
              <Tooltip formatter={(v) => formatCOP(Number(v) || 0)} cursor={{ fill: '#ffffff08' }} {...tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <defs>
                {[['gIn', '#98ffe8'], ['gOut', '#ff7aa8'], ['gSav', '#9aa5f0']].map(([id, c]) => (
                  <linearGradient key={id} id={id} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor={c} stopOpacity={0.95} />
                    <stop offset="1" stopColor={c} stopOpacity={0.15} />
                  </linearGradient>
                ))}
              </defs>
              <Bar dataKey="Ingresos" fill="url(#gIn)" radius={[6, 6, 0, 0]} />
              <Bar dataKey="Gastos" fill="url(#gOut)" radius={[6, 6, 0, 0]} />
              <Bar dataKey="Ahorro" fill="url(#gSav)" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <p className="text-gray-500 text-sm text-center py-10">Cuando registres movimientos verás aquí tu evolución mes a mes.</p>
        )}
      </Card>

      <div className="grid lg:grid-cols-2 gap-4 stagger">
        {/* Metas */}
        <Card title="Metas de ahorro" action={<button onClick={() => setModal({ kind: 'goal' })} className="text-xs text-indigo-400 hover:text-indigo-300">+ Nueva meta</button>}>
          <div className="space-y-4">
            {goals.length === 0 && (
              <div className="text-center py-4">
                <p className="text-gray-500 text-sm">Sin metas definidas</p>
                {avgExpenses > 0 && (
                  <p className="text-[11px] text-gray-500 mt-1">
                    Recomendado empezar por un fondo de emergencia de ~{formatCOP(avgExpenses * 6)}.
                  </p>
                )}
              </div>
            )}
            {goals.map((goal) => {
              const pct = goal.target > 0 ? Math.min(100, Math.round((goal.current / goal.target) * 100)) : 0
              const missing = Math.max(0, goal.target - goal.current)
              const perMonth = goal.deadline && missing > 0 ? missing / monthsUntil(goal.deadline) : 0
              return (
                <div key={goal.id} className="group">
                  <div className="flex justify-between items-center text-sm mb-1 gap-2">
                    <button onClick={() => setModal({ kind: 'goal', goal })} className="text-white hover:text-indigo-300 truncate text-left">
                      {pct >= 100 && '🎉 '}{goal.name}
                    </button>
                    <span className="flex items-center gap-2 shrink-0">
                      <span className="text-gray-400 text-xs">{pct}%</span>
                      <button
                        onClick={() => setModal({ kind: 'contribute', goal })}
                        className="text-[11px] bg-gray-800 hover:bg-gray-700 text-gray-200 px-2 py-0.5 rounded"
                      >
                        + Aportar
                      </button>
                    </span>
                  </div>
                  <ProgressBar value={pct} color={goal.color || '#10b981'} />
                  <div className="flex justify-between text-[11px] text-gray-500 mt-1 gap-2">
                    <span>{formatCOP(goal.current)} de {formatCOP(goal.target)}</span>
                    {goal.deadline && (
                      <span className="text-right">
                        {formatDate(goal.deadline, { day: 'numeric', month: 'short', year: 'numeric' })}
                        {perMonth > 0 && <> · {formatCOP(perMonth)}/mes</>}
                      </span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </Card>

        {/* Cuentas */}
        <Card
          title="Cuentas y tarjetas"
          action={
            <span className="flex items-center gap-3">
              {!hasCash && (
                <button onClick={() => setModal({ kind: 'card', cardKind: 'CASH' })} className="text-xs text-indigo-400 hover:text-indigo-300">+ Efectivo</button>
              )}
              <button onClick={() => setModal({ kind: 'card' })} className="text-xs text-indigo-400 hover:text-indigo-300">+ Agregar</button>
            </span>
          }
        >
          {cards.length > 0 && (
            <div className="grid grid-cols-2 gap-2 mb-3 text-xs">
              <div className="bg-gray-800/60 rounded-lg p-2">
                <span className="text-gray-400">{hasCash ? 'En cuentas y efectivo' : 'En cuentas'}</span>
                <p className="text-white font-medium">{formatCOP(totalCash)}</p>
              </div>
              <div className="bg-gray-800/60 rounded-lg p-2">
                <span className="text-gray-400">Deuda en tarjetas</span>
                <p className={`font-medium ${totalDebt > 0 ? 'text-[#ff8fb1]' : 'text-white'}`}>{formatCOP(totalDebt)}</p>
              </div>
              {hasCreditLimits && (
                <div className="bg-gray-800/60 rounded-lg p-2 col-span-2">
                  <span className="text-gray-400">Disponible en tarjetas de crédito</span>
                  <p className="text-[#c3caf8] font-medium">
                    {formatCOP(creditAvailable)}
                    <span className="text-gray-500 font-normal"> de {formatCOP(totalLimit)} de cupo</span>
                  </p>
                </div>
              )}
            </div>
          )}
          <div className="space-y-2">
            {cards.length === 0 && <p className="text-gray-500 text-sm text-center py-4">Sin cuentas registradas</p>}
            {cards.map((card) => {
              const usage = card.type === 'CREDIT' && card.credit_limit ? Math.round((card.balance / card.credit_limit) * 100) : null
              return (
                <div
                  key={card.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setModal({ kind: 'card', card })}
                  onKeyDown={(e) => e.key === 'Enter' && setModal({ kind: 'card', card })}
                  className="w-full text-left p-3 bg-gray-800 hover:bg-gray-700/80 rounded-lg cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      {isCash(card)
                        ? <Banknote size={18} style={{ color: card.color || '#98ffe8' }} />
                        : <CreditCard size={18} style={{ color: card.color || '#6366f1' }} />}
                      <div>
                        <p className="text-sm text-white">{card.name}</p>
                        <p className="text-xs text-gray-400">
                          {isCash(card) ? 'Efectivo' : <>{card.bank}{card.last_four && ` •••• ${card.last_four}`}</>}
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-sm text-white">{formatCOP(card.balance)}</p>
                      <p className="text-xs text-gray-500">{card.type === 'CREDIT' ? 'Deuda' : 'Saldo'}</p>
                    </div>
                  </div>
                  {card.type === 'CREDIT' && Number(card.credit_limit) > 0 && (
                    <div className="mt-2 flex justify-between items-baseline text-xs">
                      <span className="text-gray-400">Disponible</span>
                      <span className="text-[#c3caf8] font-medium">
                        {formatCOP(cardAvailable(card))}
                        <span className="text-gray-500 font-normal"> de {formatCOP(Number(card.credit_limit))}</span>
                      </span>
                    </div>
                  )}
                  {(() => {
                    const mp = minPayments.find((m) => m.c.id === card.id)
                    if (!mp || Number(card.balance) <= 0) return null
                    return (
                      <div className="mt-1.5 flex justify-between items-center gap-2 text-xs">
                        <span className="text-gray-400">
                          Pago mínimo {formatCOP(mp.min)}
                          {card.payment_day && <span className="text-gray-500"> · día {card.payment_day}</span>}
                        </span>
                        <DueBadge info={mp.info} pastMonth={pastMonth} />
                      </div>
                    )
                  })()}
                  {card.type === 'CREDIT' && Number(card.balance) > 0 && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        const mp = minPayments.find((m) => m.c.id === card.id)
                        setModal({ kind: 'pay', card, amount: mp && !mp.info.paid ? mp.min : undefined })
                      }}
                      className="mt-2.5 w-full text-xs font-medium py-1.5 rounded-full border border-gray-700 text-gray-200 hover:bg-white/[0.06] hover:border-gray-600 transition-colors"
                    >
                      Pagar tarjeta
                    </button>
                  )}
                  {usage !== null && (
                    <div className="mt-2">
                      <ProgressBar value={usage} color={usage > 30 ? '#f5c97a' : '#98ffe8'} over={usage > 90} />
                      <p className="text-[11px] text-gray-500 mt-0.5">
                        Usas {usage}% del cupo {usage > 30 && '· ideal: menos del 30%'}
                      </p>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </Card>
      </div>

      {/* Movimientos */}
      <Card
        title={`Movimientos (${visibleTx.length})`}
        action={
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as TxType | '')}
            className="bg-gray-800 border border-gray-700 text-xs text-white rounded-lg px-2 py-1 focus:outline-hidden"
          >
            <option value="">Todos</option>
            {(Object.keys(TX_TYPES) as TxType[]).map((t) => <option key={t} value={t}>{TX_TYPES[t].short}</option>)}
          </select>
        }
      >
        <div className="divide-y divide-gray-800">
          {visibleTx.map((t) => (
            <button key={t.id} onClick={() => setModal({ kind: 'tx', tx: t })} className="w-full flex items-center justify-between py-2.5 text-left hover:bg-gray-800/40 -mx-2 px-2 rounded">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-1.5 h-8 rounded-full shrink-0" style={{ background: TX_TYPES[t.type].color }} />
                <div className="min-w-0">
                  <p className="text-sm text-white truncate">{t.description}</p>
                  <p className="text-xs text-gray-500 truncate">
                    {t.category} · {formatDate(t.date)}
                    {t.type === 'TRANSFER'
                      ? ` · ${t.cards?.name || '—'} → ${t.to_card?.name || '—'}`
                      : t.cards?.name && ` · ${t.cards.name}`}
                  </p>
                </div>
              </div>
              <span
                className="text-sm font-medium shrink-0 ml-2"
                style={{
                  color: t.type === 'INCOME' ? '#98ffe8'
                    : t.type === 'SAVINGS' ? '#9aa5f0'
                    : t.type === 'TRANSFER' || t.type === 'LOAN_IN' || t.type === 'LOAN_OUT' ? TX_TYPES[t.type].color
                    : '#ff8fb1',
                }}
              >
                {TX_TYPES[t.type].sign}{formatCOP(t.amount)}
              </span>
            </button>
          ))}
          {visibleTx.length === 0 && <p className="text-gray-500 text-sm text-center py-6">Sin movimientos este mes</p>}
        </div>
      </Card>

      {/* Modales */}
      {modal?.kind === 'tx' && (
        <TransactionModal
          tx={modal.tx}
          preset={modal.preset}
          cards={cards}
          recurring={recurring}
          defaultDate={modal.date || defaultTxDate}
          onClose={() => setModal(null)}
          onSaved={refresh}
        />
      )}
      {modal?.kind === 'card' && (
        <CardModal card={modal.card} initialKind={modal.cardKind} onClose={() => setModal(null)} onSaved={refresh} />
      )}
      {modal?.kind === 'pay' && (
        <PayCardModal card={modal.card} cards={cards} defaultAmount={modal.amount} onClose={() => setModal(null)} onSaved={refresh} />
      )}
      {modal?.kind === 'debt' && <DebtModal debt={modal.debt} cards={cards} onClose={() => setModal(null)} onSaved={refresh} />}
      {modal?.kind === 'debtPay' && (
        <DebtPayModal debt={modal.debt} cards={cards} defaultDate={modal.date} onClose={() => setModal(null)} onSaved={refresh} />
      )}
      {modal?.kind === 'goal' && (
        <GoalModal goal={modal.goal} suggestedEmergency={avgExpenses * 6 || undefined} onClose={() => setModal(null)} onSaved={refresh} />
      )}
      {modal?.kind === 'contribute' && <ContributeModal goal={modal.goal} cards={cards} onClose={() => setModal(null)} onSaved={refresh} />}
      {modal?.kind === 'recurring' && (
        <RecurringModal item={modal.item} kind={modal.recurringKind} cards={cards} onClose={() => setModal(null)} onSaved={refresh} />
      )}
    </div>
  )
}
