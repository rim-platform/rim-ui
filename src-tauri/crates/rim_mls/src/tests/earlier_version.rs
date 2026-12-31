//! Groups, messages and key packages recorded by a build on OpenMLS 0.9.2
//! (`fixtures/openmls-0.9.2/recorded.json`): this build loads them, reads them, and goes on in
//! the same groups with no reset.
//!
//! The recorded group has the devices `a`, `b` and `c` at epoch 1, created by `a`; `d` is outside
//! it with a one-time and a last-resort key package. Each recorded Commit is one of `a`'s, made
//! from that same state, so each test starts from epoch 1.

#[cfg(target_arch = "wasm32")]
use wasm_bindgen_test::wasm_bindgen_test as test;

use std::collections::BTreeMap;

use openmls_traits::crypto::OpenMlsCrypto as _;
use openmls_traits::types::{Ciphersuite, HpkeAeadType, HpkeConfig, HpkeKdfType, HpkeKemType};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::support::{device_ref, device_signing_key, engine, Directory, Provider, TestDevice};
use crate::codec::{b64, unb64};
use crate::device::generate_key_packages;
use crate::provider::with_crypto;
use crate::storage::sealed::Sealed as _;
use crate::{
    verify_leaves, AppliedCommit, Change, ClaimedKeyPackage, CommitOutcome, ConversationGroup,
    DecryptExpectations, Decrypted, MemoryStore, MessageContent, CIPHER_SUITE, CIPHER_SUITE_ID,
};

const FIXTURES: &str = include_str!("fixtures/openmls-0.9.2/recorded.json");

/// Where [`write_earlier_version_fixtures`] writes, as an environment variable.
const OUTPUT: &str = "RIM_MLS_FIXTURE_OUT";

/// 2026-10-09T00:00:00Z, when the recorded key packages are generated.
const T0: u64 = 1_791_504_000;
/// The recorded key packages' lifetime, 2026-10-08T23:00:00Z to 2036-10-09T00:00:00Z.
const LIFETIME: (u64, u64) = (T0 - 3600, 2_107_123_200);

/// An entry of a store: label, key and value, the last two base64url.
type StoredEntry = (String, String, String);

/// What the fixture file holds. Messages, Commits, Welcomes and key packages are base64url
/// `MLSMessage`s; every message is from `a`.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Fixtures {
    /// The stores of `a`, `b`, `c` and `d` with the group at epoch 1.
    stores: BTreeMap<String, Vec<StoredEntry>>,
    /// `d`'s one-time key package.
    key_package: String,
    /// `d`'s last-resort key package.
    last_resort_key_package: String,
    /// A message of epoch 1.
    message: String,
    update: RecordedCommit,
    /// `b`'s store after it processed `update`, with `message` not yet read.
    store_after_update: Vec<StoredEntry>,
    /// Adds `d` from its one-time key package.
    add: RecordedCommit,
    /// `a`'s store with `add` staged and not yet answered by the server.
    store_with_pending_add: Vec<StoredEntry>,
    /// Adds `d` from its last-resort key package.
    last_resort_add: RecordedCommit,
    /// `b`'s store once it asked for a re-add and generated `readd_key_package`.
    store_awaiting_readd: Vec<StoredEntry>,
    readd_key_package: String,
    /// Removes `b` and adds it again from `readd_key_package`.
    readd: RecordedCommit,
    derivation: DerivedKeyPair,
}

/// A Commit of `a` in epoch 1, its Welcome, and a message of epoch 2.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RecordedCommit {
    commit: String,
    welcome: Option<String>,
    next_message: String,
}

/// The HPKE key pair of the suite's configuration derived from `ikm`, all base64url.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DerivedKeyPair {
    ikm: String,
    private_key: String,
    public_key: String,
}

fn fixtures() -> Fixtures {
    serde_json::from_str(FIXTURES).unwrap()
}

fn group() -> ConversationGroup {
    ConversationGroup::new(Uuid::from_u128(7), 1)
}

/// The content of every recorded message.
fn recorded_content() -> MessageContent {
    MessageContent::new(Uuid::from_u128(9), "from an earlier version")
}

/// The HPKE configuration of the groups' cipher suite.
fn suite_hpke() -> HpkeConfig {
    HpkeConfig(
        HpkeKemType::XWingKemDraft6,
        HpkeKdfType::HkdfSha256,
        HpkeAeadType::AesGcm128,
    )
}

fn entries(store: &MemoryStore) -> Vec<StoredEntry> {
    store
        .export()
        .into_iter()
        .map(|entry| (entry.label, b64(&entry.key), b64(&entry.value.unwrap())))
        .collect()
}

/// Device 1 of user `n` with the recorded store `entries`.
fn stored_device(provider: Provider, n: u8, entries: &[StoredEntry]) -> TestDevice {
    let device = device_ref(n, 1);
    TestDevice {
        mls: engine(provider),
        store: MemoryStore::import(entries.iter().map(|(label, key, value)| Change {
            label: label.clone(),
            key: unb64(key).unwrap(),
            value: Some(unb64(value).unwrap()),
        })),
        device_key: device_signing_key(&device),
        device,
    }
}

/// The recorded devices `a`, `b`, `c` and `d` at epoch 1.
fn recorded_devices(provider: Provider, fixtures: &Fixtures) -> [TestDevice; 4] {
    [(1, "a"), (2, "b"), (3, "c"), (4, "d")]
        .map(|(n, name)| stored_device(provider, n, &fixtures.stores[name]))
}

fn claimed(n: u8, key_package: &str) -> ClaimedKeyPackage {
    ClaimedKeyPackage {
        device: device_ref(n, 1),
        key_package: unb64(key_package).unwrap(),
    }
}

/// `to` reads `envelope` as `content` from `from`.
fn assert_reads(to: &TestDevice, from: &TestDevice, envelope: &[u8], content: &MessageContent) {
    let expected = DecryptExpectations {
        message_id: content.id,
        thread_root_id: None,
        author_principal_id: from.device.principal_id.clone(),
        sender_device_id: from.device.device_id,
    };
    match to
        .mls
        .decrypt(&to.store, group(), envelope, &expected)
        .unwrap()
    {
        Decrypted::Message(message) => {
            assert_eq!(message.content, *content);
            assert_eq!(message.sender, from.device);
        }
        other => panic!("not a valid message: {other:?}"),
    }
}

fn assert_reads_recorded(to: &TestDevice, envelope: &str) {
    let a = stored_device(Provider::Libcrux, 1, &[]);
    assert_reads(to, &a, &unb64(envelope).unwrap(), &recorded_content());
}

/// `device` merges the Commit of another device and reaches `epoch`.
fn assert_applies(device: &TestDevice, commit: &[u8], epoch: u64) -> AppliedCommit {
    match device
        .mls
        .process_commit(&device.store, group(), commit)
        .unwrap()
    {
        CommitOutcome::Applied(applied) => {
            assert_eq!(applied.epoch, epoch);
            applied
        }
        other => panic!("not merged: {other:?}"),
    }
}

/// Every device sends a message that every other one reads, all their leaves verify, and a
/// key change by each is merged by the rest.
fn assert_group_goes_on(devices: &[&TestDevice]) {
    let directory = Directory::with(devices);
    for from in devices {
        let content = MessageContent::new(Uuid::now_v7(), "the group goes on");
        let sent = from.mls.encrypt(&from.store, group(), &content).unwrap();
        let update = from.mls.self_update(&from.store, group()).unwrap();
        let merged = from.mls.commit_accepted(&from.store, group()).unwrap();
        for to in devices.iter().filter(|to| to.device != from.device) {
            assert_reads(to, from, &sent.envelope, &content);
            assert_applies(to, &update.commit, merged.epoch);
        }
    }
    for device in devices {
        let leaves = device.mls.leaves(&device.store, group()).unwrap();
        assert_eq!(leaves.len(), devices.len());
        assert!(verify_leaves(&leaves, &directory).is_empty());
    }
}

/// Runs `test` with devices on each provider.
fn each_provider(test: impl Fn(Provider, &Fixtures)) {
    let fixtures = fixtures();
    for provider in [Provider::Libcrux, Provider::RustCrypto] {
        test(provider, &fixtures);
    }
}

#[test]
fn the_suite_keeps_its_number() {
    assert_eq!(u16::from(CIPHER_SUITE), CIPHER_SUITE_ID);
    assert_eq!(CIPHER_SUITE_ID, 0x004F);
    assert_eq!(Ciphersuite::try_from(CIPHER_SUITE_ID), Ok(CIPHER_SUITE));
}

#[test]
fn a_recorded_group_loads_and_goes_on() {
    each_provider(|provider, fixtures| {
        let [a, b, c, _] = recorded_devices(provider, fixtures);
        for device in [&a, &b, &c] {
            let status = device.mls.group_status(&device.store, group()).unwrap();
            assert_eq!(status.epoch, 1);
            assert!(!status.commit_pending);
            assert_eq!(status.awaiting_readd, None);
        }
        for device in [&b, &c] {
            assert_reads_recorded(device, &fixtures.message);
        }
        // `a` goes last, in a later epoch: its first message of epoch 1 is the recorded one.
        assert_group_goes_on(&[&b, &c, &a]);
    });
}

#[test]
fn a_recorded_commit_applies_and_past_epoch_messages_still_read() {
    each_provider(|provider, fixtures| {
        let [_, b, c, _] = recorded_devices(provider, fixtures);
        for device in [&b, &c] {
            assert_applies(device, &unb64(&fixtures.update.commit).unwrap(), 2);
            assert_reads_recorded(device, &fixtures.update.next_message);
            // Sent in epoch 1, which this build kept the secrets of when it merged the Commit.
            assert_reads_recorded(device, &fixtures.message);
        }
        assert_eq!(b.mls.leaves(&b.store, group()).unwrap().len(), 3);

        // The epoch 1 secrets the earlier version kept itself.
        let b = stored_device(provider, 2, &fixtures.store_after_update);
        assert_eq!(b.mls.group_status(&b.store, group()).unwrap().epoch, 2);
        assert_reads_recorded(&b, &fixtures.message);
        assert_reads_recorded(&b, &fixtures.update.next_message);
    });
}

#[test]
fn a_recorded_welcome_is_joined() {
    each_provider(|provider, fixtures| {
        let [_, b, c, d] = recorded_devices(provider, fixtures);
        let welcome = unb64(fixtures.add.welcome.as_ref().unwrap()).unwrap();
        let joined = d.mls.join(&d.store, group(), &welcome).unwrap();
        assert_eq!((joined.epoch, joined.leaves.len()), (2, 4));
        assert_eq!(joined.welcomer, Some(device_ref(1, 1)));
        for member in [&b, &c] {
            let applied = assert_applies(member, &unb64(&fixtures.add.commit).unwrap(), 2);
            assert_eq!(applied.added, vec![d.device.clone()]);
        }
        for device in [&b, &c, &d] {
            assert_reads_recorded(device, &fixtures.add.next_message);
        }
    });
}

#[test]
fn a_recorded_pending_commit_is_merged() {
    each_provider(|provider, fixtures| {
        let [_, b, c, d] = recorded_devices(provider, fixtures);
        let a = stored_device(provider, 1, &fixtures.store_with_pending_add);
        assert!(
            a.mls
                .group_status(&a.store, group())
                .unwrap()
                .commit_pending
        );
        let merged = a.mls.commit_accepted(&a.store, group()).unwrap();
        assert_eq!(merged.epoch, 2);
        assert_eq!(merged.membership.added, vec![d.device.principal_id.clone()]);

        for member in [&b, &c] {
            assert_applies(member, &unb64(&fixtures.add.commit).unwrap(), 2);
        }
        let welcome = unb64(fixtures.add.welcome.as_ref().unwrap()).unwrap();
        d.mls.join(&d.store, group(), &welcome).unwrap();
        assert_group_goes_on(&[&a, &b, &c, &d]);
    });
}

#[test]
fn recorded_key_packages_are_added() {
    each_provider(|provider, fixtures| {
        for key_package in [&fixtures.key_package, &fixtures.last_resort_key_package] {
            let [a, b, c, d] = recorded_devices(provider, fixtures);
            let added = a
                .mls
                .commit(&a.store, group(), &[claimed(4, key_package)], &[])
                .unwrap();
            a.mls.commit_accepted(&a.store, group()).unwrap();
            for member in [&b, &c] {
                assert_applies(member, &added.commit, 2);
            }
            d.mls
                .join(&d.store, group(), added.welcome.as_ref().unwrap())
                .unwrap();
            assert_group_goes_on(&[&a, &b, &c, &d]);
        }
    });
}

#[test]
fn a_recorded_last_resort_package_is_used_again() {
    each_provider(|provider, fixtures| {
        let [_, _, _, d] = recorded_devices(provider, fixtures);
        let welcome = unb64(fixtures.last_resort_add.welcome.as_ref().unwrap()).unwrap();
        d.mls.join(&d.store, group(), &welcome).unwrap();
        assert_reads_recorded(&d, &fixtures.last_resort_add.next_message);

        // Another group invites `d` with the same package.
        let e = TestDevice::new(provider, 5, 1);
        let other = ConversationGroup::new(Uuid::now_v7(), 1);
        let created = e
            .mls
            .create_group(
                &e.store,
                other,
                &[claimed(4, &fixtures.last_resort_key_package)],
            )
            .unwrap();
        e.mls.commit_accepted(&e.store, other).unwrap();
        let joined = d
            .mls
            .join(&d.store, other, created.welcome.as_ref().unwrap())
            .unwrap();
        assert_eq!((joined.epoch, joined.leaves.len()), (1, 2));
    });
}

#[test]
fn a_device_is_added_again_across_versions() {
    each_provider(|provider, fixtures| {
        // The earlier version removes and adds `b`.
        let [_, _, c, _] = recorded_devices(provider, fixtures);
        let b = stored_device(provider, 2, &fixtures.store_awaiting_readd);
        assert!(b.mls.group_status(&b.store, group()).is_err());
        let welcome = unb64(fixtures.readd.welcome.as_ref().unwrap()).unwrap();
        let joined = b.mls.join(&b.store, group(), &welcome).unwrap();
        assert_eq!((joined.epoch, joined.leaves.len()), (2, 3));
        let applied = assert_applies(&c, &unb64(&fixtures.readd.commit).unwrap(), 2);
        assert_eq!(applied.added, vec![b.device.clone()]);
        assert_eq!(applied.removed, vec![b.device.clone()]);
        for device in [&b, &c] {
            assert_reads_recorded(device, &fixtures.readd.next_message);
        }

        // This build does, from the key package the earlier version generated.
        let [a, _, c, _] = recorded_devices(provider, fixtures);
        let b = stored_device(provider, 2, &fixtures.store_awaiting_readd);
        let readd = a
            .mls
            .commit(
                &a.store,
                group(),
                &[claimed(2, &fixtures.readd_key_package)],
                std::slice::from_ref(&b.device),
            )
            .unwrap();
        a.mls.commit_accepted(&a.store, group()).unwrap();
        assert_applies(&c, &readd.commit, 2);
        b.mls
            .join(&b.store, group(), readd.welcome.as_ref().unwrap())
            .unwrap();
        assert_group_goes_on(&[&a, &b, &c]);
    });
}

#[test]
fn key_pairs_derive_as_recorded() {
    each_provider(|provider, fixtures| {
        let recorded = &fixtures.derivation;
        let ikm = unb64(&recorded.ikm).unwrap();
        let pair = with_crypto!(&engine(provider).backend, |crypto| {
            crypto.derive_hpke_keypair(suite_hpke(), &ikm).unwrap()
        });
        assert_eq!(b64(&pair.public), recorded.public_key, "{provider:?}");
        assert_eq!(b64(&pair.private), recorded.private_key, "{provider:?}");
    });
}

// ─── Recording ──────────────────────────────────────────────────────────────

/// A key package of `device` valid over [`LIFETIME`], as base64url.
fn long_lived_key_package(device: &TestDevice, last_resort: bool) -> String {
    let generated = with_crypto!(&device.mls.backend, |crypto| generate_key_packages(
        crypto,
        device.store.backend(),
        1,
        last_resort,
        T0,
        LIFETIME
    ))
    .unwrap()
    .remove(0);
    device.store.commit();
    b64(&generated.message)
}

/// `a`, in epoch 1 with the store `a`, commits `adds` and `removes` and sends a message in the
/// next epoch. Returns the store with the Commit pending as well.
fn record_commit(
    a: &[StoredEntry],
    adds: &[ClaimedKeyPackage],
    removes: &[TestDevice],
) -> (RecordedCommit, Vec<StoredEntry>) {
    let a = stored_device(Provider::Libcrux, 1, a);
    let removes: Vec<_> = removes.iter().map(|device| device.device.clone()).collect();
    let commit = a.mls.commit(&a.store, group(), adds, &removes).unwrap();
    a.store.commit();
    let pending = entries(&a.store);
    a.mls.commit_accepted(&a.store, group()).unwrap();
    let next = a
        .mls
        .encrypt(&a.store, group(), &recorded_content())
        .unwrap();
    let recorded = RecordedCommit {
        commit: b64(&commit.commit),
        welcome: commit.welcome.as_deref().map(b64),
        next_message: b64(&next.envelope),
    };
    (recorded, pending)
}

/// Writes what the OpenMLS version of this build makes into the file `RIM_MLS_FIXTURE_OUT` names:
/// `RIM_MLS_FIXTURE_OUT=<file> cargo test -p rim_mls write_earlier_version_fixtures -- --ignored`,
/// then format the file. The recorded file comes from a build on the version its directory names;
/// a build on another version must not replace it.
#[test]
#[ignore]
fn write_earlier_version_fixtures() {
    let output = std::env::var(OUTPUT).unwrap();
    let [a, b, c, d] = [1, 2, 3, 4].map(|n| TestDevice::new(Provider::Libcrux, n, 1));
    let members = [
        claimed(2, &long_lived_key_package(&b, false)),
        claimed(3, &long_lived_key_package(&c, false)),
    ];
    let created = a.mls.create_group(&a.store, group(), &members).unwrap();
    a.mls.commit_accepted(&a.store, group()).unwrap();
    a.store.commit();
    for member in [&b, &c] {
        member
            .mls
            .join(&member.store, group(), created.welcome.as_ref().unwrap())
            .unwrap();
        member.store.commit();
    }
    let key_package = long_lived_key_package(&d, false);
    let last_resort_key_package = long_lived_key_package(&d, true);
    let stores: BTreeMap<String, Vec<StoredEntry>> = [("a", &a), ("b", &b), ("c", &c), ("d", &d)]
        .into_iter()
        .map(|(name, device)| (name.to_string(), entries(&device.store)))
        .collect();

    let sender = stored_device(Provider::Libcrux, 1, &stores["a"]);
    let message = sender
        .mls
        .encrypt(&sender.store, group(), &recorded_content())
        .unwrap();
    let (update, _) = record_commit(&stores["a"], &[], &[]);
    let after_update = stored_device(Provider::Libcrux, 2, &stores["b"]);
    assert_applies(&after_update, &unb64(&update.commit).unwrap(), 2);
    after_update.store.commit();
    let (add, store_with_pending_add) =
        record_commit(&stores["a"], &[claimed(4, &key_package)], &[]);
    let (last_resort_add, _) =
        record_commit(&stores["a"], &[claimed(4, &last_resort_key_package)], &[]);

    let awaiting = stored_device(Provider::Libcrux, 2, &stores["b"]);
    awaiting
        .mls
        .prepare_readd(&awaiting.store, group())
        .unwrap();
    let readd_key_package = long_lived_key_package(&awaiting, false);
    let store_awaiting_readd = entries(&awaiting.store);
    let (readd, _) = record_commit(&stores["a"], &[claimed(2, &readd_key_package)], &[awaiting]);

    let ikm: [u8; 32] = std::array::from_fn(|i| i as u8);
    let pair = with_crypto!(&a.mls.backend, |crypto| {
        crypto.derive_hpke_keypair(suite_hpke(), &ikm).unwrap()
    });

    let fixtures = Fixtures {
        store_after_update: entries(&after_update.store),
        stores,
        key_package,
        last_resort_key_package,
        message: b64(&message.envelope),
        update,
        add,
        store_with_pending_add,
        last_resort_add,
        store_awaiting_readd,
        readd_key_package,
        readd,
        derivation: DerivedKeyPair {
            ikm: b64(&ikm),
            private_key: b64(&pair.private),
            public_key: b64(&pair.public),
        },
    };
    std::fs::write(
        output,
        serde_json::to_string_pretty(&fixtures).unwrap() + "\n",
    )
    .unwrap();
}
