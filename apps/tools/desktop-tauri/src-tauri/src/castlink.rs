//! Casting to a television on a computer: kt-core's cast/ engine (found, loaded, followed there) with what only the
//! shell has — TLS to a Chromecast (rustls, already here for reqwest), a socket that asks the network it is on, and
//! the system's random bytes. One command, `kt_cast { o: { m, o } }`: the engine's own method names and JSON.
//!
//! A Chromecast shows a certificate it signed itself, changed every day or two; there is no authority to check it
//! against, and Google's own senders tell a real one by a signature this app has no key for. So the certificate is
//! accepted as it is, for these connections only and only on the home network (the engine refuses any other address).
//! The verifier follows rust_cast — MIT License, Copyright (c) 2014 Aleh Zasypkin; see NOTICE.md.

use kt_core::cast::{self, Host, Wire, READ_WAIT};
use kt_core::vidjson::{self, J};
use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::pki_types::{CertificateDer, ServerName, UnixTime};
use rustls::{ClientConfig, ClientConnection, DigitallySignedStruct, Error, SignatureScheme, StreamOwned};
use serde_json::Value;
use std::io;
use std::net::{Ipv4Addr, SocketAddr, SocketAddrV4, TcpStream, UdpSocket};
use std::sync::{Arc, Once};
use std::time::Duration;

#[derive(Debug)]
struct OwnCert(Vec<SignatureScheme>);

impl ServerCertVerifier for OwnCert {
    fn verify_server_cert(&self, _: &CertificateDer<'_>, _: &[CertificateDer<'_>], _: &ServerName<'_>, _: &[u8], _: UnixTime) -> Result<ServerCertVerified, Error> {
        Ok(ServerCertVerified::assertion())
    }
    fn verify_tls12_signature(&self, _: &[u8], _: &CertificateDer<'_>, _: &DigitallySignedStruct) -> Result<HandshakeSignatureValid, Error> {
        Ok(HandshakeSignatureValid::assertion())
    }
    fn verify_tls13_signature(&self, _: &[u8], _: &CertificateDer<'_>, _: &DigitallySignedStruct) -> Result<HandshakeSignatureValid, Error> {
        Ok(HandshakeSignatureValid::assertion())
    }
    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.0.clone()
    }
}

// (The ring provider by name: «deprecated» in the newest rustls only for having no post-quantum key exchange, which no
// television asks for; the default one would bring a second crypto library into the build.)
#[allow(deprecated)]
fn dial(a: SocketAddr) -> io::Result<Box<dyn Wire>> {
    let bad = |e: Error| io::Error::new(io::ErrorKind::InvalidData, e);
    let ring = Arc::new(rustls::crypto::ring::default_provider());
    let own = OwnCert(ring.signature_verification_algorithms.supported_schemes());
    let cfg = ClientConfig::builder_with_provider(ring).with_safe_default_protocol_versions().map_err(bad)?.dangerous().with_custom_certificate_verifier(Arc::new(own)).with_no_client_auth();
    let conn = ClientConnection::new(Arc::new(cfg), ServerName::IpAddress(a.ip().into())).map_err(bad)?;
    let tcp = TcpStream::connect_timeout(&a, Duration::from_secs(5))?;
    tcp.set_nodelay(true).ok();
    tcp.set_read_timeout(Some(Duration::from_secs(8)))?;
    tcp.set_write_timeout(Some(Duration::from_secs(8)))?;
    let mut s = StreamOwned::new(conn, tcp);
    while s.conn.is_handshaking() {
        s.conn.complete_io(&mut s.sock)?;
    }
    s.sock.set_read_timeout(Some(READ_WAIT))?;
    Ok(Box::new(s))
}

/// (Windows sends a multicast by the network it prefers, whatever address the socket has: told which one here.)
fn udp(on: Ipv4Addr) -> io::Result<UdpSocket> {
    let s = socket2::Socket::new(socket2::Domain::IPV4, socket2::Type::DGRAM, Some(socket2::Protocol::UDP))?;
    s.bind(&SocketAddrV4::new(on, 0).into())?;
    if !on.is_unspecified() {
        s.set_multicast_if_v4(&on)?;
    }
    Ok(s.into())
}

#[tauri::command]
pub async fn kt_cast(o: Value) -> Result<Value, String> {
    static ONCE: Once = Once::new();
    ONCE.call_once(|| cast::host(Host { dial, udp, token: || crate::lanshare::random_hex(16).ok() }));
    let m = o["m"].as_str().unwrap_or("").to_string();
    // (The phone's own way to TLS is not a page's to set.)
    if m == "cast.tls" {
        return Err("no such method".into());
    }
    let a = vidjson::parse(&o["o"].to_string()).unwrap_or(J::Null);
    let r = tauri::async_runtime::spawn_blocking(move || cast::call(&m, &a)).await.map_err(|e| e.to_string())??;
    serde_json::from_str(&r.to_json()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Against a TLS server that shows a certificate of its own and says back what it hears, by hand:
    /// KT_CAST_TLS=127.0.0.1:<port> cargo test castlink -- --ignored
    #[test]
    #[ignore = "needs a TLS echo server at KT_CAST_TLS"]
    fn a_self_signed_screen_is_reached() {
        let at = std::env::var("KT_CAST_TLS").unwrap();
        let mut w = dial(at.parse().unwrap()).unwrap();
        w.write_all(b"hello").unwrap();
        w.flush().unwrap();
        let mut b = [0u8; 5];
        let mut n = 0;
        while n < 5 {
            match w.read(&mut b[n..]) {
                Ok(0) => panic!("closed"),
                Ok(k) => n += k,
                Err(e) => assert!(matches!(e.kind(), io::ErrorKind::WouldBlock | io::ErrorKind::TimedOut), "{}", e),
            }
        }
        assert_eq!(&b, b"hello");
    }
}
