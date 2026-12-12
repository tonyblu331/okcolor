use super::ScanResult;
use super::gradient::{interpolation_prefix, process_gradient_inner};
use super::replace::{replace_at_audit, replace_at_transform};
use super::token::push_next_char;

#[derive(Default)]
struct Emission {
    rgb: [u64; 3],
    range: std::ops::Range<usize>,
}

pub(super) struct TransformSink {
    pub(super) css: String,
    // Ranges into the append-only output. A gradient rolls back only when
    // it emitted zero colors, so every cached replacement remains valid.
    emitted: [Emission; 16],
}

impl TransformSink {
    pub(super) fn push_color(&mut self, raw: crate::types::RawColor) {
        let crate::types::RawColor { r, g, b, alpha } = raw;
        // Only opaque literals share text. Verify all channel bits on a hit.
        let rgb = [r.to_bits(), g.to_bits(), b.to_bits()];
        let slot = alpha.is_none().then(|| {
            let hash = rgb[0] ^ rgb[1].rotate_left(4) ^ rgb[2].rotate_left(8);
            &mut self.emitted[(hash.wrapping_mul(0x9e37_79b9_7f4a_7c15) >> 60) as usize]
        });
        if let Some(entry) = &slot
            && !entry.range.is_empty()
            && entry.rgb == rgb
        {
            self.css.extend_from_within(entry.range.clone());
            return;
        }
        let start = self.css.len();
        let (l, c, h, _) = crate::math::raw_to_oklch(r, g, b, alpha);
        crate::format::oklch_to_css(l, c, h, alpha, &mut self.css);
        if let Some(entry) = slot {
            *entry = Emission {
                rgb,
                range: start..self.css.len(),
            };
        }
    }

    pub(super) fn with_capacity(capacity: usize) -> Self {
        Self {
            css: String::with_capacity(capacity),
            emitted: Default::default(),
        }
    }
}

pub(super) struct AuditSink;

pub(super) struct GradientMatch<'a> {
    pub(super) input: &'a str,
    pub(super) name_end: usize,
    pub(super) close: usize,
    pub(super) ignore_ranges: &'a [(usize, usize)],
}

pub(super) trait ScanSink {
    fn push_str(&mut self, value: &str);
    fn push_char(&mut self, value: char);
    fn push_next_char(&mut self, input: &str, i: &mut usize);
    fn replace_at(
        &mut self,
        bytes: &[u8],
        i: usize,
        stat: &mut ScanResult,
        value_context: bool,
        allow_named_colors: bool,
    ) -> Option<usize>;
    fn handle_gradient(
        &mut self,
        i: &mut usize,
        gradient: GradientMatch<'_>,
        stat: &mut ScanResult,
    );
    fn finish(self) -> String;
}

impl ScanSink for TransformSink {
    fn push_str(&mut self, value: &str) {
        self.css.push_str(value);
    }

    fn push_char(&mut self, value: char) {
        self.css.push(value);
    }

    fn push_next_char(&mut self, input: &str, i: &mut usize) {
        push_next_char(input, i, &mut self.css);
    }

    fn replace_at(
        &mut self,
        bytes: &[u8],
        i: usize,
        stat: &mut ScanResult,
        value_context: bool,
        allow_named_colors: bool,
    ) -> Option<usize> {
        replace_at_transform(bytes, i, stat, self, value_context, allow_named_colors)
    }

    fn handle_gradient(
        &mut self,
        i: &mut usize,
        gradient: GradientMatch<'_>,
        stat: &mut ScanResult,
    ) {
        let start = gradient.name_end + 1;
        let inner = &gradient.input[start..gradient.close];
        self.css.push_str(&gradient.input[*i..start]);
        let checkpoint = self.css.len();
        self.css.push_str(interpolation_prefix(inner.as_bytes()));
        let transformed =
            process_gradient_inner(inner, stat, Some(self), start, gradient.ignore_ranges);
        if transformed == 0 {
            self.css.truncate(checkpoint);
            self.css.push_str(inner);
        } else {
            stat.gradient_count += 1;
        }
        self.css.push(')');
        *i = gradient.close + 1;
    }

    fn finish(self) -> String {
        self.css
    }
}

impl ScanSink for AuditSink {
    fn push_str(&mut self, _value: &str) {}

    fn push_char(&mut self, _value: char) {}

    fn push_next_char(&mut self, _input: &str, i: &mut usize) {
        *i += 1;
    }

    fn replace_at(
        &mut self,
        bytes: &[u8],
        i: usize,
        stat: &mut ScanResult,
        value_context: bool,
        allow_named_colors: bool,
    ) -> Option<usize> {
        replace_at_audit(bytes, i, stat, value_context, allow_named_colors)
    }

    fn handle_gradient(
        &mut self,
        i: &mut usize,
        gradient: GradientMatch<'_>,
        stat: &mut ScanResult,
    ) {
        let start = gradient.name_end + 1;
        let inner = &gradient.input[start..gradient.close];
        if process_gradient_inner(inner, stat, None, start, gradient.ignore_ranges) > 0 {
            stat.gradient_count += 1;
        }
        *i = gradient.close + 1;
    }

    fn finish(self) -> String {
        String::new()
    }
}
