use super::ScanResult;
use super::gradient::gradient_at;
use super::ignore::{find_ignore_ranges, ignored_until};
use super::sink::{AuditSink, GradientMatch, ScanSink, TransformSink};
use super::state::{CssScanState, advance_value_state, update_value_state_at};
use super::token::{
    find_close_paren, is_word_boundary, skip_modern_function, skip_relative_color_function,
    skip_url_function, slice,
};
use crate::named::NAMED_PAIRS;

// A compile-time filter for named colors. Hash collisions only trigger a
// full scan. The authoritative lookup still compares the exact name.
const fn hash_byte(hash: u32, byte: u8) -> u32 {
    hash.wrapping_mul(31).wrapping_add((byte | 32) as u32)
}

// Hash the delimiter for functions and gradient prefixes. This keeps
// ordinary declarations such as "color: var(--ink)" off the full scan path.
type Filter = [u32; 256];

const fn insert(table: &mut Filter, name: &[u8]) {
    let mut hash = 0;
    let mut i = 0;
    while i < name.len() {
        hash = hash_byte(hash, name[i]);
        i += 1;
    }
    table[(hash >> 5 & 255) as usize] |= 1 << (hash & 31);
}

static NAMES: Filter = {
    let mut table = [0; 256];
    let mut i = 0;
    while i < NAMED_PAIRS.len() {
        insert(&mut table, NAMED_PAIRS[i].0.as_bytes());
        i += 1;
    }
    let prefixes = [
        "rgb(",
        "rgba(",
        "hsl(",
        "hsla(",
        "hwb(",
        "color(",
        "evenlab(",
        "evenlch(",
        "linear-",
        "radial-",
        "conic-",
        "repeating-",
    ];
    i = 0;
    while i < prefixes.len() {
        insert(&mut table, prefixes[i].as_bytes());
        i += 1;
    }
    table
};

fn possible_name(hash: u32) -> bool {
    NAMES[(hash >> 5 & 255) as usize] & (1 << (hash & 31)) != 0
}

fn has_candidate(bytes: &[u8]) -> bool {
    let mut hash = 0;
    let mut length = 0;
    for (i, &byte) in bytes.iter().enumerate() {
        if byte.is_ascii_alphabetic() {
            hash = hash_byte(hash, byte);
            length += 1;
            continue;
        }
        if byte == b'#' {
            return true;
        }
        if length >= 3 {
            let call = matches!(byte, b'(' | b'-') && possible_name(hash_byte(hash, byte));
            if (call || possible_name(hash)) && is_word_boundary(bytes, i - length) {
                return true;
            }
        }
        hash = 0;
        length = 0;
    }
    length >= 3 && possible_name(hash) && is_word_boundary(bytes, bytes.len() - length)
}

pub(super) fn scan_transform_impl(input: &str) -> ScanResult {
    if !has_candidate(input.as_bytes()) {
        return ScanResult {
            css: input.to_owned(),
            ..ScanResult::default()
        };
    }
    scan_impl(input, TransformSink::with_capacity(input.len()))
}

pub(super) fn scan_audit_impl(input: &str) -> ScanResult {
    if !has_candidate(input.as_bytes()) {
        return ScanResult::default();
    }
    scan_impl(input, AuditSink)
}

fn scan_impl<S: ScanSink>(input: &str, mut sink: S) -> ScanResult {
    let bytes = input.as_bytes();
    let len = bytes.len();
    let mut stat = ScanResult::default();

    let ignore_ranges = if bytes
        .windows(12)
        .any(|w| w.eq_ignore_ascii_case(b"oklch-ignore"))
    {
        find_ignore_ranges(input)
    } else {
        Vec::new()
    };
    let mut ir_idx = 0usize;
    let mut i = 0usize;
    let mut scan_state = CssScanState::default();

    while i < len {
        if let Some(skip_to) = ignored_until(i, len, &ignore_ranges, &mut ir_idx) {
            sink.push_str(slice(input, i, skip_to));
            advance_value_state(bytes, i, skip_to, &mut scan_state);
            i = skip_to;
            continue;
        }

        if i + 1 < len && bytes[i] == b'/' && bytes[i + 1] == b'*' {
            let start = i;
            i += 2;
            while i + 1 < len && !(bytes[i] == b'*' && bytes[i + 1] == b'/') {
                i += 1;
            }
            if i + 1 < len {
                i += 2;
            } else {
                i = len;
            }
            sink.push_str(slice(input, start, i));
            continue;
        }
        if i + 1 < len && bytes[i] == b'/' && bytes[i + 1] == b'/' {
            let start = i;
            while i < len && bytes[i] != b'\n' {
                i += 1;
            }
            sink.push_str(slice(input, start, i));
            continue;
        }

        if bytes[i] == b'"' || bytes[i] == b'\'' {
            let start = i;
            let q = bytes[i];
            i += 1;
            while i < len {
                if bytes[i] == b'\\' {
                    i += 1;
                    if i < len {
                        i += 1;
                    }
                } else if bytes[i] == q {
                    i += 1;
                    break;
                } else {
                    i += 1;
                }
            }
            sink.push_str(slice(input, start, i));
            continue;
        }

        if bytes[i] == b'#' {
            if let Some(end) = sink.replace_at(
                bytes,
                i,
                &mut stat,
                scan_state.value_context,
                scan_state.allow_named_colors,
            ) {
                i = end;
                continue;
            }
            sink.push_char('#');
            i += 1;
            continue;
        }

        if is_word_boundary(bytes, i) && bytes[i].is_ascii_alphabetic() {
            if let Some(end) = super::token::plain_ident_end(bytes, i) {
                if scan_state.value_context
                    && scan_state.allow_named_colors
                    && let Some(next) = sink.replace_at(bytes, i, &mut stat, true, true)
                {
                    i = next;
                } else {
                    sink.push_str(slice(input, i, end));
                    i = end;
                }
                continue;
            }
            if let Some(end) = skip_url_function(bytes, i) {
                sink.push_str(slice(input, i, end));
                i = end;
                continue;
            }
            if let Some(end) = skip_modern_function(bytes, i) {
                sink.push_str(slice(input, i, end));
                i = end;
                continue;
            }
            if let Some(end) = skip_relative_color_function(bytes, i) {
                sink.push_str(slice(input, i, end));
                i = end;
                continue;
            }

            if let Some(name_end) = gradient_at(bytes, i) {
                let paren_pos = name_end;
                debug_assert!(paren_pos < len && bytes[paren_pos] == b'(');
                let close = match find_close_paren(bytes, paren_pos) {
                    Some(c) => c,
                    None => {
                        sink.push_next_char(input, &mut i);
                        continue;
                    }
                };
                sink.handle_gradient(
                    &mut i,
                    GradientMatch {
                        input,
                        name_end,
                        close,
                        ignore_ranges: &ignore_ranges,
                    },
                    &mut stat,
                );
                continue;
            }

            if let Some(end) = sink.replace_at(
                bytes,
                i,
                &mut stat,
                scan_state.value_context,
                scan_state.allow_named_colors,
            ) {
                i = end;
                continue;
            }
        }

        update_value_state_at(bytes, i, &mut scan_state);
        sink.push_next_char(input, &mut i);
    }

    stat.css = sink.finish();
    stat.legacy_count =
        stat.hex_count + stat.rgb_count + stat.hsl_count + stat.hwb_count + stat.named_count;
    stat
}
