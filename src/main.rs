mod pages;
mod rankings;
mod tracker;

use std::net::SocketAddr;

use axum::{
    extract::Request,
    middleware::{self, Next},
    response::{IntoResponse, Redirect, Response},
    routing::get,
    Router,
};
use tower_http::{
    services::{ServeDir, ServeFile},
    trace::TraceLayer,
};
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

#[tokio::main]
async fn main() {
    let mut args = std::env::args().skip(1);
    if args.next().as_deref() == Some("--export") {
        let out = args.next().unwrap_or_else(|| "public".to_string());
        // Tracker reads use a blocking HTTP client, which cannot be dropped on the Tokio runtime.
        std::thread::spawn(move || {
            pages::export_site(std::path::Path::new(&out)).unwrap_or_else(|err| {
                eprintln!("static export failed: {err}");
                std::process::exit(1);
            });
            println!("exported static site to {out}");
        })
        .join()
        .unwrap_or_else(|_| {
            eprintln!("static export failed");
            std::process::exit(1);
        });
        return;
    }

    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "ned_alliance=info,tower_http=info".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    let app = Router::new()
        .route("/", get(pages::home))
        .route("/today", get(pages::today))
        .route("/ava", get(pages::ava))
        .route("/eras", get(pages::eras))
        .route("/revival", get(pages::revival))
        .route("/frozen", get(pages::frozen))
        .route("/elixir", get(pages::elixir))
        .route("/events", get(pages::events))
        .route("/calendar", get(pages::calendar))
        .route("/codes", get(pages::codes))
        .route("/members", get(pages::members))
        .route("/tracker-image", get(pages::tracker_image))
        .route("/sanctuary", get(pages::sanctuary))
        .route("/faq", get(pages::faq))
        .route("/rank-entry", get(pages::rank_entry).post(pages::save_rank_entry))
        .fallback(pages::not_found)
        .route_service("/og.jpg", ServeFile::new("public/og.jpg"))
        .nest_service("/static", ServeDir::new("static"))
        .layer(middleware::from_fn(redirect_trailing_slash))
        .layer(TraceLayer::new_for_http());

    let port = std::env::var("PORT")
        .ok()
        .and_then(|value| value.parse::<u16>().ok())
        .unwrap_or(3000);
    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .unwrap_or_else(|err| panic!("failed to bind {addr}: {err}"));

    tracker::start_refresh_loop();
    tracing::info!("NED alliance site listening on http://{addr}");
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .expect("server error");
}

async fn redirect_trailing_slash(req: Request, next: Next) -> Response {
    let uri = req.uri().clone();
    let path = uri.path();
    if path.len() > 1 && path.ends_with('/') {
        let mut target = path.trim_end_matches('/').to_string();
        if target.is_empty() {
            target.push('/');
        }
        if let Some(query) = uri.query() {
            target.push('?');
            target.push_str(query);
        }
        return Redirect::permanent(&target).into_response();
    }
    next.run(req).await
}

async fn shutdown_signal() {
    let _ = tokio::signal::ctrl_c().await;
}
