//! When a device uploads new key packages.

#[cfg(target_arch = "wasm32")]
use wasm_bindgen_test::wasm_bindgen_test as test;

use crate::{
    plan_key_package_upload, KeyPackageStatus, UploadPlan, KEY_PACKAGE_CLOCK_MARGIN_SECS,
    KEY_PACKAGE_LIFETIME_SECS,
};

const DAY: u64 = 24 * 60 * 60;
const UPLOADED_AT: u64 = 1_800_000_000;

fn plan(last_resort_not_after: Option<u64>, now: u64) -> UploadPlan {
    let status = KeyPackageStatus {
        available: 20,
        last_resort_not_after,
        last_resort_claims: Some(0),
    };
    plan_key_package_upload(&status, now)
}

#[test]
fn a_last_resort_package_is_renewed_about_thirty_days_after_upload() {
    let not_after = UPLOADED_AT + KEY_PACKAGE_LIFETIME_SECS - KEY_PACKAGE_CLOCK_MARGIN_SECS;
    let nothing = UploadPlan {
        one_time: 0,
        last_resort: false,
    };
    assert_eq!(plan(Some(not_after), UPLOADED_AT), nothing);
    assert_eq!(plan(Some(not_after), UPLOADED_AT + 29 * DAY), nothing);
    assert_eq!(
        plan(Some(not_after), UPLOADED_AT + 31 * DAY),
        UploadPlan {
            one_time: 0,
            last_resort: true,
        }
    );
}

#[test]
fn a_device_without_a_last_resort_package_uploads_one() {
    assert_eq!(
        plan(None, UPLOADED_AT),
        UploadPlan {
            one_time: 0,
            last_resort: true,
        }
    );
}
