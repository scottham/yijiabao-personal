use axum::{
    extract::{Query, State},
    http::{header, HeaderValue, StatusCode},
    routing::get,
    Json, Router,
};
use deadpool_postgres::{Manager, Pool};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{env, net::Ipv4Addr, path::Path};
use tokio_postgres::{Config, IsolationLevel, NoTls};
use tower_http::{
    compression::CompressionLayer, services::ServeDir, set_header::SetResponseHeaderLayer,
};

struct ApiError(StatusCode);
impl axum::response::IntoResponse for ApiError {
    fn into_response(self) -> axum::response::Response {
        (self.0, Json(json!({"error": self.0.as_u16()}))).into_response()
    }
}
impl From<tokio_postgres::Error> for ApiError {
    fn from(err: tokio_postgres::Error) -> Self {
        eprintln!("DB query: {err}");
        Self(StatusCode::INTERNAL_SERVER_ERROR)
    }
}
type Reply = Result<Json<Value>, ApiError>;
#[derive(Deserialize, Default)]
struct Request {
    version: Option<i64>,
    codes: Option<String>,
    interval: Option<String>,
    from: Option<String>,
    to: Option<String>,
}
enum Read {
    Catalog,
    Live,
    Series,
    Status,
}

const CATALOG:&str = "
select jsonb_build_object('verifiedOn',s.verified_on,'funds',(
select jsonb_agg(i.profile || jsonb_build_object('rows',(
    select jsonb_agg(jsonb_build_object('date',d.trade_date,'close',d.close/10000.0,'nav',d.nav/10000.0) order by d.trade_date)
    from v_daily_fields d where d.instrument_id=i.id and d.nav is not null
)) order by i.code) from instruments i))
from dataset_state s";
const DAILY:&str="
select trade_date::text, jsonb_build_array(open/10000.0,high/10000.0,low/10000.0,close/10000.0,volume,coalesce(iopv,0)/10000.0,amount/100.0)
from bars_1d where instrument_id=$1 and trade_date between $2::text::date and $3::text::date order by trade_date";
const MINUTE:&str="
select trade_date::text, jsonb_agg(jsonb_build_array(minute,open/10000.0,high/10000.0,low/10000.0,close/10000.0,iopv/10000.0,volume) order by minute)
from bars_1m where instrument_id=$1 and trade_date between $2::text::date and $3::text::date group by trade_date order by trade_date";
const LIVE:&str="
select i.code, jsonb_build_object('date',b.trade_date,'code',i.code,'archived',true,'rows',
jsonb_agg(jsonb_build_object('time',to_char(time '00:00' + b.minute * interval '1 minute','HH24:MI'),
'price',b.close/10000.0,'iopv',b.iopv/10000.0,'volume',b.volume,'open',b.open/10000.0,'high',b.high/10000.0,'low',b.low/10000.0) order by b.minute))
from instruments i join bars_1m b on b.instrument_id=i.id and b.trade_date=(select max(trade_date) from bars_1m m where m.instrument_id=i.id)
group by i.code,b.trade_date";

async fn read(pool: Pool, kind: Read, q: Request) -> Reply {
    let mut c = pool
        .get()
        .await
        .map_err(|_| ApiError(StatusCode::SERVICE_UNAVAILABLE))?;
    let tr = c
        .build_transaction()
        .isolation_level(IsolationLevel::RepeatableRead)
        .read_only(true)
        .start()
        .await?;
    let state:Value=tr.query_one("select json_build_object('version',data_version,'verifiedOn',verified_on,'importedAt',imported_at,'mode','archive') from dataset_state where data_version>0",&[]).await?.get(0);
    let version = state["version"].as_i64().unwrap();
    if q.version.is_some_and(|v| v != version) {
        return Err(ApiError(StatusCode::CONFLICT));
    }
    let mut body = json!({"version":version});
    match kind {
        Read::Status => body = state,
        Read::Catalog => {
            body = tr.query_one(CATALOG, &[]).await?.get(0);
            body["version"] = json!(version);
        }
        Read::Live => {
            let mut result = json!({});
            for row in tr.query(LIVE, &[]).await? {
                let code: String = row.get(0);
                result[code] = row.get(1)
            }
            body["data"] = result;
        }
        Read::Series => {
            let bad = || ApiError(StatusCode::BAD_REQUEST);
            let codes = q
                .codes
                .as_deref()
                .ok_or_else(bad)?
                .split(',')
                .collect::<Vec<_>>();
            let (query, max_codes) = match q.interval.as_deref() {
                Some("1d") => (DAILY, 20),
                Some("1m") => (MINUTE, 2),
                _ => return Err(bad()),
            };
            if codes.len() > max_codes
                || codes
                    .iter()
                    .any(|s| s.len() != 6 || !s.bytes().all(|c| c.is_ascii_digit()))
            {
                return Err(bad());
            }
            let from = q.from.as_deref().unwrap_or("2000-01-01");
            let to = q.to.as_deref().unwrap_or("2099-12-31");
            if from > to
                || [from, to].iter().any(|s| {
                    s.len() != 10
                        || !s.bytes().enumerate().all(|(i, v)| {
                            if i == 4 || i == 7 {
                                v == b'-'
                            } else {
                                v.is_ascii_digit()
                            }
                        })
                })
            {
                return Err(bad());
            }
            if !tr
                .query_one(
                    "select pg_input_is_valid($1,'date') and pg_input_is_valid($2,'date')",
                    &[&from, &to],
                )
                .await?
                .get::<_, bool>(0)
            {
                return Err(bad());
            }
            let mut result = json!({});
            for code in codes {
                let id: i32 = tr
                    .query_opt("select id from instruments where code=$1", &[&code])
                    .await?
                    .ok_or(ApiError(StatusCode::NOT_FOUND))?
                    .get(0);
                let mut series = json!({});
                for row in tr.query(query, &[&id, &from, &to]).await? {
                    let date: String = row.get(0);
                    series[date] = row.get(1);
                }
                result[code] = series;
            }
            body["data"] = result;
        }
    }
    tr.commit().await?;
    Ok(Json(body))
}

fn local_host(host: &str, port: u16) -> bool {
    ["localhost", "127.0.0.1"]
        .iter()
        .any(|name| host == format!("{name}:{port}") || (port == 80 && host == *name))
}

#[test]
fn host_must_match_local_listener() {
    assert!(local_host("localhost:3200", 3200));
    assert!(local_host("127.0.0.1:3200", 3200));
    assert!(!local_host("other.example:3200", 3200));
    assert!(!local_host("localhost:3201", 3200));
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut cfg = Config::new();
    cfg.host(env::var("PGHOST")?)
        .dbname(&env::var("PGDATABASE")?)
        .user(&env::var("PGUSER")?)
        .port(env::var("PGPORT").unwrap_or("5432".into()).parse()?)
        .options("-c default_transaction_read_only=on -c statement_timeout=15000");
    let pool = Pool::builder(Manager::new(cfg, NoTls))
        .max_size(4)
        .build()?;
    let client = pool.get().await?;
    client
        .query_one(
            "select data_version from dataset_state where data_version>0",
            &[],
        )
        .await?;
    drop(client);
    let data = Router::new()
        .route(
            "/api/v1/catalog",
            get(|State(p): State<Pool>| read(p, Read::Catalog, Request::default())),
        )
        .route(
            "/api/v1/status",
            get(|State(p): State<Pool>| read(p, Read::Status, Request::default())),
        )
        .route(
            "/api/v1/live",
            get(|State(p): State<Pool>, Query(q): Query<Request>| read(p, Read::Live, q)),
        )
        .route(
            "/api/v1/series",
            get(|State(p): State<Pool>, Query(q): Query<Request>| read(p, Read::Series, q)),
        );
    let site = Path::new(".yjb/site");
    if !site.join("index.html").is_file()
        || site.join("data.json").exists()
        || site.join("minutes.json").exists()
    {
        return Err("Run npm run build to export a clean site first".into());
    }
    let port: u16 = env::var("YJB_PORT").unwrap_or("3200".into()).parse()?;
    let app = data
        .fallback_service(ServeDir::new(site))
        .layer(SetResponseHeaderLayer::overriding(
            header::CACHE_CONTROL,
            HeaderValue::from_static("private, no-store"),
        ))
        .layer(CompressionLayer::new())
        .layer(axum::middleware::from_fn(
            move |req: axum::extract::Request, next: axum::middleware::Next| async move {
                if !req
                    .headers()
                    .get(header::HOST)
                    .and_then(|v| v.to_str().ok())
                    .is_some_and(|h| local_host(h, port))
                {
                    return Err(StatusCode::FORBIDDEN);
                }
                Ok(next.run(req).await)
            },
        ))
        .with_state(pool);
    let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, port)).await?;
    println!("YJB Personal http://{}", listener.local_addr()?);
    axum::serve(listener, app).await?;
    Ok(())
}
