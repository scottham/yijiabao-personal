-- For an empty, dedicated database. Prices are 1/10000 CNY, amounts in fen.
CREATE TABLE IF NOT EXISTS dataset_state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  data_version bigint NOT NULL DEFAULT 0,
  archive_hash text,
  verified_on date,
  imported_at timestamptz
);
INSERT INTO dataset_state DEFAULT VALUES ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS instruments (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code text UNIQUE NOT NULL CHECK (code ~ '^[0-9]{6}$'),
  profile jsonb NOT NULL CHECK (profile->>'code'=code)
);
CREATE TABLE IF NOT EXISTS source_batches (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source text NOT NULL, sha256 text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(source, sha256)
);
CREATE TABLE IF NOT EXISTS bars_1m (
  instrument_id integer REFERENCES instruments, trade_date date,
  volume bigint NOT NULL CHECK (volume>0), source_id bigint NOT NULL REFERENCES source_batches,
  open integer NOT NULL, high integer NOT NULL, low integer NOT NULL, close integer NOT NULL,
  iopv integer CHECK (iopv>0), minute smallint CHECK (minute BETWEEN 570 AND 690 OR minute BETWEEN 780 AND 900),
  PRIMARY KEY(instrument_id,trade_date,minute),
  CHECK (low>0 AND low<=least(open,close) AND high>=greatest(open,close))
);
CREATE TABLE IF NOT EXISTS bars_1d (
  instrument_id integer REFERENCES instruments, trade_date date,
  volume bigint NOT NULL CHECK (volume>0), source_id bigint NOT NULL REFERENCES source_batches,
  open integer NOT NULL, high integer NOT NULL, low integer NOT NULL, close integer NOT NULL,
  iopv integer CHECK (iopv>0), amount bigint CHECK (amount>0),
  PRIMARY KEY(instrument_id,trade_date),
  CHECK (low>0 AND low<=least(open,close) AND high>=greatest(open,close))
);
CREATE TABLE IF NOT EXISTS navs (
  instrument_id integer REFERENCES instruments, nav_date date,
  nav integer NOT NULL CHECK (nav>0), matched_close integer NOT NULL CHECK (matched_close>0),
  status text NOT NULL CHECK (status IN ('imported','pending_review','verified','rejected')),
  evidence text NOT NULL, source_id bigint NOT NULL REFERENCES source_batches,
  PRIMARY KEY(instrument_id,nav_date)
);
CREATE TABLE IF NOT EXISTS revisions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  relation_name text NOT NULL, previous_value jsonb NOT NULL, next_value jsonb NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE OR REPLACE FUNCTION record_market_correction() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO revisions(relation_name,previous_value,next_value)
  VALUES(TG_TABLE_NAME,to_jsonb(OLD),to_jsonb(NEW));
  RETURN NEW;
END $$;
DO $$
DECLARE tab text;
BEGIN
  FOREACH tab IN ARRAY ARRAY['bars_1d','bars_1m','navs'] LOOP
    EXECUTE format('CREATE OR REPLACE TRIGGER correction AFTER UPDATE ON %I FOR EACH ROW WHEN (OLD.* IS DISTINCT FROM NEW.*) EXECUTE FUNCTION record_market_correction()', tab);
  END LOOP;
END $$;
CREATE OR REPLACE VIEW v_daily_fields AS
SELECT b.*, CASE WHEN n.matched_close=b.close AND n.status<>'rejected' THEN n.nav END AS nav,
  CASE WHEN n.nav IS NULL THEN 'missing'
       WHEN n.matched_close<>b.close THEN 'unmatched' ELSE n.status END AS nav_status
FROM bars_1d b LEFT JOIN navs n ON n.instrument_id=b.instrument_id AND n.nav_date=b.trade_date;
