//! Evenlab 0.1: conversions, gamut fitting and gradient blending.
//!
//! Ported from https://meetevenlab.vercel.app (evenlab.js).
//! SPDX-License-Identifier: MIT. Copyright (c) 2026 The Evenlab authors.
//! The full notice is in THIRD_PARTY_NOTICES.md.

use crate::math;
use crate::types::RawColor;

pub type Vec3 = [f64; 3];

/// Linear sRGB → [l, y, s]. Every row maps white to 1.
const TO_LYS: [Vec3; 3] = [
    [0.425051145083, 0.523760442886, 0.051188412029],
    [0.212639005871, 0.715168678767, 0.072192315360],
    [0.071553625417, 0.266547804043, 0.661898570539],
];
const FROM_LYS: [Vec3; 3] = [
    [3.713295097574, -2.723132836035, 0.009837738461],
    [-1.108607428361, 2.270514136623, -0.161906708262],
    [0.045017696709, -0.619959837533, 1.574942140823],
];

// Opponent matrix, applied to [f(l) − f(y), f(y) − f(s)].
const A: [[f64; 2]; 2] = [[3.935, -0.6056], [0.2014, 1.881]];
const DET: f64 = A[0][0] * A[1][1] - A[0][1] * A[1][0];

// Open chroma c is squeezed to C = GAIN·c / (1 + SQUEEZE·c).
const GAIN: f64 = 1.3;
const SQUEEZE: f64 = 1.5;

// Channel overshoot that is rounding noise rather than an unshowable color.
const TOLERANCE: f64 = 1e-4;

// Largest OKLab distance between a blend and what the browser shows for it.
const MAX_BLEND_ERROR: f64 = 0.01;

fn times(m: &[Vec3; 3], v: Vec3) -> Vec3 {
    m.map(|row| row[0] * v[0] + row[1] * v[1] + row[2] * v[2])
}

/// The CIELAB curve and its inverse.
fn f(t: f64) -> f64 {
    if t > 216.0 / 24389.0 {
        t.cbrt()
    } else {
        t * (841.0 / 108.0) + 4.0 / 29.0
    }
}

fn f_inverse(u: f64) -> f64 {
    if u > 6.0 / 29.0 {
        u * u * u
    } else {
        (u - 4.0 / 29.0) * (108.0 / 841.0)
    }
}

/// Factor that undoes the squeeze. Bounded, so any chroma gives some color.
fn opening(chroma: f64) -> f64 {
    1.0 / (GAIN - SQUEEZE * chroma).max(0.1)
}

fn chroma([_, a, b]: Vec3) -> f64 {
    (a * a + b * b).sqrt()
}

fn from_linear(rgb: Vec3) -> Vec3 {
    let [l, y, s] = times(&TO_LYS, rgb).map(f);
    let (ly, ys) = (l - y, y - s);
    let a = A[0][0] * ly + A[0][1] * ys;
    let b = A[1][0] * ly + A[1][1] * ys;
    let k = GAIN / (1.0 + SQUEEZE * chroma([0.0, a, b]));
    [1.16 * y - 0.16, a * k, b * k]
}

fn to_linear(lab: Vec3) -> Vec3 {
    let y = (lab[0] + 0.16) / 1.16;
    let k = opening(chroma(lab)) / DET;
    let (a, b) = (lab[1] * k, lab[2] * k);
    let l = y + A[1][1] * a - A[0][1] * b;
    let s = y + A[1][0] * a - A[0][0] * b;
    times(&FROM_LYS, [l, y, s].map(f_inverse))
}

pub fn from_raw(raw: &RawColor) -> Vec3 {
    from_linear([raw.r, raw.g, raw.b].map(math::srgb_gamma_to_linear))
}

/// Linear sRGB of a color. What sRGB cannot show loses chroma at the same
/// lightness, so its luminance and contrast stay as written.
fn fit([l, a, b]: Vec3) -> Vec3 {
    let l = l.clamp(0.0, 1.0);
    let shows = |rgb: &Vec3| {
        rgb.iter()
            .all(|v| (-TOLERANCE..=1.0 + TOLERANCE).contains(v))
    };
    let mut rgb = to_linear([l, a, b]);
    if !shows(&rgb) {
        // No color reaches a chroma of 1. Starting there bounds the search.
        let start = 1.0 / chroma([l, a, b]).max(1.0);
        let (mut low, mut high) = (0.0, start);
        for _ in 0..24 {
            let k = (low + high) / 2.0;
            if shows(&to_linear([l, a * k, b * k])) {
                low = k;
            } else {
                high = k;
            }
        }
        rgb = to_linear([l, a * low, b * low]);
    }
    rgb.map(|v| v.clamp(0.0, 1.0))
}

pub fn to_raw(lab: Vec3, alpha: Option<f64>) -> RawColor {
    let [r, g, b] = fit(lab).map(math::srgb_linear_to_gamma);
    RawColor { r, g, b, alpha }
}

// ── Evenlch ────────────────────────────────────────────────────────────

/// How far a perceived hue lies from its angle in the a-b plane (radians).
fn hue_offset(l: f64, chroma: f64, hue: f64) -> f64 {
    let open = chroma * opening(chroma);
    let q = open / (1.0 + open);
    let w = l - 0.5;
    let (sin, cos) = hue.sin_cos();
    // powf is already linked in for the sRGB curve; exp is not.
    let bump = std::f64::consts::E.powf(-4.0 * (1.0 + sin));
    q * (-0.0292 - 0.1398 * cos - 0.0754 * sin - 0.5594 * bump)
        + w * (0.0557 - 0.0988 * cos - 0.2376 * sin + 0.1603 * bump)
}

/// [L, C, h in degrees] → [L, a, b].
pub fn from_lch([l, c, h]: Vec3) -> Vec3 {
    let hue = h.to_radians();
    let (sin, cos) = (hue - hue_offset(l, c, hue)).sin_cos();
    [l, c * cos, c * sin]
}

/// [L, a, b] → [L, C, h in degrees]. Grays have no hue and get 0.
pub fn to_lch(lab: Vec3) -> Vec3 {
    let [l, a, b] = lab;
    let c = chroma(lab);
    if c < 1e-6 {
        return [l, 0.0, 0.0];
    }
    let angle = b.atan2(a);
    let mut hue = angle;
    // The offset changes slowly with hue, so this contracts to the solution.
    for _ in 0..32 {
        hue = angle + hue_offset(l, c, hue);
    }
    [l, c, hue.to_degrees().rem_euclid(360.0)]
}

// ── Blending ───────────────────────────────────────────────────────────

fn mix(p: Vec3, q: Vec3, t: f64) -> Vec3 {
    [0, 1, 2].map(|i| p[i] + (q[i] - p[i]) * t)
}

fn blend_oklab(p: Vec3, q: Vec3, t: f64) -> Vec3 {
    math::linear_rgb_to_oklab(fit(mix(p, q, t)))
}

/// Shares of `q` at which a gradient needs a stop for the browser's OKLab
/// blend to follow the straight Evenlab line from `p` to `q`.
pub fn blend_stops(p: Vec3, q: Vec3, t0: f64, t1: f64, stops: &mut Vec<f64>) {
    let (start, end) = (blend_oklab(p, q, t0), blend_oklab(p, q, t1));
    let close = [0.25, 0.5, 0.75].into_iter().all(|k| {
        let shown = mix(start, end, k);
        let wanted = blend_oklab(p, q, t0 + (t1 - t0) * k);
        let distance: f64 = (0..3).map(|i| (shown[i] - wanted[i]).powi(2)).sum();
        distance <= MAX_BLEND_ERROR * MAX_BLEND_ERROR
    });
    if close || t1 - t0 < 0.1 {
        return;
    }
    let middle = (t0 + t1) / 2.0;
    blend_stops(p, q, t0, middle, stops);
    stops.push(middle);
    blend_stops(p, q, middle, t1, stops);
}

pub fn blend(p: Vec3, q: Vec3, t: f64, alpha: Option<f64>) -> RawColor {
    to_raw(mix(p, q, t), alpha)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn raw(r: u8, g: u8, b: u8) -> RawColor {
        let [r, g, b] = [r, g, b].map(|v| f64::from(v) / 255.0);
        RawColor {
            r,
            g,
            b,
            alpha: None,
        }
    }

    #[test]
    fn round_trips_through_both_forms() {
        for n in 0..4096_u32 {
            let [r, g, b, _] = n.wrapping_mul(0x9e37_79b9).to_le_bytes();
            let color = raw(r, g, b);
            let lab = from_raw(&color);
            for back in [to_raw(lab, None), to_raw(from_lch(to_lch(lab)), None)] {
                for (x, y) in [(back.r, color.r), (back.g, color.g), (back.b, color.b)] {
                    assert!((x - y).abs() < 1e-6, "{r} {g} {b}: {x} {y}");
                }
            }
        }
    }

    #[test]
    fn fitting_keeps_lightness() {
        for h in 0..360 {
            for l in [0.1, 0.5, 0.9] {
                let color = to_raw(from_lch([l, 0.8, f64::from(h)]), None);
                assert!((from_raw(&color)[0] - l).abs() < 1e-3, "{l} {h}");
            }
        }
    }

    #[test]
    fn extreme_input_stays_finite() {
        for lab in [[9.0, 1e300, -1e300], [-1.0, 0.5, 0.0], [0.5, 1e9, 0.0]] {
            let color = to_raw(lab, None);
            assert!(color.r.is_finite() && color.g.is_finite() && color.b.is_finite());
        }
    }
}
