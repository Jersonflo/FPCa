import { useState } from 'react'
import { Check, Trash2 } from 'lucide-react'
import { api, toDateKey, formatCOP } from '../lib/api'
import {
  CASH_BANK, CATEGORY_SUGGESTIONS, TX_TYPES, accountKind, isCash, isLoanType, monthsUntil,
  type AccountKind, type FinanceCard, type Goal, type Recurring, type Transaction, type TxType,
} from '../lib/finance'
import { Modal, Field, Input, Select, Button, MoneyInput } from './ui'
import AppIcon from './AppIcon'
import { useSaver } from '../lib/useSaver'

// ─── Transacción ─────────────────────────────────────────────────
export function TransactionModal({
  tx, cards, recurring = [], preset, defaultDate, onClose, onSaved,
}: {
  tx?: Transaction | null
  cards: FinanceCard[]
  /** Gastos mensuales y suscripciones para escoger al registrar un gasto fijo */
  recurring?: Recurring[]
  /** Abre el formulario ya lleno para pagar este gasto mensual / suscripción */
  preset?: Recurring | null
  defaultDate?: string
  onClose: () => void
  onSaved: () => void
}) {
  const [type, setType] = useState<TxType>(tx?.type || (preset ? 'FIXED' : 'VARIABLE'))
  const [amount, setAmount] = useState(tx ? String(Math.round(tx.amount)) : preset?.amount ? String(Math.round(preset.amount)) : '')
  const [description, setDescription] = useState(tx?.description || preset?.name || '')
  const [category, setCategory] = useState(tx?.category || preset?.category || '')
  const [date, setDate] = useState(tx?.date?.slice(0, 10) || defaultDate || toDateKey(new Date()))
  const [cardId, setCardId] = useState(tx?.card_id || preset?.card_id || '')
  const [toCardId, setToCardId] = useState(tx?.to_card_id || '')
  const [recurringId, setRecurringId] = useState(tx?.recurring_id || preset?.id || '')
  const { saving, run } = useSaver(() => { onSaved(); onClose() })

  const activeRecurring = recurring.filter((r) => r.active || r.id === recurringId)
  const pickRecurring = (r: Recurring) => {
    if (recurringId === r.id) {
      setRecurringId('')
      return
    }
    setRecurringId(r.id)
    setDescription(r.name)
    setCategory(r.category)
    if (r.amount) setAmount(String(Math.round(r.amount)))
    if (r.card_id) setCardId(r.card_id)
  }
  const changeType = (t: TxType) => {
    setType(t)
    if (t !== 'FIXED') setRecurringId('')
  }

  const isTransfer = type === 'TRANSFER'
  const fromCard = cards.find((c) => c.id === cardId)
  const toCard = cards.find((c) => c.id === toCardId)
  // En transferencias la descripción y la categoría son opcionales: se rellenan solas
  const finalDescription = description.trim() || (isTransfer && fromCard && toCard ? `Transferencia de ${fromCard.name} a ${toCard.name}` : '')
  const finalCategory = category.trim() || (isTransfer ? 'Transferencia' : '')
  const transferOk = !isTransfer || (!!cardId && !!toCardId && cardId !== toCardId)
  const valid = Number(amount) > 0 && finalDescription && finalCategory && transferOk

  const save = () =>
    run(() => {
      const body: Record<string, unknown> = {
        type, amount: Number(amount), description: finalDescription, category: finalCategory, date, card_id: cardId || null,
      }
      // to_card_id solo se envía cuando aplica (transferencia, o una que deja de serlo)
      if (isTransfer || tx?.type === 'TRANSFER') body.to_card_id = isTransfer ? toCardId : null
      // Igual con el gasto mensual enlazado
      if (recurringId || tx?.recurring_id) body.recurring_id = type === 'FIXED' ? recurringId || null : null
      return tx ? api.put(`/api/finance/transactions/${tx.id}`, body) : api.post('/api/finance/transactions', body)
    })
  const remove = () => {
    if (tx && confirm('¿Eliminar esta transacción?')) run(() => api.del(`/api/finance/transactions/${tx.id}`))
  }

  return (
    <Modal
      title={tx ? 'Editar movimiento' : 'Registrar movimiento'}
      onClose={onClose}
      footer={
        <>
          {tx && <Button variant="danger" onClick={remove} className="mr-auto"><Trash2 size={15} /></Button>}
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button onClick={save} disabled={!valid || saving}>{saving ? 'Guardando…' : 'Guardar'}</Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-2">
        {(Object.keys(TX_TYPES) as TxType[]).filter((t) => !isLoanType(t) || t === tx?.type).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => changeType(t)}
            className={`text-xs py-2 px-2 rounded-lg border transition-colors ${t === 'TRANSFER' ? 'col-span-2' : ''} ${
              type === t ? 'text-white' : 'border-gray-700 text-gray-400 hover:text-white'
            }`}
            style={type === t ? { borderColor: TX_TYPES[t].color, background: TX_TYPES[t].color + '20' } : {}}
          >
            {TX_TYPES[t].label}
          </button>
        ))}
      </div>
      {type === 'FIXED' && activeRecurring.length > 0 && (
        <Field label="¿Cuál pagaste? (opcional)">
          <div className="max-h-44 overflow-y-auto space-y-2 pr-1">
            {(['EXPENSE', 'SUBSCRIPTION'] as const).map((kind) => {
              const items = activeRecurring.filter((r) => r.kind === kind)
              if (!items.length) return null
              return (
                <div key={kind}>
                  <p className="text-[10px] uppercase tracking-wider text-gray-500 mb-1">{kind === 'EXPENSE' ? 'Gastos mensuales' : 'Suscripciones'}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {items.map((r) => {
                      const selected = recurringId === r.id
                      const paid = (r.payments?.length || 0) > 0 && r.id !== tx?.recurring_id
                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => pickRecurring(r)}
                          className={`flex items-center gap-1.5 text-xs pl-1 pr-2.5 py-1 rounded-full border transition-colors ${
                            selected ? 'border-[#7fb2ff] bg-[#7fb2ff]/15 text-white' : 'border-gray-700 text-gray-300 hover:text-white hover:border-gray-600'
                          }`}
                        >
                          <AppIcon domain={r.domain} name={r.name} size={20} />
                          <span>{r.name}</span>
                          {r.amount > 0 && <span className="text-gray-500">{formatCOP(r.amount)}</span>}
                          {paid && <Check size={12} className="text-[#98ffe8]" aria-label="Ya pagado este mes" />}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
          {recurringId && (
            <p className="text-[11px] text-gray-500 mt-1.5">Queda marcado como pagado en el mes de la fecha que elijas.</p>
          )}
        </Field>
      )}
      <Field label="Monto (COP)"><MoneyInput autoFocus value={amount} onChange={setAmount} /></Field>
      <Field label="Descripción">
        <Input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={isTransfer ? (fromCard && toCard ? `Transferencia de ${fromCard.name} a ${toCard.name}` : 'Opcional') : 'Ej: Almuerzo, pago arriendo…'}
        />
      </Field>
      <Field label="Categoría">
        <Input list="tx-categories" value={category} onChange={(e) => setCategory(e.target.value)} placeholder={isTransfer ? 'Transferencia' : 'Escribe o elige'} />
        <datalist id="tx-categories">
          {CATEGORY_SUGGESTIONS[type].map((c) => <option key={c} value={c} />)}
        </datalist>
        <div className="flex flex-wrap gap-1 mt-2">
          {CATEGORY_SUGGESTIONS[type].slice(0, 6).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCategory(c)}
              className={`text-[11px] px-2 py-0.5 rounded-full ${category === c ? 'bg-indigo-600 text-white' : 'bg-gray-800 text-gray-400 hover:text-white'}`}
            >
              {c}
            </button>
          ))}
        </div>
      </Field>
      {isTransfer ? (
        <>
          <Field label="Fecha"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Desde (sale la plata)">
              <Select
                value={cardId}
                onChange={(e) => {
                  setCardId(e.target.value)
                  if (e.target.value === toCardId) setToCardId('')
                }}
              >
                <option value="">— Elige cuenta —</option>
                {cards.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}{c.type === 'CREDIT' ? ' (crédito)' : ''}</option>
                ))}
              </Select>
            </Field>
            <Field label="Hacia (entra la plata)">
              <Select value={toCardId} onChange={(e) => setToCardId(e.target.value)}>
                <option value="">— Elige cuenta —</option>
                {cards.filter((c) => c.id !== cardId).map((c) => (
                  <option key={c.id} value={c.id}>{c.name}{c.type === 'CREDIT' ? ' (crédito)' : ''}</option>
                ))}
              </Select>
            </Field>
          </div>
          {cards.length < 2 && (
            <p className="text-xs text-gray-400">Necesitas al menos dos cuentas para transferir.</p>
          )}
          {fromCard && toCard && fromCard.id !== toCard.id && (
            <p className="text-xs rounded-xl px-3 py-2 border text-[#d9cbff] bg-[#c4a8ff]/10 border-[#c4a8ff]/20">
              {fromCard.type === 'CREDIT' ? `Sube la deuda de ${fromCard.name} (avance)` : `Sale del saldo de ${fromCard.name}`}
              {' y '}
              {toCard.type === 'CREDIT' ? `baja la deuda de ${toCard.name}.` : `entra al saldo de ${toCard.name}.`}
              {' '}No cuenta como ingreso ni como gasto.
            </p>
          )}
        </>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Fecha"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Cuenta / tarjeta">
            <Select value={cardId} onChange={(e) => setCardId(e.target.value)}>
              <option value="">— Sin cuenta —</option>
              {cards.map((c) => (
                <option key={c.id} value={c.id}>{c.name}{c.type === 'CREDIT' ? ' (crédito)' : ''}</option>
              ))}
            </Select>
          </Field>
        </div>
      )}
      {!isTransfer && (() => {
        const card = cards.find((c) => c.id === cardId)
        if (!card) return null
        const credit = card.type === 'CREDIT'
        const msg = credit
          ? type === 'INCOME' || type === 'LOAN_IN'
            ? 'Se registra como pago a la tarjeta: baja la deuda y sale de tu disponible.'
            : 'Usa cupo de la tarjeta: se suma a su deuda y no sale de tu disponible.'
          : type === 'INCOME' || type === 'LOAN_IN'
            ? 'Se suma al saldo de esta cuenta.'
            : 'Se descuenta del saldo de esta cuenta y de tu disponible.'
        return (
          <p className={`text-xs rounded-xl px-3 py-2 border ${credit ? 'text-[#c3caf8] bg-[#9aa5f0]/10 border-[#9aa5f0]/20' : 'text-gray-400 bg-white/[0.03] border-gray-800'}`}>
            {msg}
          </p>
        )
      })()}
    </Modal>
  )
}

// ─── Tarjeta / cuenta ────────────────────────────────────────────
export function CardModal({
  card, initialKind = 'DEBIT', onClose, onSaved,
}: { card?: FinanceCard | null; initialKind?: AccountKind; onClose: () => void; onSaved: () => void }) {
  const cash = initialKind === 'CASH' && !card
  const [name, setName] = useState(card?.name || (cash ? 'Efectivo' : ''))
  const [bank, setBank] = useState(card && !isCash(card) ? card.bank : '')
  const [lastFour, setLastFour] = useState(card?.last_four || '')
  const [type, setType] = useState<AccountKind>(card ? accountKind(card) : initialKind)
  const [balance, setBalance] = useState(card ? String(Math.round(card.balance || 0)) : '')
  const [limit, setLimit] = useState(card?.credit_limit ? String(Math.round(card.credit_limit)) : '')
  const [minPayment, setMinPayment] = useState(card?.min_payment ? String(Math.round(card.min_payment)) : '')
  const [paymentDay, setPaymentDay] = useState(card?.payment_day ? String(card.payment_day) : '')
  const [color, setColor] = useState(card?.color || (cash ? '#98ffe8' : '#6366f1'))
  const { saving, run } = useSaver(() => { onSaved(); onClose() })

  const isCashKind = type === 'CASH'
  const save = () =>
    run(() => {
      // El efectivo se guarda como una cuenta de débito con banco "Efectivo":
      // así suma al Disponible y funciona en pagos y transferencias igual que una cuenta.
      const body: Record<string, unknown> = {
        name,
        bank: isCashKind ? CASH_BANK : bank,
        last_four: isCashKind ? '' : lastFour,
        type: type === 'CREDIT' ? 'CREDIT' : 'DEBIT',
        color,
        balance: Number(balance) || 0,
        credit_limit: type === 'CREDIT' ? Number(limit) || null : null,
      }
      // Pago mínimo y fecha límite: solo tarjetas de crédito
      if (type === 'CREDIT') {
        body.min_payment = Number(minPayment) || null
        const d = Number(paymentDay)
        body.payment_day = Number.isInteger(d) && d >= 1 && d <= 31 ? d : null
      }
      return card ? api.put(`/api/finance/cards/${card.id}`, body) : api.post('/api/finance/cards', body)
    })
  const remove = () => {
    if (card && confirm(`¿Eliminar "${card.name}"? Las transacciones se conservan.`)) run(() => api.del(`/api/finance/cards/${card.id}`))
  }

  return (
    <Modal
      title={card ? 'Editar cuenta' : 'Nueva cuenta o tarjeta'}
      onClose={onClose}
      footer={
        <>
          {card && <Button variant="danger" onClick={remove} className="mr-auto"><Trash2 size={15} /></Button>}
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button onClick={save} disabled={!name.trim() || (!isCashKind && !bank.trim()) || saving}>Guardar</Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Tipo">
          <Select
            value={type}
            onChange={(e) => {
              const k = e.target.value as AccountKind
              setType(k)
              if (k === 'CASH' && !name.trim()) setName('Efectivo')
            }}
          >
            <option value="DEBIT">Débito / ahorros</option>
            <option value="CREDIT">Crédito</option>
            <option value="CASH">Efectivo</option>
          </Select>
        </Field>
        <Field label="Nombre">
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={isCashKind ? 'Efectivo, billetera…' : 'Nómina, Nu…'} />
        </Field>
        {!isCashKind && (
          <>
            <Field label="Banco"><Input value={bank} onChange={(e) => setBank(e.target.value)} placeholder="Bancolombia" /></Field>
            <Field label="Últimos 4 (opcional)">
              <Input maxLength={4} inputMode="numeric" value={lastFour} onChange={(e) => setLastFour(e.target.value.replace(/\D/g, ''))} />
            </Field>
          </>
        )}
        <Field label={type === 'CREDIT' ? 'Deuda actual' : isCashKind ? 'Efectivo que tienes' : 'Saldo actual'}>
          <MoneyInput value={balance} onChange={setBalance} />
        </Field>
        {type === 'CREDIT' && (
          <>
            <Field label="Cupo total"><MoneyInput value={limit} onChange={setLimit} /></Field>
            <Field label="Pago mínimo del mes" hint="Lo dice tu extracto">
              <MoneyInput value={minPayment} onChange={setMinPayment} />
            </Field>
            <Field label="Día límite de pago">
              <Input type="number" min={1} max={31} inputMode="numeric" value={paymentDay} onChange={(e) => setPaymentDay(e.target.value)} placeholder="Ej: 15" />
            </Field>
          </>
        )}
      </div>
      <Field label="Color">
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-9 w-16 bg-transparent cursor-pointer" />
      </Field>
    </Modal>
  )
}

// ─── Meta de ahorro ──────────────────────────────────────────────
export function GoalModal({
  goal, suggestedEmergency, onClose, onSaved,
}: { goal?: Goal | null; suggestedEmergency?: number; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(goal?.name || '')
  const [target, setTarget] = useState(goal ? String(Math.round(goal.target)) : '')
  const [current, setCurrent] = useState(goal ? String(Math.round(goal.current || 0)) : '')
  const [deadline, setDeadline] = useState(goal?.deadline?.slice(0, 10) || '')
  const [color, setColor] = useState(goal?.color || '#10b981')
  const { saving, run } = useSaver(() => { onSaved(); onClose() })

  const save = () =>
    run(() => {
      const body = { name, target: Number(target), current: Number(current) || 0, deadline: deadline || null, color }
      return goal ? api.put(`/api/finance/goals/${goal.id}`, body) : api.post('/api/finance/goals', body)
    })
  const remove = () => {
    if (goal && confirm(`¿Eliminar la meta "${goal.name}"?`)) run(() => api.del(`/api/finance/goals/${goal.id}`))
  }

  const missing = Math.max(0, Number(target) - (Number(current) || 0))
  const perMonth = deadline && missing > 0 ? missing / monthsUntil(deadline) : 0

  return (
    <Modal
      title={goal ? 'Editar meta' : 'Nueva meta de ahorro'}
      onClose={onClose}
      footer={
        <>
          {goal && <Button variant="danger" onClick={remove} className="mr-auto"><Trash2 size={15} /></Button>}
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button onClick={save} disabled={!name.trim() || !(Number(target) > 0) || saving}>Guardar</Button>
        </>
      }
    >
      <Field label="Nombre"><Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Fondo de emergencia, viaje, portátil…" /></Field>
      {!goal && suggestedEmergency ? (
        <button
          type="button"
          onClick={() => { setName('Fondo de emergencia'); setTarget(String(Math.round(suggestedEmergency))) }}
          className="text-xs text-indigo-400 hover:text-indigo-300 text-left"
        >
          💡 Sugerencia: fondo de emergencia de {formatCOP(suggestedEmergency)} (6 meses de tus gastos promedio)
        </button>
      ) : null}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Meta (COP)"><MoneyInput value={target} onChange={setTarget} /></Field>
        <Field label="Ya tengo"><MoneyInput value={current} onChange={setCurrent} /></Field>
        <Field label="Fecha límite (opcional)"><Input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} /></Field>
        <Field label="Color"><input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-9 w-16 bg-transparent cursor-pointer" /></Field>
      </div>
      {perMonth > 0 && (
        <p className="text-xs text-gray-400 bg-gray-800 rounded-lg px-3 py-2">
          Necesitas ahorrar <span className="text-white font-medium">{formatCOP(perMonth)}</span> al mes para lograrlo a tiempo.
        </p>
      )}
    </Modal>
  )
}

// ─── Aportar a meta ──────────────────────────────────────────────
export function ContributeModal({ goal, cards, onClose, onSaved }: { goal: Goal; cards: FinanceCard[]; onClose: () => void; onSaved: () => void }) {
  const [amount, setAmount] = useState('')
  const [withdraw, setWithdraw] = useState(false)
  const [record, setRecord] = useState(true)
  const [cardId, setCardId] = useState('')
  const { saving, run } = useSaver(() => { onSaved(); onClose() })

  const save = () =>
    run(() =>
      api.post(`/api/finance/goals/${goal.id}/contribute`, {
        amount: (withdraw ? -1 : 1) * Number(amount),
        record: !withdraw && record,
        card_id: cardId || null,
      })
    )

  return (
    <Modal
      title={`${withdraw ? 'Retirar de' : 'Aportar a'} "${goal.name}"`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button onClick={save} disabled={!(Number(amount) > 0) || saving}>{withdraw ? 'Retirar' : 'Aportar'}</Button>
        </>
      }
    >
      <p className="text-xs text-gray-400">Llevas {formatCOP(goal.current)} de {formatCOP(goal.target)}</p>
      <Field label="Monto"><MoneyInput autoFocus value={amount} onChange={setAmount} /></Field>
      <label className="flex items-center gap-2 text-sm text-gray-300">
        <input type="checkbox" checked={withdraw} onChange={(e) => setWithdraw(e.target.checked)} className="accent-indigo-500" />
        Es un retiro (saqué plata de esta meta)
      </label>
      {!withdraw && (
        <>
          <label className="flex items-center gap-2 text-sm text-gray-300">
            <input type="checkbox" checked={record} onChange={(e) => setRecord(e.target.checked)} className="accent-indigo-500" />
            Registrarlo también como ahorro de este mes
          </label>
          {record && cards.length > 0 && (
            <Field label="Desde la cuenta">
              <Select value={cardId} onChange={(e) => setCardId(e.target.value)}>
                <option value="">— Ninguna —</option>
                {cards.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
          )}
        </>
      )}
    </Modal>
  )
}

// ─── Pagar tarjeta de crédito ────────────────────────────────────
export function PayCardModal({
  card, cards, defaultAmount, onClose, onSaved,
}: { card: FinanceCard; cards: FinanceCard[]; /** Monto sugerido (ej. el pago mínimo); por defecto, toda la deuda */ defaultAmount?: number; onClose: () => void; onSaved: () => void }) {
  const debt = Math.max(0, Math.round(Number(card.balance || 0)))
  const minPay = Math.min(debt, Math.round(Number(card.min_payment || 0)))
  const debitCards = cards.filter((c) => c.type === 'DEBIT')
  const [amount, setAmount] = useState(defaultAmount ? String(Math.round(defaultAmount)) : debt ? String(debt) : '')
  const [fromId, setFromId] = useState(debitCards[0]?.id || '')
  const [date, setDate] = useState(toDateKey(new Date()))
  const { saving, run } = useSaver(() => { onSaved(); onClose() })

  const value = Number(amount) || 0
  const from = debitCards.find((c) => c.id === fromId)
  const save = () =>
    run(() => api.post(`/api/finance/cards/${card.id}/pay`, { amount: value, from_card_id: fromId || null, date }))

  return (
    <Modal
      title={`Pagar ${card.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button onClick={save} disabled={!(value > 0) || saving}>{saving ? 'Pagando…' : 'Pagar'}</Button>
        </>
      }
    >
      <p className="text-xs text-gray-400">
        Deuda actual: <span className="text-[#ff8fb1]">{formatCOP(debt)}</span>
        {minPay > 0 && <> · pago mínimo: <span className="text-gray-200">{formatCOP(minPay)}</span></>}
      </p>
      <Field label="Monto a pagar">
        <MoneyInput autoFocus value={amount} onChange={setAmount} />
      </Field>
      <div className="flex flex-wrap gap-x-4 gap-y-1 -mt-2">
        {minPay > 0 && value !== minPay && (
          <button type="button" onClick={() => setAmount(String(minPay))} className="text-xs text-indigo-400 hover:text-indigo-300">
            Pagar el mínimo ({formatCOP(minPay)})
          </button>
        )}
        {debt > 0 && value !== debt && (
          <button type="button" onClick={() => setAmount(String(debt))} className="text-xs text-indigo-400 hover:text-indigo-300">
            Pagar el total ({formatCOP(debt)})
          </button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Pagar desde">
          <Select value={fromId} onChange={(e) => setFromId(e.target.value)}>
            {debitCards.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            <option value="">— Sin cuenta —</option>
          </Select>
        </Field>
        <Field label="Fecha"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
      {value > 0 && (
        <div className="text-xs rounded-xl px-3 py-2.5 border border-gray-800 bg-white/[0.03] space-y-1 text-gray-300">
          <p>La deuda de {card.name} queda en <span className="text-gray-100">{formatCOP(Math.max(0, debt - value))}</span>.</p>
          {from && <p>Se descuenta de {from.name}: queda en <span className="text-gray-100">{formatCOP(Number(from.balance || 0) - value)}</span>.</p>}
          <p className="text-gray-500">Sale de tu disponible, pero no cuenta como gasto (las compras ya se contaron).</p>
        </div>
      )}
    </Modal>
  )
}
