use super::ScanResult;
use super::ignore::ignored_until;
use super::replace::{replace_at_audit, replace_at_transform};
use super::token::{
    find_close_paren, func_color_type, is_word_boundary, keyword_at, push_next_char,
    skip_modern_function, skip_relative_color_function, skip_url_function,
    skip_whitespace_and_comments, slice, starts_with_ignore_ascii_case,
};
use crate::types::RawColor;
use crate::{evenlab, format, math, parse};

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

/// Goes before existing geometry. OKLab is the native space whose blends are
/// closest to Evenlab's; added stops make up the difference.
pub(super) const GEOMETRY_PREFIX: &str = "in oklab ";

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
        || [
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
    if geometry {
        GEOMETRY_PREFIX
    } else {
        "in oklab, "
    }
}

struct Stop<'a> {
    text: &'a str,
    color: Option<RawColor>,
    /// Zero, one or two positions as written.
    written: usize,
}

/// Rewrite the color stops so that the browser's OKLab blend follows Evenlab.
///
/// Returns `None` when positions cannot be resolved at build time: color
/// hints, substitutions, `calc()`, mixed units, or lengths without an end.
/// A stop with an unknown color is fine; the blends beside it stay as they are.
pub(super) fn add_evenlab_stops(inner: &str, geometry: bool) -> Option<String> {
    let bytes = inner.as_bytes();
    let quoted = bytes.iter().any(|b| matches!(b, b'"' | b'\'' | b'\\'));
    if quoted || bytes.windows(2).any(|w| w == b"/*" || w == b"//") {
        return None;
    }
    let mut stops: Vec<Stop> = Vec::new();
    // One entry per position: the stop it belongs to and where it is.
    let mut places: Vec<(usize, Option<f64>)> = Vec::new();
    let mut unit = "";
    let mut start = 0;
    let mut i = 0;
    let mut prelude = geometry;
    let mut out = String::with_capacity(inner.len() * 2);
    while i <= bytes.len() {
        if i < bytes.len() && bytes[i] != b',' {
            i = if bytes[i] == b'(' {
                find_close_paren(bytes, i)? + 1
            } else {
                i + 1
            };
            continue;
        }
        let text = slice(inner, start, i).trim();
        i += 1;
        start = i;
        if prelude {
            prelude = false;
            out.push_str(text);
            out.push_str(", ");
            continue;
        }

        // A hint or a preprocessor variable is not a color.
        let first = *text.as_bytes().first()?;
        if !(first == b'#' || first.is_ascii_alphabetic()) {
            return None;
        }
        let stop = text.as_bytes();
        let mut end = 0;
        while end < stop.len() && !stop[end].is_ascii_whitespace() {
            end = if stop[end] == b'(' {
                find_close_paren(stop, end)? + 1
            } else {
                end + 1
            };
        }
        let (name, positions) = (slice(text, 0, end), slice(text, end, text.len()));
        let index = stops.len();
        let mut written = 0;
        for position in positions.split_ascii_whitespace() {
            let number = position.trim_end_matches(|c: char| c == '%' || c.is_ascii_alphabetic());
            let value = parse::finite(number)?;
            let own_unit = slice(position, number.len(), position.len());
            if unit.is_empty() {
                unit = own_unit;
            } else if !own_unit.eq_ignore_ascii_case(unit) && value != 0.0 {
                return None;
            }
            // An earlier bare zero is fine in any unit; other bare numbers are not.
            if own_unit.is_empty() && value != 0.0 {
                return None;
            }
            places.push((index, Some(value)));
            written += 1;
        }
        if written > 2 {
            return None;
        }
        if written == 0 {
            places.push((index, None));
        }
        // Native functions can hold wide-gamut colors, which would be clipped here.
        let native = [
            b"ok" as &[u8],
            b"lab(",
            b"lch(",
            b"light-dark(",
            b"color-mix(",
        ]
        .iter()
        .any(|prefix| starts_with_ignore_ascii_case(stop, prefix));
        let color = if native {
            None
        } else {
            parse::parse_single_color(name)
        };
        // Other calls may be positions, as calc() is, or several stops, as var().
        if color.is_none() && !native && name.contains('(') && func_color_type(stop, 0).is_none() {
            return None;
        }
        stops.push(Stop {
            text,
            color,
            written,
        });
    }
    if stops.len() < 2 {
        return None;
    }
    resolve_places(&mut places, &mut unit)?;

    let last = places.len() - 1;
    for (n, &(index, place)) in places.iter().enumerate() {
        let (stop, at) = (&stops[index], place?);
        if n == 0 || places[n - 1].0 != index {
            out.push_str(stop.text);
            // Added neighbors would otherwise pull this stop off its place.
            if stop.written == 0 && n != 0 && n != last {
                out.push(' ');
                out.push_str(&format::position(at));
                out.push_str(unit);
            }
        }
        if n == last {
            break;
        }
        let (next_index, next_place) = places[n + 1];
        if next_index == index {
            continue;
        }
        let next = next_place?;
        if let (Some(from), Some(to)) = (&stop.color, &stops[next_index].color) {
            push_blend(&mut out, from, to, at, next, unit);
        }
        out.push_str(", ");
    }
    Some(out)
}

/// Fill in and order positions as CSS Images does for color stops.
fn resolve_places(places: &mut [(usize, Option<f64>)], unit: &mut &str) -> Option<()> {
    if unit.is_empty() {
        *unit = "%";
    }
    let last = places.len() - 1;
    places[0].1.get_or_insert(0.0);
    if places[last].1.is_none() {
        places[last].1 = Some(match *unit {
            "%" => 100.0,
            "deg" => 360.0,
            "turn" => 1.0,
            _ => return None,
        });
    }
    let mut known = 0;
    for i in 1..places.len() {
        let before = places[known].1?;
        if let Some(at) = places[i].1 {
            let at = at.max(before);
            let step = (at - before) / (i - known) as f64;
            for (n, place) in places[known + 1..i].iter_mut().enumerate() {
                place.1 = Some(before + step * (n + 1) as f64);
            }
            places[i].1 = Some(at);
            known = i;
        }
    }
    Some(())
}

fn push_blend(out: &mut String, from: &RawColor, to: &RawColor, at: f64, next: f64, unit: &str) {
    let (a0, a1) = (from.alpha.unwrap_or(1.0), to.alpha.unwrap_or(1.0));
    // A fade to nothing keeps its color, and a hard edge has no blend.
    if a0 <= 0.0 || a1 <= 0.0 || next <= at {
        return;
    }
    let (p, q) = (evenlab::from_raw(from), evenlab::from_raw(to));
    let mut shares = Vec::new();
    evenlab::blend_stops(p, q, 0.0, 1.0, &mut shares);
    for share in shares {
        // CSS premultiplies: a color counts for less the more see-through it is.
        let t = share * a0 / (a1 + share * (a0 - a1));
        let alpha = (from.alpha.is_some() || to.alpha.is_some()).then_some(a0 + (a1 - a0) * t);
        let raw = evenlab::blend(p, q, share, alpha);
        let (l, c, h, alpha) = math::raw_to_oklch(raw.r, raw.g, raw.b, raw.alpha);
        out.push_str(", ");
        format::oklch_to_css(l, c, h, alpha, out);
        out.push(' ');
        out.push_str(&format::position(at + (next - at) * t));
        out.push_str(unit);
    }
}

/// Walk gradient inner content, replacing colours (skip nested modern funcs).
/// Writes directly to `out` instead of returning a new String.
pub(super) fn process_gradient_inner(
    content: &str,
    stat: &mut ScanResult,
    mut out: Option<&mut String>,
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
                out.push_str(slice(content, i, next));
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
                out.push_str(slice(content, start, i));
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
                out.push_str(slice(content, start, i));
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
                out.push_str(slice(content, start, i));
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
                    out.push_str(slice(content, i, end));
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
            push_next_char(content, &mut i, out);
        } else {
            i += 1;
            continue;
        }
    }

    matches
}
