#![no_std]

use core::panic::PanicInfo;

#[panic_handler]
fn panic(_info: &PanicInfo) -> ! {
    loop {}
}

/// Detect uniform light/dark scan borders from a luma thumbnail.
/// Writes `[left, top, right_inclusive, bottom_inclusive]` to `out`.
#[no_mangle]
pub unsafe extern "C" fn content_bounds(
    luma_ptr: *const u8,
    width: u32,
    height: u32,
    out: *mut u32,
) {
    if luma_ptr.is_null() || out.is_null() || width == 0 || height == 0 {
        return;
    }
    let w = width as usize;
    let h = height as usize;
    let luma = core::slice::from_raw_parts(luma_ptr, w * h);
    let result = core::slice::from_raw_parts_mut(out, 4);
    let mut dark = 0usize;
    let mut light = 0usize;
    for &value in luma {
        if value < 24 {
            dark += 1;
        }
        if value > 238 {
            light += 1;
        }
    }
    let light_page = light >= dark;

    let is_background_row = |row: usize| -> bool {
        let mut matching = 0usize;
        let start = row * w;
        for x in 0..w {
            let v = luma[start + x];
            if (light_page && v > 238) || (!light_page && v < 24) {
                matching += 1;
            }
        }
        matching * 1000 > w * 985
    };
    let is_background_col = |col: usize| -> bool {
        let mut matching = 0usize;
        for y in 0..h {
            let v = luma[y * w + col];
            if (light_page && v > 238) || (!light_page && v < 24) {
                matching += 1;
            }
        }
        matching * 1000 > h * 985
    };

    let mut top = 0usize;
    while top < h && is_background_row(top) {
        top += 1;
    }
    if top >= h {
        result[0] = 0;
        result[1] = 0;
        result[2] = width - 1;
        result[3] = height - 1;
        return;
    }
    let mut bottom = h - 1;
    while bottom > top && is_background_row(bottom) {
        bottom -= 1;
    }
    let mut left = 0usize;
    while left < w && is_background_col(left) {
        left += 1;
    }
    if left >= w {
        result[0] = 0;
        result[1] = 0;
        result[2] = width - 1;
        result[3] = height - 1;
        return;
    }
    let mut right = w - 1;
    while right > left && is_background_col(right) {
        right -= 1;
    }
    // Ignore trivial trims (<1.5%), matching the TypeScript fallback.
    if left <= 1 && right + 2 >= w && top <= 1 && bottom + 2 >= h {
        result[0] = 0;
        result[1] = 0;
        result[2] = width - 1;
        result[3] = height - 1;
        return;
    }
    result[0] = left as u32;
    result[1] = top as u32;
    result[2] = right as u32;
    result[3] = bottom as u32;
}

/// Pack a 7x8 RGB sample into 42 bytes (2 bits per channel, MSB first).
#[no_mangle]
pub unsafe extern "C" fn pack_color_preview(rgb_ptr: *const u8, out: *mut u8) {
    if rgb_ptr.is_null() || out.is_null() {
        return;
    }
    let rgb = core::slice::from_raw_parts(rgb_ptr, 168);
    let packed = core::slice::from_raw_parts_mut(out, 42);
    for byte in packed.iter_mut() {
        *byte = 0;
    }
    let mut bit: usize = 0;
    for pixel in 0..56 {
        let r = (rgb[pixel * 3] as u32 + 42) / 85;
        let g = (rgb[pixel * 3 + 1] as u32 + 42) / 85;
        let b = (rgb[pixel * 3 + 2] as u32 + 42) / 85;
        let value = (r.min(3) << 4) | (g.min(3) << 2) | b.min(3);
        let mut k = 5i32;
        while k >= 0 {
            if ((value >> k) & 1) != 0 {
                packed[bit >> 3] |= 1u8 << (7 - (bit & 7));
            }
            bit += 1;
            k -= 1;
        }
    }
}

/// Detect horizontal blank gutter rows in a tall strip (luma thumbnail) and
/// write their indices to `out`, returning how many were recorded.
#[no_mangle]
pub unsafe extern "C" fn gutter_rows(
    luma_ptr: *const u8,
    width: u32,
    height: u32,
    threshold: u32,
    out: *mut u32,
    max_out: u32,
) -> u32 {
    if luma_ptr.is_null() || out.is_null() || width == 0 || height == 0 || max_out == 0 {
        return 0;
    }
    let w = width as usize;
    let h = height as usize;
    let luma = core::slice::from_raw_parts(luma_ptr, w * h);
    let result = core::slice::from_raw_parts_mut(out, max_out as usize);
    let mut count = 0usize;
    let mut y = 0usize;
    while y < h && count < max_out as usize {
        let mut sum = 0u32;
        let start = y * w;
        for x in 0..w {
            sum += luma[start + x] as u32;
        }
        if sum / (w as u32) >= threshold {
            result[count] = y as u32;
            count += 1;
        }
        y += 1;
    }
    count as u32
}
