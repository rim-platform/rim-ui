//! The OpenMLS provider: a crypto backend composed with RIM's storage, the key derivation of the
//! groups' cipher suite, and the signer that signs with this device's MLS signature key.

use hpke_rs_crypto::types::KemAlgorithm;
use hpke_rs_crypto::HpkeCrypto;
use openmls::prelude::tls_codec::SecretVLBytes;
use openmls_traits::crypto::OpenMlsCrypto;
use openmls_traits::random::OpenMlsRand;
use openmls_traits::signatures::{Signer, SignerError};
use openmls_traits::types::{
    AeadType, Ciphersuite, CryptoError, ExporterSecret, HashType, HpkeAeadType, HpkeCiphertext,
    HpkeConfig, HpkeKdfType, HpkeKemType, HpkeKeyPair, KemOutput, SignatureScheme,
};
use openmls_traits::OpenMlsProvider;
use zeroize::Zeroizing;

use crate::error::{Error, Result};
use crate::storage::KvStorage;

/// The crypto backend an [`crate::Mls`] runs on. Clients use libcrux; the RustCrypto provider is
/// the named fallback and the second implementation the cross-provider tests compare against.
pub(crate) enum Backend {
    Libcrux(SuiteCrypto<openmls_libcrux_crypto::CryptoProvider>),
    #[cfg(test)]
    RustCrypto(Box<SuiteCrypto<openmls_rust_crypto::RustCrypto>>),
}

/// Runs `$body` with `$crypto` bound to the backend's crypto provider, whichever it is.
macro_rules! with_crypto {
    ($backend:expr, |$crypto:ident| $body:expr) => {
        match $backend {
            $crate::provider::Backend::Libcrux($crypto) => $body,
            #[cfg(test)]
            $crate::provider::Backend::RustCrypto(boxed) => {
                let $crypto = &**boxed;
                $body
            }
        }
    };
}
pub(crate) use with_crypto;

/// A crypto provider that is also its own source of randomness, as both OpenMLS providers are.
pub(crate) trait Crypto: OpenMlsCrypto + OpenMlsRand {}
impl<T: OpenMlsCrypto + OpenMlsRand> Crypto for T {}

type CryptoResult<T> = std::result::Result<T, CryptoError>;

/// A crypto provider that names the HPKE implementation it runs on.
pub(crate) trait HpkeBackend {
    type Hpke: HpkeCrypto;
}

impl HpkeBackend for openmls_libcrux_crypto::CryptoProvider {
    type Hpke = hpke_rs_libcrux::HpkeLibcrux;
}

#[cfg(test)]
impl HpkeBackend for openmls_rust_crypto::RustCrypto {
    type Hpke = hpke_rs_rust_crypto::HpkeRustCrypto;
}

/// A crypto provider that derives the HPKE key pairs of the groups' cipher suite from
/// `SHAKE256(ikm, 32)` as the X-Wing seed. Every member of a group derives the keys of a Commit's
/// path and of a Welcome from the same secrets, so all clients must use this derivation; OpenMLS's
/// providers use the labelled one of draft-ietf-hpke-pq, which gives other keys. Everything else
/// is the wrapped provider's.
#[derive(Default)]
pub(crate) struct SuiteCrypto<C>(pub(crate) C);

impl<C: HpkeBackend> SuiteCrypto<C> {
    /// The X-Wing key pair of `ikm`, its seed expanded by the wrapped provider's HPKE
    /// implementation. The private key is the 32-byte seed.
    fn derive_xwing_key_pair(ikm: &[u8]) -> CryptoResult<HpkeKeyPair> {
        let seed = Zeroizing::new(libcrux_sha3::shake256::<32>(ikm));
        let (public, private) =
            C::Hpke::kem_key_gen_derand(KemAlgorithm::XWingDraft06, seed.as_slice())
                .map_err(|_| CryptoError::CryptoLibraryError)?;
        Ok(HpkeKeyPair {
            private: private.into(),
            public,
        })
    }
}

impl<C: OpenMlsRand> OpenMlsRand for SuiteCrypto<C> {
    type Error = C::Error;

    fn random_array<const N: usize>(&self) -> std::result::Result<[u8; N], Self::Error> {
        self.0.random_array()
    }

    fn random_vec(&self, len: usize) -> std::result::Result<Vec<u8>, Self::Error> {
        self.0.random_vec(len)
    }
}

impl<C: OpenMlsCrypto + HpkeBackend> OpenMlsCrypto for SuiteCrypto<C> {
    fn supports(&self, ciphersuite: Ciphersuite) -> CryptoResult<()> {
        self.0.supports(ciphersuite)
    }

    fn supported_ciphersuites(&self) -> Vec<Ciphersuite> {
        self.0.supported_ciphersuites()
    }

    fn hkdf_extract(
        &self,
        hash_type: HashType,
        salt: &[u8],
        ikm: &[u8],
    ) -> CryptoResult<SecretVLBytes> {
        self.0.hkdf_extract(hash_type, salt, ikm)
    }

    fn hmac(&self, hash_type: HashType, key: &[u8], message: &[u8]) -> CryptoResult<SecretVLBytes> {
        self.0.hmac(hash_type, key, message)
    }

    fn hkdf_expand(
        &self,
        hash_type: HashType,
        prk: &[u8],
        info: &[u8],
        okm_len: usize,
    ) -> CryptoResult<SecretVLBytes> {
        self.0.hkdf_expand(hash_type, prk, info, okm_len)
    }

    fn hash(&self, hash_type: HashType, data: &[u8]) -> CryptoResult<Vec<u8>> {
        self.0.hash(hash_type, data)
    }

    fn aead_encrypt(
        &self,
        alg: AeadType,
        key: &[u8],
        data: &[u8],
        nonce: &[u8],
        aad: &[u8],
    ) -> CryptoResult<Vec<u8>> {
        self.0.aead_encrypt(alg, key, data, nonce, aad)
    }

    fn aead_decrypt(
        &self,
        alg: AeadType,
        key: &[u8],
        ct_tag: &[u8],
        nonce: &[u8],
        aad: &[u8],
    ) -> CryptoResult<Vec<u8>> {
        self.0.aead_decrypt(alg, key, ct_tag, nonce, aad)
    }

    fn signature_key_gen(&self, alg: SignatureScheme) -> CryptoResult<(Vec<u8>, Vec<u8>)> {
        self.0.signature_key_gen(alg)
    }

    fn verify_signature(
        &self,
        alg: SignatureScheme,
        data: &[u8],
        pk: &[u8],
        signature: &[u8],
    ) -> CryptoResult<()> {
        self.0.verify_signature(alg, data, pk, signature)
    }

    fn sign(&self, alg: SignatureScheme, data: &[u8], key: &[u8]) -> CryptoResult<Vec<u8>> {
        self.0.sign(alg, data, key)
    }

    fn hpke_seal(
        &self,
        config: HpkeConfig,
        pk_r: &[u8],
        info: &[u8],
        aad: &[u8],
        ptxt: &[u8],
    ) -> CryptoResult<HpkeCiphertext> {
        self.0.hpke_seal(config, pk_r, info, aad, ptxt)
    }

    fn hpke_open(
        &self,
        config: HpkeConfig,
        input: &HpkeCiphertext,
        sk_r: &[u8],
        info: &[u8],
        aad: &[u8],
    ) -> CryptoResult<Vec<u8>> {
        self.0.hpke_open(config, input, sk_r, info, aad)
    }

    fn hpke_setup_sender_and_export(
        &self,
        config: HpkeConfig,
        pk_r: &[u8],
        info: &[u8],
        exporter_context: &[u8],
        exporter_length: usize,
    ) -> CryptoResult<(KemOutput, ExporterSecret)> {
        self.0
            .hpke_setup_sender_and_export(config, pk_r, info, exporter_context, exporter_length)
    }

    fn hpke_setup_receiver_and_export(
        &self,
        config: HpkeConfig,
        enc: &[u8],
        sk_r: &[u8],
        info: &[u8],
        exporter_context: &[u8],
        exporter_length: usize,
    ) -> CryptoResult<ExporterSecret> {
        self.0.hpke_setup_receiver_and_export(
            config,
            enc,
            sk_r,
            info,
            exporter_context,
            exporter_length,
        )
    }

    fn derive_hpke_keypair(&self, config: HpkeConfig, ikm: &[u8]) -> CryptoResult<HpkeKeyPair> {
        match config {
            HpkeConfig(
                HpkeKemType::XWingKemDraft6,
                HpkeKdfType::HkdfSha256,
                HpkeAeadType::AesGcm128,
            ) => Self::derive_xwing_key_pair(ikm),
            other => self.0.derive_hpke_keypair(other, ikm),
        }
    }
}

/// One operation's OpenMLS provider: the backend's crypto and a storage view of the caller's
/// store, both borrowed for the operation.
pub(crate) struct Provider<'a, C> {
    crypto: &'a C,
    storage: KvStorage<'a>,
}

impl<'a, C: Crypto> Provider<'a, C> {
    pub(crate) fn new(crypto: &'a C, storage: KvStorage<'a>) -> Self {
        Self { crypto, storage }
    }
}

impl<'a, C: Crypto> OpenMlsProvider for Provider<'a, C> {
    type CryptoProvider = C;
    type RandProvider = C;
    type StorageProvider = KvStorage<'a>;

    fn storage(&self) -> &Self::StorageProvider {
        &self.storage
    }

    fn crypto(&self) -> &Self::CryptoProvider {
        self.crypto
    }

    fn rand(&self) -> &Self::RandProvider {
        self.crypto
    }
}

/// This device's MLS signature key (Ed25519, the suite's signature scheme), signing through the
/// backend's crypto provider.
pub(crate) struct MlsSigner<'a, C> {
    crypto: &'a C,
    private: Zeroizing<Vec<u8>>,
}

impl<'a, C: Crypto> MlsSigner<'a, C> {
    pub(crate) fn new(crypto: &'a C, private: &[u8]) -> Self {
        Self {
            crypto,
            private: Zeroizing::new(private.to_vec()),
        }
    }
}

impl<C: Crypto> Signer for MlsSigner<'_, C> {
    fn sign(&self, payload: &[u8]) -> std::result::Result<Vec<u8>, SignerError> {
        self.crypto
            .sign(SignatureScheme::ED25519, payload, &self.private)
            .map_err(SignerError::CryptoError)
    }

    fn signature_scheme(&self) -> SignatureScheme {
        SignatureScheme::ED25519
    }
}

/// A fresh Ed25519 key pair from the backend: (private seed, public key).
pub(crate) fn signature_key_pair<C: Crypto>(crypto: &C) -> Result<(Zeroizing<Vec<u8>>, Vec<u8>)> {
    let (private, public) = crypto
        .signature_key_gen(SignatureScheme::ED25519)
        .map_err(|e| Error::Crypto(format!("signature key generation: {e:?}")))?;
    Ok((Zeroizing::new(private), public))
}
