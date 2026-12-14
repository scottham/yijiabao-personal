-- Run as the YJB database owner, within a transaction, after loading instruments.
SELECT pg_advisory_xact_lock(76004511);

-- navSource controls new requests. Historical links and navs.evidence describe actual observations.
WITH changed AS (
  UPDATE instruments SET profile = profile || jsonb_build_object(
      'legacyNavSource', coalesce(profile->'legacyNavSource',profile->'navSource'),
      'navProvider','csrc_eid',
      'navSource','https://eid.csrc.gov.cn/fund/disclose/getPublicFundJZInfoMore.do',
      'navDisclosurePage','http://eid.csrc.gov.cn/fund/disclose/index.html',
      'navPendingCount',(SELECT count(*) FROM navs WHERE instrument_id=instruments.id AND status='pending_review'))
  WHERE profile->>'navProvider' IS DISTINCT FROM 'csrc_eid'
  RETURNING id
)
UPDATE dataset_state SET data_version=data_version+1 WHERE EXISTS(SELECT FROM changed);

-- Retain disclosures even when no closing price is available or an old value conflicts.
CREATE TABLE IF NOT EXISTS csrc_nav_observations (
  instrument_id integer NOT NULL REFERENCES instruments,
  nav_date date NOT NULL,
  nav integer NOT NULL CHECK(nav>0),
  source_id bigint NOT NULL REFERENCES source_batches,
  PRIMARY KEY (instrument_id,nav_date,source_id)
);
CREATE OR REPLACE VIEW csrc_nav_targets AS
SELECT i.code, i.profile->>'navSource' AS endpoint, min(b.trade_date) AS first_day,
       max(b.trade_date) AS last_day
FROM instruments i JOIN bars_1d b ON b.instrument_id=i.id
WHERE i.profile->>'navProvider'='csrc_eid'
GROUP BY i.id;

CREATE OR REPLACE FUNCTION accept_csrc_nav(p_code text, p_from date, p_to date,
                                          p_hash text, p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  inst integer;
  batch bigint;
  endpoint text;
  page text;
  inserted integer;
  conflicts integer;
  missing integer;
  links jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(76004511);
  SELECT id,profile->>'navSource',profile->>'navDisclosurePage' INTO STRICT inst,endpoint,page
  FROM instruments WHERE code=p_code AND profile->>'navProvider'='csrc_eid' FOR UPDATE;
  IF p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$' OR p_from IS NULL OR p_to IS NULL
     OR p_from>p_to OR p_to>(now() AT TIME ZONE 'Asia/Shanghai')::date
     OR p_rows IS NULL OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 500
     OR EXISTS (SELECT FROM jsonb_to_recordset(p_rows) r(code text,day date,nav integer)
                WHERE r.code IS DISTINCT FROM p_code OR day IS NULL OR day NOT BETWEEN p_from AND p_to
                   OR nav IS NULL OR nav<=0)
     OR (SELECT count(DISTINCT day) FROM jsonb_to_recordset(p_rows) r(day date))<>jsonb_array_length(p_rows)
  THEN RAISE EXCEPTION 'Invalid CSRC NAV batch'; END IF;

  INSERT INTO source_batches(source,sha256) VALUES(endpoint,p_hash)
  ON CONFLICT DO NOTHING;
  SELECT id INTO STRICT batch FROM source_batches WHERE source=endpoint AND sha256=p_hash;
  INSERT INTO csrc_nav_observations(instrument_id,nav_date,nav,source_id)
    SELECT inst,day,nav,batch FROM jsonb_to_recordset(p_rows) r(day date,nav integer)
    ON CONFLICT DO NOTHING;

  -- Only match the same valuation day. Never silently replace a conflicting NAV or closing price.
  SELECT count(*) FILTER(WHERE n.nav<>o.nav OR n.matched_close<>b.close OR n.status='rejected'),
         count(*) FILTER(WHERE b.close IS NULL) INTO conflicts,missing
  FROM csrc_nav_observations o
  LEFT JOIN bars_1d b ON b.instrument_id=inst AND b.trade_date=o.nav_date
  LEFT JOIN navs n ON n.instrument_id=inst AND n.nav_date=o.nav_date
  WHERE o.source_id=batch AND o.instrument_id=inst;

  WITH changed AS (
    INSERT INTO navs(instrument_id,nav_date,nav,matched_close,status,evidence,source_id)
      SELECT inst,o.nav_date,o.nav,b.close,'verified',page,batch
      FROM csrc_nav_observations o JOIN bars_1d b ON b.instrument_id=inst AND b.trade_date=o.nav_date
      WHERE o.source_id=batch AND o.instrument_id=inst
    ON CONFLICT(instrument_id,nav_date) DO UPDATE SET status='verified',
      evidence=excluded.evidence,source_id=excluded.source_id
    WHERE navs.nav=excluded.nav AND navs.matched_close=excluded.matched_close
      AND navs.status<>'rejected' AND (navs.evidence<>excluded.evidence OR navs.status<>'verified')
    RETURNING nav_date
  ) SELECT count(*),jsonb_object_agg(nav_date::text,page) INTO inserted,links FROM changed;
  IF inserted>0 THEN
    UPDATE instruments SET profile=profile || jsonb_build_object(
      'navEvidence',coalesce(profile->'navEvidence','{}'::jsonb)||links,
      'navPendingCount',(SELECT count(*) FROM navs WHERE instrument_id=inst AND status='pending_review'),
      'verifiedThrough',greatest(profile->>'verifiedThrough',(SELECT max(nav_date)::text FROM navs
           WHERE instrument_id=inst AND status='verified')))
      WHERE id=inst;
    UPDATE dataset_state SET data_version=data_version+1;
  END IF;
  RETURN jsonb_build_object('changed',inserted,'conflicts',conflicts,'unmatched',missing);
END $$;
REVOKE ALL ON FUNCTION accept_csrc_nav(text,date,date,text,jsonb) FROM PUBLIC;
