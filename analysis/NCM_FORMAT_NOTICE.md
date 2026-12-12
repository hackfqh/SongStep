# NCM import

The native importer implements the publicly documented NCM container layout.
Format reference: ncmdump 0.1.1 by nondanee / Nzix, published on PyPI with MIT
license metadata. Credit is retained here for the format description.

Reference distribution:
https://pypi.org/project/ncmdump/0.1.1/

Source archive SHA-256:
662f2af78d65d5cb1566226e8e66b5b13ddfd6b7128319611a8163d69a2b97c2

The application uses RustCrypto aes 0.9.4 and sha2 0.11.3 (MIT OR Apache-2.0),
and Symphonia FLAC decoding (MPL-2.0) in addition to its existing audio codecs.
The conversion code runs locally, extracts the original encoded MP3/FLAC bytes,
does not rewrite artwork or tags, and leaves source files unchanged.

Test fixtures synthetic.ncm and ncm-expected.flac contain deterministic generated
noise, not a commercial recording. The encrypted key and expected FLAC were
produced independently with OpenSSL/SoundFile to verify the native implementation.

Additional synthetic.mp3 / synthetic-mp3.ncm fixtures contain a generated one-second sine wave encoded with SoundFile, wrapped using independently encrypted NCM key material.
