use super::ScanResult;
use super::gradient::{
    GEOMETRY_PREFIX, add_evenlab_stops, interpolation_prefix, process_gradient_inner,
};
use super::replace::{replace_at_audit, replace_at_transform};
use super::token::{push_next_char, slice};

pub(super) struct TransformSink {
    css: String,
}

impl TransformSink {
    pub(super) fn with_capacity(capacity: usize) -> Self {
        Self {
            css: String::with_capacity(capacity),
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
        replace_at_transform(
            bytes,
            i,
            stat,
            &mut self.css,
            value_context,
            allow_named_colors,
        )
    }

    fn handle_gradient(
        &mut self,
        i: &mut usize,
        gradient: GradientMatch<'_>,
        stat: &mut ScanResult,
    ) {
        let start = gradient.name_end + 1;
        let inner = slice(gradient.input, start, gradient.close);
        self.css.push_str(slice(gradient.input, *i, start));
        let checkpoint = self.css.len();
        let prefix = interpolation_prefix(inner.as_bytes());
        self.css.push_str(prefix);
        // Added stops shift offsets, so gradients with ignored parts keep theirs.
        let ignored = gradient
            .ignore_ranges
            .iter()
            .any(|&(from, to)| from < gradient.close && to > start);
        let expanded = if prefix.is_empty() || ignored {
            None
        } else {
            add_evenlab_stops(inner, prefix == GEOMETRY_PREFIX)
        };
        let transformed = process_gradient_inner(
            expanded.as_deref().unwrap_or(inner),
            stat,
            Some(&mut self.css),
            start,
            gradient.ignore_ranges,
        );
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
        let inner = slice(gradient.input, start, gradient.close);
        if process_gradient_inner(inner, stat, None, start, gradient.ignore_ranges) > 0 {
            stat.gradient_count += 1;
        }
        *i = gradient.close + 1;
    }

    fn finish(self) -> String {
        String::new()
    }
}
