import { useMemo, useState } from 'react'
import { Search, Trash2 } from 'lucide-react'
import { api } from '../lib/api'
import type { FinanceCard, Recurring, RecurringKind } from '../lib/finance'
import { APP_CATALOG, RECURRING_CATEGORIES, type CatalogApp } from '../lib/subscriptions'
import { Modal, Field, Input, Select, Button, MoneyInput } from './ui'
import AppIcon from './AppIcon'
import { useSaver } from '../lib/useSaver'

const KIND_LABEL: Record<RecurringKind, string> = { EXPENSE: 'Gasto mensual', SUBSCRIPTION: 'Suscripción' }

/** Crear o editar un gasto mensual (arriendo, servicios…) o una suscripción (Netflix, iCloud…) */
export function RecurringModal({
  item, kind: initialKind = 'EXPENSE', cards, onClose, onSaved,
}: { item?: Recurring | null; kind?: RecurringKind; cards: FinanceCard[]; onClose: () => void; onSaved: () => void }) {
  const [kind, setKind] = useState<RecurringKind>(item?.kind || initialKind)
  const [name, setName] = useState(item?.name || '')
  const [amount, setAmount] = useState(item?.amount ? String(Math.round(item.amount)) : '')
  const [payDay, setPayDay] = useState(item?.pay_day ? String(item.pay_day) : '')
  const [category, setCategory] = useState(item?.category || '')
  const [cardId, setCardId] = useState(item?.card_id || '')
  const [domain, setDomain] = useState(item?.domain || '')
  const [active, setActive] = useState(item?.active ?? true)
  const [search, setSearch] = useState('')
  const { saving, run } = useSaver(() => { onSaved(); onClose() })

  const isSub = kind === 'SUBSCRIPTION'
  const day = Number(payDay)
  const dayOk = !payDay || (Number.isInteger(day) && day >= 1 && day <= 31)
  const valid = name.trim() && Number(amount) > 0 && dayOk

  // Suscripciones: todo el catálogo. Gastos mensuales: servicios del hogar, salvo que se busque.
  const catalog = useMemo(() => {
    const q = search.trim().toLowerCase()
    const base = isSub ? APP_CATALOG.filter((a) => a.group !== 'Hogar') : APP_CATALOG.filter((a) => a.group === 'Hogar')
    if (!q) return base
    return APP_CATALOG.filter((a) => a.name.toLowerCase().includes(q) || a.domain.includes(q))
  }, [search, isSub])

  const pickApp = (a: CatalogApp) => {
    setName(a.name)
    setDomain(a.domain)
    if (!category) setCategory(isSub ? 'Suscripciones' : a.name === 'Smart Fit' || a.name === 'Bodytech' ? 'Gimnasio' : 'Internet y celular')
  }

  const save = () =>
    run(() => {
      const body = {
        kind, name: name.trim(), amount: Number(amount),
        pay_day: payDay ? day : null,
        category: category.trim() || (isSub ? 'Suscripciones' : 'Servicios'),
        card_id: cardId || null,
        domain: domain.trim() || null,
        active,
      }
      return item ? api.put(`/api/finance/recurring/${item.id}`, body) : api.post('/api/finance/recurring', body)
    })
  const remove = () => {
    if (item && confirm(`¿Eliminar "${item.name}"? Los pagos que ya registraste se conservan.`)) {
      run(() => api.del(`/api/finance/recurring/${item.id}`))
    }
  }

  return (
    <Modal
      title={item ? `Editar ${KIND_LABEL[kind].toLowerCase()}` : isSub ? 'Nueva suscripción' : 'Nuevo gasto mensual'}
      onClose={onClose}
      footer={
        <>
          {item && <Button variant="danger" onClick={remove} className="mr-auto"><Trash2 size={15} /></Button>}
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button onClick={save} disabled={!valid || saving}>{saving ? 'Guardando…' : 'Guardar'}</Button>
        </>
      }
    >
      {!item && (
        <div className="grid grid-cols-2 gap-2">
          {(Object.keys(KIND_LABEL) as RecurringKind[]).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKind(k)}
              className={`text-xs py-2 rounded-lg border transition-colors ${
                kind === k ? 'border-[#7fb2ff] bg-[#7fb2ff]/15 text-white' : 'border-gray-700 text-gray-400 hover:text-white'
              }`}
            >
              {KIND_LABEL[k]}
            </button>
          ))}
        </div>
      )}

      <Field label={isSub ? 'Elige la app' : 'Elige un servicio (opcional)'}>
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar: Netflix, iCloud, Claro…" className="!pl-8" />
        </div>
        <div className={`grid grid-cols-4 sm:grid-cols-5 gap-1.5 mt-2 overflow-y-auto pr-1 ${isSub ? 'max-h-48' : 'max-h-28'}`}>
          {catalog.map((a) => {
            const selected = domain === a.domain && name === a.name
            return (
              <button
                key={a.name}
                type="button"
                onClick={() => pickApp(a)}
                title={a.name}
                className={`flex flex-col items-center gap-1 p-1.5 rounded-xl border transition-colors ${
                  selected ? 'border-[#7fb2ff] bg-[#7fb2ff]/15' : 'border-transparent hover:bg-white/[0.05]'
                }`}
              >
                <AppIcon domain={a.domain} name={a.name} size={34} />
                <span className="text-[10px] text-gray-300 leading-tight text-center line-clamp-2">{a.name}</span>
              </button>
            )
          })}
          {catalog.length === 0 && (
            <p className="col-span-full text-xs text-gray-500 py-2">No está en la lista: escribe el nombre y su sitio web abajo.</p>
          )}
        </div>
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Nombre">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={isSub ? 'Netflix' : 'Arriendo'} />
        </Field>
        <Field label="Monto al mes"><MoneyInput value={amount} onChange={setAmount} /></Field>
        <Field label="Día de pago" hint={!dayOk ? <span className="text-[#ff8fb1]">Entre 1 y 31</span> : 'Del 1 al 31'}>
          <Input type="number" min={1} max={31} inputMode="numeric" value={payDay} onChange={(e) => setPayDay(e.target.value)} placeholder="Ej: 5" />
        </Field>
        <Field label="Se paga con">
          <Select value={cardId} onChange={(e) => setCardId(e.target.value)}>
            <option value="">— Efectivo / otra —</option>
            {cards.map((c) => (
              <option key={c.id} value={c.id}>{c.name}{c.type === 'CREDIT' ? ' (crédito)' : ''}</option>
            ))}
          </Select>
        </Field>
      </div>

      <Field label="Categoría">
        <Input list="recurring-cats" value={category} onChange={(e) => setCategory(e.target.value)} placeholder={isSub ? 'Suscripciones' : 'Servicios'} />
        <datalist id="recurring-cats">
          {['Suscripciones', ...RECURRING_CATEGORIES].map((c) => <option key={c} value={c} />)}
        </datalist>
      </Field>

      <Field label="Sitio web (para el icono)">
        <div className="flex items-center gap-2">
          <AppIcon domain={domain.trim() || null} name={name || '?'} size={34} />
          <Input value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="netflix.com" />
        </div>
      </Field>

      {item && (
        <label className="flex items-center gap-2 text-sm text-gray-300">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="accent-indigo-500" />
          {isSub ? 'Suscripción activa' : 'Lo sigo pagando cada mes'}
        </label>
      )}
    </Modal>
  )
}
