use axum::{
    extract::{Path, State},
    http::StatusCode,
    Extension, Json,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::{FromRow, PgPool};
use std::collections::HashSet;

use crate::auth::password::hash_password;
use crate::auth::AuthSession;
use crate::error::AppError;
use crate::state::AppState;

#[derive(Debug, Clone, Serialize)]
pub struct PermissionMeta {
    pub key: &'static str,
    pub label: &'static str,
    pub description: &'static str,
    pub superadmin_only: bool,
}

pub const PERMISSIONS_CATALOG: &[PermissionMeta] = &[
    PermissionMeta {
        key: "dashboard",
        label: "Dashboard",
        description: "Control Center, ringkasan SPK aktif, tahapan produksi, & piutang.",
        superadmin_only: false,
    },
    PermissionMeta {
        key: "instructions",
        label: "Instruksi SPK & HPP",
        description: "Buat/edit SPK, lihat rincian HPP rahasia, kode customer, & chat desain.",
        superadmin_only: false,
    },
    PermissionMeta {
        key: "tracking",
        label: "Tracking Produksi",
        description: "Kelola 8 tahapan progres produksi & riwayat pengerjaan SPK.",
        superadmin_only: false,
    },
    PermissionMeta {
        key: "order_types",
        label: "Jenis Order & Bahan Baku",
        description: "Kelola master bahan baku, komposisi HPP, & preset jenis order.",
        superadmin_only: false,
    },
    PermissionMeta {
        key: "marketing",
        label: "Marketing Sosmed",
        description: "AI studio konten, pustaka media, kalender posting, & rencana iklan.",
        superadmin_only: false,
    },
    PermissionMeta {
        key: "website",
        label: "Website Publik & Katalog",
        description: "Pengaturan landing page, slider header, & daftar produk katalog.",
        superadmin_only: false,
    },
    PermissionMeta {
        key: "cashflow",
        label: "Cashflow",
        description: "Pantau arus kas masuk/keluar, margin per SPK, & catat pengeluaran.",
        superadmin_only: false,
    },
    PermissionMeta {
        key: "billing",
        label: "Invoice & Kwitansi",
        description: "Terbitkan invoice, catat pembayaran/kwitansi, & cetak PDF resmi.",
        superadmin_only: false,
    },
    PermissionMeta {
        key: "design",
        label: "Dashboard Desain",
        description: "Akses workspace antrean desain (/desain), upload preview & file CDR.",
        superadmin_only: false,
    },
    PermissionMeta {
        key: "rbac",
        label: "Manajemen RBAC",
        description: "Kelola role, matriks hak akses, & akun pengguna (khusus Superadmin).",
        superadmin_only: true,
    },
];

pub fn all_permission_keys() -> Vec<String> {
    PERMISSIONS_CATALOG.iter().map(|p| p.key.to_string()).collect()
}

pub fn sanitize_permissions(input: &[String], allow_rbac: bool) -> Vec<String> {
    let valid: HashSet<&'static str> = PERMISSIONS_CATALOG.iter().map(|p| p.key).collect();
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for item in input {
        let key = item.trim().to_lowercase();
        if valid.contains(key.as_str()) {
            if key == "rbac" && !allow_rbac {
                continue;
            }
            if seen.insert(key.clone()) {
                out.push(key);
            }
        }
    }
    out
}

#[derive(Debug, Clone)]
pub struct ResolvedUserAccess {
    pub id: i32,
    pub username: String,
    pub full_name: String,
    pub role: String,
    pub is_active: bool,
    pub is_superadmin: bool,
    pub permissions: Vec<String>,
}

impl ResolvedUserAccess {
    pub fn has_permission(&self, perm: &str) -> bool {
        self.is_superadmin || self.permissions.iter().any(|p| p == perm)
    }

    pub fn has_any_admin_permission(&self) -> bool {
        self.is_superadmin || self.permissions.iter().any(|p| p != "design")
    }
}

pub async fn resolve_user_access(
    pool: &PgPool,
    username: &str,
) -> Result<Option<ResolvedUserAccess>, AppError> {
    #[derive(FromRow)]
    struct Row {
        id: i32,
        username: String,
        full_name: String,
        role: String,
        is_active: bool,
        custom_permissions: Option<Value>,
        role_permissions: Value,
    }

    let row = sqlx::query_as::<_, Row>(
        r#"
        SELECT u.id, u.username, u.full_name, u.role, u.is_active, u.custom_permissions,
               COALESCE(r.permissions, '[]'::jsonb) AS role_permissions
        FROM users u
        LEFT JOIN rbac_roles r ON r.name = u.role
        WHERE LOWER(u.username) = LOWER($1)
        "#,
    )
    .bind(username)
    .fetch_optional(pool)
    .await?;

    let Some(r) = row else {
        return Ok(None);
    };

    let is_superadmin = r.role == "superadmin";
    let permissions = if is_superadmin {
        all_permission_keys()
    } else {
        let raw_list: Vec<String> = r
            .custom_permissions
            .as_ref()
            .and_then(|v| serde_json::from_value::<Vec<String>>(v.clone()).ok())
            .or_else(|| serde_json::from_value::<Vec<String>>(r.role_permissions.clone()).ok())
            .unwrap_or_default();
        sanitize_permissions(&raw_list, false)
    };

    Ok(Some(ResolvedUserAccess {
        id: r.id,
        username: r.username,
        full_name: r.full_name,
        role: r.role,
        is_active: r.is_active,
        is_superadmin,
        permissions,
    }))
}

#[derive(Debug, FromRow, Serialize)]
pub struct RbacRoleRow {
    pub id: i64,
    pub name: String,
    pub label: String,
    pub description: String,
    pub permissions: Value,
    pub is_system: bool,
    pub user_count: i64,
    pub created_at: chrono::DateTime<chrono::Utc>,
    pub updated_at: chrono::DateTime<chrono::Utc>,
}

#[derive(Debug, FromRow, Serialize)]
pub struct RbacUserRow {
    pub id: i32,
    pub username: String,
    pub full_name: String,
    pub role: String,
    pub role_label: String,
    pub is_active: bool,
    pub custom_permissions: Option<Value>,
    pub effective_permissions: Value,
    pub created_at: chrono::DateTime<chrono::Utc>,
    pub updated_at: chrono::DateTime<chrono::Utc>,
}

pub async fn send_rbac_overview(State(state): State<AppState>) -> Result<Json<Value>, AppError> {
    let roles = sqlx::query_as::<_, RbacRoleRow>(
        r#"
        SELECT r.id, r.name, r.label, r.description, r.permissions, r.is_system,
               COUNT(u.id) AS user_count, r.created_at, r.updated_at
        FROM rbac_roles r
        LEFT JOIN users u ON u.role = r.name
        GROUP BY r.id
        ORDER BY CASE WHEN r.name = 'superadmin' THEN 0 WHEN r.name = 'admin' THEN 1 WHEN r.name = 'design' THEN 2 ELSE 3 END, r.id ASC
        "#,
    )
    .fetch_all(&state.pool)
    .await?;

    let users = sqlx::query_as::<_, RbacUserRow>(
        r#"
        SELECT u.id, u.username, u.full_name, u.role,
               COALESCE(r.label, u.role) AS role_label,
               u.is_active, u.custom_permissions,
               CASE
                   WHEN u.role = 'superadmin' THEN r.permissions
                   WHEN u.custom_permissions IS NOT NULL THEN u.custom_permissions
                   ELSE COALESCE(r.permissions, '[]'::jsonb)
               END AS effective_permissions,
               u.created_at, u.updated_at
        FROM users u
        LEFT JOIN rbac_roles r ON r.name = u.role
        ORDER BY CASE WHEN u.role = 'superadmin' THEN 0 ELSE 1 END, u.id ASC
        "#,
    )
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(json!({
        "permissions_catalog": PERMISSIONS_CATALOG,
        "roles": roles,
        "users": users
    })))
}

#[derive(Debug, Deserialize)]
pub struct CreateRolePayload {
    pub name: String,
    pub label: String,
    pub description: Option<String>,
    pub permissions: Vec<String>,
}

pub async fn create_rbac_role(
    State(state): State<AppState>,
    Json(payload): Json<CreateRolePayload>,
) -> Result<(StatusCode, Json<Value>), AppError> {
    let name = payload.name.trim().to_lowercase();
    let label = payload.label.trim();

    if name.len() < 2
        || name.len() > 50
        || !name
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_' || c == '-')
    {
        return Err(AppError::BadRequest(
            "Kode role hanya boleh berisi huruf kecil, angka, '-' atau '_' (2-50 karakter)."
                .to_string(),
        ));
    }
    if label.is_empty() {
        return Err(AppError::BadRequest("Nama tampilan role wajib diisi.".to_string()));
    }

    let exists: Option<i64> = sqlx::query_scalar("SELECT id FROM rbac_roles WHERE name = $1")
        .bind(&name)
        .fetch_optional(&state.pool)
        .await?;
    if exists.is_some() {
        return Err(AppError::Conflict("Kode role sudah digunakan.".to_string()));
    }

    let perms = sanitize_permissions(&payload.permissions, false);
    let desc = payload.description.unwrap_or_default().trim().to_string();

    let id: i64 = sqlx::query_scalar(
        r#"
        INSERT INTO rbac_roles (name, label, description, permissions, is_system, created_at, updated_at)
        VALUES ($1, $2, $3, $4, FALSE, NOW(), NOW())
        RETURNING id
        "#,
    )
    .bind(&name)
    .bind(label)
    .bind(&desc)
    .bind(json!(perms))
    .fetch_one(&state.pool)
    .await?;

    Ok((
        StatusCode::CREATED,
        Json(json!({
            "ok": true,
            "role": { "id": id, "name": name, "label": label, "description": desc, "permissions": perms }
        })),
    ))
}

#[derive(Debug, Deserialize)]
pub struct UpdateRolePayload {
    pub label: String,
    pub description: Option<String>,
    pub permissions: Vec<String>,
}

pub async fn update_rbac_role(
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(payload): Json<UpdateRolePayload>,
) -> Result<Json<Value>, AppError> {
    #[derive(FromRow)]
    struct Existing {
        name: String,
    }

    let existing = sqlx::query_as::<_, Existing>("SELECT name FROM rbac_roles WHERE id = $1")
        .bind(id)
        .fetch_optional(&state.pool)
        .await?
        .ok_or_else(|| AppError::NotFound("Role tidak ditemukan.".to_string()))?;

    let label = payload.label.trim();
    if label.is_empty() {
        return Err(AppError::BadRequest("Nama tampilan role wajib diisi.".to_string()));
    }

    let perms = if existing.name == "superadmin" {
        // Superadmin selalu mempertahankan seluruh hak akses termasuk rbac agar tidak terkunci.
        all_permission_keys()
    } else {
        sanitize_permissions(&payload.permissions, false)
    };
    let desc = payload.description.unwrap_or_default().trim().to_string();

    sqlx::query(
        "UPDATE rbac_roles SET label = $1, description = $2, permissions = $3, updated_at = NOW() WHERE id = $4",
    )
    .bind(label)
    .bind(&desc)
    .bind(json!(perms))
    .bind(id)
    .execute(&state.pool)
    .await?;

    Ok(Json(json!({
        "ok": true,
        "role": { "id": id, "name": existing.name, "label": label, "description": desc, "permissions": perms }
    })))
}

pub async fn delete_rbac_role(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    #[derive(FromRow)]
    struct RoleInfo {
        name: String,
        is_system: bool,
    }

    let role = sqlx::query_as::<_, RoleInfo>("SELECT name, is_system FROM rbac_roles WHERE id = $1")
        .bind(id)
        .fetch_optional(&state.pool)
        .await?
        .ok_or_else(|| AppError::NotFound("Role tidak ditemukan.".to_string()))?;

    if role.is_system {
        return Err(AppError::BadRequest(
            "Role sistem bawaan (superadmin/admin/design) tidak dapat dihapus.".to_string(),
        ));
    }

    let in_use: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM users WHERE role = $1")
        .bind(&role.name)
        .fetch_one(&state.pool)
        .await?;
    if in_use > 0 {
        return Err(AppError::Conflict(format!(
            "Role '{}' masih digunakan oleh {} akun pengguna. Pindahkan role pengguna terlebih dahulu.",
            role.name, in_use
        )));
    }

    sqlx::query("DELETE FROM rbac_roles WHERE id = $1")
        .bind(id)
        .execute(&state.pool)
        .await?;

    Ok(Json(json!({ "ok": true, "deleted_id": id })))
}

#[derive(Debug, Deserialize)]
pub struct CreateUserPayload {
    pub username: String,
    pub full_name: Option<String>,
    pub password: String,
    pub role: String,
    pub is_active: Option<bool>,
    pub custom_permissions: Option<Vec<String>>,
}

pub async fn create_rbac_user(
    State(state): State<AppState>,
    Json(payload): Json<CreateUserPayload>,
) -> Result<(StatusCode, Json<Value>), AppError> {
    let username = payload.username.trim();
    if username.len() < 3
        || username.len() > 100
        || !username
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
    {
        return Err(AppError::BadRequest(
            "Username minimal 3 karakter dan hanya boleh huruf, angka, titik, '-' atau '_'."
                .to_string(),
        ));
    }
    if payload.password.len() < 6 {
        return Err(AppError::BadRequest(
            "Password minimal 6 karakter.".to_string(),
        ));
    }

    let role = payload.role.trim().to_lowercase();
    if role == "superadmin" {
        return Err(AppError::Forbidden(
            "Role superadmin dikhususkan untuk akun utama d.candra.".to_string(),
        ));
    }

    let role_exists: Option<i64> = sqlx::query_scalar("SELECT id FROM rbac_roles WHERE name = $1")
        .bind(&role)
        .fetch_optional(&state.pool)
        .await?;
    if role_exists.is_none() {
        return Err(AppError::BadRequest(format!("Role '{}' tidak ditemukan.", role)));
    }

    let dup: Option<i32> =
        sqlx::query_scalar("SELECT id FROM users WHERE LOWER(username) = LOWER($1)")
            .bind(username)
            .fetch_optional(&state.pool)
            .await?;
    if dup.is_some() {
        return Err(AppError::Conflict("Username sudah terdaftar.".to_string()));
    }

    let (salt, password_hash) = hash_password(&payload.password);
    let full_name = payload.full_name.unwrap_or_default().trim().to_string();
    let is_active = payload.is_active.unwrap_or(true);
    let custom_perms: Option<Value> = payload
        .custom_permissions
        .as_ref()
        .map(|list| json!(sanitize_permissions(list, false)));

    let id: i32 = sqlx::query_scalar(
        r#"
        INSERT INTO users (username, full_name, password_hash, salt, role, is_active, custom_permissions, created_at, updated_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW())
        RETURNING id
        "#,
    )
    .bind(username)
    .bind(&full_name)
    .bind(&password_hash)
    .bind(&salt)
    .bind(&role)
    .bind(is_active)
    .bind(custom_perms)
    .fetch_one(&state.pool)
    .await?;

    Ok((
        StatusCode::CREATED,
        Json(json!({ "ok": true, "id": id, "username": username, "role": role })),
    ))
}

#[derive(Debug, Deserialize)]
pub struct UpdateUserPayload {
    pub full_name: Option<String>,
    pub role: Option<String>,
    pub is_active: Option<bool>,
    pub password: Option<String>,
    pub custom_permissions: Option<Option<Vec<String>>>,
}

pub async fn update_rbac_user(
    State(state): State<AppState>,
    Extension(session): Extension<AuthSession>,
    Path(id): Path<i32>,
    Json(payload): Json<UpdateUserPayload>,
) -> Result<Json<Value>, AppError> {
    #[derive(FromRow)]
    struct TargetUser {
        username: String,
        role: String,
    }

    let target = sqlx::query_as::<_, TargetUser>("SELECT username, role FROM users WHERE id = $1")
        .bind(id)
        .fetch_optional(&state.pool)
        .await?
        .ok_or_else(|| AppError::NotFound("Pengguna tidak ditemukan.".to_string()))?;

    let is_primary_superadmin = target.username.eq_ignore_ascii_case("d.candra") || target.role == "superadmin";

    if is_primary_superadmin {
        if payload.is_active == Some(false) {
            return Err(AppError::BadRequest(
                "Akun Superadmin tidak dapat dinonaktifkan.".to_string(),
            ));
        }
        if let Some(ref next_role) = payload.role {
            if next_role.trim().to_lowercase() != "superadmin" {
                return Err(AppError::BadRequest(
                    "Role Superadmin d.candra tidak dapat diturunkan.".to_string(),
                ));
            }
        }
    }

    if target.username.eq_ignore_ascii_case(&session.username) && payload.is_active == Some(false) {
        return Err(AppError::BadRequest(
            "Anda tidak dapat menonaktifkan akun yang sedang digunakan.".to_string(),
        ));
    }

    let next_role = if let Some(ref r) = payload.role {
        let norm = r.trim().to_lowercase();
        if norm == "superadmin" && !is_primary_superadmin {
            return Err(AppError::Forbidden(
                "Role superadmin dikhususkan untuk akun d.candra.".to_string(),
            ));
        }
        let role_exists: Option<i64> = sqlx::query_scalar("SELECT id FROM rbac_roles WHERE name = $1")
            .bind(&norm)
            .fetch_optional(&state.pool)
            .await?;
        if role_exists.is_none() {
            return Err(AppError::BadRequest(format!("Role '{}' tidak ditemukan.", norm)));
        }
        Some(norm)
    } else {
        None
    };

    if let Some(ref pw) = payload.password {
        if !pw.trim().is_empty() && pw.len() < 6 {
            return Err(AppError::BadRequest("Password baru minimal 6 karakter.".to_string()));
        }
    }

    let custom_perms_update: Option<Option<Value>> = match &payload.custom_permissions {
        Some(Some(list)) if !is_primary_superadmin => {
            Some(Some(json!(sanitize_permissions(list, false))))
        }
        Some(None) => Some(None),
        _ => None,
    };

    let mut tx = state.pool.begin().await?;

    if let Some(ref full_name) = payload.full_name {
        sqlx::query("UPDATE users SET full_name = $1, updated_at = NOW() WHERE id = $2")
            .bind(full_name.trim())
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    if let Some(ref r) = next_role {
        sqlx::query("UPDATE users SET role = $1, updated_at = NOW() WHERE id = $2")
            .bind(r)
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    if let Some(active) = payload.is_active {
        sqlx::query("UPDATE users SET is_active = $1, updated_at = NOW() WHERE id = $2")
            .bind(active)
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    if let Some(cp_opt) = custom_perms_update {
        sqlx::query("UPDATE users SET custom_permissions = $1, updated_at = NOW() WHERE id = $2")
            .bind(cp_opt)
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    if let Some(ref pw) = payload.password {
        if !pw.trim().is_empty() {
            let (salt, hash) = hash_password(pw);
            sqlx::query("UPDATE users SET password_hash = $1, salt = $2, updated_at = NOW() WHERE id = $3")
                .bind(&hash)
                .bind(&salt)
                .bind(id)
                .execute(&mut *tx)
                .await?;
        }
    }

    tx.commit().await?;

    Ok(Json(json!({ "ok": true, "id": id })))
}

pub async fn delete_rbac_user(
    State(state): State<AppState>,
    Extension(session): Extension<AuthSession>,
    Path(id): Path<i32>,
) -> Result<Json<Value>, AppError> {
    #[derive(FromRow)]
    struct TargetUser {
        username: String,
        role: String,
    }

    let target = sqlx::query_as::<_, TargetUser>("SELECT username, role FROM users WHERE id = $1")
        .bind(id)
        .fetch_optional(&state.pool)
        .await?
        .ok_or_else(|| AppError::NotFound("Pengguna tidak ditemukan.".to_string()))?;

    if target.username.eq_ignore_ascii_case("d.candra")
        || target.role == "superadmin"
        || target.username.eq_ignore_ascii_case(&session.username)
    {
        return Err(AppError::BadRequest(
            "Akun Superadmin atau akun yang sedang login tidak dapat dihapus.".to_string(),
        ));
    }

    sqlx::query("DELETE FROM users WHERE id = $1")
        .bind(id)
        .execute(&state.pool)
        .await?;

    Ok(Json(json!({ "ok": true, "deleted_id": id })))
}
