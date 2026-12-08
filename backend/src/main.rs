mod auth;
mod config;
mod error;
mod modules;
mod state;
mod ui;
mod upload_security;

use axum::{
    extract::{Request, State},
    http::{header, HeaderMap, HeaderName, HeaderValue, Method, StatusCode},
    middleware::{self, Next},
    response::{Html, IntoResponse, Response},
    routing::{delete, get, patch, post, put},
    Json, Router,
};
use axum_extra::extract::CookieJar;
use chrono::Utc;
use serde_json::json;
use sqlx::postgres::PgPoolOptions;
use std::net::SocketAddr;
use std::sync::Arc;
use tower_http::set_header::SetResponseHeaderLayer;
use tower_http::trace::TraceLayer;

use crate::auth::{verify_csrf, RateLimiter};
use crate::config::AppConfig;
use crate::error::AppError;
use crate::modules::auth::{auth_login, auth_logout, auth_me, extract_session};
use crate::modules::catalog::*;
use crate::modules::customer::*;
use crate::modules::finance::*;
use crate::modules::jobs::*;
use crate::modules::marketing::*;
use crate::modules::master::*;
use crate::modules::pdf::*;
use crate::modules::rbac::*;
use crate::modules::tracking::*;
use crate::modules::website::*;
use crate::state::AppState;
use crate::ui::UiTemplates;

const SERVER_VERSION: &str = "FINAL-1.18.0-UNIFIED-SECURITY";

fn redact_db_url(url: &str) -> String {
    if let (Some(scheme_end), Some(at_pos)) = (url.find("://"), url.rfind('@')) {
        if at_pos > scheme_end + 3 {
            return format!("{}***{}", &url[..scheme_end + 3], &url[at_pos..]);
        }
    }
    "<database>".to_string()
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "info,impossible_apparel=debug".into()),
        )
        .init();

    let config = AppConfig::from_env();

    tracing::info!("Connecting to PostgreSQL database at {}", redact_db_url(&config.database_url));
    let pool = PgPoolOptions::new()
        .max_connections(25)
        .connect(&config.database_url)
        .await?;

    tracing::info!("Bundling UI templates from {:?}", config.frontend_dir);
    let ui_templates = UiTemplates::build(&config.frontend_dir).map_err(|e| e.to_string())?;
    let ui = Arc::new(ui_templates);

    let rate_limiter = Arc::new(RateLimiter::new());

    // Periodic cleanup of rate limiter entries
    let rl_cleaner = rate_limiter.clone();
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(std::time::Duration::from_secs(300));
        loop {
            interval.tick().await;
            rl_cleaner.cleanup(std::time::Duration::from_secs(300)).await;
        }
    });

    let state = AppState {
        pool,
        ui,
        upload_dir: config.upload_dir.clone(),
        data_dir: config.data_dir.clone(),
        frontend_dir: config.frontend_dir.clone(),
        session_secret: config.session_secret.clone(),
        rate_limiter,
        started_at: Utc::now(),
        version: SERVER_VERSION,
    };

    let app = build_unified_router(state);

    let addr = format!("{}:{}", config.host, config.port);
    tracing::info!("Starting Unified Impossible Apparel Server on http://{}", addr);

    let listener = tokio::net::TcpListener::bind(&addr).await?;
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .await?;

    Ok(())
}

// Health check handler
async fn health_check(State(state): State<AppState>) -> impl IntoResponse {
    Json(json!({
        "ok": true,
        "version": state.version,
        "pdf": true,
        "started_at": state.started_at
    }))
}

// Public URL handler
async fn public_url(State(state): State<AppState>) -> impl IntoResponse {
    let path = state.data_dir.join("public-url.json");
    if let Ok(content) = std::fs::read_to_string(path) {
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(&content) {
            return Json(val);
        }
    }
    Json(json!({
        "url": "",
        "note": "Tautan publik belum tersedia."
    }))
}

fn redirect_302(to: &str) -> Response {
    (StatusCode::FOUND, [(header::LOCATION, to)]).into_response()
}

fn redirect_301(to: &str) -> Response {
    (StatusCode::MOVED_PERMANENTLY, [(header::LOCATION, to)]).into_response()
}

// UI Handlers
async fn public_home_handler(
    State(s): State<AppState>,
    headers: HeaderMap,
    jar: CookieJar,
) -> Response {
    if let Some(host_val) = headers.get(header::HOST).and_then(|h| h.to_str().ok()) {
        let host = host_val.trim().to_lowercase();
        let domain = host.split(':').next().unwrap_or("").trim_end_matches('.');
        if domain == "admin.impossiblejerseyapparel.com" {
            if let Some(session) = extract_session(&jar, &s.session_secret) {
                if let Ok(Some(access)) = resolve_user_access(&s.pool, &session.username).await {
                    if access.is_active && access.has_any_admin_permission() {
                        return Html(s.ui.admin_public.clone()).into_response();
                    }
                }
            }
            return redirect_302("/login");
        } else if domain == "desain.impossiblejerseyapparel.com" {
            if let Some(session) = extract_session(&jar, &s.session_secret) {
                if let Ok(Some(access)) = resolve_user_access(&s.pool, &session.username).await {
                    if access.is_active && access.has_permission("design") {
                        return Html(s.ui.design.clone()).into_response();
                    }
                }
            }
            return redirect_302("/login");
        }
    }
    Html(s.ui.public_site.clone()).into_response()
}

async fn login_page_handler(State(s): State<AppState>, jar: CookieJar) -> Response {
    if let Some(session) = extract_session(&jar, &s.session_secret) {
        if let Ok(Some(access)) = resolve_user_access(&s.pool, &session.username).await {
            if access.is_active {
                if access.has_any_admin_permission() {
                    return redirect_302("/admin/dashboard");
                } else if access.has_permission("design") {
                    return redirect_302("/desain");
                }
            }
        }
    }
    Html(s.ui.login.clone()).into_response()
}

async fn admin_page_handler(State(s): State<AppState>, jar: CookieJar) -> Response {
    if let Some(session) = extract_session(&jar, &s.session_secret) {
        if let Ok(Some(access)) = resolve_user_access(&s.pool, &session.username).await {
            if access.is_active && access.has_any_admin_permission() {
                return Html(s.ui.admin_public.clone()).into_response();
            }
        }
    }
    redirect_302("/login")
}

async fn design_page_handler(State(s): State<AppState>, jar: CookieJar) -> Response {
    if let Some(session) = extract_session(&jar, &s.session_secret) {
        if let Ok(Some(access)) = resolve_user_access(&s.pool, &session.username).await {
            if access.is_active && access.has_permission("design") {
                return Html(s.ui.design.clone()).into_response();
            }
        }
    }
    redirect_302("/login")
}

async fn website_preview_handler(State(s): State<AppState>, jar: CookieJar) -> Response {
    if let Some(session) = extract_session(&jar, &s.session_secret) {
        if let Ok(Some(access)) = resolve_user_access(&s.pool, &session.username).await {
            if access.is_active && access.has_permission("website") {
                return Html(s.ui.public_site.clone()).into_response();
            }
        }
    }
    redirect_302("/login")
}

fn required_admin_permission(path: &str, method: &Method) -> Option<&'static str> {
    if path.starts_with("/api/admin/cashflow") {
        Some("cashflow")
    } else if path.starts_with("/api/admin/marketing") {
        Some("marketing")
    } else if path.starts_with("/api/admin/website")
        || path.starts_with("/api/admin/catalog")
        || path.starts_with("/api/website-preview")
    {
        Some("website")
    } else if path.starts_with("/api/admin/invoices") {
        if method == Method::GET {
            None // GET invoices also needed by dashboard & cashflow; checked below
        } else {
            Some("billing")
        }
    } else if path.starts_with("/api/admin/order-types") || path.starts_with("/api/admin/raw-materials") {
        if method == Method::GET {
            None // GET also needed by instructions & dashboard
        } else {
            Some("order_types")
        }
    } else if path.starts_with("/api/admin/tracking") {
        if method == Method::GET {
            None
        } else {
            Some("tracking")
        }
    } else if path.starts_with("/api/admin/jobs") {
        if method == Method::GET {
            None
        } else {
            Some("instructions")
        }
    } else {
        None
    }
}

fn has_route_access(access: &ResolvedUserAccess, path: &str, method: &Method) -> bool {
    if access.is_superadmin {
        return true;
    }
    if let Some(perm) = required_admin_permission(path, method) {
        return access.has_permission(perm);
    }
    if path.starts_with("/api/admin/invoices") && method == Method::GET {
        return access.has_permission("billing")
            || access.has_permission("dashboard")
            || access.has_permission("cashflow");
    }
    if (path.starts_with("/api/admin/order-types") || path.starts_with("/api/admin/raw-materials"))
        && method == Method::GET
    {
        return access.has_permission("order_types")
            || access.has_permission("instructions")
            || access.has_permission("dashboard");
    }
    if path.starts_with("/api/admin/tracking") && method == Method::GET {
        return access.has_permission("tracking")
            || access.has_permission("instructions")
            || access.has_permission("dashboard");
    }
    if path.starts_with("/api/admin/jobs") && method == Method::GET {
        return access.has_permission("instructions")
            || access.has_permission("tracking")
            || access.has_permission("billing")
            || access.has_permission("dashboard");
    }
    access.has_any_admin_permission()
}

// Middleware: CSRF & Admin Auth Guard for /api/admin/*
async fn admin_guard(
    State(state): State<AppState>,
    jar: CookieJar,
    mut req: Request,
    next: Next,
) -> Result<Response, AppError> {
    let session = extract_session(&jar, &state.session_secret)
        .ok_or_else(|| AppError::Unauthorized("Sesi tidak valid. Silakan login kembali.".to_string()))?;

    let access = resolve_user_access(&state.pool, &session.username)
        .await?
        .filter(|a| a.is_active)
        .ok_or_else(|| AppError::Unauthorized("Akun tidak aktif atau tidak ditemukan.".to_string()))?;

    if !access.has_any_admin_permission() {
        return Err(AppError::Forbidden("Hanya akun Admin yang diizinkan.".to_string()));
    }

    let path = req.uri().path().to_string();
    let method = req.method().clone();
    if !has_route_access(&access, &path, &method) {
        return Err(AppError::Forbidden("Anda tidak memiliki izin RBAC untuk modul ini.".to_string()));
    }

    if method == Method::POST || method == Method::PUT || method == Method::PATCH || method == Method::DELETE {
        let req_csrf = req.headers()
            .get("X-CSRF-Token")
            .and_then(|v| v.to_str().ok())
            .unwrap_or_default();

        if !verify_csrf(&session.csrf, req_csrf) {
            return Err(AppError::Forbidden("Token CSRF tidak valid.".to_string()));
        }
    }

    req.extensions_mut().insert(session);
    req.extensions_mut().insert(access);
    Ok(next.run(req).await)
}

// Middleware: Strictly Superadmin Only (d.candra / role superadmin) for /api/admin/rbac/*
async fn superadmin_guard(
    State(state): State<AppState>,
    jar: CookieJar,
    mut req: Request,
    next: Next,
) -> Result<Response, AppError> {
    let session = extract_session(&jar, &state.session_secret)
        .ok_or_else(|| AppError::Unauthorized("Sesi tidak valid. Silakan login kembali.".to_string()))?;

    let access = resolve_user_access(&state.pool, &session.username)
        .await?
        .filter(|a| a.is_active)
        .ok_or_else(|| AppError::Unauthorized("Akun tidak aktif atau tidak ditemukan.".to_string()))?;

    if !access.is_superadmin || access.role != "superadmin" {
        return Err(AppError::Forbidden(
            "Hanya role Superadmin (d.candra) yang diizinkan mengakses manajemen RBAC.".to_string(),
        ));
    }

    let method = req.method();
    if method == Method::POST || method == Method::PUT || method == Method::PATCH || method == Method::DELETE {
        let req_csrf = req.headers()
            .get("X-CSRF-Token")
            .and_then(|v| v.to_str().ok())
            .unwrap_or_default();

        if !verify_csrf(&session.csrf, req_csrf) {
            return Err(AppError::Forbidden("Token CSRF tidak valid.".to_string()));
        }
    }

    req.extensions_mut().insert(session);
    req.extensions_mut().insert(access);
    Ok(next.run(req).await)
}

// Middleware: Design or Admin Auth Guard for /api/jobs...
async fn design_or_admin_guard(
    State(state): State<AppState>,
    jar: CookieJar,
    mut req: Request,
    next: Next,
) -> Result<Response, AppError> {
    let session = extract_session(&jar, &state.session_secret)
        .ok_or_else(|| AppError::Unauthorized("Sesi tidak valid. Silakan login kembali.".to_string()))?;

    let access = resolve_user_access(&state.pool, &session.username)
        .await?
        .filter(|a| a.is_active)
        .ok_or_else(|| AppError::Unauthorized("Akun tidak aktif atau tidak ditemukan.".to_string()))?;

    if !access.is_superadmin && !access.has_permission("design") && !access.has_permission("instructions") {
        return Err(AppError::Forbidden("Akses ditolak.".to_string()));
    }

    let method = req.method();
    if method == Method::POST || method == Method::PUT || method == Method::PATCH || method == Method::DELETE {
        let req_csrf = req.headers()
            .get("X-CSRF-Token")
            .and_then(|v| v.to_str().ok())
            .unwrap_or_default();

        if !verify_csrf(&session.csrf, req_csrf) {
            return Err(AppError::Forbidden("Token CSRF tidak valid.".to_string()));
        }
    }

    req.extensions_mut().insert(session);
    req.extensions_mut().insert(access);
    Ok(next.run(req).await)
}

fn build_unified_router(state: AppState) -> Router {
    // 1. Unprotected / Public UI routes
    let public_ui_routes = Router::new()
        .route("/", get(public_home_handler))
        .route("/katalog", get(|| async { redirect_301("/") }))
        .route("/katalog/", get(|| async { redirect_301("/") }))
        .route("/cek-pesanan", get(|| async { redirect_301("/#order") }))
        .route("/cek-pesanan/", get(|| async { redirect_301("/#order") }))
        .route("/website", get(|| async { redirect_301("/") }))
        .route("/website/", get(|| async { redirect_301("/") }))
        .route("/login", get(login_page_handler))
        .route("/login/", get(login_page_handler));

    // 2. Protected UI routes (Session checked in handlers -> 302 Redirect to /login)
    let protected_ui_routes = Router::new()
        .route("/instruksi", get(admin_page_handler))
        .route("/instruksi/", get(admin_page_handler))
        .route("/instruksi/:tab", get(admin_page_handler))
        .route("/admin", get(admin_page_handler))
        .route("/admin/", get(admin_page_handler))
        .route("/admin/:tab", get(admin_page_handler))
        .route("/desain", get(design_page_handler))
        .route("/desain/", get(design_page_handler))
        .route("/website-preview", get(website_preview_handler))
        .route("/website-preview/", get(website_preview_handler));

    // 3. Public API & media routes
    let public_api_routes = Router::new()
        .route("/media/:id", get(send_catalog_media))
        .route("/api/health", get(health_check))
        .route("/api/public-url", get(public_url))
        .route("/api/auth/login", post(auth_login))
        .route("/api/auth/me", get(auth_me))
        .route("/api/auth/logout", post(auth_logout))
        .route("/api/public/catalog", get(send_catalog_public))
        .route("/api/public/catalog/:slug", get(send_catalog_product_public))
        .route("/api/public/activity", get(send_public_order_activity))
        .route("/api/public/customer/login", post(customer_login))
        .route("/api/public/customer/logout", post(customer_logout))
        .route("/api/public/customer/summary", get(customer_summary))
        .route("/api/public/customer/invoices/:id/pdf", get(send_customer_invoice_pdf));

    // 4. Design & Admin shared API routes (under design_or_admin_guard)
    let design_api_routes = Router::new()
        .route("/api/jobs", get(|s: State<AppState>, axum::Extension(access): axum::Extension<ResolvedUserAccess>| async move {
            let hide_costing = !(access.is_superadmin || access.has_permission("instructions") || access.has_permission("billing"));
            let jobs = list_all_jobs(&s.pool, hide_costing).await?;
            Ok::<_, AppError>(Json(json!({ "jobs": jobs })))
        }))
        .route("/api/jobs/:id", patch(update_job))
        .route("/api/jobs/:id/messages", get(send_messages).post(|s, id, p| post_message(s, id, "Desain", p)))
        .route("/api/jobs/:id/upload/:kind", post(upload_job_files))
        .route("/api/files/:file_id", get(send_file))
        .layer(middleware::from_fn_with_state(state.clone(), design_or_admin_guard));

    // 5. Admin API routes (under admin_guard)
    let admin_api_routes = Router::new()
        .route("/api/website-preview/catalog", get(send_catalog_public))
        .route("/api/website-preview/activity", get(send_public_order_activity))
        .route("/api/admin/public-url", get(public_url))
        .route("/api/admin/jobs", get(send_jobs).post(create_job))
        .route("/api/admin/jobs/:id", patch(update_job).delete(delete_job))
        .route("/api/admin/jobs/:id/messages", get(send_messages).post(|s, id, p| post_message(s, id, "Instruksi", p)))
        .route("/api/admin/jobs/:id/upload/:kind", post(upload_job_files))
        .route("/api/admin/jobs/:id/attachments/:att_id", delete(delete_job_attachment))
        .route("/api/admin/jobs/:id/customer-code", post(regenerate_customer_code))
        .route("/api/admin/tracking/:id", get(send_tracking_history).post(add_tracking))
        .route("/api/admin/invoices", get(send_invoices).post(create_invoice))
        .route("/api/admin/invoices/:id", patch(update_invoice).delete(delete_invoice))
        .route("/api/admin/invoices/:id/payments", post(add_invoice_payment))
        .route("/api/admin/invoices/:id/pdf", get(send_invoice_pdf))
        .route("/api/admin/order-types", get(send_order_types).post(create_order_type))
        .route("/api/admin/order-types/:id", put(update_order_type).delete(delete_order_type))
        .route("/api/admin/raw-materials", get(send_raw_materials).post(create_raw_material))
        .route("/api/admin/raw-materials/:id", put(update_raw_material).delete(delete_raw_material))
        .route("/api/admin/cashflow", get(send_cashflow))
        .route("/api/admin/cashflow/expenses", post(create_cashflow_expense))
        .route("/api/admin/cashflow/expenses/:id", delete(delete_cashflow_expense))
        .route("/api/admin/website/settings", get(send_website_settings).put(update_website_settings))
        .route("/api/admin/website/header-media", post(upload_header_media))
        .route("/api/admin/website/header-media/:id", delete(delete_header_media))
        .route("/api/admin/website/nav-background", post(upload_nav_background).delete(delete_nav_background))
        .route("/api/admin/website/hero-background", post(upload_hero_background).delete(delete_hero_background))
        .route("/api/admin/website/about-background", post(upload_about_background).delete(delete_about_background))
        .route("/api/admin/catalog", get(send_catalog_admin).post(create_catalog_product))
        .route("/api/admin/catalog/:id", put(update_catalog_product).delete(delete_catalog_product))
        .route("/api/admin/marketing/summary", get(send_marketing_summary))
        .route("/api/admin/marketing/products", get(send_marketing_products))
        .route("/api/admin/marketing/media", post(upload_marketing_media))
        .route("/api/admin/marketing/media/:id/file", get(send_marketing_media_file))
        .route("/api/admin/marketing/media/:id", delete(delete_marketing_media))
        .route("/api/admin/marketing/generate", post(generate_marketing_content))
        .route("/api/admin/marketing/posts", post(create_marketing_post))
        .route("/api/admin/marketing/posts/:id/status", post(update_marketing_post_status))
        .route("/api/admin/marketing/posts/:id/publish", post(publish_marketing_post))
        .route("/api/admin/marketing/ads", post(create_marketing_ad))
        .route("/api/admin/marketing/ads/:id/approve", post(approve_marketing_ad))
        .route("/api/admin/marketing/ads/:id", delete(delete_marketing_ad))
        .route("/api/admin/marketing/metrics", post(create_marketing_metric))
        .route("/api/admin/marketing/metrics/:id", delete(delete_marketing_metric))
        .route("/api/admin/marketing/connections/:platform", put(save_marketing_connection).delete(delete_marketing_connection))
        .layer(middleware::from_fn_with_state(state.clone(), admin_guard));

    // 5b. Superadmin-only RBAC API routes (under superadmin_guard)
    let rbac_api_routes = Router::new()
        .route("/api/admin/rbac", get(send_rbac_overview))
        .route("/api/admin/rbac/roles", post(create_rbac_role))
        .route("/api/admin/rbac/roles/:id", put(update_rbac_role).delete(delete_rbac_role))
        .route("/api/admin/rbac/users", post(create_rbac_user))
        .route("/api/admin/rbac/users/:id", put(update_rbac_user).delete(delete_rbac_user))
        .layer(middleware::from_fn_with_state(state.clone(), superadmin_guard));

    // 6. Static files from Vite build (frontend/dist/assets)
    let dist_dir = state.frontend_dir.join("dist");
    let assets_dir = dist_dir.join("assets");
    let static_routes = Router::new()
        .nest_service("/assets", tower_http::services::ServeDir::new(assets_dir.clone()))
        .nest_service("/instruksi/assets", tower_http::services::ServeDir::new(assets_dir));

    let csp = HeaderValue::from_static(
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; media-src 'self' blob:; frame-src https://maps.google.com https://www.google.com; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
    );

    Router::new()
        .merge(public_ui_routes)
        .merge(protected_ui_routes)
        .merge(public_api_routes)
        .merge(design_api_routes)
        .merge(admin_api_routes)
        .merge(rbac_api_routes)
        .merge(static_routes)
        .layer(SetResponseHeaderLayer::if_not_present(
            header::X_CONTENT_TYPE_OPTIONS,
            HeaderValue::from_static("nosniff"),
        ))
        .layer(SetResponseHeaderLayer::if_not_present(
            header::X_FRAME_OPTIONS,
            HeaderValue::from_static("DENY"),
        ))
        .layer(SetResponseHeaderLayer::if_not_present(
            header::REFERRER_POLICY,
            HeaderValue::from_static("strict-origin-when-cross-origin"),
        ))
        .layer(SetResponseHeaderLayer::if_not_present(
            HeaderName::from_static("permissions-policy"),
            HeaderValue::from_static("camera=(), microphone=(), geolocation=()"),
        ))
        .layer(SetResponseHeaderLayer::if_not_present(
            HeaderName::from_static("content-security-policy"),
            csp,
        ))
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}
