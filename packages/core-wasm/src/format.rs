use crate::math;

// ── sRGB → CSS formatters ──────────────────────────────────────────────

/// sRGB gamma (0.0–1.0) → CSS hex string (`#RRGGBB` or `#RRGGBBAA`).
pub fn srgb_to_hex(r: f64, g: f64, b: f64, alpha: Option<f64>) -> String {
    let ri = (r.clamp(0.0, 1.0) * 255.0).round() as u8;
    let gi = (g.clamp(0.0, 1.0) * 255.0).round() as u8;
    let bi = (b.clamp(0.0, 1.0) * 255.0).round() as u8;
    let mut out = String::with_capacity(9);
    out.push('#');
    let alpha = alpha.map(|a| (a.clamp(0.0, 1.0) * 255.0).round() as u8);
    for byte in [ri, gi, bi].into_iter().chain(alpha) {
        for digit in [byte >> 4, byte & 15] {
            out.push(char::from(b"0123456789abcdef"[digit as usize]));
        }
    }
    out
}

// Alpha is not quantized to the display precision of the color channels.
// Delegate uncommon long decimals to the host's round-trip formatter.
#[cfg(target_arch = "wasm32")]
#[wasm_bindgen::prelude::wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_name = String)]
    fn alpha_string(a: f64) -> String;
}

#[cfg(not(target_arch = "wasm32"))]
fn alpha_string(a: f64) -> String {
    a.to_string()
}

fn finish_css(mut out: String, alpha: Option<f64>) -> String {
    if let Some(a) = alpha {
        out.push_str(" / ");
        let scaled = (a * 10_000.0).round() as u32;
        if f64::from(scaled) / 10_000.0 == a {
            decimal(&mut out, scaled, 10_000);
        } else {
            out.push_str(&alpha_string(a));
        }
    }
    out.push(')');
    out
}

pub fn srgb_to_rgb(r: f64, g: f64, b: f64, alpha: Option<f64>) -> String {
    let mut out = String::with_capacity(32);
    out.push_str("rgb(");
    for (i, channel) in [r, g, b].into_iter().enumerate() {
        if i != 0 {
            out.push(' ');
        }
        decimal(&mut out, (channel.clamp(0., 1.) * 255.).round() as u32, 1);
    }
    finish_css(out, alpha)
}

fn polar_css(prefix: &str, (h, a, b): (f64, f64, f64), alpha: Option<f64>) -> String {
    let mut out = String::with_capacity(40);
    out.push_str(prefix);
    decimal(&mut out, (h * 100.).round() as u32 % 36000, 100);
    for channel in [a, b] {
        out.push(' ');
        decimal(&mut out, (channel * 100.).round() as u32, 100);
        out.push('%');
    }
    finish_css(out, alpha)
}

pub fn srgb_to_hsl(r: f64, g: f64, b: f64, alpha: Option<f64>) -> String {
    polar_css("hsl(", math::srgb_to_hsl(r, g, b), alpha)
}

pub fn srgb_to_hwb(r: f64, g: f64, b: f64, alpha: Option<f64>) -> String {
    polar_css("hwb(", math::srgb_to_hwb(r, g, b), alpha)
}

/// `evenlch(L C h)`, with L and C as plain numbers as Evenlab writes them.
/// Five decimals bring every 8-bit color back unchanged.
pub fn evenlch_to_css([l, c, h]: [f64; 3], alpha: Option<f64>) -> String {
    let mut out = String::with_capacity(40);
    out.push_str("evenlch(");
    decimal(&mut out, (l * 100_000.0).round() as u32, 100_000);
    out.push(' ');
    decimal(&mut out, (c * 100_000.0).round() as u32, 100_000);
    out.push(' ');
    decimal(&mut out, (h * 100.0).round() as u32 % 36_000, 100);
    finish_css(out, alpha)
}

pub fn evenlab_to_css(lab: [f64; 3], alpha: Option<f64>) -> String {
    let mut out = String::with_capacity(40);
    out.push_str("evenlab");
    for (i, v) in lab.into_iter().enumerate() {
        out.push(if i == 0 { '(' } else { ' ' });
        let scaled = (v * 100_000.0).round() as i32;
        if scaled < 0 {
            out.push('-');
        }
        decimal(&mut out, scaled.unsigned_abs(), 100_000);
    }
    finish_css(out, alpha)
}

/// A gradient position. It may be negative or, in pixels, exceed 999.
pub fn position(value: f64) -> String {
    alpha_string((value * 10_000.0).round() / 10_000.0)
}

// Write a nonnegative, already rounded fixed-point value. The scale is a
// power of ten. Stop at the last nonzero digit, retaining leading zeros.
fn decimal(out: &mut String, mut value: u32, mut scale: u32) {
    let whole = value / scale;
    if whole >= 100 {
        out.push((b'0' + (whole / 100) as u8) as char);
    }
    if whole >= 10 {
        out.push((b'0' + (whole / 10 % 10) as u8) as char);
    }
    out.push((b'0' + (whole % 10) as u8) as char);
    value %= scale;
    if value != 0 {
        out.push('.');
        while value != 0 {
            scale /= 10;
            out.push((b'0' + (value / scale) as u8) as char);
            value %= scale;
        }
    }
}

/// Append an sRGB-derived OKLCH literal at the existing CSS precision.
pub fn oklch_to_css(l: f64, c: f64, h: f64, alpha: Option<f64>, out: &mut String) {
    let lightness = (l * 100.0 * 100.0).round() as u32;
    let chroma = (c * 100_000.0).round() as u32;
    let hue = if chroma < 20 {
        0
    } else {
        (h * 100.0).round() as u32 % 36_000
    };
    out.push_str("oklch(");
    decimal(out, lightness, 100);
    out.push_str("% ");
    decimal(out, chroma, 100_000);
    out.push(' ');
    decimal(out, hue, 100);
    if let Some(a) = alpha {
        out.push_str(" / ");
        decimal(out, (a * 10_000.0).round() as u32, 10_000);
    }
    out.push(')');
}

#[cfg(test)]
mod tests {
    use super::*;

    // ── hex ──

    #[test]
    fn hex_red() {
        assert_eq!(srgb_to_hex(1.0, 0.0, 0.0, None), "#ff0000");
    }

    #[test]
    fn hex_green() {
        assert_eq!(srgb_to_hex(0.0, 1.0, 0.0, None), "#00ff00");
    }

    #[test]
    fn hex_white() {
        assert_eq!(srgb_to_hex(1.0, 1.0, 1.0, None), "#ffffff");
    }

    #[test]
    fn hex_black() {
        assert_eq!(srgb_to_hex(0.0, 0.0, 0.0, None), "#000000");
    }

    #[test]
    fn hex_with_alpha() {
        assert_eq!(srgb_to_hex(1.0, 0.0, 0.0, Some(0.5)), "#ff000080");
    }

    // ── rgb() ──

    #[test]
    fn rgb_red() {
        assert_eq!(srgb_to_rgb(1.0, 0.0, 0.0, None), "rgb(255 0 0)");
    }

    #[test]
    fn rgb_with_alpha() {
        assert_eq!(srgb_to_rgb(1.0, 0.0, 0.0, Some(0.5)), "rgb(255 0 0 / 0.5)");
    }

    // ── hsl() ──

    #[test]
    fn hsl_red() {
        assert_eq!(srgb_to_hsl(1.0, 0.0, 0.0, None), "hsl(0 100% 50%)");
    }

    #[test]
    fn hsl_blue() {
        assert_eq!(srgb_to_hsl(0.0, 0.0, 1.0, None), "hsl(240 100% 50%)");
    }

    #[test]
    fn hsl_white() {
        assert_eq!(srgb_to_hsl(1.0, 1.0, 1.0, None), "hsl(0 0% 100%)");
    }

    // ── hwb() ──

    #[test]
    fn hwb_red() {
        assert_eq!(srgb_to_hwb(1.0, 0.0, 0.0, None), "hwb(0 0% 0%)");
    }

    #[test]
    fn hwb_white() {
        assert_eq!(srgb_to_hwb(1.0, 1.0, 1.0, None), "hwb(0 100% 0%)");
    }

    #[test]
    fn hwb_black() {
        assert_eq!(srgb_to_hwb(0.0, 0.0, 0.0, None), "hwb(0 0% 100%)");
    }

    #[test]
    fn fixed_point_output_matches_the_decimal_grid() {
        let mut buf = String::new();
        for (scale, maximum) in [(100, 36_000), (10_000, 10_000), (100_000, 100_000)] {
            for value in 0..=maximum {
                buf.clear();
                decimal(&mut buf, value, scale);
                assert_eq!(buf, (f64::from(value) / f64::from(scale)).to_string());
            }
        }
    }

    #[test]
    fn format_hue_wrap_and_low_alpha() {
        let mut buf = String::new();
        oklch_to_css(0.001, 0.0002, 359.999, Some(0.0001), &mut buf);
        assert_eq!(buf, "oklch(0.1% 0.0002 0 / 0.0001)");
    }

    #[test]
    fn format_opaque() {
        let mut buf = String::new();
        oklch_to_css(0.5, 0.2, 180.0, None, &mut buf);
        assert_eq!(buf, "oklch(50% 0.2 180)");
    }

    #[test]
    fn format_with_alpha() {
        let mut buf = String::new();
        oklch_to_css(0.5, 0.2, 180.0, Some(0.5), &mut buf);
        assert_eq!(buf, "oklch(50% 0.2 180 / 0.5)");
    }

    #[test]
    fn format_achromatic_clamps_hue() {
        let mut buf = String::new();
        oklch_to_css(0.5, 0.0001, 45.0, None, &mut buf);
        assert_eq!(buf, "oklch(50% 0.0001 0)");
    }

    #[test]
    fn format_rounds_lightness() {
        // 0.12345 → 12.345 → rounds to 12.35
        let mut buf = String::new();
        oklch_to_css(0.12345, 0.2, 180.0, None, &mut buf);
        assert_eq!(buf, "oklch(12.35% 0.2 180)");
    }

    #[test]
    fn format_with_transparent_alpha() {
        let mut buf = String::new();
        oklch_to_css(1.0, 0.0, 0.0, Some(0.0), &mut buf);
        assert_eq!(buf, "oklch(100% 0 0 / 0)");
    }

    #[test]
    fn format_alpha_rounding() {
        // 0.123456 → rounds to 0.1235
        let mut buf = String::new();
        oklch_to_css(0.5, 0.2, 180.0, Some(0.123456), &mut buf);
        assert_eq!(buf, "oklch(50% 0.2 180 / 0.1235)");
    }
}
