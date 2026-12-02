import { FastifyInstance } from 'fastify'
import { supabase } from '../lib/supabase'
import { pick } from '../lib/config'

const CARD_FIELDS = ['name', 'bank', 'last_four', 'type', 'credit_limit', 'balance', 'color', 'min_payment', 'payment_day'] as const
const TX_FIELDS = ['amount', 'description', 'date', 'type', 'category', 'card_id', 'to_card_id', 'recurring_id', 'debt_id'] as const
const RECURRING_FIELDS = ['name', 'kind', 'amount', 'category', 'pay_day', 'card_id', 'domain', 'active'] as const
const RECURRING_KINDS = ['EXPENSE', 'SUBSCRIPTION']
const DEBT_FIELDS = [
  'name', 'counterparty', 'direction', 'principal', 'total_amount', 'installments',
  'installment_amount', 'pay_day', 'start_date', 'card_id', 'initial_paid', 'notes',
] as const
const GOAL_FIELDS = ['name', 'target', 'current', 'deadline', 'color'] as const
// LOAN_IN / LOAN_OUT: plata que entra o sale por un préstamo. Mueven saldos,
// pero no cuentan como ingreso ni gasto.
const TX_TYPES = ['INCOME', 'FIXED', 'VARIABLE', 'SAVINGS', 'TRANSFER', 'LOAN_IN', 'LOAN_OUT']
const isLoanTx = (type: unknown) => type === 'LOAN_IN' || type === 'LOAN_OUT'

const pad = (n: number) => String(n).padStart(2, '0')

/** Primer y último día del mes como YYYY-MM-DD (sin problemas de zona horaria) */
function monthRange(year: number, month: number) {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return { start: `${year}-${pad(month)}-01`, end: `${year}-${pad(month)}-${pad(lastDay)}` }
}

function validMonth(year: number, month: number) {
  return Number.isInteger(year) && Number.isInteger(month) && month >= 1 && month <= 12 && year > 1900
}

function cleanTx(body: Record<string, unknown>) {
  if (body.card_id === '') body.card_id = null
  if (body.to_card_id === '') body.to_card_id = null
  if (body.recurring_id === '') body.recurring_id = null
  if (body.debt_id === '') body.debt_id = null
  // El destino solo tiene sentido en transferencias
  if (body.type && body.type !== 'TRANSFER' && 'to_card_id' in body) body.to_card_id = null
  if (body.amount !== undefined) body.amount = Math.abs(Number(body.amount))
  return body
}

/** Normaliza y valida un gasto mensual / suscripción. Devuelve un mensaje si algo no cuadra. */
function cleanRecurring(body: Record<string, unknown>, partial: boolean) {
  if (typeof body.name === 'string') body.name = body.name.trim()
  if (body.card_id === '') body.card_id = null
  if (body.amount !== undefined) body.amount = Math.abs(Number(body.amount) || 0)
  if (body.pay_day === '' || body.pay_day === null) body.pay_day = null
  else if (body.pay_day !== undefined) body.pay_day = Math.round(Number(body.pay_day))
  if (typeof body.domain === 'string') {
    // Acepta "https://www.netflix.com/co/" y lo deja en "netflix.com"
    const d = body.domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0]
    body.domain = d || null
  }
  if (!partial && !body.name) return 'name es requerido'
  if (body.name === '') return 'name no puede estar vacío'
  if (body.kind !== undefined && !RECURRING_KINDS.includes(body.kind as string)) return 'kind inválido'
  const day = body.pay_day as number | null | undefined
  if (day != null && !(Number.isInteger(day) && day >= 1 && day <= 31)) return 'pay_day debe estar entre 1 y 31'
  return null
}

const toNum = (v: unknown) => (v === '' || v === null || v === undefined ? null : Number(v))

/** Normaliza y valida una deuda / préstamo. Devuelve un mensaje si algo no cuadra. */
function cleanDebt(body: Record<string, unknown>, partial: boolean) {
  if (typeof body.name === 'string') body.name = body.name.trim()
  if (typeof body.counterparty === 'string') body.counterparty = body.counterparty.trim() || null
  if (body.card_id === '') body.card_id = null
  if (body.start_date === '') body.start_date = null
  for (const k of ['principal', 'total_amount', 'initial_paid'] as const) {
    if (k in body) body[k] = Math.abs(toNum(body[k]) ?? 0)
  }
  for (const k of ['installment_amount'] as const) {
    if (k in body) body[k] = toNum(body[k]) === null ? null : Math.abs(Number(body[k]))
  }
  for (const k of ['installments', 'pay_day'] as const) {
    if (k in body) body[k] = toNum(body[k]) === null ? null : Math.round(Number(body[k]))
  }
  if (!partial && !body.name) return 'name es requerido'
  if (body.name === '') return 'name no puede estar vacío'
  if (body.direction !== undefined && !['OWE', 'OWED'].includes(body.direction as string)) return 'direction inválido'
  const day = body.pay_day as number | null | undefined
  if (day != null && !(Number.isInteger(day) && day >= 1 && day <= 31)) return 'pay_day debe estar entre 1 y 31'
  const n = body.installments as number | null | undefined
  if (n != null && !(Number.isInteger(n) && n >= 1 && n <= 600)) return 'installments debe estar entre 1 y 600'
  return null
}

/** Una transferencia necesita origen y destino distintos */
function transferError(body: Record<string, unknown>) {
  if (body.type !== 'TRANSFER') return null
  if (!body.card_id || !body.to_card_id) return 'Una transferencia necesita cuenta de origen y de destino'
  if (body.card_id === body.to_card_id) return 'La cuenta de origen y la de destino deben ser distintas'
  return null
}

type TxLike = { amount?: unknown; type?: unknown; card_id?: unknown; to_card_id?: unknown } | null | undefined

/**
 * Efecto de un movimiento sobre el saldo de su cuenta.
 * - Débito/ahorro: ingreso suma, gasto o ahorro resta.
 * - Crédito (el saldo es deuda): gasto suma deuda, ingreso (pago) la reduce.
 */
function txEffect(tx: TxLike, cardType: string) {
  const amount = Math.abs(Number(tx?.amount) || 0)
  const signed = tx?.type === 'INCOME' || tx?.type === 'LOAN_IN' ? amount : -amount
  return cardType === 'CREDIT' ? -signed : signed
}

/**
 * Efecto de un movimiento sobre una cuenta concreta.
 * En una transferencia la plata sale del origen y entra al destino
 * (en crédito: sacar sube la deuda, recibir la baja).
 */
function effectOn(tx: TxLike, card: { id: string; type: string }) {
  if (!tx) return 0
  if (tx.type !== 'TRANSFER') return tx.card_id === card.id ? txEffect(tx, card.type) : 0
  const amount = Math.abs(Number(tx.amount) || 0)
  const credit = card.type === 'CREDIT'
  let d = 0
  if (tx.card_id === card.id) d += credit ? amount : -amount
  if (tx.to_card_id === card.id) d += credit ? -amount : amount
  return d
}

/** Revierte el efecto de `before` y aplica el de `after` en las cuentas afectadas. */
async function syncCardBalances(before: TxLike, after: TxLike) {
  const ids = new Set(
    [before?.card_id, before?.to_card_id, after?.card_id, after?.to_card_id].filter(Boolean) as string[],
  )
  if (!ids.size) return
  const { data: cards } = await supabase.from('cards').select('id, type, balance').in('id', [...ids])
  for (const card of cards || []) {
    const delta = effectOn(after, card) - effectOn(before, card)
    if (!delta) continue
    const balance = Math.round((Number(card.balance || 0) + delta) * 100) / 100
    await supabase.from('cards').update({ balance }).eq('id', card.id)
  }
}

export async function financeRoutes(app: FastifyInstance) {
  // ─── TARJETAS / CUENTAS ───────────────────────────────────────
  app.get('/cards', async (_req, reply) => {
    const { data, error } = await supabase.from('cards').select('*').order('created_at')
    if (error) return reply.status(500).send({ error: error.message })
    return data
  })

  app.post('/cards', async (req, reply) => {
    const body = pick(req.body, CARD_FIELDS)
    if (!body.name || !body.bank) return reply.status(400).send({ error: 'name y bank son requeridos' })
    const { data, error } = await supabase.from('cards').insert({ last_four: '', ...body }).select().single()
    if (error) return reply.status(500).send({ error: error.message })
    return reply.status(201).send(data)
  })

  app.put('/cards/:id', async (req, reply) => {
    const { id } = req.params as { id: string }
    const { data, error } = await supabase.from('cards').update(pick(req.body, CARD_FIELDS)).eq('id', id).select().single()
    if (error) return reply.status(500).send({ error: error.message })
    return data
  })

  app.delete('/cards/:id', async (req, reply) => {
    const { id } = req.params as { id: string }
    const { error } = await supabase.from('cards').delete().eq('id', id)
    if (error) return reply.status(500).send({ error: error.message })
    return { success: true }
  })

  // Pagar una tarjeta de crédito (opcionalmente desde una cuenta de débito):
  //  - registra el pago en la tarjeta → baja su deuda y sale del "Disponible"
  //  - descuenta el monto del saldo de la cuenta de origen (sin contarlo como gasto)
  app.post('/cards/:id/pay', async (req, reply) => {
    const { id } = req.params as { id: string }
    const { amount, from_card_id, date } = (req.body || {}) as { amount?: number; from_card_id?: string | null; date?: string }
    const value = Math.abs(Number(amount) || 0)
    if (!value) return reply.status(400).send({ error: 'amount es requerido' })

    const { data: card } = await supabase.from('cards').select('id, name, type').eq('id', id).maybeSingle()
    if (!card || card.type !== 'CREDIT') return reply.status(400).send({ error: 'Solo se pueden pagar tarjetas de crédito' })

    let from: { id: string; name: string; type: string; balance: number } | null = null
    if (from_card_id) {
      const { data } = await supabase.from('cards').select('id, name, type, balance').eq('id', from_card_id).maybeSingle()
      if (!data || data.type !== 'DEBIT') return reply.status(400).send({ error: 'La cuenta de origen debe ser de débito' })
      from = data
    }

    const { data: tx, error } = await supabase
      .from('transactions')
      .insert({
        amount: value,
        description: from ? `Pago de tarjeta ${card.name} desde ${from.name}` : `Pago de tarjeta ${card.name}`,
        type: 'INCOME',
        category: 'Pago de tarjeta',
        card_id: card.id,
        ...(date ? { date } : {}),
      })
      .select()
      .single()
    if (error) return reply.status(500).send({ error: error.message })
    await syncCardBalances(null, tx) // baja la deuda de la tarjeta

    if (from) {
      const balance = Math.round((Number(from.balance || 0) - value) * 100) / 100
      const { error: e2 } = await supabase.from('cards').update({ balance }).eq('id', from.id)
      if (e2) return reply.status(500).send({ error: e2.message })
    }
    return reply.status(201).send({ transaction: tx })
  })

  // ─── TRANSACCIONES ────────────────────────────────────────────
  app.get('/transactions', async (req, reply) => {
    const { month, year, card_id } = req.query as { month?: string; year?: string; card_id?: string }
    let query = supabase
      .from('transactions')
      .select('*')
      .order('date', { ascending: false })
      .order('created_at', { ascending: false })

    if (month && year) {
      const { start, end } = monthRange(Number(year), Number(month))
      query = query.gte('date', start).lte('date', end)
    }
    if (card_id) query = query.eq('card_id', card_id)

    const [{ data, error }, { data: cards }] = await Promise.all([
      query,
      supabase.from('cards').select('id, name, bank, last_four'),
    ])
    if (error) return reply.status(500).send({ error: error.message })
    // Se adjuntan a mano porque transactions tiene dos relaciones con cards (origen y destino)
    const byId = new Map((cards || []).map((c) => [c.id, { name: c.name, bank: c.bank, last_four: c.last_four }]))
    return (data || []).map((t) => ({
      ...t,
      cards: t.card_id ? byId.get(t.card_id) ?? null : null,
      to_card: t.to_card_id ? byId.get(t.to_card_id) ?? null : null,
    }))
  })

  app.post('/transactions', async (req, reply) => {
    const body = cleanTx(pick(req.body, TX_FIELDS))
    if (!body.amount || !body.description || !body.category || !TX_TYPES.includes(body.type as string)) {
      return reply.status(400).send({ error: 'amount, description, category y type válidos son requeridos' })
    }
    const tErr = transferError(body)
    if (tErr) return reply.status(400).send({ error: tErr })
    const { data, error } = await supabase.from('transactions').insert(body).select().single()
    if (error) return reply.status(500).send({ error: error.message })
    await syncCardBalances(null, data)
    return reply.status(201).send(data)
  })

  app.put('/transactions/:id', async (req, reply) => {
    const { id } = req.params as { id: string }
    const body = cleanTx(pick(req.body, TX_FIELDS))
    if (body.type !== undefined && !TX_TYPES.includes(body.type as string)) {
      return reply.status(400).send({ error: 'type inválido' })
    }
    const { data: before } = await supabase.from('transactions').select('*').eq('id', id).single()
    const tErr = transferError({ ...before, ...body })
    if (tErr) return reply.status(400).send({ error: tErr })
    const { data, error } = await supabase
      .from('transactions')
      .update(body)
      .eq('id', id)
      .select()
      .single()
    if (error) return reply.status(500).send({ error: error.message })
    await syncCardBalances(before, data)
    return data
  })

  app.delete('/transactions/:id', async (req, reply) => {
    const { id } = req.params as { id: string }
    const { data: before } = await supabase.from('transactions').select('*').eq('id', id).single()
    const { error } = await supabase.from('transactions').delete().eq('id', id)
    if (error) return reply.status(500).send({ error: error.message })
    await syncCardBalances(before, null)
    return { success: true }
  })

  // ─── METAS DE AHORRO ─────────────────────────────────────────
  app.get('/goals', async (_req, reply) => {
    const { data, error } = await supabase.from('savings_goals').select('*').order('created_at')
    if (error) return reply.status(500).send({ error: error.message })
    return data
  })

  app.post('/goals', async (req, reply) => {
    const body = pick(req.body, GOAL_FIELDS)
    if (!body.name || !body.target) return reply.status(400).send({ error: 'name y target son requeridos' })
    if (body.deadline === '') body.deadline = null
    const { data, error } = await supabase.from('savings_goals').insert(body).select().single()
    if (error) return reply.status(500).send({ error: error.message })
    return reply.status(201).send(data)
  })

  app.put('/goals/:id', async (req, reply) => {
    const { id } = req.params as { id: string }
    const body = pick(req.body, GOAL_FIELDS)
    if (body.deadline === '') body.deadline = null
    const { data, error } = await supabase.from('savings_goals').update(body).eq('id', id).select().single()
    if (error) return reply.status(500).send({ error: error.message })
    return data
  })

  app.delete('/goals/:id', async (req, reply) => {
    const { id } = req.params as { id: string }
    const { error } = await supabase.from('savings_goals').delete().eq('id', id)
    if (error) return reply.status(500).send({ error: error.message })
    return { success: true }
  })

  // Aportar (o retirar, con monto negativo) a una meta.
  // Si record=true, también registra la transacción de ahorro del mes.
  app.post('/goals/:id/contribute', async (req, reply) => {
    const { id } = req.params as { id: string }
    const { amount, record = true, card_id } = req.body as { amount: number; record?: boolean; card_id?: string }
    const value = Number(amount)
    if (!value) return reply.status(400).send({ error: 'amount es requerido' })

    const { data: goal, error: gErr } = await supabase.from('savings_goals').select('*').eq('id', id).single()
    if (gErr || !goal) return reply.status(404).send({ error: 'Meta no encontrada' })

    const current = Math.max(0, Number(goal.current) + value)
    const { data, error } = await supabase.from('savings_goals').update({ current }).eq('id', id).select().single()
    if (error) return reply.status(500).send({ error: error.message })

    if (record && value > 0) {
      const { data: tx } = await supabase
        .from('transactions')
        .insert({
          amount: value,
          description: `Aporte a meta: ${goal.name}`,
          type: 'SAVINGS',
          category: 'Ahorro',
          card_id: card_id || null,
        })
        .select()
        .single()
      await syncCardBalances(null, tx)
    }
    return data
  })

  // ─── GASTOS MENSUALES Y SUSCRIPCIONES ─────────────────────────
  // Con ?year=&month= cada ítem trae `payments`: lo que ya se pagó ese mes.
  app.get('/recurring', async (req, reply) => {
    const { year, month } = req.query as { year?: string; month?: string }
    const { data, error } = await supabase
      .from('recurring_expenses')
      .select('*')
      .order('pay_day', { ascending: true, nullsFirst: false })
      .order('created_at')
    if (error) return reply.status(500).send({ error: error.message })

    let payments: { id: string; recurring_id: string; amount: number; date: string; card_id: string | null }[] = []
    if (year && month && validMonth(Number(year), Number(month)) && data?.length) {
      const { start, end } = monthRange(Number(year), Number(month))
      const { data: txs, error: tErr } = await supabase
        .from('transactions')
        .select('id, recurring_id, amount, date, card_id')
        .in('recurring_id', data.map((r) => r.id))
        .gte('date', start)
        .lte('date', end)
      if (tErr) return reply.status(500).send({ error: tErr.message })
      payments = txs || []
    }
    return (data || []).map((r) => ({ ...r, payments: payments.filter((p) => p.recurring_id === r.id) }))
  })

  app.post('/recurring', async (req, reply) => {
    const body = pick(req.body, RECURRING_FIELDS)
    const err = cleanRecurring(body, false)
    if (err) return reply.status(400).send({ error: err })
    if (!body.category) body.category = body.kind === 'SUBSCRIPTION' ? 'Suscripciones' : 'Servicios'
    const { data, error } = await supabase.from('recurring_expenses').insert(body).select().single()
    if (error) return reply.status(500).send({ error: error.message })
    return reply.status(201).send(data)
  })

  app.put('/recurring/:id', async (req, reply) => {
    const { id } = req.params as { id: string }
    const body = pick(req.body, RECURRING_FIELDS)
    const err = cleanRecurring(body, true)
    if (err) return reply.status(400).send({ error: err })
    if (body.category === '') delete body.category
    const { data, error } = await supabase.from('recurring_expenses').update(body).eq('id', id).select().single()
    if (error) return reply.status(500).send({ error: error.message })
    return data
  })

  // Los pagos ya registrados se conservan (su recurring_id queda en null)
  app.delete('/recurring/:id', async (req, reply) => {
    const { id } = req.params as { id: string }
    const { error } = await supabase.from('recurring_expenses').delete().eq('id', id)
    if (error) return reply.status(500).send({ error: error.message })
    return { success: true }
  })

  // ─── DEUDAS Y PRÉSTAMOS ───────────────────────────────────────
  // OWE  (yo debo):  desembolso = LOAN_IN (entra plata) · cuotas = gasto fijo "Deudas"
  // OWED (me deben): desembolso = LOAN_OUT (sale plata) · abonos = LOAN_IN
  // Cada ítem trae `movements`: todos los movimientos enlazados (desembolso y pagos).
  app.get('/debts', async (_req, reply) => {
    const { data, error } = await supabase.from('debts').select('*').order('created_at')
    if (error) return reply.status(500).send({ error: error.message })
    if (!data?.length) return []
    const { data: txs, error: tErr } = await supabase
      .from('transactions')
      .select('id, debt_id, amount, date, type, card_id')
      .in('debt_id', data.map((d) => d.id))
      .order('date')
    if (tErr) return reply.status(500).send({ error: tErr.message })
    return data.map((d) => ({ ...d, movements: (txs || []).filter((t) => t.debt_id === d.id) }))
  })

  // Con `disburse_card_id` también registra la plata que entró (o salió) de esa cuenta
  app.post('/debts', async (req, reply) => {
    const body = pick(req.body, DEBT_FIELDS)
    const err = cleanDebt(body, false)
    if (err) return reply.status(400).send({ error: err })
    if (!body.total_amount) body.total_amount = body.principal ?? 0
    const { disburse_card_id } = (req.body || {}) as { disburse_card_id?: string | null }

    const { data: debt, error } = await supabase.from('debts').insert(body).select().single()
    if (error) return reply.status(500).send({ error: error.message })

    const principal = Number(debt.principal) || 0
    if (disburse_card_id && principal > 0) {
      const owe = debt.direction === 'OWE'
      const who = debt.counterparty || debt.name
      const { data: tx, error: tErr } = await supabase
        .from('transactions')
        .insert({
          amount: principal,
          description: owe ? `Préstamo recibido de ${who}` : `Préstamo a ${who}`,
          type: owe ? 'LOAN_IN' : 'LOAN_OUT',
          category: 'Préstamos',
          card_id: disburse_card_id,
          debt_id: debt.id,
          ...(debt.start_date ? { date: debt.start_date } : {}),
        })
        .select()
        .single()
      if (tErr) return reply.status(500).send({ error: tErr.message })
      await syncCardBalances(null, tx)
    }
    return reply.status(201).send(debt)
  })

  app.put('/debts/:id', async (req, reply) => {
    const { id } = req.params as { id: string }
    const body = pick(req.body, DEBT_FIELDS)
    const err = cleanDebt(body, true)
    if (err) return reply.status(400).send({ error: err })
    const { data, error } = await supabase.from('debts').update(body).eq('id', id).select().single()
    if (error) return reply.status(500).send({ error: error.message })
    return data
  })

  // Los movimientos ya registrados se conservan (su debt_id queda en null)
  app.delete('/debts/:id', async (req, reply) => {
    const { id } = req.params as { id: string }
    const { error } = await supabase.from('debts').delete().eq('id', id)
    if (error) return reply.status(500).send({ error: error.message })
    return { success: true }
  })

  // Pagar una cuota (si la debo) o registrar un abono que me hicieron (si me deben)
  app.post('/debts/:id/pay', async (req, reply) => {
    const { id } = req.params as { id: string }
    const { amount, card_id, date } = (req.body || {}) as { amount?: number; card_id?: string | null; date?: string }
    const value = Math.abs(Number(amount) || 0)
    if (!value) return reply.status(400).send({ error: 'amount es requerido' })

    const { data: debt } = await supabase.from('debts').select('*').eq('id', id).maybeSingle()
    if (!debt) return reply.status(404).send({ error: 'Deuda no encontrada' })
    const owe = debt.direction === 'OWE'

    const { data: tx, error } = await supabase
      .from('transactions')
      .insert({
        amount: value,
        description: owe ? `Cuota ${debt.name}` : `Abono de ${debt.counterparty || debt.name}`,
        // La cuota que pagas es un gasto fijo; lo que te devuelven no es ingreso
        type: owe ? 'FIXED' : 'LOAN_IN',
        category: owe ? 'Deudas' : 'Préstamos',
        card_id: card_id || null,
        debt_id: debt.id,
        ...(date ? { date } : {}),
      })
      .select()
      .single()
    if (error) return reply.status(500).send({ error: error.message })
    await syncCardBalances(null, tx)
    return reply.status(201).send(tx)
  })

  // ─── PRESUPUESTOS POR CATEGORÍA ───────────────────────────────
  app.get('/budgets', async (_req, reply) => {
    const { data, error } = await supabase.from('budgets').select('*').order('category')
    if (error) return reply.status(500).send({ error: error.message })
    return data
  })

  // Crea o actualiza el presupuesto mensual de una categoría
  app.put('/budgets', async (req, reply) => {
    const { category, amount } = req.body as { category?: string; amount?: number }
    if (!category?.trim() || !(Number(amount) > 0)) {
      return reply.status(400).send({ error: 'category y amount (> 0) son requeridos' })
    }
    const { data, error } = await supabase
      .from('budgets')
      .upsert({ category: category.trim(), amount: Number(amount) }, { onConflict: 'category' })
      .select()
      .single()
    if (error) return reply.status(500).send({ error: error.message })
    return data
  })

  app.delete('/budgets/:id', async (req, reply) => {
    const { id } = req.params as { id: string }
    const { error } = await supabase.from('budgets').delete().eq('id', id)
    if (error) return reply.status(500).send({ error: error.message })
    return { success: true }
  })

  // ─── ESTADÍSTICAS MENSUALES ───────────────────────────────────
  app.get('/stats/:year/:month', async (req, reply) => {
    const { year, month } = req.params as { year: string; month: string }
    if (!validMonth(Number(year), Number(month))) return reply.status(400).send({ error: 'Fecha inválida' })
    const { start, end } = monthRange(Number(year), Number(month))

    const { data, error } = await supabase
      .from('transactions')
      .select('*')
      .gte('date', start)
      .lte('date', end)
    if (error) return reply.status(500).send({ error: error.message })
    const { data: cardRows } = await supabase.from('cards').select('id, type')
    const creditIds = new Set((cardRows || []).filter((c) => c.type === 'CREDIT').map((c) => c.id))
    const isCredit = (id: unknown) => !!id && creditIds.has(id as string)

    let income = 0, fixed = 0, variable = 0, savings = 0
    let creditSpent = 0   // gastos/ahorro pagados con tarjeta de crédito (usan cupo, no plata disponible)
    let cardPayments = 0  // "ingresos" registrados en una tarjeta de crédito = pagos a la tarjeta
    let cashAdvances = 0  // transferencias desde una tarjeta de crédito a una cuenta (avances)
    const byCategory: Record<string, number> = {} // solo gastos (fijos + variables)

    for (const t of data || []) {
      const amount = Number(t.amount)
      const onCredit = isCredit(t.card_id)
      // Recibir o prestar plata (y que te la devuelvan) no es ingreso ni gasto
      if (isLoanTx(t.type)) continue
      if (t.type === 'TRANSFER') {
        // Mover plata entre cuentas propias no es ingreso ni gasto. Solo cambia el
        // disponible cuando entra a una tarjeta de crédito (pago) o sale de ella (avance).
        const toCredit = isCredit(t.to_card_id)
        if (toCredit && !onCredit) cardPayments += amount
        if (onCredit && !toCredit) cashAdvances += amount
        continue
      }
      if (t.type === 'INCOME') {
        // Un ingreso en una tarjeta de crédito es un pago que baja la deuda, no plata nueva
        if (onCredit) cardPayments += amount
        else income += amount
        continue
      }
      if (onCredit) creditSpent += amount
      if (t.type === 'SAVINGS') savings += amount
      else {
        if (t.type === 'FIXED') fixed += amount
        else variable += amount
        byCategory[t.category] = (byCategory[t.category] || 0) + amount
      }
    }

    const totalExpenses = fixed + variable
    const pct = (v: number) => (income > 0 ? Math.round((v / income) * 1000) / 10 : 0)

    return {
      income,
      fixed,
      variable,
      savings,
      byCategory,
      total_expenses: totalExpenses,
      credit_spent: creditSpent,
      card_payments: cardPayments,
      // Plata realmente libre: lo que se paga con crédito no sale del disponible
      // (se vuelve deuda); los pagos a la tarjeta sí salen del disponible.
      net_balance: income - (totalExpenses + savings - creditSpent) - cardPayments + cashAdvances,
      savings_rate: pct(savings),
      // Regla 50/30/20: necesidades (fijos) / deseos (variables) / ahorro
      rule_50_30_20: { needs: pct(fixed), wants: pct(variable), savings: pct(savings) },
    }
  })

  // Tendencia de los últimos N meses (ingresos vs gastos vs ahorro)
  app.get('/trend', async (req, reply) => {
    const q = req.query as { months?: string; year?: string; month?: string }
    const months = Math.min(24, Math.max(1, Number(q.months) || 6))
    const now = new Date()
    const endYear = Number(q.year) || now.getFullYear()
    const endMonth = Number(q.month) || now.getMonth() + 1
    if (!validMonth(endYear, endMonth)) return reply.status(400).send({ error: 'Fecha inválida' })

    const buckets: { key: string; year: number; month: number; income: number; expenses: number; savings: number }[] = []
    for (let i = months - 1; i >= 0; i--) {
      const d = new Date(Date.UTC(endYear, endMonth - 1 - i, 1))
      const y = d.getUTCFullYear(), m = d.getUTCMonth() + 1
      buckets.push({ key: `${y}-${pad(m)}`, year: y, month: m, income: 0, expenses: 0, savings: 0 })
    }

    const { data, error } = await supabase
      .from('transactions')
      .select('amount, type, date')
      .gte('date', `${buckets[0].key}-01`)
      .lte('date', monthRange(endYear, endMonth).end)
    if (error) return reply.status(500).send({ error: error.message })

    const byKey = new Map(buckets.map((b) => [b.key, b]))
    for (const t of data || []) {
      const b = byKey.get(String(t.date).slice(0, 7))
      if (!b) continue
      const amount = Number(t.amount)
      // mover plata entre cuentas o por préstamos no es ingreso ni gasto
      if (t.type === 'TRANSFER' || isLoanTx(t.type)) continue
      if (t.type === 'INCOME') b.income += amount
      else if (t.type === 'SAVINGS') b.savings += amount
      else b.expenses += amount
    }
    return buckets
  })
}
