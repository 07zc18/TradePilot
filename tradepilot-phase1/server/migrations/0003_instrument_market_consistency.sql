CREATE TRIGGER trg_instruments_market_consistency_insert
BEFORE INSERT ON instruments
FOR EACH ROW
WHEN NOT (
  (
    NEW.exchange_mic IN ('XNAS', 'XNYS', 'XASE')
    AND NEW.country_code = 'US'
    AND NEW.currency = 'USD'
  )
  OR
  (
    NEW.exchange_mic = 'XKLS'
    AND NEW.country_code = 'MY'
    AND NEW.currency = 'MYR'
  )
)
BEGIN
  SELECT RAISE(
    ABORT,
    'Invalid instrument exchange, country and currency combination'
  );
END;

-- statement-break
CREATE TRIGGER trg_instruments_market_consistency_update
BEFORE UPDATE OF exchange_mic, country_code, currency ON instruments
FOR EACH ROW
WHEN NOT (
  (
    NEW.exchange_mic IN ('XNAS', 'XNYS', 'XASE')
    AND NEW.country_code = 'US'
    AND NEW.currency = 'USD'
  )
  OR
  (
    NEW.exchange_mic = 'XKLS'
    AND NEW.country_code = 'MY'
    AND NEW.currency = 'MYR'
  )
)
BEGIN
  SELECT RAISE(
    ABORT,
    'Invalid instrument exchange, country and currency combination'
  );
END;
