use crate::evenlab;
use crate::math;
use crate::named;
use crate::types::RawColor;

// ── Char helpers ───────────────────────────────────────────────────────

fn hex_val(c: u8) -> u8 {
    match c {
        b'0'..=b'9' => c - b'0',
        b'a'..=b'f' => c - b'a' + 10,
        b'A'..=b'F' => c - b'A' + 10,
        _ => 0,
    }
}

// ── Hex ────────────────────────────────────────────────────────────────

/// Parse `#RRGGBB`, `#RGB`, `#RRGGBBAA`, or `#RGBA` to `RawColor`.
pub fn parse_hex(digits: &[u8]) -> Option<RawColor> {
    if !digits.iter().all(u8::is_ascii_hexdigit) {
        return None;
    }
    let (r, g, b, alpha) = match digits.len() {
        3 => (
            hex_val(digits[0]) * 17,
            hex_val(digits[1]) * 17,
            hex_val(digits[2]) * 17,
            None,
        ),
        4 => (
            hex_val(digits[0]) * 17,
            hex_val(digits[1]) * 17,
            hex_val(digits[2]) * 17,
            Some(hex_val(digits[3]) as f64 / 15.0),
        ),
        6 => (
            hex_val(digits[0]) * 16 + hex_val(digits[1]),
            hex_val(digits[2]) * 16 + hex_val(digits[3]),
            hex_val(digits[4]) * 16 + hex_val(digits[5]),
            None,
        ),
        8 => (
            hex_val(digits[0]) * 16 + hex_val(digits[1]),
            hex_val(digits[2]) * 16 + hex_val(digits[3]),
            hex_val(digits[4]) * 16 + hex_val(digits[5]),
            Some((hex_val(digits[6]) * 16 + hex_val(digits[7])) as f64 / 255.0),
        ),
        _ => return None,
    };
    Some(RawColor {
        r: r as f64 / 255.0,
        g: g as f64 / 255.0,
        b: b as f64 / 255.0,
        alpha,
    })
}

// ─── RGB ───

pub fn parse_rgb(tokens: &[&str]) -> Option<RawColor> {
    if tokens.len() < 3 {
        return None;
    }
    Some(RawColor {
        r: rgb_channel(tokens[0])?,
        g: rgb_channel(tokens[1])?,
        b: rgb_channel(tokens[2])?,
        alpha: alpha(&tokens[3..])?,
    })
}

// ─── HSL ───

pub fn parse_hsl(tokens: &[&str]) -> Option<RawColor> {
    if tokens.len() < 3 {
        return None;
    }
    let (r, g, b) = math::hsl_to_srgb(
        parse_angle(tokens[0])?,
        percent(tokens[1])?,
        percent(tokens[2])?,
    );
    Some(RawColor {
        r,
        g,
        b,
        alpha: alpha(&tokens[3..])?,
    })
}

// ─── HWB ───

pub fn parse_hwb(tokens: &[&str]) -> Option<RawColor> {
    if tokens.len() < 3 {
        return None;
    }
    let (r, g, b) = math::hwb_to_srgb(
        parse_angle(tokens[0])?,
        percent(tokens[1])?,
        percent(tokens[2])?,
    );
    Some(RawColor {
        r,
        g,
        b,
        alpha: alpha(&tokens[3..])?,
    })
}

// ─── oklch() ───

/// Parse `oklch(L C H / alpha)` to `RawColor`.
/// L may be 0–1 or 0%–100%; C is chroma; H is hue in degrees.
pub fn parse_oklch(tokens: &[&str]) -> Option<RawColor> {
    if tokens.len() < 3 {
        return None;
    }
    let raw_l = fraction(tokens[0])?.clamp(0.0, 1.0);
    let c = match tokens[1].strip_suffix('%') {
        Some(n) => finite(n)? * 0.004,
        None => finite(tokens[1])?,
    }
    .max(0.0);
    let h = parse_angle(tokens[2])?;
    let (r, g, b) = math::oklch_to_srgb(raw_l, c, h);
    Some(RawColor {
        r,
        g,
        b,
        alpha: alpha(&tokens[3..])?,
    })
}

// ─── evenlab() and evenlch() ───

/// `evenlab(L a b)` or `evenlch(L C h)`. Percentages are shares of 1 for
/// lightness and 0.4 for the rest, and `none` is 0. Browsers know neither
/// function, so colors outside sRGB are fitted instead of left in place.
fn parse_evenlab(tokens: &[&str], polar: bool) -> Option<RawColor> {
    let number = |s: &str, full: f64| {
        if s.eq_ignore_ascii_case("none") {
            return Some(0.0);
        }
        match s.strip_suffix('%') {
            Some(n) => Some(finite(n)? * full / 100.0),
            None => finite(s),
        }
    };
    let l = number(tokens[0], 1.0)?.clamp(0.0, 1.0);
    let x = number(tokens[1], 0.4)?;
    let lab = if polar {
        let h = if tokens[2].eq_ignore_ascii_case("none") {
            0.0
        } else {
            parse_angle(tokens[2])?
        };
        evenlab::from_lch([l, x.max(0.0), h])
    } else {
        [l, x, number(tokens[2], 0.4)?]
    };
    Some(evenlab::to_raw(lab, alpha(&tokens[3..])?))
}

// ─── color(srgb …) ───

pub fn parse_color_srgb(tokens: &[&str]) -> Option<RawColor> {
    if tokens.len() < 4 || !tokens[0].eq_ignore_ascii_case("srgb") {
        return None;
    }
    let r = fraction(tokens[1])?;
    let g = fraction(tokens[2])?;
    let b = fraction(tokens[3])?;
    // Leave extended-range sRGB in CSS rather than emitting invalid lightness.
    if ![r, g, b].iter().all(|v| (0.0..=1.0).contains(v)) {
        return None;
    }
    Some(RawColor {
        r,
        g,
        b,
        alpha: alpha(&tokens[4..])?,
    })
}

// ─── Named ───

pub fn parse_named(name: &[u8]) -> Option<RawColor> {
    parse_named_lowered(&name.to_ascii_lowercase())
}

/// Same as `parse_named` but assumes bytes are already lowercased.
pub fn parse_named_lowered(name: &[u8]) -> Option<RawColor> {
    let name_str = std::str::from_utf8(name).ok()?;
    let [rr, gg, bb] = named::lookup(name_str)?;
    Some(RawColor {
        r: rr as f64 / 255.0,
        g: gg as f64 / 255.0,
        b: bb as f64 / 255.0,
        alpha: None,
    })
}

// Parse only complete literal functions. Dynamic values stay in the stylesheet.
pub fn parse_function(name: &str, body: &str) -> Option<RawColor> {
    let mut tokens = [""; 5];
    let mut count = 0;
    let srgb = name.eq_ignore_ascii_case("color");
    let rgb = name.eq_ignore_ascii_case("rgb") || name.eq_ignore_ascii_case("rgba");
    let hsl = name.eq_ignore_ascii_case("hsl") || name.eq_ignore_ascii_case("hsla");
    if body.contains(',') {
        if !rgb && !hsl {
            return None;
        }
        for value in body.split(',') {
            *tokens.get_mut(count)? = value.trim();
            count += 1;
        }
    } else {
        let (channels, opacity) = match body.split_once('/') {
            Some((channels, a)) => (channels, Some(a.trim())),
            None => (body, None),
        };
        for value in channels.split_ascii_whitespace() {
            *tokens.get_mut(count)? = value;
            count += 1;
        }
        if count != 3 + usize::from(srgb) {
            return None;
        }
        if let Some(a) = opacity {
            tokens[count] = a;
            count += 1;
        }
    }
    let args = &tokens[..count];
    if rgb {
        parse_rgb(args)
    } else if hsl {
        parse_hsl(args)
    } else if srgb {
        parse_color_srgb(args)
    } else if name.eq_ignore_ascii_case("hwb") {
        parse_hwb(args)
    } else if name.eq_ignore_ascii_case("oklch") {
        parse_oklch(args)
    } else if name.eq_ignore_ascii_case("evenlch") {
        parse_evenlab(args, true)
    } else if name.eq_ignore_ascii_case("evenlab") {
        parse_evenlab(args, false)
    } else {
        None
    }
}

// Short CSS decimals fit exactly in a u32. A single f64 division by an
// exact power of ten gives the correctly rounded result. Keep long and
// scientific literals on the platform's full-precision conversion path.
pub fn finite(s: &str) -> Option<f64> {
    let bytes = s.as_bytes();
    let negative = bytes.first() == Some(&b'-');
    let start = usize::from(negative || bytes.first() == Some(&b'+'));
    let digits = &bytes[start..];
    if digits.is_empty() {
        return None;
    }
    if digits.len() > 9 {
        return long_decimal(s);
    }
    let mut value = 0_u32;
    let mut decimal = None;
    for (i, &b) in digits.iter().enumerate() {
        match b {
            b'0'..=b'9' => value = value * 10 + u32::from(b - b'0'),
            b'.' if decimal.is_none() && digits.len() > 1 => decimal = Some(i),
            b'e' | b'E' => return long_decimal(s),
            _ => return None,
        }
    }
    let signed = if negative {
        -f64::from(value)
    } else {
        f64::from(value)
    };
    const POWERS: [f64; 9] = [1., 10., 100., 1e3, 1e4, 1e5, 1e6, 1e7, 1e8];
    Some(match decimal {
        Some(i) => signed / POWERS[digits.len() - i - 1],
        None => signed,
    })
}

#[cfg(not(target_arch = "wasm32"))]
fn long_decimal(s: &str) -> Option<f64> {
    s.parse::<f64>().ok().filter(|v| v.is_finite())
}

#[cfg(target_arch = "wasm32")]
fn long_decimal(s: &str) -> Option<f64> {
    use wasm_bindgen::prelude::*;
    #[wasm_bindgen]
    extern "C" {
        #[wasm_bindgen(js_name = Number)]
        fn number(s: &str) -> f64;
    }
    // Number also accepts hex, whitespace and binary. Only permit decimal syntax.
    if !s
        .bytes()
        .all(|b| matches!(b, b'0'..=b'9' | b'.' | b'+' | b'-' | b'e' | b'E'))
    {
        return None;
    }
    let value = number(s);
    value.is_finite().then_some(value)
}

fn fraction(s: &str) -> Option<f64> {
    match s.strip_suffix('%') {
        Some(n) => Some(finite(n)? / 100.0),
        None => finite(s),
    }
}

fn rgb_channel(s: &str) -> Option<f64> {
    let value = match s.strip_suffix('%') {
        Some(n) => finite(n)? / 100.0,
        None => finite(s)? / 255.0,
    };
    Some(value.clamp(0.0, 1.0))
}

fn percent(s: &str) -> Option<f64> {
    finite(s.strip_suffix('%').unwrap_or(s))
}

fn parse_angle(s: &str) -> Option<f64> {
    let n = s.trim_end_matches(|c: char| c.is_ascii_alphabetic());
    let unit = s.get(n.len()..)?;
    let value = finite(n)?;
    let degrees = if unit.is_empty() || unit.eq_ignore_ascii_case("deg") {
        value
    } else if unit.eq_ignore_ascii_case("turn") {
        value * 360.0
    } else if unit.eq_ignore_ascii_case("grad") {
        value * 0.9
    } else if unit.eq_ignore_ascii_case("rad") {
        value.to_degrees()
    } else {
        return None;
    };
    degrees.is_finite().then_some(degrees.rem_euclid(360.0))
}

// An absent alpha is valid. An invalid alpha rejects the whole color.
fn alpha(rest: &[&str]) -> Option<Option<f64>> {
    match rest {
        [] => Some(None),
        [a] => Some(Some(fraction(a)?.clamp(0.0, 1.0))),
        _ => None,
    }
}

pub fn parse_single_color(input: &str) -> Option<RawColor> {
    let input = input.trim();
    if let Some(rest) = input.strip_prefix('#') {
        return parse_hex(rest.as_bytes());
    }
    if let Some((name, body)) = input.split_once('(') {
        return parse_function(name, body.strip_suffix(')')?);
    }
    parse_named(input.as_bytes())
}

// ─── Tests ─────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hex_6_red() {
        let p = parse_hex(b"ff0000").unwrap();
        approx_delta(p.r, 1.0, 1e-4);
        approx(p.g, 0.0);
        approx(p.b, 0.0);
        assert_eq!(p.alpha, None);
    }

    #[test]
    fn hex_3_red() {
        let p = parse_hex(b"f00").unwrap();
        approx_delta(p.r, 1.0, 1e-4);
    }

    #[test]
    fn hex_8_with_alpha() {
        let p = parse_hex(b"ff000080").unwrap();
        approx_delta(p.alpha.unwrap(), 0.50196, 1e-4);
    }

    #[test]
    fn hex_4_short_alpha() {
        let p = parse_hex(b"f008").unwrap();
        approx_delta(p.alpha.unwrap(), 0.5333, 1e-3);
    }

    #[test]
    fn hex_invalid_length() {
        assert!(parse_hex(b"ff").is_none());
        assert!(parse_hex(b"fffff").is_none());
    }

    #[test]
    fn rgb_comma() {
        let p = parse_rgb(&["255", "0", "0"]).unwrap();
        approx_delta(p.r, 1.0, 1e-4);
        approx(p.g, 0.0);
    }

    #[test]
    fn rgb_percent() {
        let p = parse_rgb(&["100%", "0%", "0%"]).unwrap();
        approx_delta(p.r, 1.0, 1e-4);
    }

    #[test]
    fn rgb_with_alpha() {
        let p = parse_rgb(&["255", "0", "0", "0.5"]).unwrap();
        assert_eq!(p.alpha, Some(0.5));
    }

    #[test]
    fn rgb_with_alpha_percent() {
        let p = parse_rgb(&["255", "0", "0", "50%"]).unwrap();
        approx_delta(p.alpha.unwrap(), 0.5, 1e-4);
    }

    #[test]
    fn hsl_red() {
        let p = parse_hsl(&["0", "100%", "50%"]).unwrap();
        approx_delta(p.r, 1.0, 1e-4);
        approx(p.g, 0.0);
        approx(p.b, 0.0);
    }

    #[test]
    fn hsl_with_alpha() {
        let p = parse_hsl(&["0", "100%", "50%", "0.5"]).unwrap();
        assert_eq!(p.alpha, Some(0.5));
    }

    #[test]
    fn hwb_red() {
        let p = parse_hwb(&["0", "0%", "0%"]).unwrap();
        approx_delta(p.r, 1.0, 1e-4);
        approx(p.g, 0.0);
        approx(p.b, 0.0);
    }

    #[test]
    fn hwb_white() {
        let p = parse_hwb(&["0", "100%", "0%"]).unwrap();
        approx_delta(p.r, 1.0, 1e-4);
        approx_delta(p.g, 1.0, 1e-4);
        approx_delta(p.b, 1.0, 1e-4);
    }

    #[test]
    fn hwb_with_white_and_black() {
        let p = parse_hwb(&["0", "20%", "30%"]).unwrap();
        approx_delta(p.r, 0.7, 1e-4);
        approx_delta(p.g, 0.2, 1e-4);
        approx_delta(p.b, 0.2, 1e-4);
    }

    #[test]
    fn color_srgb() {
        let p = parse_color_srgb(&["srgb", "1", "0", "0"]).unwrap();
        approx_delta(p.r, 1.0, 1e-4);
        approx(p.g, 0.0);
        approx(p.b, 0.0);
    }

    #[test]
    fn color_srgb_with_alpha() {
        let p = parse_color_srgb(&["srgb", "1", "0", "0", "0.5"]).unwrap();
        assert_eq!(p.alpha, Some(0.5));
    }

    #[test]
    fn named_red() {
        let p = parse_named(b"red").unwrap();
        approx_delta(p.r, 1.0, 1e-4);
        approx(p.g, 0.0);
        approx(p.b, 0.0);
    }

    #[test]
    fn named_case_insensitive() {
        let p = parse_named(b"RED").unwrap();
        approx_delta(p.r, 1.0, 1e-4);
    }

    #[test]
    fn named_transparent_not_found() {
        assert!(parse_named(b"transparent").is_none());
    }

    #[test]
    fn named_lowered_red() {
        let p = parse_named_lowered(b"red").unwrap();
        approx_delta(p.r, 1.0, 1e-4);
    }

    #[test]
    fn named_lowered_uppercase_still_works() {
        // parse_named_lowered doesn't lowercase, so "RED" fails
        assert!(parse_named_lowered(b"RED").is_none());
    }

    fn approx_delta(a: f64, b: f64, delta: f64) {
        assert!((a - b).abs() < delta, "expected {b} ±{delta}, got {a}");
    }

    fn approx(a: f64, b: f64) {
        assert!((a - b).abs() < 1e-6, "expected {b}, got {a}");
    }

    // ── oklch() ──

    #[test]
    fn parse_oklch_red() {
        let p = parse_oklch(&["0.62796", "0.25768", "29.2339"]).unwrap();
        approx_delta(p.r, 1.0, 2e-3);
        approx_delta(p.g, 0.0, 2e-3);
        approx_delta(p.b, 0.0, 2e-3);
        assert_eq!(p.alpha, None);
    }

    #[test]
    fn parse_oklch_with_percent_lightness() {
        let p = parse_oklch(&["62.796%", "0.25768", "29.2339"]).unwrap();
        approx_delta(p.r, 1.0, 2e-3);
        approx_delta(p.g, 0.0, 2e-3);
        approx_delta(p.b, 0.0, 2e-3);
    }

    #[test]
    fn parse_oklch_via_single_color() {
        let p = parse_single_color("oklch(62.796% 0.25768 29.2339)").unwrap();
        approx_delta(p.r, 1.0, 2e-3);
        approx_delta(p.g, 0.0, 2e-3);
        approx_delta(p.b, 0.0, 2e-3);
    }

    #[test]
    fn parse_oklch_invalid() {
        assert!(parse_oklch(&[""]).is_none());
        assert!(parse_oklch(&["0.5", "0.1"]).is_none());
    }
}
