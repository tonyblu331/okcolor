use std::sync::Mutex;

const SLOTS: usize = 4096;
type Oklch = (f64, f64, f64);

// Alpha passes through untouched. Mix all three channels so a blue ramp
// doesn't evict the previous swatch on every lookup.
fn slot(key: u32) -> usize {
    (key.wrapping_mul(0x9e37_79b9) >> (32 - SLOTS.ilog2())) as usize
}

struct Cache {
    keys: [u32; SLOTS],
    values: [Oklch; SLOTS],
}

static CACHE: Mutex<Cache> = Mutex::new(Cache {
    keys: [0; SLOTS],
    values: [(0.0, 0.0, 0.0); SLOTS],
});

pub fn convert(r: u8, g: u8, b: u8) -> Oklch {
    let key = u32::from_le_bytes([r, g, b, 1]); // zero is the empty sentinel
    let i = slot(key);
    let mut cache = CACHE.lock().unwrap();
    if cache.keys[i] != key {
        cache.values[i] = crate::math::srgb8_to_oklch(r, g, b);
        cache.keys[i] = key;
    }
    cache.values[i]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn collisions_never_reuse_another_colors_coordinates() {
        for n in 0..8192_u32 {
            let [r, g, b, _] = n.wrapping_mul(0x010101).to_le_bytes();
            assert_eq!(convert(r, g, b), crate::math::srgb8_to_oklch(r, g, b));
        }
    }
}
