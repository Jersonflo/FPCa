import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { api, formatCOP, toDateKey } from '../lib/api'
import { debtProgress, type Debt, type DebtDirection, type FinanceCard } from '../lib/finance'
import { useSaver } from '../lib/useSaver'
import { Modal, Field, Input, Select, Button, MoneyInput } from './ui'

const accountOption = (c: FinanceCard) => (
  <option key={c.id} value={c.id}>{c.name}{c.type === 'CREDIT' ? ' (crédito)' : ''}</option>
)

// ─── Crear / editar deuda o préstamo ────────────────────────────
export function DebtModal({
  debt, cards, onClose, onSaved,
}: { debt?: Debt | null; cards: FinanceCard[]; onClose: () => void; onSaved: () => void }) {
  const [direction, setDirection] = useState<DebtDirection>(debt?.direction || 'OWE')
  const [name, setName] = useState(debt?.name || '')
  const [counterparty, setCounterparty] = useState(debt?.counterparty || '')
  const [principal, setPrincipal] = useState(debt?.principal ? String(Math.round(debt.principal)) : '')
  const [installments, setInstallments] = useState(debt?.installments ? String(debt.installments) : '')
  const [installment, setInstallment] = useState(debt?.installment_amount ? String(Math.round(debt.installment_amount)) : '')
  const [total, setTotal] = useState(debt?.total_amount ? String(Math.round(debt.total_amount)) : '')
  const [payDay, setPayDay] = useState(debt?.pay_day ? String(debt.pay_day) : '')
  const [startDate, setStartDate] = useState(debt?.start_date?.slice(0, 10) || toDateKey(new Date()))
  const [cardId, setCardId] = useState(debt?.card_id || '')
  const [initialPaid, setInitialPaid] = useState(debt?.initial_paid ? String(Math.round(debt.initial_paid)) : '')
  const [paidCount, setPaidCount] = useState('')
  const [disburse, setDisburse] = useState(false)
  const { saving, run } = useSaver(() => { onSaved(); onClose() })

  const owe = direction === 'OWE'
  const n = Number(installments) || 0
  const cuota = Number(installment) || 0
  // Si no escribe el total, se calcula: cuotas × valor de la cuota, o el monto prestado
  const computedTotal = n && cuota ? n * cuota : Number(principal) || 0
  const finalTotal = Number(total) || computedTotal
  const day = Number(payDay)
  const dayOk = !payDay || (Number.isInteger(day) && day >= 1 && day <= 31)
  const valid = name.trim() && finalTotal > 0 && dayOk
  const interest = Number(principal) > 0 && finalTotal > Number(principal) ? finalTotal - Number(principal) : 0

  const setPaidInstallments = (v: string) => {
    setPaidCount(v)
    const k = Number(v)
    if (k > 0 && cuota) setInitialPaid(String(Math.round(k * cuota)))
  }

  const save = () =>
    run(() => {
      const body: Record<string, unknown> = {
        direction,
        name: name.trim(),
        counterparty: counterparty.trim() || null,
        principal: Number(principal) || 0,
        total_amount: finalTotal,
        installments: n || null,
        installment_amount: cuota || null,
        pay_day: payDay ? day : null,
        start_date: startDate || null,
        card_id: cardId || null,
        initial_paid: Number(initialPaid) || 0,
      }
      if (!debt && disburse && cardId) body.disburse_card_id = cardId
      return debt ? api.put(`/api/finance/debts/${debt.id}`, body) : api.post('/api/finance/debts', body)
    })
  const remove = () => {
    if (debt && confirm(`¿Eliminar "${debt.name}"? Los pagos que ya registraste se conservan en movimientos.`)) {
      run(() => api.del(`/api/finance/debts/${debt.id}`))
    }
  }

  return (
    <Modal
      title={debt ? 'Editar deuda' : 'Nueva deuda o préstamo'}
      onClose={onClose}
      footer={
        <>
          {debt && <Button variant="danger" onClick={remove} className="mr-auto"><Trash2 size={15} /></Button>}
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button onClick={save} disabled={!valid || saving}>{saving ? 'Guardando…' : 'Guardar'}</Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-2">
        {([['OWE', 'Yo debo'], ['OWED', 'Me deben']] as const).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setDirection(k)}
            className={`text-xs py-2 rounded-lg border transition-colors ${
              direction === k ? 'border-[#7fb2ff] bg-[#7fb2ff]/15 text-white' : 'border-gray-700 text-gray-400 hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Nombre">
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={owe ? 'Préstamo libre inversión' : 'Préstamo a Juan'} />
        </Field>
        <Field label={owe ? 'Quién te prestó' : 'A quién le prestaste'}>
          <Input value={counterparty} onChange={(e) => setCounterparty(e.target.value)} placeholder={owe ? 'Banco, persona…' : 'Nombre'} />
        </Field>
        <Field label="Monto prestado"><MoneyInput value={principal} onChange={setPrincipal} /></Field>
        <Field label="Fecha del préstamo"><Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></Field>
        <Field label="Número de cuotas">
          <Input type="number" min={1} inputMode="numeric" value={installments} onChange={(e) => setInstallments(e.target.value)} placeholder="Ej: 12" />
        </Field>
        <Field label="Valor de cada cuota"><MoneyInput value={installment} onChange={setInstallment} /></Field>
        <Field label="Total a pagar" hint={!total && computedTotal ? `Si lo dejas vacío: ${formatCOP(computedTotal)}` : undefined}>
          <MoneyInput value={total} onChange={setTotal} />
        </Field>
        <Field label="Día de pago" hint={!dayOk ? <span className="text-[#ff8fb1]">Entre 1 y 31</span> : undefined}>
          <Input type="number" min={1} max={31} inputMode="numeric" value={payDay} onChange={(e) => setPayDay(e.target.value)} placeholder="Ej: 10" />
        </Field>
      </div>

      {interest > 0 && (
        <p className="text-xs text-gray-400 bg-white/[0.03] border border-gray-800 rounded-xl px-3 py-2">
          {owe ? 'Pagarás' : 'Te pagarán'} <span className="text-gray-100">{formatCOP(interest)}</span> de intereses
          ({Math.round((interest / Number(principal)) * 100)}% sobre lo prestado).
        </p>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Field label={owe ? 'Ya pagaste (antes de hoy)' : 'Ya te pagaron'}>
          <MoneyInput value={initialPaid} onChange={(v) => { setInitialPaid(v); setPaidCount('') }} />
        </Field>
        <Field label="…o cuotas ya pagadas">
          <Input
            type="number"
            min={0}
            inputMode="numeric"
            value={paidCount}
            onChange={(e) => setPaidInstallments(e.target.value)}
            placeholder={cuota ? 'Ej: 3' : 'Pon el valor de la cuota'}
            disabled={!cuota}
          />
        </Field>
      </div>

      <Field label={owe ? 'Las cuotas se pagan desde' : 'Te pagan a'}>
        <Select value={cardId} onChange={(e) => setCardId(e.target.value)}>
          <option value="">— Sin cuenta —</option>
          {cards.map(accountOption)}
        </Select>
      </Field>

      {!debt && cardId && Number(principal) > 0 && (
        <label className="flex items-start gap-2 text-sm text-gray-300">
          <input type="checkbox" checked={disburse} onChange={(e) => setDisburse(e.target.checked)} className="accent-indigo-500 mt-1" />
          <span>
            {owe ? 'Sumar' : 'Descontar'} {formatCOP(Number(principal))} {owe ? 'a' : 'de'} esa cuenta ahora
            <span className="block text-[11px] text-gray-500">
              {owe
                ? 'Márcalo si la plata del préstamo aún no está en el saldo. No cuenta como ingreso.'
                : 'Márcalo si aún no la descontaste del saldo. No cuenta como gasto.'}
            </span>
          </span>
        </label>
      )}
    </Modal>
  )
}

// ─── Pagar cuota / registrar abono ───────────────────────────────
export function DebtPayModal({
  debt, cards, defaultDate, onClose, onSaved,
}: { debt: Debt; cards: FinanceCard[]; defaultDate?: string; onClose: () => void; onSaved: () => void }) {
  const p = debtProgress(debt)
  const owe = debt.direction === 'OWE'
  const suggested = Math.round(Math.min(p.installment || p.remaining, p.remaining) || 0)
  const [amount, setAmount] = useState(suggested ? String(suggested) : '')
  const [cardId, setCardId] = useState(debt.card_id || '')
  const [date, setDate] = useState(defaultDate || toDateKey(new Date()))
  const { saving, run } = useSaver(() => { onSaved(); onClose() })

  const value = Number(amount) || 0
  const card = cards.find((c) => c.id === cardId)
  const save = () => run(() => api.post(`/api/finance/debts/${debt.id}/pay`, { amount: value, card_id: cardId || null, date }))

  return (
    <Modal
      title={owe ? `Pagar cuota · ${debt.name}` : `Abono de ${debt.counterparty || debt.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button onClick={save} disabled={!(value > 0) || saving}>{saving ? 'Guardando…' : owe ? 'Pagar' : 'Registrar'}</Button>
        </>
      }
    >
      <p className="text-xs text-gray-400">
        {owe ? 'Te falta pagar' : 'Te deben'} <span className="text-gray-100">{formatCOP(p.remaining)}</span>
        {debt.installments && p.installmentsPaid !== null && <> · cuota {Math.min(p.installmentsPaid + 1, debt.installments)} de {debt.installments}</>}
      </p>
      <Field label="Monto"><MoneyInput autoFocus value={amount} onChange={setAmount} /></Field>
      {p.remaining > 0 && value !== Math.round(p.remaining) && (
        <button type="button" onClick={() => setAmount(String(Math.round(p.remaining)))} className="text-xs text-indigo-400 hover:text-indigo-300 -mt-2 text-left">
          {owe ? 'Pagar todo' : 'Me pagó todo'} ({formatCOP(p.remaining)})
        </button>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label={owe ? 'Pagar desde' : 'Entró a'}>
          <Select value={cardId} onChange={(e) => setCardId(e.target.value)}>
            <option value="">— Sin cuenta —</option>
            {cards.map(accountOption)}
          </Select>
        </Field>
        <Field label="Fecha"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
      {value > 0 && (
        <div className="text-xs rounded-xl px-3 py-2.5 border border-gray-800 bg-white/[0.03] space-y-1 text-gray-300">
          <p>{owe ? 'Te quedará debiendo' : 'Te quedarán debiendo'} <span className="text-gray-100">{formatCOP(Math.max(0, p.remaining - value))}</span>.</p>
          {card && (
            <p>
              {owe
                ? card.type === 'CREDIT' ? `Se carga a ${card.name} (sube su deuda).` : `Se descuenta de ${card.name}.`
                : card.type === 'CREDIT' ? `Baja la deuda de ${card.name}.` : `Se suma a ${card.name}.`}
            </p>
          )}
          <p className="text-gray-500">{owe ? 'Cuenta como gasto fijo (categoría Deudas).' : 'No cuenta como ingreso: es tu plata que vuelve.'}</p>
        </div>
      )}
    </Modal>
  )
}
