use axum::http::{header, HeaderValue};
use axum::response::Response;
use std::path::Path;
use uuid::Uuid;

use crate::error::AppError;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UploadKind {
    ImageOnly,
    ImageOrVideo,
    PreviewImageOrPdf,
    Cdr,
    Reference,
}

const IMAGE_EXTS: &[&str] = &[".png", ".jpg", ".jpeg", ".webp", ".gif"];
const IMAGE_VIDEO_EXTS: &[&str] = &[".png", ".jpg", ".jpeg", ".webp", ".gif", ".mp4", ".webm"];
const PREVIEW_EXTS: &[&str] = &[".png", ".jpg", ".jpeg", ".webp", ".gif", ".pdf"];
const REFERENCE_EXTS: &[&str] = &[
    ".png", ".jpg", ".jpeg", ".webp", ".gif", ".pdf", ".cdr", ".ai", ".eps", ".zip", ".rar",
];

/// Extract lowercase `.ext` from filename, returning empty string if absent.
pub fn extract_extension(filename: &str) -> String {
    Path::new(filename)
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| format!(".{}", s.trim().to_ascii_lowercase()))
        .unwrap_or_default()
}

/// Strip directory components and unsafe control characters from display filenames.
pub fn sanitize_display_filename(filename: &str, fallback: &str) -> String {
    let base = Path::new(filename)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(fallback);
    let cleaned: String = base
        .chars()
        .filter(|c| !c.is_control() && *c != '/' && *c != '\\')
        .take(180)
        .collect();
    if cleaned.trim().is_empty() {
        fallback.to_string()
    } else {
        cleaned
    }
}

/// Sanitize filename for HTTP `Content-Disposition: attachment; filename="..."` header.
pub fn sanitize_header_filename(filename: &str) -> String {
    let cleaned: String = sanitize_display_filename(filename, "download.dat")
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | ' ') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        "download.dat".to_string()
    } else {
        trimmed.to_string()
    }
}

/// Derive a safe server-controlled MIME type from verified extension (never trust client MIME).
pub fn safe_mime_for_ext(ext: &str) -> &'static str {
    match ext {
        ".png" => "image/png",
        ".jpg" | ".jpeg" => "image/jpeg",
        ".webp" => "image/webp",
        ".gif" => "image/gif",
        ".mp4" => "video/mp4",
        ".webm" => "video/webm",
        ".pdf" => "application/pdf",
        ".cdr" | ".ai" | ".eps" | ".zip" | ".rar" => "application/octet-stream",
        _ => "application/octet-stream",
    }
}

/// Verify magic bytes / container header matches the claimed extension to block polyglot/XSS files.
pub fn matches_magic_bytes(ext: &str, data: &[u8]) -> bool {
    if data.is_empty() {
        return false;
    }
    match ext {
        ".png" => data.starts_with(b"\x89PNG\r\n\x1a\n"),
        ".jpg" | ".jpeg" => data.starts_with(b"\xFF\xD8\xFF"),
        ".gif" => data.starts_with(b"GIF87a") || data.starts_with(b"GIF89a"),
        ".webp" => data.len() >= 12 && &data[0..4] == b"RIFF" && &data[8..12] == b"WEBP",
        ".pdf" => data.starts_with(b"%PDF-"),
        ".mp4" => data.len() >= 12 && &data[4..8] == b"ftyp",
        ".webm" => data.starts_with(b"\x1A\x45\xDF\xA3"),
        ".zip" => data.starts_with(b"PK\x03\x04") || data.starts_with(b"PK\x05\x06"),
        ".rar" => data.starts_with(b"Rar!"),
        ".cdr" => data.starts_with(b"RIFF") || data.starts_with(b"PK\x03\x04"),
        ".ai" | ".eps" => data.starts_with(b"%!PS") || data.starts_with(b"%PDF-"),
        _ => false,
    }
}

pub fn is_allowed_extension(kind: UploadKind, ext: &str) -> bool {
    match kind {
        UploadKind::ImageOnly => IMAGE_EXTS.contains(&ext),
        UploadKind::ImageOrVideo => IMAGE_VIDEO_EXTS.contains(&ext),
        UploadKind::PreviewImageOrPdf => PREVIEW_EXTS.contains(&ext),
        UploadKind::Cdr => ext == ".cdr",
        UploadKind::Reference => REFERENCE_EXTS.contains(&ext),
    }
}

/// Validate extension + magic bytes, save to `upload_dir` with UUID filename, and return
/// `(sanitized_display_name, stored_name, server_safe_mime, byte_size)`.
pub fn save_verified_upload(
    upload_dir: &Path,
    raw_filename: &str,
    data: &[u8],
    kind: UploadKind,
    fallback_name: &str,
) -> Result<(String, String, &'static str, i64), AppError> {
    let clean_name = sanitize_display_filename(raw_filename, fallback_name);
    let ext = extract_extension(&clean_name);

    if !is_allowed_extension(kind, &ext) {
        return Err(AppError::BadRequest(format!(
            "Format berkas '{}' tidak diizinkan.",
            if ext.is_empty() { "tanpa ekstensi" } else { &ext }
        )));
    }

    if !matches_magic_bytes(&ext, data) {
        return Err(AppError::BadRequest(format!(
            "Isi berkas '{}' tidak sesuai dengan format {}.",
            clean_name, ext
        )));
    }

    std::fs::create_dir_all(upload_dir)?;
    let stored_name = format!("{}{}", Uuid::new_v4(), ext);
    std::fs::write(upload_dir.join(&stored_name), data)?;

    let safe_mime = safe_mime_for_ext(&ext);
    Ok((clean_name, stored_name, safe_mime, data.len() as i64))
}

/// Build an HTTP response for uploaded media or attachments with strict anti-XSS headers.
pub fn build_safe_media_response(
    contents: Vec<u8>,
    stored_name: &str,
    attachment_filename: Option<&str>,
) -> Result<Response, AppError> {
    let ext = extract_extension(stored_name);
    let safe_mime = safe_mime_for_ext(&ext);

    let mut builder = Response::builder()
        .header(header::CONTENT_TYPE, safe_mime)
        .header(
            header::X_CONTENT_TYPE_OPTIONS,
            HeaderValue::from_static("nosniff"),
        )
        .header(
            header::CONTENT_SECURITY_POLICY,
            HeaderValue::from_static("default-src 'none'; sandbox"),
        );

    if let Some(fname) = attachment_filename {
        let safe_fname = sanitize_header_filename(fname);
        let disposition = format!("attachment; filename=\"{}\"", safe_fname);
        builder = builder.header(header::CONTENT_DISPOSITION, disposition);
    }

    builder
        .body(contents.into())
        .map_err(|e| AppError::Internal(e.to_string()))
}
