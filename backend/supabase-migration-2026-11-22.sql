-- ============================================================
-- Migración 2026-11-22 — Gastos mensuales y suscripciones
-- Ejecutar en Supabase → SQL Editor (es seguro repetirla).
--
-- recurring_expenses: lo que pagas cada mes (arriendo, servicios…)
-- y tus suscripciones (Netflix, iCloud, Claude…), con el día de pago.
-- transactions.recurring_id: enlaza un pago con su gasto mensual,
-- así se sabe qué ya pagaste este mes.
-- ============================================================

CREATE TABLE IF NOT EXISTS recurring_expenses (
  id          UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name        TEXT NOT NULL,
  kind        TEXT NOT NULL DEFAULT 'EXPENSE'
              CHECK (kind IN ('EXPENSE', 'SUBSCRIPTION')),
  amount      NUMERIC(14,2) NOT NULL DEFAULT 0,
  category    TEXT NOT NULL DEFAULT 'Servicios',
  pay_day     SMALLINT CHECK (pay_day BETWEEN 1 AND 31),   -- día del mes en que se paga
  card_id     UUID REFERENCES cards(id) ON DELETE SET NULL, -- cuenta con la que se paga normalmente
  domain      TEXT,                                         -- sitio de la app, para su icono
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE recurring_expenses ENABLE ROW LEVEL SECURITY;

ALTER TABLE transactions
  ADD COLUMN IF NOT EXISTS recurring_id UUID REFERENCES recurring_expenses(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_transactions_recurring ON transactions(recurring_id);
