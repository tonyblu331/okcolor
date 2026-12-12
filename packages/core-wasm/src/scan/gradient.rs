use super::ScanResult;
use super::ignore::ignored_until;
use super::replace::{replace_at_audit, replace_at_transform};
use super::token::{
    is_word_boundary, keyword_at, push_next_char, skip_modern_function,
    skip_relative_color_function, skip_url_function, skip_whitespace_and_comments,
    starts_with_ignore_ascii_case,
};

const GRADIENT_NAMES: &[&str] = &[
    "linear-gradient",
    "radial-gradient",
    "conic-gradient",
    "repeating-linear-gradient",
    "repeating-radial-gradient",
    "repeating-conic-gradient",
];

/// Check whether `bytes[i..]` starts with one of the gradient names.
pub(super) fn gradient_at(bytes: &[u8], i: usize) -> Option<usize> {
    for &name in GRADIENT_NAMES {
        if starts_with_ignore_ascii_case(&bytes[i..], name.as_bytes()) {
            let after = i + name.len();
            if after < bytes.len() && bytes[after] == b'(' {
                return Some(after);
            }
            return None;
        }
    }
    None
}

/// Interpolation and geometry share one comma-delimited prelude. A first
/// color stop, in contrast, must be separated from interpolation by a comma.
pub(super) fn interpolation_prefix(inner: &[u8]) -> &'static str {
    let mut i = 0;
    skip_whitespace_and_comments(inner, &mut i);
    let first = &inner[i..];
    // A substitution could expand to either geometry or a color stop.
    if starts_with_ignore_ascii_case(first, b"var(")
        || starts_with_ignore_ascii_case(first, b"env(")
    {
        return "";
    }
    let geometry = matches!(first.first(), Some(b'0'..=b'9' | b'+' | b'-' | b'.'))
        || matches!(
            first.first().map(u8::to_ascii_lowercase),
            Some(b't' | b'f' | b'a' | b'c' | b'e' | b'm')
        ) && [
            "to",
            "from",
            "at",
            "circle",
            "ellipse",
            "closest-side",
            "farthest-side",
            "closest-corner",
            "farthest-corner",
            "calc",
            "min",
            "max",
            "clamp",
        ]
        .iter()
        .any(|word| keyword_at(inner, i, word.as_bytes(), inner.len()));

    // Existing interpolation may precede or follow the geometry.
    while i < inner.len() {
        skip_whitespace_and_comments(inner, &mut i);
        match inner.get(i) {
            None | Some(b',') => break,
            Some(b'(') => {
                let Some(close) = super::token::find_close_paren(inner, i) else {
                    return "";
                };
                i = close + 1;
            }
            Some(b'"' | b'\'') => return "",
            _ if keyword_at(inner, i, b"in", inner.len()) => return "",
            _ => i += 1,
        }
    }
    if geometry { "in oklch " } else { "in oklch, " }
}

/// Walk gradient inner content, replacing colours (skip nested modern funcs).
/// Writes directly to `out` instead of returning a new String.
pub(super) fn process_gradient_inner(
    content: &str,
    stat: &mut ScanResult,
    mut out: Option<&mut super::sink::TransformSink>,
    absolute_start: usize,
    ignore_ranges: &[(usize, usize)],
) -> usize {
    let bytes = content.as_bytes();
    let mut i = 0;
    let limit = absolute_start + bytes.len();
    let mut ir_idx = 0usize;
    let mut matches = 0usize;

    while i < bytes.len() {
        if let Some(skip_to) = ignored_until(absolute_start + i, limit, ignore_ranges, &mut ir_idx)
        {
            let next = skip_to - absolute_start;
            if let Some(out) = out.as_deref_mut() {
                out.css.push_str(&content[i..next]);
            }
            i = next;
            continue;
        }

        // Skip comments & strings
        if i + 1 < bytes.len() && bytes[i] == b'/' && bytes[i + 1] == b'*' {
            let start = i;
            i += 2;
            while i + 1 < bytes.len() && !(bytes[i] == b'*' && bytes[i + 1] == b'/') {
                i += 1;
            }
            if i + 1 < bytes.len() {
                i += 2;
            } else {
                i = bytes.len();
            }
            if let Some(out) = out.as_deref_mut() {
                out.css.push_str(&content[start..i]);
            }
            continue;
        }
        if i + 1 < bytes.len() && bytes[i] == b'/' && bytes[i + 1] == b'/' {
            let start = i;
            i += 2;
            while i < bytes.len() && bytes[i] != b'\n' {
                i += 1;
            }
            if let Some(out) = out.as_deref_mut() {
                out.css.push_str(&content[start..i]);
            }
            continue;
        }
        if bytes[i] == b'"' || bytes[i] == b'\'' {
            let q = bytes[i];
            let start = i;
            i += 1;
            while i < bytes.len() {
                if bytes[i] == b'\\' {
                    i += 2;
                } else if bytes[i] == q {
                    i += 1;
                    break;
                } else {
                    i += 1;
                }
            }
            if let Some(out) = out.as_deref_mut() {
                out.css.push_str(&content[start..i]);
            }
            continue;
        }

        // Check for modern CSS functions (don't recurse into them)
        if (bytes[i] == b'#' || bytes[i].is_ascii_alphabetic()) && is_word_boundary(bytes, i) {
            if bytes[i] != b'#'
                && super::token::plain_ident_end(bytes, i).is_none()
                && let Some(end) = skip_url_function(bytes, i)
                    .or_else(|| skip_modern_function(bytes, i))
                    .or_else(|| skip_relative_color_function(bytes, i))
            {
                if let Some(out) = out.as_deref_mut() {
                    out.css.push_str(&content[i..end]);
                }
                i = end;
                continue;
            }

            // Replaced colour inside gradient
            if let Some(out) = out.as_deref_mut() {
                if let Some(ni) = replace_at_transform(bytes, i, stat, out, true, true) {
                    matches += 1;
                    i = ni;
                    continue;
                }
            } else if let Some(ni) = replace_at_audit(bytes, i, stat, true, true) {
                matches += 1;
                i = ni;
                continue;
            }
        }

        if let Some(out) = out.as_deref_mut() {
            push_next_char(content, &mut i, &mut out.css);
        } else {
            i += 1;
            continue;
        }
    }

    matches
}
