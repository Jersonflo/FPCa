-- ============================================================
-- Migración 2026-12-02 — Deudas y préstamos + pago mínimo de tarjetas
-- Ejecutar en Supabase → SQL Editor (es seguro repetirla).
--
-- debts: préstamos que debes (OWE) o que te deben (OWED), con cuotas.
-- transactions.debt_id: enlaza el desembolso y cada cuota/abono con su deuda.
-- Tipos nuevos de movimiento (no cuentan como ingreso ni gasto):
--   LOAN_IN  → entra plata por un préstamo (te prestan, o te devuelven)
--   LOAN_OUT → sale plata por un préstamo (prestas a alguien)
-- cards.min_payment / payment_day: pago mínimo y fecha límite de la tarjeta.
-- ============================================================

CREATE TABLE IF NOT EXISTS debts (
  id                 UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name               TEXT NOT NULL,                         -- "Préstamo libre inversión"
  counterparty       TEXT,                                  -- banco o persona
  direction          TEXT NOT NULL DEFAULT 'OWE'
                     CHECK (direction IN ('OWE', 'OWED')),  -- OWE: yo debo · OWED: me deben
  principal          NUMERIC(14,2) NOT NULL DEFAULT 0,      -- plata prestada
  total_amount       NUMERIC(14,2) NOT NULL DEFAULT 0,      -- total a pagar (con intereses)
  installments       SMALLINT,                              -- número de cuotas
  installment_amount NUMERIC(14,2),                         -- valor de cada cuota
  pay_day            SMALLINT CHECK (pay_day BETWEEN 1 AND 31),
  start_date         DATE DEFAULT CURRENT_DATE,
  card_id            UUID REFERENCES cards(id) ON DELETE SET NULL, -- cuenta con la que se paga / recibe
  initial_paid       NUMERIC(14,2) NOT NULL DEFAULT 0,      -- lo pagado antes de registrarla aquí
  notes              TEXT,
  created_at         TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE debts ENABLE ROW LEVEL SECURITY;

ALTER TABLE transactions
  ADD COLUMN IF NOT EXISTS debt_id UUID REFERENCES debts(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_transactions_debt ON transactions(debt_id);

-- Permitir los tipos LOAN_IN / LOAN_OUT
DO $$
DECLARE c RECORD;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.transactions'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%type%'
  LOOP
    EXECUTE format('ALTER TABLE transactions DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE transactions
  ADD CONSTRAINT transactions_type_check
  CHECK (type IN ('INCOME', 'FIXED', 'VARIABLE', 'SAVINGS', 'TRANSFER', 'LOAN_IN', 'LOAN_OUT'));

-- Pago mínimo y fecha límite de las tarjetas de crédito
ALTER TABLE cards ADD COLUMN IF NOT EXISTS min_payment NUMERIC(14,2);
ALTER TABLE cards ADD COLUMN IF NOT EXISTS payment_day SMALLINT CHECK (payment_day BETWEEN 1 AND 31);
