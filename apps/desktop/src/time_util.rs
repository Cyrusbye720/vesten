use std::cmp::Ordering;
use std::time::{SystemTime, UNIX_EPOCH};

#[cfg(target_os = "windows")]
#[repr(C)]
struct SystemTimeWin {
    w_year: u16,
    w_month: u16,
    w_day_of_week: u16,
    w_day: u16,
    w_hour: u16,
    w_minute: u16,
    w_second: u16,
    w_milliseconds: u16,
}

#[cfg(target_os = "windows")]
unsafe extern "system" {
    fn GetLocalTime(lp_system_time: *mut SystemTimeWin);
}

#[cfg(unix)]
#[repr(C)]
struct TmUnix {
    tm_sec: i32,
    tm_min: i32,
    tm_hour: i32,
    tm_mday: i32,
    tm_mon: i32,
    tm_year: i32,
    tm_wday: i32,
    tm_yday: i32,
    tm_isdst: i32,
    tm_gmtoff: isize,
    tm_zone: *const i8,
}

#[cfg(unix)]
unsafe extern "C" {
    fn localtime_r(timep: *const i64, result: *mut TmUnix) -> *mut TmUnix;
}

pub fn now_unix_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

pub fn local_hour() -> u8 {
    #[cfg(target_os = "windows")]
    unsafe {
        let mut st = SystemTimeWin {
            w_year: 0,
            w_month: 0,
            w_day_of_week: 0,
            w_day: 0,
            w_hour: 12,
            w_minute: 0,
            w_second: 0,
            w_milliseconds: 0,
        };
        GetLocalTime(&mut st);
        return (st.w_hour % 24) as u8;
    }
    #[cfg(unix)]
    unsafe {
        let now = now_unix_secs();
        let mut tm = std::mem::zeroed::<TmUnix>();
        if !localtime_r(&now, &mut tm).is_null() {
            return (tm.tm_hour.clamp(0, 23)) as u8;
        }
    }
    #[allow(unreachable_code)]
    (((now_unix_secs().rem_euclid(86400)) / 3600) as u8)
}

pub fn local_offset_secs() -> i64 {
    #[cfg(target_os = "windows")]
    unsafe {
        let mut st = SystemTimeWin {
            w_year: 0,
            w_month: 0,
            w_day_of_week: 0,
            w_day: 0,
            w_hour: 0,
            w_minute: 0,
            w_second: 0,
            w_milliseconds: 0,
        };
        GetLocalTime(&mut st);
        let local_secs = civil_to_unix(
            st.w_year as i64,
            st.w_month as i64,
            st.w_day as i64,
            st.w_hour as i64,
            st.w_minute as i64,
            st.w_second as i64,
        );
        let diff = local_secs - now_unix_secs();
        return ((diff + 30) / 60) * 60;
    }
    #[cfg(unix)]
    unsafe {
        let now = now_unix_secs();
        let mut tm = std::mem::zeroed::<TmUnix>();
        if !localtime_r(&now, &mut tm).is_null() {
            return tm.tm_gmtoff as i64;
        }
    }
    #[allow(unreachable_code)]
    0
}

pub fn is_daytime() -> bool {
    let h = local_hour();
    (6..18).contains(&h)
}

pub fn now_iso_utc() -> String {
    unix_to_iso_utc(now_unix_secs())
}

pub fn unix_to_iso_utc(secs: i64) -> String {
    let (y, m, d, h, min, s) = unix_to_civil(secs);
    format!("{y:04}-{m:02}-{d:02}T{h:02}:{min:02}:{s:02}Z")
}

fn civil_to_unix(year: i64, month: i64, day: i64, hour: i64, min: i64, sec: i64) -> i64 {
    let y = year - if month <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = month + if month > 2 { -3 } else { 9 };
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146097 + doe - 719468;
    days * 86400 + hour * 3600 + min * 60 + sec
}

fn unix_to_civil(secs: i64) -> (i64, i64, i64, i64, i64, i64) {
    let days = secs.div_euclid(86400);
    let rem = secs.rem_euclid(86400);
    let hour = rem / 3600;
    let min = (rem % 3600) / 60;
    let sec = rem % 60;
    let z = days + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = mp + if mp < 10 { 3 } else { -9 };
    let year = y + if m <= 2 { 1 } else { 0 };
    (year, m, d, hour, min, sec)
}

pub fn parse_iso_millis(raw: &str) -> Option<i64> {
    let s = raw.trim();
    if s.len() < 16 {
        return None;
    }
    let bytes = s.as_bytes();
    let year: i64 = s.get(0..4)?.parse().ok()?;
    if *bytes.get(4)? != b'-' {
        return None;
    }
    let month: i64 = s.get(5..7)?.parse().ok()?;
    if *bytes.get(7)? != b'-' {
        return None;
    }
    let day: i64 = s.get(8..10)?.parse().ok()?;
    let sep = *bytes.get(10)?;
    if sep != b'T' && sep != b' ' {
        return None;
    }
    let hour: i64 = s.get(11..13)?.parse().ok()?;
    if *bytes.get(13)? != b':' {
        return None;
    }
    let min: i64 = s.get(14..16)?.parse().ok()?;
    let mut idx = 16;
    let sec: i64 = if bytes.get(idx) == Some(&b':') {
        idx += 1;
        let v = s.get(idx..idx + 2)?.parse().ok()?;
        idx += 2;
        v
    } else {
        0
    };
    let mut millis: i64 = 0;
    if bytes.get(idx) == Some(&b'.') {
        idx += 1;
        let start = idx;
        while idx < bytes.len() && bytes[idx].is_ascii_digit() {
            idx += 1;
        }
        let frac = &s[start..idx];
        let mut mul = 100i64;
        for ch in frac.bytes().take(3) {
            millis += (ch - b'0') as i64 * mul;
            mul /= 10;
        }
    }
    let mut tz_offset_secs = 0i64;
    if let Some(rest) = s.get(idx..) {
        if rest.starts_with('+') || rest.starts_with('-') {
            let sign = if rest.starts_with('+') { 1i64 } else { -1i64 };
            let r = &rest[1..];
            if r.len() >= 5 && r.as_bytes().get(2) == Some(&b':') {
                let oh: i64 = r.get(0..2)?.parse().ok()?;
                let om: i64 = r.get(3..5)?.parse().ok()?;
                tz_offset_secs = sign * (oh * 3600 + om * 60);
            }
        }
    }
    let utc_secs = civil_to_unix(year, month, day, hour, min, sec) - tz_offset_secs;
    Some(utc_secs * 1000 + millis)
}

pub fn compare_iso(a: &str, b: &str) -> Ordering {
    match (parse_iso_millis(a), parse_iso_millis(b)) {
        (Some(ma), Some(mb)) => ma.cmp(&mb),
        _ => a.cmp(b),
    }
}

pub fn format_relative_short(iso: &str) -> String {
    let Some(ms) = parse_iso_millis(iso) else {
        return String::new();
    };
    let secs = ms / 1000;
    let diff = (now_unix_secs() - secs).max(0);
    if diff < 60 {
        "just now".to_string()
    } else if diff < 3600 {
        format!("{}m ago", diff / 60)
    } else if diff < 86400 {
        format!("{}h ago", diff / 3600)
    } else {
        format!("{}d ago", diff / 86400)
    }
}

pub fn format_clock_hm(iso: &str) -> String {
    let Some(ms) = parse_iso_millis(iso) else {
        return String::new();
    };
    let local_secs = (ms / 1000) + local_offset_secs();
    let (_, _, _, h, m, _) = unix_to_civil(local_secs);
    format!("{h:02}:{m:02}")
}

pub fn format_seen_time(iso: &str) -> String {
    let Some(ms) = parse_iso_millis(iso) else {
        return String::new();
    };
    let secs = ms / 1000;
    let diff = (now_unix_secs() - secs).max(0);
    if diff < 86400 {
        format_clock_hm(iso)
    } else {
        format!("{}d ago", diff / 86400)
    }
}

pub fn default_plan_date() -> String {
    let local = now_unix_secs() + local_offset_secs() + 86400;
    let (y, m, d, _, _, _) = unix_to_civil(local);
    format!("{y:04}-{m:02}-{d:02}")
}
